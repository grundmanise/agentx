// Package gitx runs the system git as a subprocess in the two environments
// agentx needs, and holds what agentx keeps in git: the store.
package gitx

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
)

// ErrMissing is returned when no git executable is found in PATH.
var ErrMissing = errors.New("git not found in PATH")

// FixedDate is the author and committer date of every commit agentx writes
// that must have the same id on every machine, given to IsolatedAt or
// IsolatedInputAt. Every other isolated call runs at the clock's time, so
// the reflog dates each move of a ref when it happened.
const FixedDate = "946684800 +0000"

// The author and committer of every commit agentx writes. A stream that
// names them itself, as fast-import does, writes Identity, which is the
// same two fields in one git identity line: a commit must come out the same
// whichever of the two writes it.
const (
	IdentityName  = "agentx"
	IdentityEmail = "agentx@localhost"
	Identity      = IdentityName + " <" + IdentityEmail + ">"
)

// Runner runs git. Every call names its git directory explicitly and builds
// the child environment from the environment map it was given; nothing is
// inherited from the process.
type Runner struct {
	env     map[string]string
	serve   bool // the serve child: every git runs unattended, see call.unattended
	logf    func(format string, args ...any)
	version *Version // cached after the first Version call
	// stopped records that a stop signal killed one of this runner's git
	// children without agentx having cancelled it, which is what a terminal
	// does: Ctrl-C goes to the whole foreground process group. It is the
	// run's evidence that a signal is on its way to the run itself. Calls
	// run in parallel, so it is atomic.
	stopped atomic.Bool
}

// New returns a runner over env. Under serve every git call runs
// unattended: in a session of its own with no terminal and every prompt
// off, see call.unattended. logf receives every command line and its
// stderr.
func New(env map[string]string, serve bool, logf func(format string, args ...any)) *Runner {
	return &Runner{env: env, serve: serve, logf: logf}
}

// Version is a git version by its numeric components.
type Version struct {
	Major, Minor, Patch int
}

func (v Version) String() string { return fmt.Sprintf("%d.%d.%d", v.Major, v.Minor, v.Patch) }

// AtLeast reports whether v is major.minor or newer.
func (v Version) AtLeast(major, minor int) bool {
	return v.Major > major || v.Major == major && v.Minor >= minor
}

// Version runs git --version once and caches the answer.
func (r *Runner) Version(ctx context.Context) (Version, error) {
	if r.version != nil {
		return *r.version, nil
	}
	out, err := r.run(ctx, call{}, "--version")
	if err != nil {
		return Version{}, err
	}
	v, err := parseVersion(strings.TrimRight(out, "\n"))
	if err != nil {
		return Version{}, err
	}
	r.version = &v
	return v, nil
}

// parseVersion reads "git version 2.43.0", tolerating a suffix such as
// " (Apple Git-146)" or a fourth component.
func parseVersion(out string) (Version, error) {
	fields := strings.Fields(strings.TrimPrefix(out, "git version "))
	var parts []string
	if len(fields) > 0 {
		parts = strings.Split(fields[0], ".")
	}
	var v Version
	nums := []*int{&v.Major, &v.Minor, &v.Patch}
	if len(parts) < 2 {
		return v, fmt.Errorf("cannot parse git version %q", out)
	}
	for i, p := range parts {
		if i == len(nums) {
			break
		}
		n, err := strconv.Atoi(p)
		if err != nil {
			return v, fmt.Errorf("cannot parse git version %q", out)
		}
		*nums[i] = n
	}
	return v, nil
}

// Isolated runs git against gitDir in the isolated environment: no global or
// system configuration, a fixed author and committer at the clock's time,
// no lazy fetch of missing objects, and the settings agentx needs. Object
// writes and merges use it so that ids match on every machine. It returns
// stdout without its trailing newline.
func (r *Runner) Isolated(ctx context.Context, gitDir string, args ...string) (string, error) {
	out, err := r.run(ctx, call{isolated: true}, isolatedArgs(gitDir, args)...)
	return strings.TrimRight(out, "\n"), err
}

