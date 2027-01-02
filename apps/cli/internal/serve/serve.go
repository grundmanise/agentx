// Package serve is the long-running child a surface holds open: it scans
// on start, rescans when the machine changes, and answers what the door of
// the process asks through its Requests.
package serve

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/crash"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

const (
	debounce = 100 * time.Millisecond // quiet time after the last change before a rescan
	maxWait  = 500 * time.Millisecond // a rescan happens this long after the first change at the latest
)

// ErrWatch wraps the error of a directory that cannot be watched: the
// watcher cannot be created, or a watch cannot be added. Serve then stops
// watching and scans only when it is asked to.
var ErrWatch = errors.New("cannot watch for changes")

// Options wires one serve loop to the command that runs it: how to scan and
// how to report. Check and Recheck run on a goroutine of their own, and the
// report each returns is called from the loop's goroutine, as every other
// report function is.
type Options struct {
	Scan  func(ctx context.Context) (scan.Inventory, error)                              // one whole scan; ctx bounds its wait for the lock
	Index func(ctx context.Context, prev *source.Index) (*source.Index, []string, error) // the source index after a scan, prev being the last one built; nil indexes nothing
	Sets  func(ctx context.Context) ([]scan.Set, error)                                  // the sets alone, for a refresh of them, see Requests.RefreshSets
	Watch WatchSet                                                                       // what a change signal comes from; a missing directory or file is waited for

	// Requests is what the door of the process asks through; nil for none.
	Requests *Requests

	// Check is the update check, run once, off the loop's goroutine, after
	// the first inventory; it returns what reports its outcome, nil for
	// nothing to report. nil checks nothing. The jobs start once its report
	// is made, see Jobs.
	Check Job
	// Recheck is the check serve repeats while it runs, off the loop's
	// goroutine as Check is: RecheckEvery after the report of Check is
	// made, or after the first inventory when Check is nil, and again
	// RecheckEvery after each report of its own. So it never runs beside
	// itself or beside Check. nil repeats nothing.
	Recheck      Job
	RecheckEvery time.Duration
	// Jobs are the other jobs serve runs once at start, such as the
	// maintenance of the repositories: after the report of Check, or after
	// the first inventory when Check is nil, so that none of them runs
	// beside the check. git's maintenance removes the object directories it
	// empties, and a git writing an object into one just then fails to.
	Jobs []Job
	// StartupDone is called on the loop's goroutine once the work serve
	// runs at start has ended: once the report of Check and that of each
	// of Jobs are made, or after the first inventory when there is none.
	// From then on nothing serve runs at start holds agentx's lock. nil
	// calls nothing.
	StartupDone func()

	Inventory func(scan.Inventory) // a changed whole inventory, counter set
	// Fail reports what goes wrong that serve goes on from: the initial
	// scan failing, and watching failing, at start or later, wrapped in
	// ErrWatch.
	Fail func(err error)
	Warn func(message string)
}

// Requests is how the door of the serve process, its WebSocket, asks the
// loop for a scan and searches the index it built. Its methods are called
// from any goroutine, before and while Run serves; one Requests serves one
// Run.
type Requests struct {
	refreshes chan refresh
	loop      atomic.Pointer[loop]
	scanned   chan struct{} // closed by Run once its first scan has ended, with the index it built
}

// refresh is one refresh request: what it asks for and what acknowledges it.
type refresh struct {
	sets   bool // the sets alone, see Requests.RefreshSets
	answer func(counter int, err error)
}

// NewRequests makes the Requests of one Run, to be passed in its Options.
func NewRequests() *Requests {
	return &Requests{refreshes: make(chan refresh), scanned: make(chan struct{})}
}

// Refresh asks for a scan and waits for it: the counter it returns is that
// of the current inventory, changed or not, after a scan that began once
// Refresh was called. The error is the scan's, or ctx's when ctx is done
// first. Run answers no request once it has
// returned, so ctx must be done by then.
func (r *Requests) Refresh(ctx context.Context) (counter int, err error) {
	return r.refresh(ctx, false)
}

