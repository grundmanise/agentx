package cli

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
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

// updateCheckEvent ends the report of an update check of the serve child
// that no inventory carries the time of: one that fetched nothing because
// the hub holds what the last fetch of it left, and one that did not end
// well. A check that ended well and fetched emits none: the inventory that
// follows carries its time as updates_checked, with what it found.
type updateCheckEvent struct {
	event
	CheckedAt string `json:"checked_at"` // when the check ended, RFC 3339 in UTC
	OK        bool   `json:"ok"`         // whether the check ended well, see home.SetChecked, which then holds checked_at
}

// hubCheckInterval is how long the serve child waits, once the report
// of one check is made, before it checks the hub again, see
// serveChecks.hub. hubCheckEvery is what serve waits, which a test
// shortens.
const hubCheckInterval = 10 * time.Minute

var hubCheckEvery = hubCheckInterval

func newServeCommand(inv *invocation) *cobra.Command {
	var (
		once    bool
		listen  string
		origins []string
	)
	cmd := &cobra.Command{
		Use:         "serve",
		Short:       "Stream an inventory on every change, for the desktop app",
		Annotations: map[string]string{annotationSection: "diagnostics"},
		Args:        cobra.NoArgs,
		Example: examples(
			"agentx serve --json", "the desktop app's mode: JSON-RPC on stdin and stdout until stdin closes",
			"agentx serve --once", "scan once, emit the inventory and exit",
			"agentx serve --json --listen localhost --origin http://localhost:1420", "answer the frontend in a browser on this machine too",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			stdout := inv.out.stdout
			if !once && inv.out.json {
				// Everything serve writes on stdout is a JSON-RPC message, so
				// that its client reads one protocol: its own events, the
				// error and the result it ends with among them, go out as
				// event notifications, and the answers to stdin go to
				// stdout as they are.
				inv.out.stdout = eventNotifications{out: stdout}
			}
			var address string
			switch {
			case listen != "" && once:
				return fail(exitUsage, "--listen and --once cannot both be given", "--once scans once and exits, so it has no door to open")
			case listen == "" && len(origins) > 0:
				return fail(exitUsage, "--origin needs --listen", "--origin names who may connect to the door --listen opens")
			case listen != "":
				var err error
				if address, err = listenAddress(listen); err != nil {
					return fail(exitUsage, err.Error(), listenHint)
				}
				for _, origin := range origins {
					if err := webOrigin(origin); err != nil {
						return fail(exitUsage, err.Error(), originHint)
					}
				}
			}
			if once {
				return inv.serveOnce(cmd.Context())
			}
			return inv.serve(cmd.Context(), cmd.InOrStdin(), stdout, address, origins)
		},
	}
	cmd.Flags().BoolVar(&once, "once", false, "scan once, emit the inventory and exit")
	cmd.Flags().StringVar(&listen, "listen", "", "also answer JSON-RPC on a WebSocket at this address of this machine, such as localhost or 127.0.0.1:4319")
	cmd.Flags().StringArrayVar(&origins, "origin", nil, "a web origin that may connect to --listen, such as http://localhost:1420 (repeatable)")
	return cmd
}

// watchHint is what to do about a directory serve cannot watch.
const watchHint = "raise the system's watch limit: fs.inotify.max_user_watches on Linux, open files (ulimit -n) on macOS"

// serveLockRefusal is how serve answers err, another serve holding the
// serve lock of agentx home dir.
func serveLockRefusal(dir string, err error) *failure {
	return refuse(exitRefused, err.Error(), "stop the agentx serve holding "+home.ServeLockPath(dir)+" first")
}

// prepareServe sets what the scans of one serve process share.
func (inv *invocation) prepareServe() {
	inv.instanceID() // fixed here, before the goroutines that report it
	inv.verdicts = map[string]keptVerdict{}
	inv.forkWalks = lineage.NewWalkCache()
	inv.forksWarned = true // every inventory names them
}