// IsolatedAt is Isolated with the author and committer dates of this one
// call set to when, an epoch with an offset such as "1700000000 +0000".
// An import commit takes the upstream committer's time this way, so that
// the commit is a pure function of the version it holds; everything else
// the isolated environment fixes still holds.
func (r *Runner) IsolatedAt(ctx context.Context, gitDir, when string, args ...string) (string, error) {
	out, err := r.run(ctx, call{isolated: true, dates: when}, isolatedArgs(gitDir, args)...)
	return strings.TrimRight(out, "\n"), err
}

// IsolatedInput is Isolated with stdin fed to git, for the commands that
// read object ids from it. It returns stdout as is, since a batch of
// objects ends how it ends.
func (r *Runner) IsolatedInput(ctx context.Context, gitDir string, stdin io.Reader, args ...string) (string, error) {
	return r.run(ctx, call{isolated: true, stdin: stdin}, isolatedArgs(gitDir, args)...)
}

// IsolatedInputAt is IsolatedInput with the author and committer dates of
// this one call set to when, as IsolatedAt sets them.
func (r *Runner) IsolatedInputAt(ctx context.Context, gitDir, when string, stdin io.Reader, args ...string) (string, error) {
	return r.run(ctx, call{isolated: true, dates: when, stdin: stdin}, isolatedArgs(gitDir, args)...)
}

// IsolatedStatus is Isolated for a git whose exit status is part of its
// answer: merge-tree exits 1 for a merge that conflicts, having written the
// whole of its result to stdout first. An exit status from 1 to upTo is
// returned with stdout as is and no error; any other failure is an error as
// it is for Isolated, a status above upTo included, which is git's own way
// of saying it could not do the work at all.
func (r *Runner) IsolatedStatus(ctx context.Context, gitDir string, upTo int, args ...string) (string, int, error) {
	return r.runStatus(ctx, call{isolated: true}, upTo, isolatedArgs(gitDir, args)...)
}

// InCheckout runs git in the isolated environment inside dir, a linked
// worktree of a repository, as git runs in any checkout: dir is git's
// working directory and no --git-dir is passed, so git finds the
// worktree's own git directory through its .git file. The worktree records
// file modes and symlinks as they are, whatever the repository's own
// configuration says of them. It returns stdout as is.
func (r *Runner) InCheckout(ctx context.Context, dir string, args ...string) (string, error) {
	return r.InCheckoutInput(ctx, dir, nil, args...)
}

// InCheckoutInput is InCheckout with stdin fed to git.
func (r *Runner) InCheckoutInput(ctx context.Context, dir string, stdin io.Reader, args ...string) (string, error) {
	full := append(isolatedConfig(), "-c", "core.fileMode=true", "-c", "core.symlinks=true")
	return r.run(ctx, call{isolated: true, dir: dir, stdin: stdin}, append(full, args...)...)
}

// AddCheckout adds a linked worktree of the repository at gitDir at path,
// detached at commit and locked with reason, so that git's own pruning of
// worktrees never takes it, whatever becomes of its directory. Registrations
// git lists as prunable are pruned first, as AddForkWorktree prunes them.
func (r *Runner) AddCheckout(ctx context.Context, gitDir, path, commit, reason string) error {
	list, err := r.Worktrees(ctx, gitDir)
	if err != nil {
		return err
	}
	for _, w := range list {
		if w.Prunable {
			if err := r.PruneWorktrees(ctx, gitDir); err != nil {
				return err
			}
			break
		}
	}
	_, err = r.Isolated(ctx, gitDir, "worktree", "add", "--detach", "--lock", "--reason", reason, path, commit)
	return err
}

// RemoveCheckout removes the linked worktree at path, its directory and its
// registration, locked or not and whether its directory is still there or
// not: the second -f is what removes a locked one. A path git knows no
// worktree at has nothing to remove. It never prunes, which would take
// other worktrees too.
func (r *Runner) RemoveCheckout(ctx context.Context, gitDir, path string) error {
	_, err := r.Isolated(ctx, gitDir, "worktree", "remove", "-f", "-f", path)
	if err != nil && strings.Contains(err.Error(), "is not a working tree") {
		return nil
	}
	return err
}

