package cli

import (
	"context"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"github.com/posthog/posthog-go/v2"
	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/crash"
	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/rpc"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/serve"
	"github.com/grundmanise/agentx/apps/cli/internal/skillshare"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/vercel"
)

// updateCheckEvent says when a check of the writable sources that found
// nothing new ended, see serveChecks.writable, since no inventory follows
// it: home.SetChecked then holds that time. A check that fetched emits none:
// the inventory that follows carries its time as updates_checked, with what
// it found.
type updateCheckEvent struct {
	event
	CheckedAt string `json:"checked_at"` // when the check ended, RFC 3339 in UTC
}

// startupDoneEvent says that the work the serve child runs at start has
// ended: the update check at start and the maintenance after it. From then
// on nothing it runs at start holds the lock.
type startupDoneEvent struct {
	event
}

// writableCheckEvery is how long the serve child waits, once the report of
// one check is made, before it checks the writable sources, see
// serveChecks.writable. A test shortens it.
var writableCheckEvery = 10 * time.Minute

func newServeCommand(inv *invocation) *cobra.Command {
	return &cobra.Command{
		Use:         "serve",
		Short:       "Stream an inventory on every change, for the desktop app",
		Annotations: map[string]string{annotationSection: "diagnostics"},
		Args:        cobra.NoArgs,
		Example: examples(
			"agentx serve --json", "the desktop app's mode: JSON-RPC on a WebSocket on a free port, until stdin closes",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			return inv.serve(cmd.Context(), cmd.InOrStdin())
		},
	}
}

// watchHint is what to do about a directory serve cannot watch.
const watchHint = "raise the system's watch limit: fs.inotify.max_user_watches on Linux, open files (ulimit -n) on macOS"

// prepareServe sets what the scans of one serve process share.
func (inv *invocation) prepareServe() {
	inv.instanceID() // fixed here, before the goroutines that report it
	inv.verdicts = map[string]keptVerdict{}
	inv.forkWalks = lineage.NewWalkCache()
	inv.forksWarned = true // every inventory names them
}

// serveScan is one scan of serve. It checks git first: serve starts
// without one, see needsGit, so that it stays up to say what is wrong, and
// the scan after git is installed finds it. What changed in the agents' own
// files is recorded first, so that the inventory carries it; one that
// cannot be recorded costs the inventory nothing else.
func (inv *invocation) serveScan(ctx context.Context) (scan.Inventory, error) {
	if _, err := inv.gitVersion(ctx); err != nil {
		return scan.Inventory{}, err
	}
	if err := inv.followAgents(ctx); err != nil && ctx.Err() == nil {
		inv.out.warn("the changes of the agents' files are not recorded: " + err.Error())
	}
	return inv.inventory(ctx, "", false)
}

// serveSets are the sets as the inventory lists them, read as a scan reads
// them. An unfinished mutation journal is an error: it is the scan's to
// recover.
func (inv *invocation) serveSets(ctx context.Context) (sets []scan.Set, err error) {
	err = home.ReadLocked(ctx, inv.dirs.Home, func() error {
		journals, err := home.Journals(inv.dirs.Home)
		if err != nil {
			return err
		}
		if len(journals) > 0 {
			return fmt.Errorf("unfinished: %s", strings.Join(journals, ", "))
		}
		stored, err := home.LoadSets(inv.dirs.Home)
		sets = inventorySets(stored)
		return err
	})
	return sets, err
}

// inventoryReporter reports each inventory serve emits.
func (inv *invocation) inventoryReporter() func(scan.Inventory) {
	return func(inventory scan.Inventory) {
		inv.out.emit(inventoryEvent{event: newEvent("inventory"), Inventory: inventory})
		inv.out.print(inv.out.paint(heading, fmt.Sprintf("inventory %d", inventory.ScanCounter)), ": ",
			plural(len(inventory.Configurations), "configuration"), ", ", plural(len(inventory.Skills), "skill"))
	}
}

