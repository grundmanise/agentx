// Package cli is the agentx command line: Run is the seam every test drives.
package cli

import (
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/posthog/posthog-go/v2"
	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/crash"
	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/interrupt"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

// invocation is what every command shares for one run.
type invocation struct {
	env      map[string]string
	out      *writer
	dirs     home.Dirs
	git      *gitx.Runner
	instance string // the instance_id inventories carry, fixed once per run
	parsed   bool   // set once cobra has parsed the command line; errors after that are agentx's own
	summary  string // what the result event says about a run that succeeded
	started  time.Time
	command  string // the command's words, such as "skill add", once parsed; "" before
	// publishHintOnce says a run over many skills says once, once they are
	// done, that the skills it made hub skills are not published, see
	// noHubRemoteHint; publishHintDue says one of them needs it said.
	publishHintOnce, publishHintDue bool
	// adoptForce is agentx skill import --force: an adoption replaces an agent
	// client's folder of the skill that holds other files, see readAdoptCopies.
	adoptForce bool
	// adoptDryRun is agentx skill import --dry-run: its adoptions are
	// planned and never made, so the planning leaves an unfinished journal
	// as it is, see beginFork.
	adoptDryRun bool
	// dropEdits is the skill whose edits skill update --theirs drops: its
	// update replaces the library directory, as for a skill not edited.
	dropEdits string

	hashesOnce   sync.Once       // loads hashes; see hashCache
	hashes       *scan.HashCache // the content hashes the scans of this process keep; see hashCache
	excludes     sync.Once       // reads excludesPath, the user's core.excludesFile; see excludesFile
	excludesPath string
	verdicts     map[string]keptVerdict   // serve's verdicts on managed skills, by name; nil keeps none, see holdsBase
	forkWalks    *lineage.WalkCache       // serve's fork lineages, by branch tip, shared by its goroutines; nil keeps none, see lineageRecords
	forksWarned  bool                     // the forks to put back were warned of, or the command's own output names them; see listLineage
	hosts        func(host string) string // the host names of the user's SSH configuration, read once per host; see sshHosts
	unfetched    sync.Map                 // remote name -> URL of a hub whose remote was just written over one never fetched whole; see fetchForks
	published    sync.Map                 // skill name -> the publishedBase last read for it; see tipPublished
	forkDirs     sync.Map                 // hub skill tip -> its skill directory and that directory's tree; see forkDir
	skillCounts  sync.Map                 // source commit -> how many skills the source holds there; see skillCount
	posthogMu    sync.Mutex
	posthog      posthog.Client // made by telemetryClient, closed by closeTelemetry; nil until then
}

// refs is what the mutation journal needs to apply and recover the lineage
// ref steps of an install: the command's own git runner, bound to its
// context, with the command's warning channel attached. Every mutating
// command passes one, so that a journal left by an interrupted install is
// finished by whichever command comes next, and so that content a recovery
// kept and could not give back is named to whoever ran that command.
//
// The context is the command's with the stop signals taken off it. A ref
// step runs only once its journal is on disk, so a stop that cancelled it
// would leave a half-applied journal for the next command and save nothing;
// the mutation finishes instead and the run stops after it. Every other
// call of the command keeps the cancellation, so a stop before the journal
// exists still gives up at once and leaves nothing behind. What an
// interrupted command left of a pending merge is pruned once the journals
// are finished, see pruneMerges, and the skill folders still in worktrees
// are moved to the library, see moveWorktrees.
func (inv *invocation) refs(ctx context.Context) home.RefUpdater {
	ctx = interrupt.Uninterruptible(ctx)
	r := journalRefs{RefUpdater: inv.git.Refs(ctx), out: inv.out}
	r.prune = func() error {
		if err := inv.pruneMerges(gitx.StorePath(inv.dirs.Home)); err != nil {
			return err
		}
		return inv.moveWorktrees(r)
	}
	return r
}

// journalRefs is the ref updater plus the command's stderr, the journal
// having no streams of its own, and what prunes the pending merges an
// interrupted command left, see pruneMerges.
type journalRefs struct {
	home.RefUpdater
	out   *writer
	prune func() error
}

func (j journalRefs) Warn(message string) { j.out.warn(message) }

func (j journalRefs) Prune() error { return j.prune() }

// Main is Run for a real process: it watches the stop signals first, so
// that a Ctrl-C or a SIGTERM ends the run through its own error path
// instead of killing it where it stands. It is the one seam that reads the
// process, which is why it is not Run: a test drives Run with a context of
// its own and never touches the signals of the test binary.
func Main(args []string, env map[string]string, stdin io.Reader, stdout, stderr io.Writer) int {
	ctx, stop := interrupt.Watch(context.Background())
	defer stop()
	return Run(ctx, args, env, stdin, stdout, stderr)
}

// Run executes one agentx invocation and returns its exit code. It reads
// nothing from the process: the environment comes from env and every stream
// is a parameter.
func Run(ctx context.Context, args []string, env map[string]string, stdin io.Reader, stdout, stderr io.Writer) int {
	// --json is decided by this scan, not by flag parsing, so that cobra's own
	// text (help, usage) and every error, including a flag cobra rejects, stay
	// off JSON stdout. The flag is still declared on the root so cobra accepts it.
	// --color is scanned the same way, so that an error cobra reports before
	// it parsed the flags, such as an unknown command, is painted as asked.
	out := &writer{stdout: stdout, stderr: stderr, env: env, json: slices.Contains(args, "--json"), color: colorFromArgs(args)}
	inv := &invocation{env: env, out: out, started: time.Now()}

	root := newRoot(inv)
	if args == nil {
		args = []string{} // cobra reads the process arguments when given nil
	}
	root.SetArgs(args)
	root.SetIn(stdin)
	root.SetErr(stderr)
	if out.json {
		root.SetOut(stderr)
	} else {
		root.SetOut(stdout)
	}
	code := finish(ctx, inv, execute(ctx, root))
	inv.recordRun(ctx, code)
	inv.closeTelemetry()
	return code
}

// execute runs the command and returns a panic in it as a *crash.Panic,
// so that the run ends as an internal error does rather than with Go's
// trace. The goroutines serve starts recover their own and end serve
// with the panic the same way.
func execute(ctx context.Context, root *cobra.Command) (err error) {
	defer func() {
		if p := crash.Recovered(recover()); p != nil {
			err = p
		}
	}()
	return root.ExecuteContext(ctx)
}

// colorFromArgs returns the value of --color on the command line, as
// --color=value or --color value, or unset; cobra validates it after parsing.
func colorFromArgs(args []string) string {
	for i, arg := range args {
		if v, ok := strings.CutPrefix(arg, "--color="); ok {
			return v
		}
		if arg == "--color" && i+1 < len(args) {
			return args[i+1]
		}
	}
	return string(colorUnset)
}

// newRoot builds the whole command tree; a new command is one AddCommand line here.
func newRoot(inv *invocation) *cobra.Command {
	var colorFlag string // parsed by cobra; the pre-scanned value stands until then
	root := &cobra.Command{
		Use:         "agentx",
		Short:       "Inventory agent clients, skills, MCP servers and plugins",
		Annotations: map[string]string{annotationGroup: "true"},
		Example: examples(
			"agentx skill add anthropics/skills --name pdf", "install one skill into every client",
			"agentx skill new release-notes", "create a hub skill",
			"agentx skill check-updates", "see what changed upstream before you update",
			"agentx snapshot save --machine cloud", "seed the cloud machine with this one's skills",
		),
		SilenceUsage:  true,
		SilenceErrors: true,
		PersistentPreRunE: func(cmd *cobra.Command, args []string) error {
			switch colorMode(colorFlag) {
			case colorUnset, colorOn, colorOff:
				inv.out.color = colorFlag
			default:
				return fail(exitUsage, fmt.Sprintf("invalid value %q for --color", colorFlag), "use on or off")
			}
			inv.parsed = true
			inv.command = strings.TrimPrefix(strings.TrimPrefix(cmd.CommandPath(), cmd.Root().Name()), " ")
			dirs, err := home.Resolve(inv.env)
			if err != nil {
				return fail(exitUsage, err.Error(), "set HOME to your home directory")
			}
			inv.dirs = dirs
			inv.out.debugf("agentx home %s, library %s, config home %s", dirs.Home, dirs.Library, dirs.Config)
			inv.git = gitx.New(inv.env, cmd.Name() == "serve", inv.out.debugf) // serve must fail rather than prompt
			if needsGit(cmd.Name()) {
				if _, err := inv.gitVersion(cmd.Context()); err != nil {
					return err
				}
			}
			return nil
		},
		RunE: needSubcommand(inv, "no command given", "run 'agentx help' to list commands"),
	}
	root.CompletionOptions.DisableDefaultCmd = true
	root.PersistentFlags().Bool("json", false, "write newline-delimited JSON events to stdout")
	root.PersistentFlags().BoolVar(&inv.out.verbose, "verbose", false, "log at debug level on stderr")
	root.PersistentFlags().StringVar(&colorFlag, "color", string(colorUnset), "colour the text output: on or off; left out, a terminal gets colour and a pipe does not")
	root.SetHelpFunc(inv.help)
	root.SetUsageFunc(inv.usage)

	// The order here is the order the help lists them in, section by section.
	root.AddCommand(newSkillCommand(inv))
	root.AddCommand(newSetCommand(inv))
	root.AddCommand(newSourceCommand(inv))
	root.AddCommand(newMachineCommand(inv))
	root.AddCommand(newSnapshotCommand(inv))
	root.AddCommand(newConfigCommand(inv))
	root.AddCommand(newAgentCommand(inv))
	root.AddCommand(newScanCommand(inv))
	root.AddCommand(newServeCommand(inv))
	root.AddCommand(newDoctorCommand(inv))
	root.AddCommand(newVersionCommand(inv))
	root.AddCommand(newUpdateCommand(inv))
	return root
}

// needSubcommand is the RunE of a command that only groups subcommands: help
// for a human, a usage error for a script.
func needSubcommand(inv *invocation, message, hint string) func(*cobra.Command, []string) error {
	return func(cmd *cobra.Command, args []string) error {
		if inv.out.json {
			return fail(exitUsage, message, hint)
		}
		return cmd.Help()
	}
}

// finish reports err, emits the terminating result and maps err to an exit code.
func finish(ctx context.Context, inv *invocation, err error) int {
	out := inv.out
	if err == nil {
		// A stop that arrived after the last thing the command had to do
		// changed nothing, so the run answers for what it did: the whole of
		// it. Serve is the command this is written for: it ends on a
		// cancelled context by design and exits 0.
		out.result(true, inv.summary)
		return exitOK.exit
	}
	// A panic is agentx's own bug, whatever else happened to the run: it
	// ends the run as an internal error and, with the user's consent, is
	// reported.
	var p *crash.Panic
	if errors.As(err, &p) {
		for i := len(p.Stack.Frames) - 1; i >= 0; i-- { // innermost first, as Go prints it
			fr := p.Stack.Frames[i]
			out.debugf("  at %s (%s:%d)", fr.Function, fr.Filename, fr.LineNo)
		}
		inv.reportCrash(ctx, p)
		f := &failure{status: exitInternal, message: p.Error()}
		out.failRun(f)
		return f.status.exit
	}
	// A terminal signals the whole foreground process group, so the git the
	// run was waiting on dies of the same Ctrl-C and its error can reach
	// here before the signal does. A run that saw that happen waits a
	// moment for the signal rather than answering for the git it killed;
	// one that did not never waits at all.
	stopped := interrupt.Interrupted(ctx)
	if !stopped && inv.git != nil && inv.git.StoppedChild() {
		stopped = interrupt.Settle(ctx)
	}
	if stopped {
		// Every error of a run that was asked to stop is suspect: the git
		// child of the call in flight was killed, so what comes back says
		// how it died rather than what was wrong with it. The stop is the
		// honest answer, and the error it stands in for is a debug line.
		out.debugf("the run was interrupted while it reported: %v", err)
		err = interruptedFailure()
	}
	f, known := knownFailure(inv.dirs.Home, err)
	switch {
	case known:
	case inv.parsed:
		f = &failure{status: exitInternal, message: err.Error()}
	default:
		f = &failure{status: exitUsage, message: err.Error(), hint: "run 'agentx help' for usage"}
	}
	out.failRun(f)
	return f.status.exit
}

// knownFailure is the failure a run reports for err when err is one it
// knows: a refusal as it is, a lock another command holds, exit code 7, a
// ref that moved before a mutation applied or a journal that could not be
// finished, exit code 6, and a store git cannot use, exit code 8.
// It reports false for any other error, whose exit code depends on whether
// the command line was parsed. dir is agentx home.
func knownFailure(dir string, err error) (*failure, bool) {
	var f *failure
	switch {
	case errors.As(err, &f):
	case errors.Is(err, home.ErrLocked):
		f = &failure{status: exitLocked, message: err.Error(), hint: "wait for the command holding " + home.LockPath(dir) + " to finish, then retry"}
	case errors.Is(err, home.ErrMovedBeforeApply):
		// A command that knows what moved says so in its own words; one
		// that does not still changed nothing, and running it again is the
		// way on.
		f = &failure{status: exitRefused, message: err.Error() + ", so nothing was changed", hint: "run the command again"}
	case errors.Is(err, home.ErrRecovery):
		f = &failure{status: exitRefused, message: err.Error(), hint: "restore the file to let the change finish, or move the journal aside to keep the file as it is"}
	case errors.Is(err, gitx.ErrStore):
		// A journal's ref step reaches the store long after the
		// command that wrote the journal is gone, so any command can be the
		// one that finds it unusable, and the table calls that 8.
		f = &failure{status: exitStore, message: err.Error(), hint: "run 'agentx doctor' and check the store it names"}
	default:
		return nil, false
	}
	return f, true
}