// Workers is how many git processes agentx runs at once. A read is mostly
// the cost of starting git and reading its answer, so a few in flight hide
// each other's latency, while the bound keeps a command from spawning a
// process per thing it reads. It is the count the fetches of a source and
// the handshakes of a scan use, for the same reason.
const Workers = 4

// IsolatedAll runs calls, which must be independent read-only isolated
// calls against gitDir, at most Workers at a time, and returns their
// outputs in the order the calls were given: the work is parallel, what a
// caller reads from it is not. The first failing call by that order is the
// error, and every call still runs, so one failure leaves no goroutine
// behind. Runner keeps no state per call, so the processes share nothing
// but the repository, which they only read.
func (r *Runner) IsolatedAll(ctx context.Context, gitDir string, calls [][]string) ([]string, error) {
	out := make([]string, len(calls))
	errs := make([]error, len(calls))
	slots := make(chan struct{}, Workers)
	var wg sync.WaitGroup
	for i, args := range calls {
		wg.Add(1)
		go func() {
			defer wg.Done()
			slots <- struct{}{}
			defer func() { <-slots }()
			out[i], errs[i] = r.Isolated(ctx, gitDir, args...)
		}()
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			return out, err
		}
	}
	return out, nil
}

func isolatedArgs(gitDir string, args []string) []string {
	return append(append(isolatedConfig(), "--git-dir="+gitDir), args...)
}

// isolatedConfig is the configuration every isolated call sets on its
// command line. Attributes come from nowhere but the files git reads them
// from in a work tree: the user's own attributes file is never read.
func isolatedConfig() []string {
	return []string{
		"-c", "core.autocrlf=false",
		"-c", "commit.gpgsign=false",
		"-c", "core.hooksPath=" + os.DevNull,
		"-c", "core.attributesFile=" + os.DevNull,
	}
}

// User runs git against gitDir in the user's own environment, in which
// credential helpers, SSH configuration and URL rewrites apply. Network
// commands, and the read of the user's core.excludesFile, use it. It
// returns stdout without its trailing newline.
func (r *Runner) User(ctx context.Context, gitDir string, args ...string) (string, error) {
	out, err := r.run(ctx, call{}, append([]string{"--git-dir=" + gitDir}, args...)...)
	return strings.TrimRight(out, "\n"), err
}

// UserInput is User with stdin fed to git.
func (r *Runner) UserInput(ctx context.Context, gitDir string, stdin io.Reader, args ...string) (string, error) {
	return r.run(ctx, call{stdin: stdin}, append([]string{"--git-dir=" + gitDir}, args...)...)
}

// call is what one git process needs besides its arguments: the
// environment to build, the dates to fix in it, what to feed its stdin,
// variables of its own and the directory it runs in.
type call struct {
	isolated bool
	dates    string // GIT_AUTHOR_DATE and GIT_COMMITTER_DATE, isolated only; the clock's time when empty
	stdin    io.Reader
	env      map[string]string // set on top of the environment built, such as GIT_INDEX_FILE
	dir      string            // git's working directory; "" keeps the process's
	// terminate stops git with SIGTERM rather than SIGKILL when the
	// context is cancelled, so that git removes the lock files it holds
	// on its way out; waitDelay later, a git still running is killed.
	terminate bool
	// unattended runs git where nothing can ask the user anything: in a
	// new session, so that neither git nor the ssh it starts has a
	// controlling terminal to open, and with every prompt git, ssh and a
	// credential manager know of turned off, see unattendedEnv. A
	// credential helper that answers without asking, and a running SSH
	// agent, still answer; the user's own SSH command is left as it is.
	// The serve child runs every git this way, and a command runs a check
	// the user did not ask for, such as the access check of a source, this
	// way too.
	unattended bool
	// stderr, when it is not nil, receives what git wrote on stderr, for a
	// caller that reads git's answer out of it rather than an error.
	stderr *string
}