// RefreshSets is Refresh for a change that is known to be of the sets
// alone: the current inventory takes the sets as they are now, and nothing
// else of the machine is read. Without a current inventory, after a scan
// that failed and when the sets cannot be read, it is a Refresh.
func (r *Requests) RefreshSets(ctx context.Context) (counter int, err error) {
	return r.refresh(ctx, true)
}

func (r *Requests) refresh(ctx context.Context, sets bool) (counter int, err error) {
	type outcome struct {
		counter int
		err     error
	}
	done := make(chan outcome, 1)
	answer := func(counter int, err error) { done <- outcome{counter, err} }
	select {
	case r.refreshes <- refresh{sets: sets, answer: answer}:
	case <-ctx.Done():
		return 0, ctx.Err()
	}
	select {
	case o := <-done:
		return o.counter, o.err
	case <-ctx.Done():
		return 0, ctx.Err()
	}
}

// Search answers a search from the index in memory: it takes no lock and
// runs no git. It waits for the first scan of Run to end, so that a search
// sent while serve starts is answered from the index that scan built, and
// never waits after that: it is answered while a scan is in progress. One
// that came before a first scan that failed finds nothing. The error is
// ctx's when ctx is done first.
func (r *Requests) Search(ctx context.Context, query string) ([]source.Match, error) {
	select {
	case <-r.scanned:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	var idx *source.Index
	if l := r.loop.Load(); l != nil {
		idx = l.index.Load()
	}
	return idx.Search(query), nil
}

// Listing answers with one source as the index in memory holds it, and
// whether the index holds a listing of it. It waits for the first scan of
// Run to end, as Search does, and for the index of an inventory already
// emitted, so that a listing asked for on an inventory is the one of the
// commit that inventory names. It takes no lock and runs no git. The error
// is ctx's when ctx is done first.
func (r *Requests) Listing(ctx context.Context, url string) (source.Indexed, bool, error) {
	select {
	case <-r.scanned:
	case <-ctx.Done():
		return source.Indexed{}, false, ctx.Err()
	}
	l := r.loop.Load()
	if l == nil {
		return source.Indexed{}, false, nil
	}
	if indexed := l.indexed.Load(); indexed != nil {
		select {
		case <-*indexed:
		case <-ctx.Done():
			return source.Indexed{}, false, ctx.Err()
		}
	}
	listing, ok := l.index.Load().Listing(url)
	return listing, ok, nil
}

// Job is one job serve runs off the loop's goroutine, once the first
// inventory is out: the checks, see Check and Recheck, and each of Jobs
// once, beside each other, see Jobs. The report a run returns, nil
// for nothing to report, is made on the loop's goroutine, where every other
// report is. Run waits for a run still going, stopped by its context,
// before it returns.
type Job func(ctx context.Context) (report func())

// Run serves until ctx is done. It reports what fails through Fail and
// goes on: a scan that failed is tried again on the next change or
// refresh, and once watching fails serve scans only when it is asked to.
// A cancelled ctx is a clean end.
func Run(ctx context.Context, o Options) (err error) {
	// The jobs and the watcher run on goroutines of their own; a panic in
	// one of them ends Run with that panic as its error, as a panic in Run
	// itself would end the command. The first panic is kept apart from the
	// context, whose cause a stop that came first has already set.
	ctx, cancel := context.WithCancel(ctx) // ends the jobs when Run returns
	var panicked atomic.Pointer[crash.Panic]
	crashed := func(p *crash.Panic) {
		panicked.CompareAndSwap(nil, p)
		cancel()
	}
	l := &loop{Options: o}
	var refreshes chan refresh // nil without Requests: never ready
	if o.Requests != nil {
		refreshes = o.Requests.refreshes
		o.Requests.loop.Store(l)
	}
	var checking sync.WaitGroup
	defer func() {
		cancel()
		// A check still running is stopped by the cancel and waited for, so
		// that no git of it outlives serve and no hold of the lock does
		// either; its report is dropped.
		checking.Wait()
		if p := panicked.Load(); p != nil {
			err = p
		}
	}()
	// The watcher is made before the initial scan, so a change during it is
	// not missed. Without one the watch channels are nil, which are never
	// ready, and serve scans only when it is asked to.
	var events <-chan struct{}
	var watchErrors <-chan error
	w, err := newWatcher(o.Watch, crashed)
	if err != nil {
		o.Fail(fmt.Errorf("%w: %w", ErrWatch, err))
	} else {
		events, watchErrors = w.events, w.errors
	}
	defer func() {
		if w != nil {
			w.close()
		}
	}()

	// The update check and every other job run off this goroutine, since a
	// check waits on the network for as long as its sources take and a
	// rescan may not wait for it: each once, as soon as the first inventory
	// is out, which is after the initial scan unless that one failed. The
	// report of one that ended comes back over ended and is made here,
	// where every other report is. The checks, Check and then Recheck over
	// and over, report over checked instead, which is what times the next
	// one: one check at a time, the next timed from the report of the last.
	ended, checked := make(chan func()), make(chan func())
	start := func(job Job, done chan<- func()) {
		checking.Add(1)
		go func() {
			defer checking.Done()
			defer crash.Recover(crashed)
			report := job(ctx)
			select {
			case done <- report:
			case <-ctx.Done():
			}
		}()
	}
	var recheckC <-chan time.Time
	jobsStarted, othersStarted := false, false
	// starting counts the work at start that has not reported yet: the
	// update check, and each job. Once none is left, StartupDone says so.
	checkStarting, starting := o.Check != nil, 0
	if checkStarting {
		starting++
	}
	for _, job := range o.Jobs {
		if job != nil {
			starting++
		}
	}
	startupDone := func() {
		if o.StartupDone != nil {
			o.StartupDone()
		}
	}
	startOthers := func() {
		if othersStarted {
			return
		}
		othersStarted = true
		for _, job := range o.Jobs {
			if job != nil {
				start(job, ended)
			}
		}
	}
	startJobs := func() {
		if jobsStarted || l.counter == 0 {
			return
		}
		jobsStarted = true
		if starting == 0 {
			startupDone()
		}
		switch {
		case o.Check != nil:
			start(o.Check, checked)
			return
		case o.Recheck != nil:
			recheckC = time.After(o.RecheckEvery)
		}
		startOthers()
	}
	if err := l.scan(ctx); err != nil && ctx.Err() == nil {
		o.Fail(err)
	}
	if o.Requests != nil {
		close(o.Requests.scanned)
	}
	startJobs()

	// A change starts the debounce timer and, unless one is running, the
	// deadline timer; whichever fires first triggers the rescan. A refresh
	// request waits for neither: a client asks once what it waits for is
	// written, so the rescan runs at once.
	var debounceC, deadlineC <-chan time.Time
	schedule := func() {
		if deadlineC == nil {
			deadlineC = time.After(maxWait)
		}
		debounceC = time.After(debounce)
	}
	// rescan brings the watches in line first, so a directory the scan finds
	// is watched from then on; a directory that cannot be watched is
	// reported, and serve stops watching.
	rescan := func() {
		debounceC, deadlineC = nil, nil
		if w != nil {
			if err := w.sync(); err != nil {
				o.Fail(fmt.Errorf("%w: %w", ErrWatch, err))
				w.close()
				w, events, watchErrors = nil, nil, nil
			}
		}
		if err := l.scan(ctx); err != nil && ctx.Err() == nil {
			o.Warn("scan failed: " + err.Error())
		}
		startJobs()
	}
	// reported counts one piece of the work at start as ended.
	reported := func() {
		if starting--; starting == 0 {
			startupDone()
		}
	}
	for {
		select {
		case <-ctx.Done():
			return nil
		case done := <-refreshes:
			l.pending = append(l.pending, done)
			// The requests that waited for the scan before share this one.
			for waiting := true; waiting; {
				select {
				case more := <-refreshes:
					l.pending = append(l.pending, more)
				default:
					waiting = false
				}
			}
			if !l.refreshSets(ctx) {
				rescan()
			}
		case <-events:
			schedule()
		case err := <-watchErrors:
			o.Warn("watch: " + err.Error())
			schedule()
		case <-debounceC:
			rescan()
		case <-deadlineC:
			rescan()
		case report := <-ended:
			if report != nil {
				report()
			}
			reported()
		case report := <-checked:
			if report != nil {
				report()
			}
			startOthers()
			if o.Recheck != nil {
				recheckC = time.After(o.RecheckEvery)
			}
			if checkStarting {
				checkStarting = false
				reported()
			}
		case <-recheckC:
			recheckC = nil
			start(o.Recheck, checked)
		}
	}
}

// loop is the state one serve child keeps between scans.
type loop struct {
	Options
	current scan.Inventory // the last emitted inventory
	last    []byte         // its canonical bytes
	counter int            // its scan_counter; 0 before the first
	failed  bool           // whether the last scan failed, and current may be out of date
	// pending are the refresh requests received before the next scan.
	pending []refresh

	index atomic.Pointer[source.Index] // what searches and listings are answered from; replaced whole after a scan
	// indexed is closed once the index of the scan that last emitted or
	// kept an inventory is built, so a listing waits for the index of the
	// inventory its client holds.
	indexed atomic.Pointer[chan struct{}]
}

// scan runs one scan and emits the inventory when it changed, then one
// acknowledgement per refresh request received before the scan began. The
// first scan that succeeds always emits. Nothing is emitted once ctx is
// done.
func (l *loop) scan(ctx context.Context) error {
	pending := l.pending
	l.pending = nil
	inventory, err := l.Scan(ctx)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	l.failed = err != nil
	if err != nil {
		for _, r := range pending {
			r.answer(0, err)
		}
		return err
	}
	indexed := make(chan struct{})
	l.indexed.Store(&indexed)
	l.emit(inventory)
	l.reindex(ctx)
	close(indexed)
	for _, r := range pending {
		r.answer(l.counter, nil)
	}
	return nil
}

// refreshSets answers the pending requests from the current inventory with
// the sets as they are now, when every one of them asks for the sets alone,
// and reports whether it did: a scan answers them otherwise.
func (l *loop) refreshSets(ctx context.Context) bool {
	if l.counter == 0 || l.failed || l.Sets == nil || slices.ContainsFunc(l.pending, func(r refresh) bool { return !r.sets }) {
		return false
	}
	sets, err := l.Sets(ctx)
	if err != nil {
		return false
	}
	inventory := l.current
	inventory.Sets = sets
	l.emit(inventory)
	for _, r := range l.pending {
		r.answer(l.counter, nil)
	}
	l.pending = nil
	return true
}

// emit makes inventory the current one and emits it, when it is the first
// or differs from the current one.
func (l *loop) emit(inventory scan.Inventory) {
	b := canonical(inventory)
	if l.counter > 0 && bytes.Equal(b, l.last) {
		return
	}
	l.counter++
	inventory.ScanCounter = l.counter
	l.current, l.last = inventory, b
	l.Inventory(inventory)
}

// reindex rebuilds the source index after a scan has emitted its inventory
// and before that scan's acknowledgements go out, so that a refresh
// acknowledged after a source was added, fetched again or removed is
// answered from the new index, while the inventory never waits for the lock
// this takes. A rebuild that fails leaves the last index in force.
func (l *loop) reindex(ctx context.Context) {
	if l.Index == nil {
		return
	}
	idx, warnings, err := l.Index(ctx, l.index.Load())
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		l.Warn("source index: " + err.Error())
		return
	}
	for _, w := range warnings {
		l.Warn(w)
	}
	l.index.Store(idx)
}

// canonical serialises an inventory without the counter, the one field that
// differs between identical inventories of one serve process.
func canonical(inventory scan.Inventory) []byte {
	inventory.ScanCounter = 0
	b, err := json.Marshal(inventory)
	if err != nil {
		panic(err) // an inventory is plain structs; marshalling cannot fail
	}
	return b
}
