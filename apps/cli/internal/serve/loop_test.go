package serve

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

// running is one Run on a goroutine, stopped when the test ends.
type running struct {
	t        *testing.T
	requests *Requests
	ctx      context.Context // done when Run is stopped, as a request of a door is
	cancel   context.CancelFunc
	done     chan error
}

func start(t *testing.T, o Options) *running {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	r := &running{t: t, requests: NewRequests(), ctx: ctx, cancel: cancel, done: make(chan error, 1)}
	o.Requests = r.requests
	if o.Inventory == nil {
		o.Inventory = func(scan.Inventory) {}
	}
	if o.Warn == nil {
		o.Warn = func(string) {}
	}
	if o.Fail == nil {
		o.Fail = func(err error) { t.Errorf("Fail(%v)", err) }
	}
	go func() { r.done <- Run(ctx, o) }()
	t.Cleanup(func() {
		cancel()
		<-r.done
	})
	return r
}

// refresh asks for a scan and returns what it answered.
func (r *running) refresh() (int, error) {
	r.t.Helper()
	ctx, cancel := context.WithTimeout(r.ctx, 10*time.Second)
	defer cancel()
	return r.requests.Refresh(ctx)
}

// stop cancels Run and fails the test unless it returns at once.
func (r *running) stop() {
	r.t.Helper()
	r.cancel()
	select {
	case err := <-r.done:
		if err != nil {
			r.t.Errorf("Run returned %v", err)
		}
	case <-time.After(10 * time.Second):
		r.t.Fatal("Run did not return once its context was done")
	}
	r.done <- nil // for the cleanup
}

// TestCancelStopsAScan ends Run while a scan waits, as one does on the lock
// of a command serve started: Run returns at once rather than once the scan
// does, which would be once that command ends, and the command ends only
// once serve has. The refresh that waits for the scan ends with its door's
// request, which serve ending cancels.
func TestCancelStopsAScan(t *testing.T) {
	t.Parallel()
	scans := 0
	waiting := make(chan struct{})
	r := start(t, Options{
		Scan: func(ctx context.Context) (scan.Inventory, error) {
			if scans++; scans == 1 {
				return scan.Inventory{}, nil // the initial scan
			}
			close(waiting)
			<-ctx.Done() // a lock that is never let go
			return scan.Inventory{}, ctx.Err()
		},
	})
	answered := make(chan error, 1)
	go func() { _, err := r.refresh(); answered <- err }()
	<-waiting
	r.stop()
	if err := <-answered; err == nil {
		t.Error("the refresh was answered as if its scan had ended")
	}
}

// TestServeGoesOnFromAFailedInitialScan fails the initial scan: the failure
// is reported, no job starts, and the refresh that scans again with success
// emits the first inventory, counter 1, after which the jobs start.
func TestServeGoesOnFromAFailedInitialScan(t *testing.T) {
	t.Parallel()
	broken := errors.New("git is missing")
	scans := 0
	failed := make(chan error, 1)
	inventories := make(chan int, 2)
	checked := make(chan int, 1)
	r := start(t, Options{
		Scan: func(context.Context) (scan.Inventory, error) {
			if scans++; scans == 1 {
				return scan.Inventory{}, broken
			}
			return scan.Inventory{}, nil
		},
		Inventory: func(inv scan.Inventory) { inventories <- inv.ScanCounter },
		Fail:      func(err error) { failed <- err },
		Check: func(context.Context) func() {
			checked <- len(inventories)
			return nil
		},
	})
	if err := <-failed; !errors.Is(err, broken) {
		t.Fatalf("Fail got %v, want the scan's error", err)
	}
	counter, err := r.refresh()
	if err != nil || counter != 1 {
		t.Fatalf("the refresh answered %d, %v, want inventory 1", counter, err)
	}
	if got := <-inventories; got != 1 {
		t.Errorf("the first inventory has counter %d, want 1", got)
	}
	select {
	case <-checked:
	case <-time.After(10 * time.Second):
		t.Fatal("the check did not start once the first inventory was out")
	}
	if scans != 2 {
		t.Errorf("%d scans, want the initial one and the refresh's", scans)
	}
}

// TestServeScansAtOnceForARefresh asks for twenty scans one after another:
// each is answered by a scan of its own, and none waits out the quiet time a
// watched change does, which alone would take them two seconds.
func TestServeScansAtOnceForARefresh(t *testing.T) {
	t.Parallel()
	scans := 0
	r := start(t, Options{
		Scan: func(context.Context) (scan.Inventory, error) {
			scans++
			return scan.Inventory{}, nil
		},
		Inventory: func(scan.Inventory) {},
	})
	const asked = 20
	began := time.Now()
	for range asked {
		if _, err := r.refresh(); err != nil {
			t.Fatalf("a refresh answered %v", err)
		}
	}
	if took := time.Since(began); took > asked*debounce/2 {
		t.Errorf("%d refreshes took %v, as if each waited for the quiet time", asked, took)
	}
	if scans != asked+1 {
		t.Errorf("%d scans, want the initial one and one per refresh", scans)
	}
}

