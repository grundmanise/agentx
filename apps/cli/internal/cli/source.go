package cli

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/interrupt"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// sourceEvent is one source: its settings entry plus what the store
// holds of it.
type sourceEvent struct {
	event
	scan.Source
	AccessReason string `json:"access_reason,omitempty"`   // why access is not writable, in the run that checked it only
	Subpath      string `json:"subpath,omitempty"`         // the scope of this listing, not stored
	Previous     string `json:"previous_commit,omitempty"` // what the ref held before this fetch, when the fetch moved it
}

// sourceSkillEvent is one installable skill of a source.
type sourceSkillEvent struct {
	event
	Source      string `json:"source"` // the source id
	Subpath     string `json:"subpath"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Tree        string `json:"tree"`
}

func newSourceCommand(inv *invocation) *cobra.Command {
	cmd := &cobra.Command{
		Use:         "source",
		Short:       "Add, fetch, list and remove the sources skills come from",
		Annotations: map[string]string{annotationGroup: "true", annotationSection: "sources"},
		Args:        cobra.NoArgs,
		Example: examples(
			"agentx source add anthropics/skills", "add a GitHub repository",
			"agentx source add owner/repo#v2", "add it pinned to a tag or branch",
			"agentx source add git@github.com:you/agentx-hub.git --hub", "set your hub",
			"agentx source skills anthropics/skills", "see what a source offers",
			"agentx source fetch --all", "refresh every source",
		),
		RunE: needSubcommand(inv, "no source command given", "run 'agentx source --help' to list commands"),
	}
	cmd.AddCommand(newSourceAddCommand(inv))
	cmd.AddCommand(&cobra.Command{
		Use:         "list",
		Short:       "List the sources of this machine",
		Annotations: map[string]string{annotationSection: "sources"},
		Args:        cobra.NoArgs,
		Example:     examples("agentx source list", "every source with its URL and id"),
		RunE:        func(cmd *cobra.Command, args []string) error { return inv.sourceList(cmd.Context()) },
	})
	cmd.AddCommand(&cobra.Command{
		Use:         "skills <url|id>",
		Short:       "List the installable skills of a source",
		Annotations: map[string]string{annotationSection: "sources"},
		Args:        cobra.ExactArgs(1),
		Example: examples(
			"agentx source skills anthropics/skills", "the skills a source holds, as last fetched",
			"agentx source skills https://github.com/owner/repo/tree/main/skills", "the skills under a link, added or not",
		),
		Long: "List the installable skills of a source, under the subpath of the URL when it\n" +
			"has one. An added source is listed as it was last fetched, without the network.\n" +
			"A URL that is not added is listed from its repository, at the ref of the URL\n" +
			"or the remote's default branch, and nothing is added: install one of its\n" +
			"skills with 'agentx skill add <url> --name <name>'. An id names an added\n" +
			"source only.",
		RunE: func(cmd *cobra.Command, args []string) error { return inv.sourceSkills(cmd.Context(), args[0]) },
	})
	cmd.AddCommand(&cobra.Command{
		Use:   "read <url|id> <subpath>",
		Short: "Read the SKILL.md of a skill in a source",
		Long: "Read the SKILL.md of the skill at <subpath> in a fetched source, before it is\n" +
			"installed: its size, whether it is binary, how many lines it has and, for a\n" +
			"text file within " + skillFileLimitText + ", its content. <subpath> is the skill directory\n" +
			"from the repository root, as 'agentx source skills' prints it, '.' for a skill\n" +
			"at the root. The command reads what the last add or fetch stored and makes no\n" +
			"network calls.",
		Annotations: map[string]string{annotationSection: "sources"},
		Args:        cobra.ExactArgs(2),
		Example:     examples("agentx source read anthropics/skills skills/pdf", "the SKILL.md of one skill, as last fetched"),
		RunE:        func(cmd *cobra.Command, args []string) error { return inv.sourceRead(cmd.Context(), args[0], args[1]) },
	})
	cmd.AddCommand(newSourceFetchCommand(inv))
	cmd.AddCommand(newSourceDefaultCommand(inv))
	cmd.AddCommand(&cobra.Command{
		Use:         "remove <url|id>",
		Short:       "Remove a source and what was fetched from it",
		Annotations: map[string]string{annotationSection: "sources"},
		Args:        cobra.ExactArgs(1),
		Example:     examples("agentx source remove anthropics/skills", "remove it and what was fetched from it"),
		RunE:        func(cmd *cobra.Command, args []string) error { return inv.sourceRemove(cmd.Context(), args[0]) },
	})
	return cmd
}

func newSourceAddCommand(inv *invocation) *cobra.Command {
	var hub bool
	cmd := &cobra.Command{
		Use:         "add <url>",
		Short:       "Fetch a git repository and add it as a source",
		Annotations: map[string]string{annotationSection: "sources"},
		Example: examples(
			"agentx source add anthropics/skills", "a GitHub repository, by owner/repo",
			"agentx source add anthropics/skills/document-skills", "only the skills under one folder",
			"agentx source add owner/repo#v2", "pinned to a tag or branch",
			"agentx source add git@github.com:you/agentx-hub.git --hub", "as your hub",
		),
		Long: "Fetch a git repository and add it as a source. The URL is owner/repo or\n" +
			"owner/repo/subpath for GitHub, a GitHub or GitLab URL with an optional tree\n" +
			"path or a link to a SKILL.md, an SSH URL or host:path, a file:// URL or an\n" +
			"absolute path, any of them with #ref to pin a branch or tag. The branch of a\n" +
			"tree or SKILL.md link pins it too, unless it is the source's default branch:\n" +
			"then a new source is added unpinned and an added one keeps its pin. A user or\n" +
			"token in the URL is dropped. A source is fetched from and pushed to at that\n" +
			"URL. A repository is one source over SSH and HTTPS: adding it again by the\n" +
			"other URL switches to it. A source holds skills in folders on one branch, unless --hub adds it\n" +
			"as the hub, a repository with one branch per hub skill, which they are\n" +
			"published to.",
		Args: cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			return inv.sourceAdd(cmd.Context(), args[0], hub)
		},
	}
	cmd.Flags().BoolVar(&hub, "hub", false, "add the source as the hub, which hub skills are published to")
	return cmd
}

// parseSource turns a command argument into a Source, reporting a dropped
// credential once.
func (inv *invocation) parseSource(arg string) (source.Source, error) {
	src, err := source.Parse(arg)
	if err != nil {
		return src, fail(exitUsage, err.Error(), "accepted forms: "+source.Forms)
	}
	if src.Stripped {
		inv.out.warn("the user or token in the URL was dropped: agentx never stores credentials; put them in a git credential helper (git config credential.helper) or an SSH key")
	}
	return src, nil
}

// takeBackWait bounds how long an add waits for the lock to take back the
// remote it wrote. Waiting at all is not optional: the run is undoing a
// write of its own, and giving up would leave a remote no source names.
// Waiting forever is not an option either, since the command is handed
// context.Background() and a lost lock would become a hang. Five seconds is
// generous for what it waits on: every competing holder is another agentx
// mutation, each holding the lock for one git config write or one settings
// write, so the bound covers a long queue of them and still ends the run.
const takeBackWait = 5 * time.Second

// takeBackWaitKey is the context key a test sets to bound the take-back of
// the one run it drives by another duration; nothing else sets it, so every
// real run waits takeBackWait.
type takeBackWaitKey struct{}

// takeBackBound is how long the take-back of a run under ctx waits.
func takeBackBound(ctx context.Context) time.Duration {
	if d, ok := ctx.Value(takeBackWaitKey{}).(time.Duration); ok && d > 0 {
		return d
	}
	return takeBackWait
}

// leftBehind is the refusal of a run that wrote the remote of a source,
// could not record the source and could not take the remote back either. A
// remote the settings do not name is not a source: `source fetch` and
// `source skills` both answer from the settings, so nothing would ever
// name it again. The run keeps the exit code of whatever stopped it and
// says what stayed behind and how to clear it: adding the source again
// rewrites the remote and records it, which is the state this run failed
// to reach, and removing it by id takes it away. add is the command that
// adds it again.
func leftBehind(cause error, id, add, left string) error {
	f := &failure{status: exitInternal, cause: cause}
	var already *failure
	switch {
	case errors.As(cause, &already):
		f.status = already.status
	case errors.Is(cause, home.ErrLocked):
		f.status = exitLocked
	case errors.Is(cause, home.ErrRecovery):
		f.status = exitRefused
	}
	f.message = cause.Error() + "; " + left + " was left behind and no source names it"
	f.hint = "run '" + add + "' to add the source and take it with it, or 'agentx source remove " + id + "' to clear it"
	return f
}

// sourceAdd fetches the source its argument names and records it in the
// settings, as the hub when hub is set. The hub, added with --hub or
// added again by its URL, is added by addHub; every other source is a
// shared source, and one naming the hub's repository is refused, exit code
// 6, see forkSourceRefusal.
func (inv *invocation) sourceAdd(ctx context.Context, arg string, hub bool) error {
	if hub {
		return inv.addHub(ctx, arg)
	}
	s, err := inv.loadSettings()
	if err != nil {
		return err
	}
	// The hub is added again by its own rules, which refuse a
	// credential rather than drop it, so its URL is looked up before
	// anything is said about the argument.
	if src, err := source.Parse(arg); err == nil {
		if i := s.FindSource(src.URL); i >= 0 && s.Sources[i].Hub {
			return inv.addHub(ctx, arg)
		}
	}
	src, err := inv.parseSource(arg)
	if err != nil {
		return err
	}
	// A link at the default branch keeps the pin of a source already added,
	// and adds a new one unpinned.
	var entry home.Source
	if i := s.FindSource(src.URL); i >= 0 {
		entry = s.Sources[i]
	}
	src = inv.linkPin(ctx, src, entry)
	// An add at another address changes how the source is reached and keeps
	// its pin, unless it names one.
	if src.Ref == "" && src.Address != entry.Address {
		src.Ref = entry.Pin
	}
	_, _, err = inv.addSource(ctx, src)
	return err
}

// sshHosts is the resolve function source.SameRepository takes, read from
// the user's SSH configuration and shared by every comparison of the run,
// so that each host is asked about once.
func (inv *invocation) sshHosts(ctx context.Context) func(host string) string {
	if inv.hosts == nil {
		inv.hosts = source.SSHHosts(ctx, inv.env)
	}
	return inv.hosts
}

// addSource is source add once its argument is parsed: it writes the
// source's remote, fetches it, records it in the settings as a mutation of
// its own and confirms it, then returns the listing of the fetch and the
// entry it wrote. skill add runs it too, for a source this machine does not
// have yet and for --fetch, so that the source is fetched once and the
// install reads the listing that fetch built. The hub naming the
// source's repository refuses it, exit 6, before anything is written.
func (inv *invocation) addSource(ctx context.Context, src source.Source) (listing source.Listing, entry home.Source, err error) {
	a, err := inv.beginAdd(ctx, src)
	if err != nil {
		return listing, entry, err
	}
	a.fetch(ctx)
	return a.finish(ctx)
}

// adding is one source add split where the network starts, so that the
// network of several adds can run at once: beginAdd writes the source's
// repository and remote under the lock, fetch reads the network and takes
// neither the lock nor a line of the output, and finish records the source
// under the lock and confirms it, or takes the remote back. addSource runs
// the three one after the other.
type adding struct {
	inv      *invocation
	src      source.Source
	started  string
	before   home.Settings
	existing int
	want     home.Source // the entry the remote is written for
	gitDir   string
	listing  source.Listing
	fetchErr error
	check    sourceCheck
	// dirs are the skill directories whose files fetch brings with the
	// listing, for a caller that installs them next.
	dirs []string
}

// beginAdd writes the repository and the remote of src under the lock,
// ready for the fetch.
func (inv *invocation) beginAdd(ctx context.Context, src source.Source) (*adding, error) {
	a := &adding{inv: inv, src: src, want: home.Source{URL: src.URL, Address: src.Address, Pin: src.Ref}}
	a.started = time.Now().UTC().Format(home.AddedLayout) // a source is added when its add starts, so that adds run together keep the order they were started in
	before, err := inv.loadSettings()
	if err != nil {
		return nil, err
	}
	a.before, a.existing = before, before.FindSource(src.URL)
	if f := forkSourceRefusal(before, a.want, inv.sshHosts(ctx)); f != nil {
		return nil, f
	}
	if _, _, err := gitx.OpenStore(ctx, inv.git, inv.dirs.Home); err != nil {
		return nil, storeFailure(err)
	}
	a.gitDir = source.RepoDir(inv.dirs.Home, src.ID())
	// The repository and its remote are written under the lock: git config
	// does not wait for its own lock file, it fails, so two adds at once
	// would otherwise leave a remote half written. The fetch that follows
	// runs outside the lock, so that the network never blocks a scan. This
	// hold may give up: a run that loses it has written nothing and has
	// nothing to take back.
	if err := home.MutateQuiet(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		if _, err := source.OpenRepo(ctx, inv.git, inv.dirs.Home, src.ID()); err != nil {
			return err
		}
		return source.Configure(ctx, inv.git, a.gitDir, a.want)
	}); err != nil {
		return nil, storeFailure(err)
	}
	return a, nil
}

// fetch fetches the source and asks what this machine may do there, both
// while the other's network runs. A fetch that fails drops the answer, so
// that a URL that cannot be read is refused for that alone. The answer goes
// into the one settings write of finish.
func (a *adding) fetch(ctx context.Context) {
	checking, stop := context.WithCancel(ctx)
	defer stop()
	checked := make(chan sourceCheck, 1)
	go func() { checked <- a.inv.checkSource(checking, a.want) }()
	if a.listing, a.fetchErr = source.FetchWith(ctx, a.inv.git, a.gitDir, a.src, a.dirs); a.fetchErr != nil {
		stop()
	}
	a.check = <-checked
}

// abandon takes back the remote of an add that will not be finished.
func (a *adding) abandon(ctx context.Context) {
	if a.fetchErr == nil {
		a.fetchErr = errors.New("the run stopped before the source was recorded")
	}
	_, _, _ = a.finish(ctx)
}

// finish records the fetched source in the settings and confirms it, or
// takes its remote back when the fetch or the record failed.
func (a *adding) finish(ctx context.Context) (listing source.Listing, entry home.Source, err error) {
	inv, src, want, gitDir, before, existing := a.inv, a.src, a.want, a.gitDir, a.before, a.existing
	remote := source.RemoteName(src.ID())
	listing = a.listing
	// revert takes back the remote this add wrote, for a run
	// that gets no further: a source that was not there before goes
	// altogether, repository and all, and one that was goes back to the pin the
	// settings still hold, which is what they will still say when the next
	// command reads them. An add at another pin also puts the source ref
	// back on the commit it held before this add's fetch, so that what
	// source skills lists is still what the settings' pin fetched. An add
	// at the same pin leaves the ref on what it fetched, a later commit of
	// the branch the settings follow, as source fetch would. Taking that
	// back too would have the add, run again after a lost lock, move the
	// ref again, and serve, seeing it move, would list the source again
	// under the shared lock just as that run wants the lock for its
	// settings write: on a slow machine every run again lost it the same
	// way. It writes the git config of the source's repository, so every
	// caller holds the lock while it runs.
	//
	// undo is the command's context with the stop signals taken off it. A
	// take-back is work the run has already committed to, so a Ctrl-C may
	// not be what leaves the remote behind for good: that is the very
	// thing the take-back exists to prevent, and giving up here would make
	// a stop the one way to reach the state this whole path removes.
	// Everything else the run does keeps the cancellation and stops at once.
	undo := interrupt.Uninterruptible(ctx)
	revert := func() error {
		if existing < 0 { // nothing of a source that was never added is kept
			return source.RemoveRepo(inv.dirs.Home, src.ID())
		} // else the remote goes back to the pin the settings still hold
		if err := source.Configure(undo, inv.git, gitDir, before.Sources[existing]); err != nil {
			return err
		}
		if src.Ref == before.Sources[existing].Pin {
			return nil
		}
		return source.Unpublish(undo, inv.git, gitDir, src, listing)
	}
	// left answers for a take-back: cause, the failure that stopped the
	// run, when the remote went back, and the refusal that names what stayed
	// behind when it did not.
	left := func(cause, err error) error {
		if err == nil {
			return cause
		}
		inv.out.debugf("the remote %s could not be taken back: %v", remote, err)
		return leftBehind(cause, src.ID(), "agentx source add "+src.GitURL(), "the repository of the source in agentx home")
	}
	// takeBack reverts under a lock this run is not holding, for a failure
	// that leaves the remote written and nothing naming it. It waits for
	// the lock rather than giving up on it: the run is cleaning up after
	// itself, and what it has to win is the very lock whose loss can be
	// what made it fail. The wait is bounded because nothing else would end
	// it: undo carries no cancellation, deliberately, since a stop that
	// shortened this wait would leave behind the very remote it is here to
	// take back. A run that will not stop still answers a second signal.
	takeBack := func(cause error) error {
		inv.out.debugf("taking back the remote %s of %s: %v", remote, src.URL, cause)
		waiting, cancel := context.WithTimeout(undo, takeBackBound(ctx))
		defer cancel()
		return left(cause, home.MutateQuiet(waiting, inv.dirs.Home, inv.refs(ctx), revert))
	}
	if a.fetchErr != nil {
		return listing, entry, takeBack(sourceFailure(a.fetchErr, src))
	}
	// A stop during the check stops the add, and the take-back of an add
	// at another pin puts the source ref back where this fetch found it.
	check := a.check
	if err := ctx.Err(); err != nil {
		return listing, entry, takeBack(err)
	}
	entry = home.Source{URL: src.URL, Address: src.Address, Pin: src.Ref, LastFetched: time.Now().UTC().Format(time.RFC3339), Added: a.started}
	check.apply(&entry)
	// The remote went in under an earlier hold of the lock. Left behind by
	// a run that gets no further, it is a remote for a source the machine
	// does not know about, and since `source fetch` and `source skills`
	// both answer from the settings, nothing would ever name it again or
	// clean it up. A refusal cleans up after itself, as a failed fetch
	// already does.
	//
	// settled says the body below ran, so what becomes of the remote is
	// decided already: either the entry is written and the remote belongs
	// to it, or the body took the remote back under the lock it was holding
	// anyway. Taking it back there rather than afterwards is what makes the
	// cleanup free, since the lock this run has is the lock it would
	// otherwise have to wait for.
	//
	// Only a run whose body never ran – the lock was never won, or an
	// earlier mutation's recovery refused first – has a remote left to take
	// back out here, and that one has to wait for the lock to do it.
	added, settled := true, false
	err = home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		settled = true
		s, err := inv.loadSettings()
		if err != nil {
			return left(err, revert())
		}
		if f := forkSourceRefusal(s, want, inv.sshHosts(ctx)); f != nil {
			return left(f, revert())
		}
		if i := s.FindSource(src.URL); i >= 0 {
			added = false
			entry = entry.Merge(s.Sources[i]) // what the source's entry knows and this add did not find out is kept
		}
		s.SetSource(entry)
		if err := home.SaveSettings(inv.dirs.Home, s); err != nil {
			return left(err, revert())
		}
		if !added {
			inv.recordArrivals(s, []source.Result{{Source: src, Listing: listing}})
		}
		return nil
	})
	if err != nil {
		if !settled {
			return listing, entry, takeBack(err)
		}
		return listing, entry, err
	}
	check.report(inv, src.GitURL())
	n := len(listing.Skills)
	ev := entryEvent(entry)
	ev.Subpath, ev.Commit, ev.Previous, ev.Skills, ev.AccessReason = src.Subpath, listing.Commit, movedFrom(listing), &n, check.reason()
	inv.out.emit(ev)
	inv.out.done(inv.addLine(added, src, listing) + ": " + inv.out.paint(noteStyle, plural(n, "skill")) + under(inv.out, src.Subpath))
	return listing, entry, nil
}

// movedFrom is the previous_commit an event carries: what the source ref
// held before this fetch, and nothing when the fetch left it where it was
// or when the ref held nothing before, so that a caller can tell a real
// change from a no-op by the field's presence alone.
func movedFrom(listing source.Listing) string {
	if listing.Previous == "" || listing.Previous == listing.Commit {
		return ""
	}
	return listing.Previous
}

// addLine is the confirmation of source add, and of every source of a
// source fetch, which is a repeat by definition. A first add says which
// source was added, and nothing of its commit, which the source event
// carries; a repeat says what moved, since that is the only thing the
// command can tell the reader that they did not already know.
func (inv *invocation) addLine(added bool, src source.Source, listing source.Listing) string {
	name := inv.out.paint(heading, src.GitURL()) + pinned(inv.out, src.Ref)
	if added {
		return "added source " + name
	}
	if listing.Previous == listing.Commit {
		return "re-fetched " + name + ", already at " + short(listing.Commit)
	}
	if listing.Previous == "" {
		return "re-fetched " + name + ", now at " + short(listing.Commit)
	}
	return "re-fetched " + name + ", now at " + short(listing.Commit) + ", was " + short(listing.Previous)
}

// sourceList reports every source in the settings with its fetched commit.
func (inv *invocation) sourceList(ctx context.Context) error {
	s, err := inv.loadSettings()
	if err != nil {
		return err
	}
	sources, err := inv.sourcesOf(ctx, s)
	if err != nil {
		return storeFailure(err) // a local git failure in a source command is exit code 8, hint and all
	}
	out := inv.out
	if len(sources) == 0 {
		out.print("No sources. Add one with ", out.paint(label, "agentx source add <url>"), ".")
		return nil
	}
	out.print(out.paint(heading, plural(len(sources), "source")))
	t := &table{}
	for i, src := range sources {
		name := "  " + s.Sources[i].GitURL()
		switch {
		case src.Hub:
			name += " (hub)"
		case src.Default:
			name += " (default)"
		}
		// The branch the source follows: its pin, else the branch its HEAD
		// named at the last look, dimmed since it is only what was seen. The
		// hub follows every fork branch, and what it holds is how
		// many of them its last fetch found.
		branch := c("(unpinned)", muted)
		switch {
		case src.Hub:
			branch = c("skills/*", muted)
		case src.Pin != "":
			branch = c(src.Pin, plain)
		case src.DefaultBranch != "":
			branch = c(src.DefaultBranch, muted)
		}
		commit := c("not fetched", warnStyle)
		switch {
		case src.Hub && src.Skills != nil:
			commit = forksCell(*src.Skills, true)
		case src.Commit != "":
			commit = c(short(src.Commit), muted)
		}
		out.emit(sourceEvent{event: newEvent("source"), Source: src})
		t.add(c(name, heading), accessWord(src.Access), branch, commit, c(src.LastFetched, muted), c(src.ID, label))
	}
	out.render(t, "")
	return nil
}

// sourcesOf is every source of the settings s, as the inventory and source
// list report them: what each entry records, with the commit a shared
// source's repository holds and how many skills it holds there, and, for
// the hub, the skill branches its last fetch found. It reads each shared
// source's repository in one for-each-ref, in parallel, see
// source.Commits, the store in one more for the hub, and one ls-tree per
// shared source whose commit it has not counted, and runs no git for a
// repository that is not there.
func (inv *invocation) sourcesOf(ctx context.Context, s home.Settings) ([]scan.Source, error) {
	sources := make([]scan.Source, 0, len(s.Sources))
	hub := -1
	var ids []string
	for i, entry := range s.Sources {
		sources = append(sources, entrySource(entry))
		if entry.Hub {
			hub = i
		} else {
			ids = append(ids, sources[i].ID)
		}
	}
	commits, err := source.Commits(ctx, inv.git, inv.dirs.Home, ids)
	if err != nil {
		return sources, err
	}
	forks := 0
	if hub >= 0 {
		gitDir := gitx.StorePath(inv.dirs.Home)
		if _, err := os.Stat(gitDir); err == nil {
			out, err := inv.git.Isolated(ctx, gitDir, "for-each-ref", "--format=%(refname)", lineage.RemoteForkPrefix(source.RemoteName(sources[hub].ID)))
			if err != nil {
				return sources, fmt.Errorf("store %s: %w", gitDir, err)
			}
			for _, line := range strings.Split(out, "\n") {
				if line != "" {
					forks++
				}
			}
		} else if !errors.Is(err, fs.ErrNotExist) {
			return sources, fmt.Errorf("store %s: %w", gitDir, err)
		}
	}
	for i := range sources {
		if i != hub {
			sources[i].Commit = commits[sources[i].ID]
			sources[i].Skills = inv.skillCount(ctx, inv.sourceRepo(sources[i].URL), sources[i].Commit)
		} else if forks > 0 || sources[i].LastFetched != "" {
			sources[i].Skills = &forks
		}
	}
	return sources, nil
}

// skillCount is how many skills a shared source holds at commit, read in
// its repository at gitDir, nil for a source not fetched or one that cannot
// be listed. A commit's count never changes, so serve counts each commit
// once.
func (inv *invocation) skillCount(ctx context.Context, gitDir, commit string) *int {
	if commit == "" {
		return nil
	}
	if counted, ok := inv.skillCounts.Load(commit); ok {
		n := counted.(int)
		return &n
	}
	n, err := source.Count(ctx, inv.git, gitDir, commit)
	if err != nil {
		return nil
	}
	inv.skillCounts.Store(commit, n)
	return &n
}

// sourceSkills lists the skills of a fetched source under the subpath of
// the argument, from the store alone. A URL the settings hold no
// source for is listed from its repository instead, see listUnadded.
func (inv *invocation) sourceSkills(ctx context.Context, arg string) error {
	src, entry, err := inv.findSource(ctx, arg)
	if errors.Is(err, errNotAdded) && !source.IsID(arg) {
		return inv.listUnadded(ctx, src)
	}
	if err != nil {
		return err
	}
	if entry.Hub {
		return forkSourceIs(entry.GitURL(), entry)
	}
	src = inv.linkPin(ctx, src, entry)
	if src.Ref != "" && src.Ref != entry.Pin {
		return pinMismatch(src, entry)
	}
	// Refused as not fetched, the source is named with the pin the settings
	// hold, which a bare URL argument leaves out.
	pinned := src
	pinned.Ref = entry.Pin
	listing, err := source.List(ctx, inv.git, inv.sourceRepo(src.URL), src)
	if err != nil {
		return sourceFailure(err, pinned)
	}
	inv.printSourceSkills(entryEvent(entry), src, listing)
	return nil
}

// listUnadded is source skills of a URL the settings hold no source for:
// the skills of that repository under the subpath of the link, at the ref
// it names or the remote's default branch, read from the network into a
// repository of the run's own that goes with it, see source.ListUnadded.
// Nothing is added, so the link's ref is only what to list and never a pin,
// and a link at the default branch needs no look at the remote's HEAD. A URL
// naming the hub's repository is refused, exit 6, as source add
// and skill add refuse it. The source event carries what the listing
// found, the id, the canonical URL, the subpath, the commit and the count,
// and nothing a settings entry would.
func (inv *invocation) listUnadded(ctx context.Context, src source.Source) error {
	s, err := inv.loadSettings()
	if err != nil {
		return err
	}
	if f := forkSourceRefusal(s, home.Source{URL: src.URL, Address: src.Address}, inv.sshHosts(ctx)); f != nil {
		return f
	}
	listing, err := source.ListUnadded(ctx, inv.git, src)
	switch {
	case errors.Is(err, source.ErrIncomplete):
		// A fetch again would be refused, the source not being added: the
		// listing is what is run again.
		return fail(exitNotFound, src.GitURL()+": "+err.Error(), "run 'agentx source skills "+sourceAddArg(src.GitURL(), src.Ref)+"' again")
	case errors.Is(err, source.ErrRefNotFound), errors.Is(err, source.ErrNoSubpath), errors.Is(err, source.ErrUnreachable):
		return sourceFailure(err, src)
	case err != nil:
		// A failure of the run's own repository, never of the store.
		return err
	}
	inv.printSourceSkills(sourceEvent{event: newEvent("source"), Source: scan.Source{ID: src.ID(), URL: src.URL, Address: src.Address}}, src, listing)
	return nil
}

// printSourceSkills reports the listing of source skills: ev, the source
// event, with the subpath, the commit and the count of the listing, then
// one source_skill event per skill, and the heading line and the rows.
func (inv *invocation) printSourceSkills(ev sourceEvent, src source.Source, listing source.Listing) {
	out := inv.out
	n := len(listing.Skills)
	id := src.ID()
	ev.Subpath, ev.Commit, ev.Skills = src.Subpath, listing.Commit, &n
	out.emit(ev)
	out.print(out.paint(heading, plural(n, "skill")), " in ", out.paint(heading, src.GitURL()), under(out, src.Subpath), " at ", short(listing.Commit))
	t := &table{}
	for _, sk := range listing.Skills {
		out.emit(sourceSkillEvent{event: newEvent("source_skill"), Source: id, Subpath: sk.Subpath, Name: sk.Name, Description: sk.Description, Tree: sk.Tree})
		subpath := sk.Subpath
		if subpath == "" {
			subpath = "."
		}
		// The name, the description and the directory names the subpath is
		// built from all come from the source's own repository: sanitised,
		// so that a row stays a row and no escape sequence reaches the
		// terminal. The event above carries them as the source wrote them.
		t.add(c("  "+sanitised(sk.Name), label), c(sanitised(subpath), muted), c(sanitised(sk.Description), plain))
	}
	out.render(t, "")
}

// sourceRead reads the SKILL.md of the skill at subpath, from the root of
// a fetched source, from the store alone, and reports it as skill
// files reports a file. It is refused as source skills is, and a subpath
// that holds no skill is exit code 5.
func (inv *invocation) sourceRead(ctx context.Context, arg, subpath string) error {
	src, entry, err := inv.findSource(ctx, arg)
	if err != nil {
		return err
	}
	if entry.Hub {
		return forkSourceIs(entry.GitURL(), entry)
	}
	if src.Ref != "" && src.Ref != entry.Pin {
		return pinMismatch(src, entry)
	}
	pinned := src
	pinned.Ref = entry.Pin
	dir := subpath
	if dir == "." {
		dir = ""
	}
	read, err := source.ReadSkill(ctx, inv.git, inv.sourceRepo(src.URL), src, dir)
	if errors.Is(err, source.ErrNoSkill) {
		return fail(exitNotFound, src.GitURL()+" holds no skill at "+quotedPath(subpath), "run 'agentx source skills "+src.GitURL()+"' to see its skills")
	} else if err != nil {
		return sourceFailure(err, pinned)
	}
	data := []byte(read.Content)
	f := skillFile{path: "SKILL.md", size: int64(len(data))}
	f.binary, f.truncated, f.lines = fileFacts(data, f.size)
	if !f.binary && !f.truncated {
		f.content = read.Content
	}
	out := inv.out
	out.emit(f.event(read.Name))
	// The name and the subpath come from the source's own repository, so
	// they are sanitised for the terminal, as source skills sanitises them.
	name := sanitised(read.Name)
	inv.summary = "SKILL.md of " + name
	out.print("SKILL.md of ", out.paint(heading, name), " in ", out.paint(heading, src.GitURL()), under(out, sanitised(dir)), " at ", short(read.Commit))
	t := &table{}
	f.row(t)
	out.render(t, "  ")
	return nil
}

// sourceRemove deletes the source's repository, and with it everything the
// source brought onto this machine, then the settings entry. The
// repository goes first: if it stayed after the entry was gone, nothing
// would name the source any more and it would be unreachable for good.
//
// The hub's remote goes with its remote-tracking branches and
// the tracking configuration of every fork branch that names it, see
// removeHub.
func (inv *invocation) sourceRemove(ctx context.Context, arg string) error {
	id, src, err := inv.sourceToRemove(ctx, arg)
	if err != nil {
		return err
	}
	if s, err := inv.loadSettings(); err != nil {
		return err
	} else if i := s.FindSource(src.URL); i >= 0 && s.Sources[i].Hub {
		return inv.removeHub(ctx, s.Sources[i])
	}
	err = home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		if err := source.RemoveRepo(inv.dirs.Home, id); err != nil {
			return storeFailure(err)
		}
		// A hub add of the URL cut short leaves its remote in the store.
		gitDir, exists, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
		if err != nil {
			return storeFailure(err)
		}
		if exists {
			if err := source.Remove(ctx, inv.git, gitDir, id); err != nil {
				return storeFailure(err)
			}
		}
		s, err := inv.loadSettings()
		if err != nil {
			return err
		}
		s.RemoveSource(src.URL)
		if err := home.SaveSettings(inv.dirs.Home, s); err != nil {
			return err
		}
		inv.dropArrivals(src.URL)
		return nil
	})
	if err != nil {
		return err
	}
	inv.out.emit(sourceEvent{event: newEvent("source"), Source: scan.Source{ID: id, URL: src.URL, Address: src.Address}})
	what := src.GitURL()
	if what == "" {
		what = id
	}
	inv.out.done("removed " + inv.out.paint(heading, what))
	return nil
}

// sourceToRemove resolves what remove was asked to delete: the settings
// entry when there is one, else what this machine still holds under that
// id, since an add cut short before its settings write leaves the source's
// repository, or for the hub its remote in the store, that only remove can
// clean up. src is empty for an id only the machine still holds.
func (inv *invocation) sourceToRemove(ctx context.Context, arg string) (id string, src source.Source, err error) {
	src, entry, findErr := inv.findSource(ctx, arg)
	if findErr == nil {
		return source.ID(entry.URL), src, nil
	}
	if !errors.Is(findErr, errNotAdded) {
		return "", src, findErr
	}
	if id = arg; !source.IsID(arg) {
		id = src.ID()
	}
	if source.HasRepo(inv.dirs.Home, id) {
		return id, src, nil
	}
	gitDir, exists, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return "", src, storeFailure(err)
	}
	if exists && source.Present(ctx, inv.git, gitDir, id) {
		return id, src, nil
	}
	return "", src, findErr
}

// sourceRepo is the repository of the shared source at url, see
// source.RepoDir: what it last fetched, and everything read of it.
func (inv *invocation) sourceRepo(url string) string {
	return source.RepoDir(inv.dirs.Home, source.ID(url))
}

// findSource resolves a source id or URL to its settings entry. An id must
// match an entry; a URL is parsed and may carry a subpath, and names its
// repository over whichever transport it is given. The source returned has
// the address the entry holds. Neither being known is exit 5.
func (inv *invocation) findSource(ctx context.Context, arg string) (source.Source, home.Source, error) {
	s, err := inv.loadSettings()
	if err != nil {
		return source.Source{}, home.Source{}, err
	}
	if source.IsID(arg) {
		for _, entry := range s.Sources {
			if source.ID(entry.URL) == arg {
				return source.Source{URL: entry.URL, Address: entry.Address}, entry, nil
			}
		}
		return source.Source{}, home.Source{}, inv.unknownID(ctx, arg)
	}
	src, err := inv.parseSource(arg)
	if err != nil {
		return src, home.Source{}, err
	}
	if i := s.FindSource(src.URL); i >= 0 {
		src.Address = s.Sources[i].Address
		return src, s.Sources[i], nil
	}
	return src, home.Source{}, fail(exitNotFound, "no source "+src.GitURL(), "run 'agentx source add "+src.GitURL()+"' to add it").(*failure).wrap(errNotAdded)
}

// errNotAdded marks the refusal of a source that has no settings entry, so
// that remove can still reach what the store holds under its id.
var errNotAdded = errors.New("not added")

// unknownID refuses an id no source entry of the settings has. An id is a
// hash, so it names no URL that could be fetched, and the hint is to list
// the sources, with one exception: a source this machine removed while a
// managed skill still records it. Its URL is in that skill's lineage, which
// knows the id too, so the refusal names the one command that brings the
// source back rather than a listing that no longer shows it. The lineage is
// read on this path alone, once, and a repo that cannot be read leaves the
// refusal as it would be without one: the answer is exit 5 either way, and
// the store is not what the command was asked about.
func (inv *invocation) unknownID(ctx context.Context, id string) error {
	if url := inv.removedSource(ctx, id); url != "" {
		return fail(exitNotFound, "no source with id "+id+": "+url+" was removed, and the skills installed from it still name it",
			"run 'agentx source add "+sourceAddArg(url, "")+"' to add it again").(*failure).wrap(errNotAdded)
	}
	return fail(exitNotFound, "no source with id "+id, "run 'agentx source list' to see the sources").(*failure).wrap(errNotAdded)
}

// removedSource is the canonical URL a managed skill's lineage records for
// the source id, or "" when none does. The id is the hash of the URL, so
// every skill that records it records that one URL.
func (inv *invocation) removedSource(ctx context.Context, id string) string {
	records, err := inv.lineageRecords(ctx)
	if err != nil {
		inv.out.debugf("reading the lineage for source %s: %v", id, err)
		return ""
	}
	for _, rec := range records {
		if rec.Kind == lineage.KindManaged && rec.HasImport && source.ID(rec.Import.Source) == id {
			return rec.Import.Source
		}
	}
	return ""
}

// linkPin is src with the ref in the path of its tree or SKILL.md link read
// as the link means it. A link copied from a browser names the branch the
// page showed, and when that is the source's default branch the link
// expresses no pin: src takes the pin entry holds, the stored pin of an
// added source, which the link then neither changes nor removes, and none
// for a source the settings do not hold, whose entry is the zero Source. A
// path ref that is the stored pin already, one at any other branch, and a
// ref a #ref fragment names are left as they are. skill add, source add,
// source skills and source fetch all read a link so.
func (inv *invocation) linkPin(ctx context.Context, src source.Source, entry home.Source) source.Source {
	if !src.RefFromPath || src.Ref == entry.Pin {
		return src
	}
	if inv.isDefaultBranch(ctx, src, entry.DefaultBranch) {
		src.Ref, src.RefFromPath = entry.Pin, false
	}
	return src
}

// isDefaultBranch reports whether the ref of src is the source's default
// branch. recorded is the default branch the settings entry holds, "" for
// none; git is asked, by ls-remote, when it is "" or names another branch,
// since a remote's HEAD can move, and an answer that does not come leaves
// the ref a pin.
func (inv *invocation) isDefaultBranch(ctx context.Context, src source.Source, recorded string) bool {
	if recorded != "" && src.Ref == recorded {
		return true
	}
	branch, err := inv.git.DefaultBranch(ctx, src.GitURL())
	if err != nil {
		inv.out.debugf("reading the default branch of %s: %v", src.GitURL(), err)
		return false
	}
	return branch != "" && branch == src.Ref
}

// pinMismatch refuses an argument whose #ref is not the pin the settings
// hold. Listing and fetching both answer for the stored pin, so naming
// another ref asks for something the command does not do; changing a pin
// is what source add is for.
func pinMismatch(src source.Source, entry home.Source) error {
	return fail(exitUsage, fmt.Sprintf("%s is pinned to %q, not %q", src.GitURL(), entry.Pin, src.Ref),
		"run 'agentx source add "+src.GitURL()+"#"+src.Ref+"' to change the pin")
}

// sourceFailure maps a source package error to the exit code table.
func sourceFailure(err error, src source.Source) error {
	msg := err.Error()
	switch {
	case errors.Is(err, source.ErrRefNotFound):
		what := fmt.Sprintf("%s has no ref %q", src.GitURL(), src.Ref)
		if src.Ref == "" {
			what = src.GitURL() + " has no branch to follow"
		}
		return fail(exitNotFound, what+": "+trimGit(msg), "pin a branch, tag or commit that exists in the source")
	case errors.Is(err, source.ErrIncomplete):
		// source fetch, not source add: the source is already on this
		// machine with its pin, and fetching it again is what fills in what
		// is missing. An add would also rewrite the pin to whatever this
		// argument happened to say.
		return fail(exitNotFound, fmt.Sprintf("%s: %s", src.GitURL(), msg), "run 'agentx source fetch "+src.GitURL()+"' to fetch it again")
	case errors.Is(err, source.ErrNoSubpath):
		return fail(exitNotFound, fmt.Sprintf("%s: %s", src.GitURL(), msg), "name a directory of the repository")
	case errors.Is(err, source.ErrNotFetched):
		// The source is in the settings, which an import leaves without
		// anything fetched, and src.Ref is the pin they hold. source add
		// writes the pin its argument names, so the bare URL would unpin it.
		return fail(exitNotFound, msg, "run 'agentx source add "+sourceAddArg(src.GitURL(), src.Ref)+"' to fetch it")
	case errors.Is(err, source.ErrUnreachable):
		hint := "check the URL and that you can reach it; a private repository needs a git credential helper (git config credential.helper) or an SSH key"
		if src.Stripped {
			hint = "the user or token in the URL was dropped and agentx never stores credentials: put them in a git credential helper (git config credential.helper) and add the source again"
		}
		return fail(exitSource, fmt.Sprintf("%s: %s", src.GitURL(), trimGit(msg)), hint)
	}
	// What is left is the store's own git failing on a local read.
	return storeFailure(err)
}

// trimGit keeps the first line of a git error after the source package's
// prefix, which is what names the cause.
func trimGit(msg string) string {
	if _, rest, ok := strings.Cut(msg, ": git "); ok {
		msg = "git " + rest
	}
	line, _, _ := strings.Cut(msg, "\n")
	return line
}

// storeFailure is exit 8 for a store git cannot read.
func storeFailure(err error) error {
	if errors.Is(err, home.ErrLocked) || errors.Is(err, home.ErrRecovery) {
		return err
	}
	return fail(exitStore, err.Error(), "run 'agentx doctor' and check the store it names")
}

func short(commit string) string {
	if len(commit) > 7 {
		return commit[:7]
	}
	return commit
}

func pinned(out *writer, ref string) string {
	if ref == "" {
		return ""
	}
	return " pinned to " + out.paint(label, ref)
}

func under(out *writer, subpath string) string {
	if subpath == "" {
		return ""
	}
	return " under " + out.paint(muted, subpath)
}
