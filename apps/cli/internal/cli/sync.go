package cli

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/serve"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// setupFileName is the file of a machine's branch of the synced repository
// that holds its setup.
const setupFileName = "setup.json"

// syncLimit is the largest setup that is read.
const syncLimit = 64 << 20

// syncEvent is the repository this machine saves its setup to.
type syncEvent struct {
	event
	URL      string         `json:"url"` // "" when this machine is connected to none
	Machines []savedMachine `json:"machines"`
	CanUndo  bool           `json:"can_undo"` // a setup was applied here, and the one before it is kept
}

// savedMachine is one machine that saved its setup.
type savedMachine struct {
	ID      string   `json:"id"`
	Label   string   `json:"label"`
	Here    bool     `json:"here"`
	SavedAt string   `json:"saved_at"` // when its setup last changed, RFC 3339
	Skills  int      `json:"skills"`
	Sets    int      `json:"sets"`
	Agents  []string `json:"agents"`          // the ids of the agents it has files of
	Error   string   `json:"error,omitempty"` // why its setup cannot be read
}

func newSyncCommand(inv *invocation) *cobra.Command {
	cmd := &cobra.Command{
		Use:         "sync",
		Short:       "Use the setup of one machine on another",
		Annotations: map[string]string{annotationGroup: "true", annotationSection: "machines"},
		Args:        cobra.NoArgs,
		Example: examples(
			"agentx sync connect git@github.com:octocat/setup.git", "save this machine's setup to a private repository",
			"agentx sync list", "the machines that saved theirs",
			`agentx sync apply "work laptop"`, "use the setup of that machine here",
			"agentx sync undo", "go back to the setup before",
		),
		RunE: needSubcommand(inv, "no sync command given", ""),
	}
	sub := func(use, short, long string, args cobra.PositionalArgs, example string, run func(ctx context.Context, cmd *cobra.Command, args []string) error) *cobra.Command {
		c := &cobra.Command{
			Use: use, Short: short, Long: long, Args: args, Example: example,
			Annotations: map[string]string{annotationSection: "machines"},
			RunE:        func(cmd *cobra.Command, args []string) error { return run(cmd.Context(), cmd, args) },
		}
		cmd.AddCommand(c)
		return c
	}
	sub("connect <repository>", "Save this machine's setup to a private repository",
		"Connect a private Git repository of your own and save the setup of this machine to\n"+
			"it: the settings, the skills with their versions and the agents that have them, the\n"+
			"sets, and the instructions, configuration and MCP servers of every agent.\n\n"+
			"Values are saved as they are, keys and tokens included. A repository that anyone\n"+
			"can read is refused. Sign-ins are not saved.\n\n"+
			"Each machine saves to a branch of its own. agentx serve saves what changed every\n"+
			"10 minutes.",
		cobra.ExactArgs(1), examples("agentx sync connect git@github.com:octocat/setup.git", "connect it and save"),
		func(ctx context.Context, _ *cobra.Command, args []string) error { return inv.syncConnect(ctx, args[0]) })
	sub("save", "Save this machine's setup now", "", cobra.NoArgs,
		examples("agentx sync save", "save what changed"),
		func(ctx context.Context, _ *cobra.Command, _ []string) error {
			saved, err := inv.syncSave(ctx)
			if err != nil {
				return err
			}
			inv.out.done(map[bool]string{true: "saved the setup of this machine", false: "the saved setup is up to date"}[saved])
			return nil
		})
	sub("list", "List the machines that saved their setup", "", cobra.NoArgs,
		examples("agentx sync list", "the machines, and when each last saved"),
		func(ctx context.Context, _ *cobra.Command, _ []string) error { return inv.syncList(ctx) })
	var yes bool
	asks := func(c *cobra.Command) { c.Flags().BoolVar(&yes, "yes", false, "do it without asking") }
	asks(sub("apply <machine>", "Use the setup of another machine on this one",
		"Replace the setup of this machine with the one another machine saved, named by its\n"+
			"label or id. Skills only this machine has stay, and so do agents the other one\n"+
			"does not have. An agent that is not on this machine is skipped.\n\n"+
			"The setup of this machine is kept first, for 'agentx sync undo'.",
		cobra.ExactArgs(1), examples(`agentx sync apply "work laptop"`, "use its setup here, after confirming"),
		func(ctx context.Context, cmd *cobra.Command, args []string) error {
			doc, err := inv.syncedSetup(ctx, args[0])
			if err != nil {
				return err
			}
			return inv.applySetup(ctx, "the setup of "+sanitised(doc.Machine.Label), doc, false, yes, cmd.InOrStdin())
		}))
	asks(sub("undo", "Go back to the setup before the last apply",
		"Put back the setup this machine had before the last apply or import. The setup it\n"+
			"replaces is kept in turn, so a second undo brings that one back.",
		cobra.NoArgs, examples("agentx sync undo", "go back, after confirming"),
		func(ctx context.Context, cmd *cobra.Command, _ []string) error {
			if _, err := os.Stat(inv.setupBefore()); errors.Is(err, fs.ErrNotExist) {
				return fail(exitNotFound, "no setup was applied to this machine, so there is nothing to undo", "")
			}
			doc, err := readSetup(inv.setupBefore())
			if err != nil {
				return err
			}
			return inv.applySetup(ctx, "the setup it had before", doc, true, yes, cmd.InOrStdin())
		}))
	sub("export <file>", "Write this machine's setup to a file",
		"Write the setup of this machine to a file, in the form sync saves it. It holds your\n"+
			"configuration as it is, keys and tokens included.",
		cobra.ExactArgs(1), examples("agentx sync export setup.json", "write it to setup.json"),
		func(ctx context.Context, _ *cobra.Command, args []string) error { return inv.syncExport(ctx, args[0]) })
	asks(sub("import <file>", "Use the setup in a file on this machine",
		"Replace the setup of this machine with the one 'agentx sync export' wrote, as\n"+
			"'agentx sync apply' does.",
		cobra.ExactArgs(1), examples("agentx sync import setup.json", "use it here, after confirming"),
		func(ctx context.Context, cmd *cobra.Command, args []string) error {
			doc, err := readSetup(args[0])
			if err != nil {
				return err
			}
			return inv.applySetup(ctx, "the setup of "+sanitised(doc.Machine.Label), doc, false, yes, cmd.InOrStdin())
		}))
	sub("disconnect", "Stop saving this machine's setup", "Stop saving the setup of this machine. What it saved stays in the repository.",
		cobra.NoArgs, examples("agentx sync disconnect", "forget the repository"),
		func(ctx context.Context, _ *cobra.Command, _ []string) error {
			if err := inv.needSync(); err != nil {
				return err
			}
			if err := os.RemoveAll(inv.syncRepo()); err != nil {
				return fail(exitInternal, err.Error(), "")
			}
			inv.out.done("this machine no longer saves its setup")
			return nil
		})
	return cmd
}