// unattendedEnv is what an unattended git has on top of its environment:
// git's terminal prompt and askpass off, ssh's askpass never used, and a
// credential manager told not to open a window, so that a prompt becomes a
// failure rather than a hang. ssh before OpenSSH 8.4 knows no
// SSH_ASKPASS_REQUIRE and, with no terminal and a display, runs
// SSH_ASKPASS, so that is a program that answers nothing too.
var unattendedEnv = map[string]string{
	"GIT_TERMINAL_PROMPT": "0",
	"GIT_ASKPASS":         "/bin/false",
	"SSH_ASKPASS":         "/bin/false",
	"SSH_ASKPASS_REQUIRE": "never",
	"GCM_INTERACTIVE":     "never",
}

// run executes git with args; a call that is not isolated runs in the
// user's own environment, in which credential helpers, SSH configuration
// and URL rewrites apply. stdout is returned as is.
func (r *Runner) run(ctx context.Context, c call, args ...string) (string, error) {
	out, _, err := r.runStatus(ctx, c, 0, args...)
	return out, err
}

// workDir is the directory a git given none runs in: the process's own,
// "" to keep it, unless that directory is gone, as it is for a shell left
// in a merge checkout an update completed and removed. git started there
// fails before it reads any argument, so it runs at the root instead; a
// call that names no directory names its repository with --git-dir. Not
// every system fails getcwd for a removed directory, macOS may still give
// its old path, so the path must also still be the directory the process
// is in.
func workDir() string {
	wd, err := os.Getwd()
	if err != nil {
		return string(filepath.Separator)
	}
	named, errNamed := os.Stat(wd)
	here, errHere := os.Stat(".")
	if errNamed != nil || errHere != nil || !os.SameFile(named, here) {
		return string(filepath.Separator)
	}
	return ""
}

// runStatus is run that answers an exit status from 1 to upTo with stdout
// and that status rather than with an error, for a git that exits non-zero
// to say what it found. A git killed by a signal has no such status and is
// an error whatever upTo is.
func (r *Runner) runStatus(ctx context.Context, c call, upTo int, args ...string) (string, int, error) {
	git, err := r.lookPath()
	if err != nil {
		return "", 0, err
	}
	r.logf("git %s", strings.Join(args, " "))
	cmd := exec.CommandContext(ctx, git, args...)
	unattended := c.unattended || r.serve
	cmd.Env = r.childEnv(c, unattended)
	if unattended {
		// A session of its own has no controlling terminal, and ssh and a
		// pinentry ask on /dev/tty rather than on stdin, which is the null
		// device already. It also keeps a terminal's Ctrl-C from reaching
		// git: the run's cancelled context stops it instead, and on Linux
		// the death of agentx, see unattendedAttr.
		cmd.SysProcAttr = unattendedAttr()
	}
	cmd.Dir = c.dir
	if cmd.Dir == "" {
		cmd.Dir = workDir()
	}
	// git reads and writes files rather than pipes. A pipe's output is
	// whole only once every process holding its write end has closed it:
	// git's own children, the transport of a fetch or a helper left
	// running, and, for the moment between fork and exec, any other process
	// agentx starts at the same time. Waiting for that has no bound, and
	// cutting the wait short loses what git wrote. A file holds all git
	// wrote the moment git exits.
	streams, err := openStreams(c.stdin)
	if err != nil {
		return "", 0, fmt.Errorf("git %s: %w", subcommand(args), err)
	}
	defer streams.close()
	if streams.in != nil {
		cmd.Stdin = streams.in
	}
	cmd.Stdout, cmd.Stderr = streams.out, streams.err
	// The time a git stopped with SIGTERM has before it is killed.
	cmd.WaitDelay = waitDelay
	stop := syscall.SIGKILL
	if c.terminate {
		stop = syscall.SIGTERM
	}
	switch {
	case unattended:
		// git leads the session it was started in, and so the process
		// group, which is the one its transport, ssh or a remote helper,
		// runs in too. With no terminal's Ctrl-C to reach that group, the
		// whole group is what a cancelled context stops, so that no ssh
		// waiting on a host that does not answer outlives the run.
		cmd.Cancel = func() error {
			if err := syscall.Kill(-cmd.Process.Pid, stop); err != nil {
				if errors.Is(err, syscall.ESRCH) {
					return os.ErrProcessDone
				}
				return err
			}
			return nil
		}
	case c.terminate:
		cmd.Cancel = func() error { return cmd.Process.Signal(stop) }
	}
	err = cmd.Run()
	stdout, stderr, readErr := streams.read()
	if readErr != nil {
		return "", 0, fmt.Errorf("git %s: %w", subcommand(args), readErr)
	}
	if stderr != "" {
		r.logf("git stderr: %s", strings.TrimRight(stderr, "\n"))
	}
	if c.stderr != nil {
		*c.stderr = stderr
	}
	if err != nil {
		if ctx.Err() != nil {
			// The child was killed because the run is stopping, so its own
			// report, "signal: killed", says nothing true about git.
			return "", 0, fmt.Errorf("git %s: interrupted", subcommand(args))
		}
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) && exitErr.ExitCode() >= 1 && exitErr.ExitCode() <= upTo {
			return stdout, exitErr.ExitCode(), nil
		}
		if stoppedBySignal(err) {
			// Nothing here cancelled it, so the signal came from outside:
			// a terminal signalling the whole foreground process group,
			// which is about to signal this process too. Recording it lets
			// the run answer for the stop rather than for the git it killed.
			r.stopped.Store(true)
		}
		detail := strings.TrimSpace(stderr)
		if detail == "" {
			detail = err.Error()
		}
		return "", 0, fmt.Errorf("git %s: %s", subcommand(args), detail)
	}
	return stdout, 0, nil
}