// TestServeRefreshesTheSetsAlone changes the sets and asks for a refresh of
// them: the inventory that follows is the one before with the new sets, and
// no scan runs. Sets that cannot be read are the scan's to report, and
// after a scan that failed the refresh is a scan too.
func TestServeRefreshesTheSetsAlone(t *testing.T) {
	t.Parallel()
	scans := 0
	sets, broken := []scan.Set{{Name: "Writing"}}, error(nil)
	var scanFails error
	inventories := make(chan scan.Inventory, 3)
	r := start(t, Options{
		Scan: func(context.Context) (scan.Inventory, error) {
			scans++
			return scan.Inventory{Warnings: []string{"kept"}}, scanFails
		},
		Sets:      func(context.Context) ([]scan.Set, error) { return sets, broken },
		Inventory: func(inv scan.Inventory) { inventories <- inv },
	})
	<-inventories
	for range 2 { // the second changes nothing, and emits nothing
		if counter, err := r.requests.RefreshSets(r.ctx); err != nil || counter != 2 {
			t.Fatalf("the refresh answered %d, %v, want inventory 2", counter, err)
		}
	}
	got := <-inventories
	if len(got.Sets) != 1 || got.Sets[0].Name != "Writing" || len(got.Warnings) != 1 || got.ScanCounter != 2 {
		t.Errorf("the inventory is %+v, want the first one with the set", got)
	}
	if scans != 1 {
		t.Errorf("%d scans, want the initial one alone", scans)
	}
	broken = errors.New("not a sets file")
	if _, err := r.requests.RefreshSets(r.ctx); err != nil || scans != 2 {
		t.Errorf("sets that cannot be read: %v after %d scans, want the answer of a second one", err, scans)
	}
	broken, scanFails = nil, errors.New("git is missing")
	_, _ = r.refresh()
	if _, err := r.requests.RefreshSets(r.ctx); !errors.Is(err, scanFails) {
		t.Errorf("after a scan that failed, the refresh answered %v, want a scan's %v", err, scanFails)
	}
}

// TestServeSharesAScanAmongTheRefreshesThatWaited asks for three scans while
// one runs: the three are answered by the one scan that follows it.
func TestServeSharesAScanAmongTheRefreshesThatWaited(t *testing.T) {
	t.Parallel()
	scans := 0
	began := make(chan struct{})
	resume := make(chan struct{})
	r := start(t, Options{
		Scan: func(context.Context) (scan.Inventory, error) {
			if scans++; scans == 2 {
				close(began)
				<-resume
			}
			return scan.Inventory{}, nil
		},
		Inventory: func(scan.Inventory) {},
	})
	answered := make(chan error, 4)
	ask := func() {
		_, err := r.refresh()
		answered <- err
	}
	go ask()
	<-began
	const waiting = 3
	for range waiting {
		go ask()
	}
	// The three are blocked on the loop, which is in the scan, before it goes on.
	time.Sleep(200 * time.Millisecond)
	close(resume)
	for range waiting + 1 {
		if err := <-answered; err != nil {
			t.Fatalf("a refresh answered %v", err)
		}
	}
	if scans != 3 {
		t.Errorf("%d scans, want the initial one, the first refresh's and one for the three", scans)
	}
}

// TestServeGoesOnWithoutWatching watches a directory that is a symlink
// loop, which cannot be watched: the failure is reported as ErrWatch, and
// a refresh still scans.
func TestServeGoesOnWithoutWatching(t *testing.T) {
	t.Parallel()
	loop := filepath.Join(t.TempDir(), "loop")
	if err := os.Symlink(loop, loop); err != nil {
		t.Fatal(err)
	}
	failed := make(chan error, 1)
	r := start(t, Options{
		Scan:  func(context.Context) (scan.Inventory, error) { return scan.Inventory{}, nil },
		Watch: WatchSet{Dirs: []string{loop}},
		Fail:  func(err error) { failed <- err },
	})
	if err := <-failed; !errors.Is(err, ErrWatch) {
		t.Fatalf("Fail got %v, want ErrWatch", err)
	}
	if counter, err := r.refresh(); err != nil || counter != 1 {
		t.Fatalf("the refresh answered %d, %v, want inventory 1", counter, err)
	}
}