// serve is JSON-RPC on the WebSocket door until stdin ends or ctx is done.
// It ignores whatever is written to stdin: whoever started serve holds
// stdin open, and serve ends when it closes. It opens the door before it
// does anything else, so that run is answered while serve
// scans, and what keeps it from serving is an error event of its own
// rather than its end: a scan that fails, as one does without git, and
// watching that fails.
//
// A panic in a request's method ends serve as a panic in serve itself
// would: the request is answered with it, and serve returns it once the
// runs in flight have stopped.
func (inv *invocation) serve(ctx context.Context, stdin io.Reader) (err error) {
	inv.prepareServe()
	inv.capture(ctx, eventServeStart, posthog.Properties{"duration_ms": time.Since(inv.started).Milliseconds()})
	methods, err := inv.newServeMethods()
	if err != nil {
		return err
	}
	ctx, stop := context.WithCancel(ctx)
	var panicked atomic.Pointer[crash.Panic] // the first panic of a method, see guardMethods
	defer func() {
		if p := panicked.Load(); p != nil {
			err = p
		}
	}()
	defer stop()
	table := guardMethods(methods.table(), func(p *crash.Panic) {
		panicked.CompareAndSwap(nil, p)
		stop()
	})
	go func() {
		_, _ = io.Copy(io.Discard, stdin)
		stop()
	}()
	// The door opens before the first scan, so that
	// whoever started serve learns at once where it is, and a client that
	// connects meanwhile is answered. Closing it stops the runs in progress
	// and waits for them, so that no command serve started outlives it.
	door, err := inv.openDoor(table)
	if err != nil {
		return err
	}
	defer door.close()
	checks := &serveChecks{inv: inv, requests: methods.requests, failing: map[string]bool{}}
	return serve.Run(ctx, serve.Options{
		Scan:         inv.serveScan,
		Index:        inv.sourceIndex,
		Sets:         inv.serveSets,
		Watch:        inv.watched(),
		Requests:     methods.requests,
		Check:        inv.thenSave(checks.startup),
		Recheck:      inv.thenSave(checks.writable),
		RecheckEvery: writableCheckEvery,
		Jobs:         []serve.Job{inv.maintenanceJob, inv.schemasJob},
		StartupDone: func() {
			inv.out.emit(startupDoneEvent{event: newEvent("startup_done")})
		},
		Inventory: inv.inventoryReporter(),
		Fail:      inv.serveFailed,
		Warn:      inv.out.warn,
	})
}

// serveFailed reports what serve goes on from as an error event of its
// own, see serve.Options.Fail: a directory it cannot watch is refused, and
// a scan that failed carries the code of its error, as the exit code of a
// command that failed the same way would.
func (inv *invocation) serveFailed(err error) {
	if errors.Is(err, serve.ErrWatch) {
		inv.out.fail(refuse(exitRefused, err.Error(), watchHint))
		return
	}
	f, ok := knownFailure(inv.dirs.Home, err)
	if !ok {
		f = &failure{status: exitInternal, message: err.Error()}
	}
	inv.out.fail(f)
}

// serveChecks are the update checks of the serve child: the check of every
// source it runs once, as soon as its initial inventory is out, see
// startup, and the check of the writable sources it repeats while it runs,
// see writable. serve runs one at a time and makes each report on its
// loop's goroutine, so failing needs no lock.
type serveChecks struct {
	inv      *invocation
	requests *serve.Requests // what asks the loop for the rescan after a check that fetched
	// failing holds each source the last check of it could not fetch, by
	// canonical URL: the check that starts failing warns, and those after it
	// stay quiet until one succeeds again.
	failing map[string]bool
}

// startup is the check skill check-updates runs, over every
// source of the settings rather than only the sources a managed skill came
// from, so that one pass fetches each source once, whether or not a skill
// was installed from it, and the source index follows what they hold now. It
// reports nothing as it goes and never ends serve: the report it returns is
// made on the loop's goroutine and carries a warning for each thing the
// check could not check. A machine with no source runs no git at all. A
// source the settings name and this machine never fetched is fetched too,
// into a store created for it when there is none.
//
// Once a check that fetched has written, it asks requests for a scan and
// waits for it, so that the inventory that carries what the check wrote, the
// candidates, the markers and the time it ended, goes out also when serve
// cannot watch for changes, and the source index follows every source ref it
// moved. A scan that fails is reported as every rescan's is.
func (c *serveChecks) startup(ctx context.Context) func() {
	rep, err := c.inv.checkUpdates(ctx, true, "")
	if err == nil && len(rep.refreshed) > 0 {
		_, _ = c.requests.Refresh(ctx)
	}
	return func() {
		c.inv.reportServeCheck(rep, err)
		for _, cf := range rep.failures {
			if cf.fetch {
				c.failing[cf.source] = true
			}
		}
	}
}