// syncRepo is the repository that holds what the machines saved. Its remote
// is where they save to, and a machine without it is not connected.
func (inv *invocation) syncRepo() string { return filepath.Join(inv.dirs.Home, "sync.git") }

func (inv *invocation) needSync() error {
	if _, err := os.Stat(inv.syncRepo()); err != nil {
		return fail(exitRefused, "no repository is connected", "")
	}
	return nil
}

func (inv *invocation) syncConnect(ctx context.Context, arg string) error {
	src, err := inv.parseSource(arg)
	if err != nil {
		return err
	}
	if _, err := os.Stat(inv.syncRepo()); err == nil {
		return fail(exitRefused, "this machine already saves its setup to a repository", "")
	}
	s, err := inv.loadSettings()
	if err != nil {
		return err
	}
	if s.FindSource(src.URL) >= 0 {
		return fail(exitRefused, shownURL(src.URL)+" is a source of skills, so whoever reads the skills would read this setup too", "")
	}
	if strings.HasPrefix(src.URL, "http") && inv.git.ReadableByAnyone(ctx, src.URL) {
		return fail(exitRefused, shownURL(src.URL)+" can be read by anyone, and the setup holds keys and tokens", "")
	}
	if err := inv.git.CreateSync(ctx, inv.syncRepo(), src.GitURL()); err != nil {
		return storeFailure(err)
	}
	err = inv.git.FetchSync(ctx, inv.syncRepo())
	if err != nil {
		err = sourceFailure(err, src)
	} else {
		_, err = inv.syncSave(ctx)
	}
	if err != nil {
		os.RemoveAll(inv.syncRepo())
		return err
	}
	inv.out.done("connected " + inv.out.paint(heading, shownURL(src.URL)) + " and saved the setup of this machine")
	return inv.syncReport(ctx)
}