// waitDelay is how long a git stopped with SIGTERM has to exit.
const waitDelay = 2 * time.Second

// StoppedChild reports whether a stop signal killed one of this runner's
// git children that agentx did not cancel. A run reads it when it is
// failing, to tell a git that died of the user's Ctrl-C from one that
// failed on its own.
func (r *Runner) StoppedChild() bool { return r.stopped.Load() }

// stoppedBySignal reports whether the child was killed by a signal that
// asks a process to stop. Any other death, a crash included, is git's own
// answer and is reported as it stands.
func stoppedBySignal(err error) bool {
	var exitErr *exec.ExitError
	if !errors.As(err, &exitErr) {
		return false
	}
	status, ok := exitErr.Sys().(syscall.WaitStatus)
	if !ok || !status.Signaled() {
		return false
	}
	switch status.Signal() {
	case syscall.SIGINT, syscall.SIGTERM, syscall.SIGHUP:
		return true
	}
	return false
}

// subcommand is the first argument that is not a global option, so an error
// names "commit" rather than a -c setting or a --git-dir.
func subcommand(args []string) string {
	for i := 0; i < len(args); i++ {
		switch {
		case args[i] == "-c":
			i++
		case strings.HasPrefix(args[i], "-"):
		default:
			return args[i]
		}
	}
	return strings.Join(args, " ")
}

// lookPath finds git in the PATH of the environment map, never the process's.
func (r *Runner) lookPath() (string, error) {
	if path := FindProgram(r.env, "git"); path != "" {
		return path, nil
	}
	return "", ErrMissing
}

// FindProgram is the path of the executable called name in the first
// directory of the PATH of env, the user's environment, that holds one, ""
// when none does. The process's own PATH is never read.
func FindProgram(env map[string]string, name string) string {
	for _, dir := range filepath.SplitList(env["PATH"]) {
		if dir == "" {
			continue
		}
		path := filepath.Join(dir, name)
		if info, err := os.Stat(path); err == nil && info.Mode().IsRegular() && info.Mode()&0o111 != 0 {
			return path
		}
	}
	return ""
}

// testConfig is configuration every git process carries in tests only; see
// SkipFlushesInTests.
var testConfig [][2]string