// serveScan is one scan of serve. It checks git first: serve starts
// without one, see needsGit, so that it stays up to say what is wrong, and
// the scan after git is installed finds it.
func (inv *invocation) serveScan(ctx context.Context) (scan.Inventory, error) {
	if _, err := inv.gitVersion(ctx); err != nil {
		return scan.Inventory{}, err
	}
	return inv.inventory(ctx, 0, "", false)
}

// inventoryReporter reports each inventory serve emits.
func (inv *invocation) inventoryReporter() func(scan.Inventory) {
	return func(inventory scan.Inventory) {
		inv.out.emit(inventoryEvent{event: newEvent("inventory"), Inventory: inventory})
		inv.out.print(inv.out.paint(heading, fmt.Sprintf("inventory %d", inventory.ScanCounter)), ": ",
			plural(len(inventory.Configurations), "configuration"), ", ", plural(len(inventory.Skills), "skill"))
	}
}

// serveOnce is serve --once: the initial scan and its inventory, and
// nothing else. It reads no stdin, and another serve holding the lock, or
// a scan that fails, ends it with that error.
func (inv *invocation) serveOnce(ctx context.Context) error {
	lock, err := home.TakeServeLock(inv.dirs.Home)
	if errors.Is(err, home.ErrServing) {
		return serveLockRefusal(inv.dirs.Home, err)
	}
	if err != nil {
		return err
	}
	defer home.Unlock(lock)
	inv.prepareServe()
	return serve.Run(ctx, serve.Options{Scan: inv.serveScan, Once: true, Inventory: inv.inventoryReporter(), Warn: inv.out.warn})
}