// syncSave saves the setup of this machine when it changed since the last
// save.
func (inv *invocation) syncSave(ctx context.Context) (saved bool, err error) {
	if err := inv.needSync(); err != nil {
		return false, err
	}
	doc, err := inv.setup(ctx)
	if err != nil {
		return false, err
	}
	b, err := marshalSetup(doc)
	if err != nil {
		return false, err
	}
	repo, ref := inv.syncRepo(), gitx.SyncRefs+doc.Machine.ID
	tree, err := inv.git.EditTree(ctx, repo, "", []gitx.TreeEdit{{Path: setupFileName, Mode: treeid.FileMode, Content: b}})
	if err != nil {
		return false, storeFailure(err)
	}
	at, err := inv.git.Isolated(ctx, repo, "for-each-ref", "--format=%(objectname) %(tree)", ref)
	if err != nil {
		return false, storeFailure(err)
	}
	parent, was, _ := strings.Cut(strings.TrimSpace(at), " ")
	if was == tree {
		return false, nil
	}
	args := []string{"commit-tree", tree, "-m", "Save setup"}
	if parent != "" {
		args = append(args, "-p", parent)
	}
	commit, err := inv.git.Isolated(ctx, repo, args...)
	if err != nil {
		return false, storeFailure(err)
	}
	if err := inv.git.PushSync(ctx, repo, commit, doc.Machine.ID); err != nil {
		return false, inv.syncFailure(ctx, err)
	}
	if _, err := inv.git.Isolated(ctx, repo, "update-ref", ref, commit); err != nil {
		return false, storeFailure(err)
	}
	return true, nil
}

// syncFailure is what a repository that could not be reached is refused
// with.
func (inv *invocation) syncFailure(ctx context.Context, err error) error {
	src, parseErr := source.Parse(inv.syncURL(ctx))
	if parseErr != nil {
		return storeFailure(err)
	}
	return sourceFailure(err, src)
}

func (inv *invocation) syncURL(ctx context.Context) string {
	url, err := inv.git.Isolated(ctx, inv.syncRepo(), "config", "--get", "remote.origin.url")
	if err != nil {
		return ""
	}
	return url
}

func (inv *invocation) syncList(ctx context.Context) error {
	if _, err := os.Stat(inv.syncRepo()); err == nil {
		if err := inv.git.FetchSync(ctx, inv.syncRepo()); err != nil {
			return inv.syncFailure(ctx, err)
		}
	}
	return inv.syncReport(ctx)
}

// syncReport reports the machines this machine knows of, its own first.
func (inv *invocation) syncReport(ctx context.Context) error {
	ev := syncEvent{event: newEvent("sync"), Machines: []savedMachine{}}
	_, err := os.Stat(inv.setupBefore())
	ev.CanUndo = err == nil
	if _, err := os.Stat(inv.syncRepo()); err != nil {
		inv.out.emit(ev)
		inv.out.print("no repository is connected")
		return nil
	}
	src, _ := source.Parse(inv.syncURL(ctx))
	ev.URL = shownURL(src.URL)
	here, _, err := home.MachineID(ctx, inv.dirs.Home, inv.env, inv.refs(ctx))
	if err != nil {
		return err
	}
	list, err := inv.git.Isolated(ctx, inv.syncRepo(), "for-each-ref", "--format=%(refname) %(committerdate:iso-strict)", gitx.SyncRefs)
	if err != nil {
		return storeFailure(err)
	}
	for _, line := range strings.Split(list, "\n") {
		ref, at, ok := strings.Cut(line, " ")
		if !ok {
			continue
		}
		m := savedMachine{ID: strings.TrimPrefix(ref, gitx.SyncRefs), SavedAt: at, Agents: []string{}}
		m.Here = m.ID == here
		doc, err := inv.savedSetup(ctx, m.ID)
		if err != nil {
			m.Error = failureOf(err).message
		}
		m.Label, m.Skills, m.Sets = doc.Machine.Label, len(doc.Skills), len(doc.Sets)
		for _, a := range doc.Agents {
			if len(a.Files) > 0 {
				m.Agents = append(m.Agents, a.ID)
			}
		}
		ev.Machines = append(ev.Machines, m)
	}
	slices.SortStableFunc(ev.Machines, func(a, b savedMachine) int {
		if a.Here != b.Here {
			return map[bool]int{true: -1, false: 1}[a.Here]
		}
		return strings.Compare(strings.ToLower(a.Label), strings.ToLower(b.Label))
	})
	inv.out.emit(ev)
	t := &table{}
	for _, m := range ev.Machines {
		name, note := sanitised(m.Label), plural(m.Skills, "skill")+", "+plural(len(m.Agents), "agent")
		if m.Here {
			name += " (this machine)"
		}
		if m.Error != "" {
			name, note = m.ID, sanitised(m.Error)
		}
		t.add(c(name, label), c(note, plain), c("saved "+m.SavedAt, muted))
	}
	inv.out.render(t, "")
	return nil
}