// writable is the check the serve child repeats while it runs, see
// writableCheckEvery: what others, or another machine, published to the
// sources this machine can write to. Each is asked with one ls-remote, see
// source.Moved, and only one that moved is fetched and compared, see
// checkUpdates. With no writable source it runs no git and reports nothing.
//
// A check that reached every one of them records when it ended, see
// home.SetChecked. One that fetched then asks for a scan and waits for it,
// as startup does, and the inventory carries that time. One that found
// nothing new takes no lock, asks for no scan and emits an update_check
// with that time instead. A source that starts failing is a warning, see
// serveChecks.failing.
func (c *serveChecks) writable(ctx context.Context) func() {
	inv := c.inv
	s, err := inv.loadSettings()
	if err != nil {
		return nil // the scan says so
	}
	type sourceCheck struct {
		url    string
		rep    checkReport
		err    error
		failed bool // the source was not reached, or its check failed as a whole
	}
	var checks []sourceCheck
	reached, fetched := true, false
	for _, entry := range s.Sources {
		if entry.Access != home.AccessWritable {
			continue
		}
		rep, err := inv.checkMoved(ctx, entry)
		failed := err != nil || slices.ContainsFunc(rep.failures, func(cf checkFailure) bool { return cf.fetch })
		checks = append(checks, sourceCheck{url: entry.URL, rep: rep, err: err, failed: failed})
		reached = reached && !failed
		fetched = fetched || len(rep.refreshed) > 0
	}
	if len(checks) == 0 {
		return nil
	}
	at := time.Now()
	if reached {
		if err := home.SetChecked(inv.dirs.Home, at); err != nil {
			inv.out.debugf("recording when the sources were checked: %v", err)
			reached = false
		}
	}
	if fetched {
		_, _ = c.requests.Refresh(ctx)
	}
	return func() {
		for _, check := range checks {
			if !check.failed || !c.failing[check.url] {
				inv.reportServeCheck(check.rep, check.err)
			}
			c.failing[check.url] = check.failed
		}
		if reached && !fetched {
			inv.out.emit(updateCheckEvent{event: newEvent("update_check"), CheckedAt: at.UTC().Format(time.RFC3339)})
			inv.out.print(inv.out.paint(heading, "check"), ": ", inv.out.paint(okStyle, "ok"))
		}
	}
}

// checkMoved is the update check of the one source entry names, made only
// when the source moved since its last fetch, see source.Moved; otherwise
// its report is empty. A source that cannot be asked is reported as a fetch
// of it that failed.
func (inv *invocation) checkMoved(ctx context.Context, entry home.Source) (checkReport, error) {
	src := sourceOf(entry)
	moved, err := source.Moved(ctx, inv.git, inv.dirs.Home, src)
	if err != nil {
		f := fetchRefused(source.Result{Source: src, Err: err})
		return checkReport{failures: []checkFailure{{source: entry.URL, fetch: true, f: f}}}, nil
	}
	if !moved {
		return checkReport{}, nil
	}
	return inv.checkUpdates(ctx, true, entry.URL)
}

// reportServeCheck reports what an update check of the serve child found,
// every warning prefixed "update check: ": the failure that ended the whole
// check, or each source or skill it could not check, and each note. The
// updates it found are not reported: the next inventory carries them.
func (inv *invocation) reportServeCheck(rep checkReport, err error) {
	if err != nil {
		inv.out.warn("update check: " + err.Error())
		return
	}
	for _, cf := range rep.failures {
		inv.out.warn("update check: " + cf.warning())
	}
	for _, note := range rep.notes {
		inv.out.warn("update check: " + note)
	}
}