// SkipFlushesInTests makes every git process a runner starts, in either
// environment, flush nothing to the disk and start no automatic
// maintenance, for the rest of the process, along with the git processes
// that one starts in its own repository, such as the index-pack of a
// fetch. A test stops a process at most, never the machine, while on macOS
// each of git's flushes drains the disk's own cache (F_FULLFSYNC), and the
// CLI's tests fetch and import thousands of times. The configuration goes
// in GIT_CONFIG_COUNT, which git passes on to those processes and which
// leaves the command line as it is. Call it before any test runs.
func SkipFlushesInTests() {
	testConfig = [][2]string{
		{"core.fsync", "none"},
		{"maintenance.auto", "false"},
		{"gc.auto", "0"},
	}
}

// repoLocation is every variable with which the user's environment tells
// git which repository, working tree, index or object store to use, or
// where to look for one. No git agentx runs works on a repository of the
// user's: each names its own with --git-dir or a directory, and
// ls-remote names none, so a GIT_DIR exported by a shell or set by a git
// hook agentx runs under would make it read that repository's
// configuration, its URL rewrites and remotes among it, and reach another
// URL than the fetch that follows. Every environment drops them.
var repoLocation = []string{
	"GIT_DIR",
	"GIT_WORK_TREE",
	"GIT_INDEX_FILE",
	"GIT_OBJECT_DIRECTORY",
	"GIT_ALTERNATE_OBJECT_DIRECTORIES",
	"GIT_COMMON_DIR",
	"GIT_NAMESPACE",
	"GIT_CEILING_DIRECTORIES",
	"GIT_DISCOVERY_ACROSS_FILESYSTEM",
	"GIT_PREFIX",
}

// childEnv builds the environment of one git process, the call c, from the
// environment map. The isolated environment drops every GIT_ variable of the
// user's, fixes configuration, author and committer, reads no attributes of
// the user's or the system's, so that no merge driver, filter or marker size
// of theirs changes what git writes (isolatedConfig names no attributes file
// in place of the one git reads under XDG_CONFIG_HOME when configuration
// names none, and GIT_ATTR_NOSYSTEM drops the system's), and forbids the
// lazy fetch of a missing object (git 2.45 and newer honour the variable),
// since it never touches the network; the user environment is the map
// without the variables that locate a repository, see repoLocation, so that
// the user's configuration, credentials, SSH and proxy settings apply and
// their repository does not. An unattended process, see call.unattended,
// has every prompt off on top of either. c.dates, when it is not empty,
// sets the author and committer dates, which are otherwise the clock's, and c.env is set last, on
// top of everything else.
func (r *Runner) childEnv(c call, unattended bool) []string {
	isolated, dates := c.isolated, c.dates
	env := make(map[string]string, len(r.env)+12)
	for k, v := range r.env {
		if isolated && strings.HasPrefix(k, "GIT_") {
			continue
		}
		env[k] = v
	}
	for _, k := range repoLocation {
		delete(env, k)
	}
	if isolated {
		env["GIT_CONFIG_GLOBAL"] = os.DevNull
		env["GIT_CONFIG_NOSYSTEM"] = "1"
		env["GIT_ATTR_NOSYSTEM"] = "1"
		env["GIT_NO_LAZY_FETCH"] = "1"
		for _, who := range []string{"AUTHOR", "COMMITTER"} {
			env["GIT_"+who+"_NAME"] = IdentityName
			env["GIT_"+who+"_EMAIL"] = IdentityEmail
			if dates != "" {
				env["GIT_"+who+"_DATE"] = dates
			}
		}
	}
	if unattended {
		for k, v := range unattendedEnv {
			env[k] = v
		}
	}
	if len(testConfig) > 0 {
		n, _ := strconv.Atoi(env["GIT_CONFIG_COUNT"])
		for _, kv := range testConfig {
			env["GIT_CONFIG_KEY_"+strconv.Itoa(n)] = kv[0]
			env["GIT_CONFIG_VALUE_"+strconv.Itoa(n)] = kv[1]
			n++
		}
		env["GIT_CONFIG_COUNT"] = strconv.Itoa(n)
	}
	for k, v := range c.env {
		env[k] = v
	}
	list := make([]string, 0, len(env))
	for k, v := range env {
		list = append(list, k+"="+v)
	}
	return list
}