// savedSetup is the setup the machine with the id saved, as this machine
// last fetched it.
func (inv *invocation) savedSetup(ctx context.Context, id string) (setup, error) {
	b, err := inv.git.Isolated(ctx, inv.syncRepo(), "cat-file", "blob", gitx.SyncRefs+id+":"+setupFileName)
	if err != nil {
		return setup{}, storeFailure(err)
	}
	return decodeSetup("what "+id+" saved", []byte(b))
}

// syncedSetup is the setup the machine called name, its label or its id, saved
// last.
func (inv *invocation) syncedSetup(ctx context.Context, name string) (setup, error) {
	if err := inv.needSync(); err != nil {
		return setup{}, err
	}
	if err := inv.git.FetchSync(ctx, inv.syncRepo()); err != nil {
		return setup{}, inv.syncFailure(ctx, err)
	}
	refs, err := inv.git.Isolated(ctx, inv.syncRepo(), "for-each-ref", "--format=%(refname)", gitx.SyncRefs)
	if err != nil {
		return setup{}, storeFailure(err)
	}
	var found []setup
	for _, ref := range strings.Fields(refs) {
		id := strings.TrimPrefix(ref, gitx.SyncRefs)
		doc, err := inv.savedSetup(ctx, id)
		if id == name {
			return doc, err
		}
		if err == nil && strings.EqualFold(doc.Machine.Label, name) {
			found = append(found, doc)
		}
	}
	switch len(found) {
	case 0:
		return setup{}, fail(exitNotFound, "no machine called "+sanitised(name)+" saved its setup", "")
	case 1:
		return found[0], nil
	}
	return setup{}, fail(exitRefused, plural(len(found), "machine")+" called "+sanitised(name)+" saved a setup, so name it by its id", "")
}

func (inv *invocation) syncExport(ctx context.Context, path string) error {
	doc, err := inv.setup(ctx)
	if err != nil {
		return err
	}
	b, err := marshalSetup(doc)
	if err != nil {
		return err
	}
	if err := writeExport(path, b, false); err != nil {
		return err
	}
	inv.out.emit(exportEvent{event: newEvent("export"), Path: path, Skills: len(doc.Skills)})
	inv.out.done("wrote the setup of this machine to " + inv.out.paint(heading, path))
	return nil
}

// readSetup reads the setup in the file at path.
func readSetup(path string) (setup, error) {
	info, err := os.Stat(path)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return setup{}, fail(exitNotFound, quotedPath(path)+" does not exist", "")
	case err == nil && info.Size() > syncLimit:
		return setup{}, fail(exitRefused, quotedPath(path)+" is too large to be a setup", "")
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return setup{}, fail(exitRefused, err.Error(), "")
	}
	return decodeSetup(quotedPath(path), b)
}

// saveSetup is the save agentx serve makes beside its checks: of a machine
// that is connected, what changed since the last one.
func (inv *invocation) saveSetup(ctx context.Context) func() {
	if inv.needSync() != nil {
		return nil
	}
	saved, err := inv.syncSave(ctx)
	return func() {
		switch {
		case err != nil && ctx.Err() == nil:
			inv.out.warn("the setup of this machine was not saved: " + failureOf(err).message)
		case saved:
			inv.out.print(inv.out.paint(heading, "sync"), ": ", "saved the setup")
		}
	}
}

// thenSave is a check of serve with a save of the setup after it.
func (inv *invocation) thenSave(check serve.Job) serve.Job {
	return func(ctx context.Context) func() {
		checked, saved := check(ctx), inv.saveSetup(ctx)
		if checked == nil && saved == nil {
			return nil
		}
		return func() {
			for _, report := range []func(){checked, saved} {
				if report != nil {
					report()
				}
			}
		}
	}
}