// watched is everything serve watches, the one list of it: agentx home,
// which holds the version file every mutation rewrites, the store, and
// everything the scan reads, see scan.Watched. The library and every
// skills folder are trees: an edit anywhere inside a skill is a signal
// too, wherever the scan reads that skill from. A path two clients share
// is watched once.
//
// The reflogs of the fork branches are a tree too: a commit made with git
// on a fork's branch writes nothing in its skill folder or in agentx home,
// only in the store, where it appends to its branch's reflog, so
// that is how serve learns the fork moved. That tree appears with the first
// fork branch, so logs and logs/refs are watched too: the directory
// appearing there is the signal, and a sync takes the new tree in.
//
// The directories that hold the other tools' install records are watched
// too, see recordDirs: an inventory says which skills those records name,
// and a tool may write its record after the skill's folder.
func (inv *invocation) watched() serve.WatchSet {
	h := inv.dirs.Home
	logs := filepath.Join(gitx.StorePath(h), "logs")
	refs := filepath.Join(logs, "refs")
	in := scan.Watched(inv.dirs)
	set := serve.WatchSet{
		Dirs:  append([]string{h, gitx.StorePath(h), logs, refs}, inv.recordDirs()...),
		Trees: append([]string{filepath.Join(refs, "heads", "skills")}, in.Skills...),
		Files: in.Files,
	}
	for _, f := range in.Folders {
		set.Shallow = append(set.Shallow, serve.Shallow{Dir: f.Path, Depth: f.Depth})
	}
	return set
}

// recordDirs are the directories that hold the files the other tools'
// install records are read from, see readRecords, each once: those of the
// lock files of the Vercel skills CLI, that of Skillshare's configuration
// and the folder Skillshare installs into, where its store is, as its
// configuration names it when serve starts. A configuration that cannot be
// read names no folder.
func (inv *invocation) recordDirs() []string {
	var dirs []string
	add := func(dir string) {
		if !slices.Contains(dirs, dir) {
			dirs = append(dirs, dir)
		}
	}
	for _, lock := range vercel.LockPaths(inv.env, inv.dirs.User) {
		add(filepath.Dir(lock))
	}
	add(filepath.Dir(skillshare.Locate(inv.env, inv.dirs.Config).Config))
	if cfg, err := inv.skillshareConfig(); err == nil {
		add(cfg.Skills)
	}
	return dirs
}

// sourceIndex builds the index serve answers searches from: the sources of
// the machine settings, each listed from its ref in the store. The
// settings are read under the shared lock, as a scan reads them, so a
// source being added or removed is never seen half written; the listing
// itself reads objects, which no mutation rewrites. A search reads the
// index this returns and takes no lock at all.
func (inv *invocation) sourceIndex(ctx context.Context, prev *source.Index) (idx *source.Index, warnings []string, err error) {
	err = home.ReadLocked(ctx, inv.dirs.Home, func() error {
		s, err := inv.loadSettings()
		if err != nil {
			return err
		}
		urls := make([]string, 0, len(s.Sources))
		for _, src := range s.Sources {
			urls = append(urls, src.URL)
		}
		idx, warnings, err = source.BuildIndex(ctx, inv.git, inv.dirs.Home, urls, prev)
		return err
	})
	return idx, warnings, err
}

func plural(n int, noun string) string {
	if n == 1 {
		return fmt.Sprintf("%d %s", n, noun)
	}
	return fmt.Sprintf("%d %ss", n, noun)
}

// guardMethods wraps each method so that a panic in it answers its request
// with the panic and is handed to crashed, instead of ending the process
// on the request's goroutine.
func guardMethods(methods map[string]rpc.Method, crashed func(*crash.Panic)) map[string]rpc.Method {
	guarded := make(map[string]rpc.Method, len(methods))
	for name, method := range methods {
		guarded[name] = func(ctx context.Context, c rpc.Call) (result any, rpcErr *rpc.Error) {
			defer func() {
				if p := crash.Recovered(recover()); p != nil {
					crashed(p)
					result, rpcErr = nil, &rpc.Error{Code: rpc.CodeFailed, Message: p.Error()}
				}
			}()
			return method(ctx, c)
		}
	}
	return guarded
}