// serve is serve without --once: JSON-RPC on stdin and stdout, and on the
// WebSocket door when address is set, until stdin ends or ctx is done. It
// answers stdin before it does anything else, so that run is answered
// while serve takes its lock, reconciles and scans, and what keeps it from
// serving is an error event of its own rather than its end: another serve
// holding the lock, a scan that fails, as one does without git, and
// watching that fails.
//
// A panic in a request's method ends serve as a panic in serve itself
// would: the request is answered with it, and serve returns it once the
// runs in flight have stopped.
func (inv *invocation) serve(ctx context.Context, stdin io.Reader, stdout io.Writer, address string, origins []string) (err error) {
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
	stdio := rpc.ServeStdio(ctx, stdin, lockedWriter{w: inv.out, out: stdout}, table)
	// The end of stdin ends serve once the runs it asked for have stopped,
	// and serve ending for another reason stops them and waits for them
	// too, so that no command it started outlives it.
	go func() {
		<-stdio.Done()
		stop()
	}()
	defer func() {
		stop()
		<-stdio.Done()
	}()
	// The door opens before the lock, reconciliation and the first scan,
	// so that whoever started serve learns at once where it is; a client
	// that connects meanwhile is answered as stdin is.
	if address != "" {
		door, err := inv.openDoor(address, origins, table)
		if err != nil {
			return err
		}
		defer door.close()
	}
	lock, err := home.TakeServeLock(inv.dirs.Home)
	if errors.Is(err, home.ErrServing) {
		// Without the lock serve scans, watches and checks nothing until
		// stdin ends: the client that started it reads why from the error
		// event, and can still run commands through it. Each refresh tries
		// the lock again and, once it is free, serve goes on as it would
		// have.
		f := serveLockRefusal(inv.dirs.Home, err)
		inv.out.fail(f)
		taken := make(chan *os.File, 1)
		methods.requests.Refuse(err, func() error {
			l, err := home.TakeServeLock(inv.dirs.Home)
			if err != nil {
				return err
			}
			taken <- l
			return nil
		})
		select {
		case <-ctx.Done():
			f.reported = true
			return f
		case lock = <-taken:
		}
	} else if err != nil {
		return err
	}
	defer home.Unlock(lock)
	// Reconciliation repairs before the first scan, so the
	// inventory shows what it put back. One that cannot run leaves serve
	// to report what the scan finds, and without git the scan says so.
	if _, err := inv.gitVersion(ctx); err == nil {
		if err := inv.serveReconcile(ctx); err != nil {
			if ctx.Err() != nil {
				return nil
			}
			inv.out.warn("reconcile: " + err.Error())
		}
	}
	dirs, trees := inv.watchedDirs()
	checks := &serveChecks{inv: inv, requests: methods.requests}
	return serve.Run(ctx, serve.Options{
		Scan:         inv.serveScan,
		Index:        inv.sourceIndex,
		Watch:        dirs,
		Trees:        trees,
		Requests:     methods.requests,
		Check:        checks.startup,
		Recheck:      checks.hub,
		RecheckEvery: hubCheckEvery,
		Jobs:         []serve.Job{inv.maintenanceJob},
		Inventory:    inv.inventoryReporter(),
		Fail:         inv.serveFailed,
		Warn:         inv.out.warn,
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

// serveChecks are the update checks of the serve child: the full check it
// runs once, as soon as its initial inventory is out, see startup, and the
// check of the hub alone it repeats while it runs, see hub.
// serve runs one at a time and makes each report on its loop's goroutine,
// so failing needs no lock.
type serveChecks struct {
	inv      *invocation
	requests *serve.Requests // what asks the loop for the rescan after a check that wrote, see rescan
	// failing is set while the checks fail to reach the hub, or
	// fail as a whole: the check that starts failing warns, and those after
	// it stay quiet until one succeeds again.
	failing bool
}

// startup is the serve child's update check at start: the check skill
// check-updates runs, the hub included, over every source of
// the settings rather than only the sources a managed skill came from, so
// that one pass fetches each source once, whether or not a skill was
// installed from it, and the source index follows what they hold now. It
// waits for the lock rather than giving up on it, since it runs in the
// background and a command holding the lock for a moment is no reason to
// drop what it fetched. It reports nothing as it goes and never ends serve:
// the report it returns is made on the loop's goroutine and carries a
// warning for each thing the check could not check, and its update_check
// when it did not end well, see ended. A
// machine with no source runs no git at all. A source the settings name
// and this machine never fetched is fetched too, into a store created for
// it when there is none. The rescan it asks for once it
// fetched, see rescan, brings the candidates and markers it wrote
// into the next inventory, with what the hub holds that a fork lacks, the
// time the check ended, and every source ref it moved into the source index.
func (c *serveChecks) startup(ctx context.Context) func() {
	rep, err := c.inv.checkUpdates(ctx, true, "")
	fetched := err == nil && len(rep.refreshed) > 0
	c.rescan(ctx, fetched)
	return func() {
		if err == nil && rep.idle {
			return // nothing to check, and nothing was
		}
		c.inv.reportServeCheck(rep, err)
		c.failing = err != nil || rep.hubFailed
		c.ended(rep, err, fetched)
	}
}

// rescan asks the loop for a scan once a check that fetched has written,
// and waits for it, so that the inventory that carries what the check
// wrote, the time it ended among it, goes out also when serve cannot watch
// for changes. A scan that fails is reported as every rescan's is.
func (c *serveChecks) rescan(ctx context.Context, fetched bool) {
	if fetched && c.requests != nil {
		_, _ = c.requests.Refresh(ctx)
	}
}

// ended ends the report of a check that fetched, or failed: a check that
// ended well and fetched wrote its time under the lock, and the inventory
// of the rescan carries it, so it emits nothing; any other emits an
// update_check that is not ok.
func (c *serveChecks) ended(rep checkReport, err error, fetched bool) {
	if err == nil && fetched && !rep.recorded.IsZero() {
		return
	}
	c.inv.reportUpdateCheck(time.Now(), false)
}

// hub is the check the serve child repeats while it runs, see
// hubCheckEvery: what another machine published to hub skills
// since the last fetch of the hub. With no hub set,
// or no store, it runs no git and reports nothing. Otherwise one
// git ls-remote asks the hub for its fork branches, see
// gitx.Runner.ForkTips, and when they are what the remote-tracking
// branches the last fetch left hold, read in one for-each-ref, it fetches
// nothing, takes no lock and asks for no rescan: its report writes the time
// it ended, see home.SetChecked, and emits an update_check with that time,
// both on the loop's goroutine, between two scans, so that no inventory
// after the event carries an earlier time. When they differ, it runs the
// update check of the hub alone, see checkUpdates: one fetch of
// it, outside the lock, one write of its last_fetched and of the time the
// check ended, under the lock, waited for as the check at start waits, and
// the comparison of hub skills placed here with what it holds. Its report
// is that check's: its warnings, and its update_check when it did not end
// well, and the rescan it asks for once it
// fetched, see rescan, brings what the hub holds that a fork lacks and the
// time of the check into the
// next inventory. A failure is a
// warning prefixed "update check: " when the checks start failing, and
// none while they go on failing, see serveChecks.failing.
func (c *serveChecks) hub(ctx context.Context) func() {
	inv := c.inv
	entry, remote, set, err := inv.hubSource()
	if err == nil && !set {
		return nil
	}
	if err == nil {
		if _, err := os.Stat(gitx.StorePath(inv.dirs.Home)); err != nil {
			return nil // no store yet: nothing was ever fetched into one
		}
	}
	var rep checkReport
	if err == nil {
		rep, err = inv.checkHubRemote(ctx, entry.URL, remote)
	}
	fetched := err == nil && len(rep.refreshed) > 0 // a check of the hub alone fetches only the hub
	c.rescan(ctx, fetched)
	return func() {
		if err == nil && rep.idle {
			return
		}
		if err == nil && rep.unchanged {
			at := time.Now()
			if err = home.SetChecked(inv.dirs.Home, at); err == nil {
				c.failing = false
				inv.reportUpdateCheck(at, true)
				return
			}
		}
		failed := err != nil || rep.hubFailed
		if !failed || !c.failing {
			inv.reportServeCheck(rep, err)
		}
		c.failing = failed
		c.ended(rep, err, fetched)
	}
}

// checkHubRemote is the hub check of the serve child, see
// serveChecks.hub, of the hub at url, the git remote
// called remote in the store: a report that is unchanged, neither idle
// nor fetched, when the hub holds the fork branches its
// remote-tracking branches hold, and otherwise the report of the update
// check of the hub alone. An ls-remote that fails is reported
// as a fetch of the hub that failed.
func (inv *invocation) checkHubRemote(ctx context.Context, url, remote string) (checkReport, error) {
	theirs, err := inv.git.ForkTips(ctx, url)
	if err != nil {
		f := uncheckedHub(url, fmt.Errorf("%w: %v", source.ErrUnreachable, err))
		return checkReport{hubFailed: true, failures: []checkFailure{{source: url, fetch: true, f: f}}}, nil
	}
	ours, err := lineage.ListRemote(ctx, inv.git, gitx.StorePath(inv.dirs.Home), remote)
	if err != nil {
		return checkReport{}, storeFailure(err)
	}
	if maps.Equal(theirs, ours) {
		return checkReport{unchanged: true}, nil
	}
	return inv.checkUpdates(ctx, true, url)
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

// reportUpdateCheck emits the update_check event that ends the report of
// a check that ended at at, and its line without --json.
func (inv *invocation) reportUpdateCheck(at time.Time, ok bool) {
	inv.out.emit(updateCheckEvent{event: newEvent("update_check"), CheckedAt: at.UTC().Format(time.RFC3339), OK: ok})
	status, style := "ok", okStyle
	if !ok {
		status, style = "failed", failStyle
	}
	inv.out.print(inv.out.paint(heading, "check"), ": ", inv.out.paint(style, status))
}

// watchedDirs are the directories a change signal can come from, most
// important first: agentx home holds the version file every mutation
// rewrites; the store, the worktrees, the library and every agent
// client's user-scope skills directory hold content. Everything but agentx
// home and the store is a tree: an edit anywhere inside a skill is a
// signal too, wherever the scan reads that skill from. A skills directory a
// client shares with another, and the library itself, are watched once.
//
// The reflogs of the fork branches are a tree too: a commit made with git
// in a fork's worktree writes nothing in the worktree or in agentx home,
// only in the store, where it appends to its branch's reflog, so
// that is how serve learns the fork moved. So are the reflogs of the
// remote-tracking branches: a publish with nothing to record, as of a
// commit made with git, moves only the hub's branch as the
// store tracks it, which is what a fork's state is judged against,
// see unpublished. Those reflog trees appear with the first ref of their
// kind, a skill's first publish creating logs/refs/remotes and every
// directory below it at once, so logs and logs/refs are watched too: the
// directory appearing there is the signal, and a sync takes the new tree in.
// The worktrees' own admin directories are not watched: git writes an index
// there on every status, which would be a signal of its own.
//
// The directories that hold the other tools' install records are watched
// too, see recordDirs: an inventory says which skills those records name,
// and a tool may write its record after the skill's folder.
func (inv *invocation) watchedDirs() (dirs, trees []string) {
	h := inv.dirs.Home
	logs := filepath.Join(gitx.StorePath(h), "logs")
	refs := filepath.Join(logs, "refs")
	trees = []string{filepath.Join(h, "worktrees"), inv.dirs.Library, filepath.Join(refs, "heads", "skills"), filepath.Join(refs, "remotes")}
	for _, dir := range scan.UserSkillsDirs(inv.dirs) {
		if !slices.Contains(trees, dir) {
			trees = append(trees, dir)
		}
	}
	dirs = append([]string{h, gitx.StorePath(h), logs, refs}, inv.recordDirs()...)
	return append(dirs, trees...), trees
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

// indexedHub is the hub as the source index reads it: its URL, the tips
// of its forks' branches the store holds, from the last fetch of it, and
// the forks among them this machine can install, as skill list --remote
// lists them, see installableAmong, read from the store alone: one
// for-each-ref of its own branches, and a walk of each tip serve has not
// walked. No hub is the zero Hub, and so is a store that does not exist
// yet, which holds no branch of it.
func (inv *invocation) indexedHub(ctx context.Context, gitDir string, sources []home.Source) (source.Hub, error) {
	for _, entry := range sources {
		if !entry.Hub {
			continue
		}
		if _, err := os.Stat(gitDir); errors.Is(err, fs.ErrNotExist) {
			return source.Hub{URL: entry.URL}, nil
		}
		tips, err := lineage.ListRemote(ctx, inv.git, gitDir, source.RemoteName(source.ID(entry.URL)))
		if err != nil {
			return source.Hub{}, err
		}
		if len(tips) == 0 {
			return source.Hub{URL: entry.URL, Tips: tips}, nil
		}
		records, err := inv.forkRecords(ctx, gitDir)
		if err != nil {
			return source.Hub{}, err
		}
		events, _, err := inv.installableAmong(ctx, gitDir, entry.URL, tips, records)
		if err != nil {
			return source.Hub{}, err
		}
		installable := make(map[string]source.Installable, len(events))
		for _, ev := range events {
			installable[ev.Name] = source.Installable{ForkID: ev.ForkID, Upstream: ev.Upstream, UpstreamSubpath: ev.UpstreamSubpath}
		}
		return source.Hub{URL: entry.URL, Tips: tips, Installable: installable}, nil
	}
	return source.Hub{}, nil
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
		shared := sharedSources(s.Sources)
		urls := make([]string, 0, len(shared))
		for _, src := range shared {
			urls = append(urls, src.URL)
		}
		gitDir := gitx.StorePath(inv.dirs.Home)
		hub, err := inv.indexedHub(ctx, gitDir, s.Sources)
		if err != nil {
			return err
		}
		idx, warnings, err = source.BuildIndex(ctx, inv.git, gitDir, urls, hub, prev)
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
