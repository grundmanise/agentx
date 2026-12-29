package cli

import (
	"errors"
	"io"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/agentconfig"
	"github.com/grundmanise/agentx/apps/cli/internal/agenthistory"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

// agentEvent is one agent with its configuration file and its global
// instruction files, as they are now.
type agentEvent struct {
	event
	ID           string                        `json:"id"`
	Name         string                        `json:"name"`
	Path         string                        `json:"path"`                           // the configuration directory
	Known        bool                          `json:"known"`                          // whether agentx knows the agent's own files; without it the fields below are empty
	Config       *agentconfig.Config           `json:"config"`                         // null for an agent without a configuration file agentx knows
	OptionsInApp bool                          `json:"options_in_app,omitempty"`       // whether the agent keeps its other options in its app, where agentx cannot read them
	Instructions []agentconfig.InstructionFile `json:"instructions"`                   // the file agentx would write first, there or not
	Universal    *agentconfig.Universal        `json:"universal"`                      // null for universal itself, and for an agent agentx cannot make read it
	Account      string                        `json:"account_instructions,omitempty"` // what the agent calls the instructions it keeps in the user's account, where agentx cannot read them
	Readers      []universalReader             `json:"readers"`                        // of universal: the other detected agents agentx can tell it for
	History      agentHistory                  `json:"history"`
}

// agentHistory is what changed in the files of an agent since agentx first
// read them.
type agentHistory struct {
	Changes []agenthistory.Change `json:"changes"` // newest first
	Texts   map[string]string     `json:"texts"`   // the texts of the instructions files the changes name, by hash
}

// universalReader is an agent and whether it reads the universal file.
type universalReader struct {
	ID        string                `json:"id"`
	Name      string                `json:"name"`
	Universal agentconfig.Universal `json:"universal"`
}

func newAgentCommand(inv *invocation) *cobra.Command {
	cmd := &cobra.Command{
		Use:         "agent",
		Short:       "Read and change an agent's own options and instructions",
		Annotations: map[string]string{annotationGroup: "true", annotationSection: "settings"},
		Args:        cobra.NoArgs,
		Example: examples(
			"agentx agent show codex", "the options and instructions of one agent",
			"agentx agent set claude-code model opus", "set one option in the agent's own file",
			"agentx agent unset claude-code model", "go back to the agent's default",
			"agentx agent universal codex on", "make an agent read ~/.agents/AGENTS.md",
		),
		RunE: needSubcommand(inv, "no agent command given", "run 'agentx agent --help' to list commands"),
	}
	cmd.AddCommand(newAgentShowCommand(inv))
	cmd.AddCommand(newAgentSetCommand(inv))
	cmd.AddCommand(newAgentUnsetCommand(inv))
	cmd.AddCommand(newAgentWriteCommand(inv))
	cmd.AddCommand(newAgentUniversalCommand(inv))
	return cmd
}

func newAgentShowCommand(inv *invocation) *cobra.Command {
	var fetch bool
	cmd := &cobra.Command{
		Use:         "show <agent>",
		Short:       "Print the options and instructions of an agent",
		Annotations: map[string]string{annotationSection: "settings"},
		Long: "Print what an agent is set up with: the options its configuration file sets,\n" +
			"its global instruction files, whether it reads ~/.agents/AGENTS.md, and the\n" +
			"last 10 changes with who made them. With --json every option agentx knows is\n" +
			"listed too, the texts of the files, and every change agentx keeps, credentials\n" +
			"included.\n\n" +
			"agentx knows the options from the schema the agent's maker publishes. --fetch\n" +
			"gets the one for the version installed here.",
		Args: cobra.ExactArgs(1),
		Example: examples(
			"agentx agent show codex", "the options and instructions of one agent",
			"agentx agent show codex --fetch --json", "every option the installed Codex has",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			c, a, err := inv.agent(args[0])
			if err != nil {
				return err
			}
			if fetch {
				if err := inv.fetchSchemas(cmd.Context(), []agentconfig.Agent{a}); err != nil {
					return err
				}
			}
			if err := inv.followAgents(cmd.Context()); err != nil {
				return mutationFailure(err)
			}
			ev, err := inv.agentEvent(c, a)
			if err != nil {
				return err
			}
			inv.out.emit(ev)
			inv.printAgent(ev)
			return nil
		},
	}
	cmd.Flags().BoolVar(&fetch, "fetch", false, "get the options of the installed version first")
	return cmd
}

func newAgentSetCommand(inv *invocation) *cobra.Command {
	var groups []string
	cmd := &cobra.Command{
		Use:         "set <agent> <option> [<value>]",
		Short:       "Set one option in an agent's configuration file",
		Annotations: map[string]string{annotationSection: "settings", annotationSynopsis: "<agent> <option>"},
		Long: "Set one option in the configuration file of an agent. The name goes into the\n" +
			"file as you give it, dots included. For an option in a group, name the group\n" +
			"with --in, once for each group on the way.\n\n" +
			"A value that is JSON is set as that, and any other as a text. It is read from\n" +
			"stdin when it is left out, which keeps a credential out of the shell's\n" +
			"history. Only that option changes: comments, order and every other option\n" +
			"stay.\n\n" +
			"What goes against the schema of the agent's maker is set all the same, with a\n" +
			"warning. A file that does not parse is not written.",
		Args: cobra.RangeArgs(2, 3),
		Example: examples(
			"agentx agent set claude-code model opus", "a text",
			`agentx agent set claude-code allow '["Bash(git status)"]' --in permissions`, "a list in a group",
			"agentx agent set claude-code ANTHROPIC_API_KEY --in env < key.txt", "a value from a file",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			c, a, err := inv.knownAgent(args[0])
			if err != nil {
				return err
			}
			var text string
			if len(args) == 3 {
				text = args[2]
			} else if text, err = inv.readStdin(cmd, "the value"); err != nil {
				return err
			}
			path := append(groups, args[1])
			if err := inv.changeAgent(cmd, c, a, "set "+agentconfig.NameOf(path)+" of "+c.Name(), func() error {
				return a.Set(path, optionValue(text))
			}); err != nil {
				return err
			}
			for _, o := range a.Config().Options {
				if n := min(len(o.Path), len(path)); o.Warning != "" && slices.Equal(o.Path[:n], path[:n]) {
					inv.out.warn(agentconfig.NameOf(o.Path) + " " + o.Warning)
				}
			}
			return nil
		},
	}
	inFlag(cmd, &groups)
	return cmd
}

func inFlag(cmd *cobra.Command, groups *[]string) {
	cmd.Flags().StringArrayVar(groups, "in", nil, "a group the option is in, from the outermost")
}

// optionValue is the value a command was given: JSON, or else the text itself.
func optionValue(text string) *agentconfig.Value {
	if v, err := agentconfig.ParseValue([]byte(text)); err == nil {
		return v
	}
	return agentconfig.Text(strings.TrimRight(text, "\r\n"))
}

func newAgentUnsetCommand(inv *invocation) *cobra.Command {
	var groups []string
	cmd := &cobra.Command{
		Use:         "unset <agent> <option>",
		Short:       "Take one option out of an agent's configuration file",
		Annotations: map[string]string{annotationSection: "settings"},
		Long: "Take one option, or a whole group, out of the configuration file of an agent,\n" +
			"so that the agent goes back to its default. A comment beside it stays.",
		Args: cobra.ExactArgs(2),
		Example: examples(
			"agentx agent unset claude-code model", "go back to the agent's default",
			"agentx agent unset claude-code allow --in permissions", "an option in a group",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			c, a, err := inv.knownAgent(args[0])
			if err != nil {
				return err
			}
			path := append(groups, args[1])
			return inv.changeAgent(cmd, c, a, "unset "+agentconfig.NameOf(path)+" of "+c.Name(), func() error {
				return a.Set(path, nil)
			})
		},
	}
	inFlag(cmd, &groups)
	return cmd
}

func newAgentWriteCommand(inv *invocation) *cobra.Command {
	var base string
	cmd := &cobra.Command{
		Use:         "write <agent> [<file>] --base <hash>",
		Short:       "Write one instructions file from stdin",
		Annotations: map[string]string{annotationSection: "settings", annotationSynopsis: "<agent> [<file>]"},
		Long: "Write one global instructions file of an agent from stdin: the file named, one\n" +
			"of those 'agentx agent show --json' lists, or the agent's main one. --base is\n" +
			"the hash that lists for the text you started from, absent for a file that is\n" +
			"not there. A file that changed since is not written.",
		Args: cobra.RangeArgs(1, 2),
		Example: examples(
			"agentx agent write universal --base absent < AGENTS.md", "write the universal file",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			c, a, err := inv.knownAgent(args[0])
			if err != nil {
				return err
			}
			path := ""
			if len(args) == 2 {
				if path, err = inv.folderPath(args[1]); err != nil {
					return err
				}
			}
			text, err := inv.readStdin(cmd, "the text")
			if err != nil {
				return err
			}
			return inv.changeAgent(cmd, c, a, "wrote the instructions of "+c.Name(), func() error {
				return a.WriteInstructions(path, base, []byte(text))
			})
		},
	}
	cmd.Flags().StringVar(&base, "base", "", "the hash of the text you started from, or absent")
	_ = cmd.MarkFlagRequired("base")
	return cmd
}

func newAgentUniversalCommand(inv *invocation) *cobra.Command {
	var replace bool
	cmd := &cobra.Command{
		Use:         "universal <agent> <on|off>",
		Short:       "Choose whether an agent reads ~/.agents/AGENTS.md",
		Annotations: map[string]string{annotationSection: "settings"},
		Long: "Make an agent read ~/.agents/AGENTS.md, or stop. On adds what the agent needs\n" +
			"for it: an import line in Claude Code's CLAUDE.md, an entry of OpenCode's\n" +
			"instructions option, or, for another agent, a symlink in place of its\n" +
			"instructions file. A file that holds instructions is replaced only with\n" +
			"--replace, which overwrites them. Off takes away what on added.",
		Args:    cobra.ExactArgs(2),
		Example: examples("agentx agent universal codex on", "make Codex read it"),
		RunE: func(cmd *cobra.Command, args []string) error {
			c, a, err := inv.knownAgent(args[0])
			if err != nil {
				return err
			}
			switch args[1] {
			case "on":
				return inv.changeAgent(cmd, c, a, "made "+c.Name()+" read the universal instructions", func() error { return a.ReadUniversal(replace) })
			case "off":
				return inv.changeAgent(cmd, c, a, "stopped "+c.Name()+" from reading the universal instructions", a.LeaveUniversal)
			}
			return fail(exitUsage, "say on or off, not "+strconv.Quote(args[1]), "")
		},
	}
	cmd.Flags().BoolVar(&replace, "replace", false, "with on, overwrite the agent's instructions file")
	return cmd
}

// readStdin is the text a command takes from stdin, which a person at a
// terminal gives it by a file or a pipe.
func (inv *invocation) readStdin(cmd *cobra.Command, what string) (string, error) {
	in := cmd.InOrStdin()
	if isTerminal(in) {
		return "", fail(exitUsage, what+" is read from stdin, and stdin is a terminal", "give it with < file or a pipe")
	}
	b, err := io.ReadAll(in)
	if err != nil {
		return "", fail(exitInternal, "cannot read stdin: "+err.Error(), "")
	}
	return string(b), nil
}

// agent is the detected agent of the id and the files it is set up with.
// A client whose files agentx does not know has the zero Agent. Universal is
// there whatever is detected: an agent that does not use its skills folder
// can read its instructions.
func (inv *invocation) agent(id string) (scan.Client, agentconfig.Agent, error) {
	if id != scan.UniversalID {
		if err := inv.detectedConfiguration(id); err != nil {
			return nil, agentconfig.Agent{}, err
		}
	}
	c, _ := scan.Lookup(id)
	a, _ := agentconfig.For(id, c.ConfigDir(inv.dirs), inv.dirs)
	return c, a, nil
}

// knownAgent is agent for a command that edits the files: agentx has to know
// them.
func (inv *invocation) knownAgent(id string) (scan.Client, agentconfig.Agent, error) {
	c, a, err := inv.agent(id)
	if err == nil && a.ID == "" {
		err = fail(exitRefused, "agentx does not know the files of "+c.Name(), "")
	}
	return c, a, err
}

func (inv *invocation) agentEvent(c scan.Client, a agentconfig.Agent) (agentEvent, error) {
	ev := agentEvent{
		event: newEvent("agent"), ID: c.Slug(), Name: c.Name(), Path: c.ConfigDir(inv.dirs),
		Instructions: []agentconfig.InstructionFile{}, Readers: []universalReader{},
		History: agentHistory{Changes: []agenthistory.Change{}, Texts: map[string]string{}},
	}
	if ev.Known = a.ID != ""; !ev.Known {
		return ev, nil
	}
	h, err := agenthistory.Load(inv.dirs.Home, a.ID)
	if err != nil {
		return ev, err
	}
	ev.History.Changes, ev.History.Texts = h.List()
	ev.Config, ev.Instructions, ev.Universal, ev.Account = a.Config(), a.Instructions(), a.Universal(), a.AccountInstructions()
	ev.OptionsInApp = a.OptionsInApp()
	if ev.ID == scan.UniversalID {
		for _, other := range scan.Detect(inv.dirs) {
			b, ok := agentconfig.For(other.Slug(), other.ConfigDir(inv.dirs), inv.dirs)
			if !ok {
				continue
			}
			if u := b.Universal(); u != nil {
				ev.Readers = append(ev.Readers, universalReader{ID: other.Slug(), Name: other.Name(), Universal: *u})
			}
		}
	}
	return ev, nil
}

// changeAgent runs one edit of an agent's files under the lock and answers
// with the agent as it is after it.
func (inv *invocation) changeAgent(cmd *cobra.Command, c scan.Client, a agentconfig.Agent, done string, edit func() error) error {
	ctx := cmd.Context()
	agents := inv.knownAgents()
	err := home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		// What others changed before is theirs.
		if err := inv.recordChanges(agents, agenthistory.Outside); err != nil {
			return err
		}
		if err := edit(); err != nil {
			return err
		}
		return inv.recordChanges(agents, agenthistory.You)
	})
	var refused *agentconfig.Refused
	var invalid *agentconfig.Invalid
	switch {
	case errors.As(err, &refused):
		return fail(exitRefused, refused.Reason, "")
	case errors.As(err, &invalid):
		return fail(exitUsage, invalid.Reason, "")
	case err != nil:
		return mutationFailure(err)
	}
	ev, err := inv.agentEvent(c, a)
	if err != nil {
		return err
	}
	inv.out.emit(ev)
	inv.out.done(done)
	inv.summary = done
	return nil
}

// printAgent writes what the files of an agent say: the options that are
// set and the instruction files.
func (inv *invocation) printAgent(ev agentEvent) {
	if inv.out.json {
		return
	}
	if !ev.Known {
		inv.out.print("agentx does not know the files of " + ev.Name)
		return
	}
	t := &table{}
	if ev.Config != nil {
		inv.out.print(inv.out.paint(heading, "Options"), "  ", inv.out.paint(muted, quotedPath(ev.Config.Path)))
		if ev.Config.Error != "" {
			inv.out.print("  " + ev.Config.Error)
		}
		for _, o := range ev.Config.Options {
			if o.Set && (!o.Group || o.Warning != "") {
				t.add(c(sanitised(agentconfig.NameOf(o.Path)), label), c(sanitised(string(o.Value)), plain), c(o.Warning, muted))
			}
		}
		if len(t.rows) == 0 && ev.Config.Error == "" {
			inv.out.print("  none set")
		}
		inv.out.render(t, "  ")
		if ev.OptionsInApp {
			inv.out.print("  other options are set and kept in the " + ev.Name + " app")
		}
	}
	inv.out.print(inv.out.paint(heading, "Instructions"))
	files := &table{}
	for _, f := range ev.Instructions {
		note := f.Error
		switch {
		case !f.Exists:
			note = "not there"
		case f.Unused:
			note = "not read"
		case f.LinkTo != "":
			note = "leads to " + quotedPath(f.LinkTo)
		}
		files.add(c(quotedPath(filepath.Clean(f.Path)), plain), c(note, muted))
	}
	inv.out.render(files, "  ")
	if ev.Account != "" {
		inv.out.print("  keeps your " + ev.Account + " in your " + ev.Name + " account")
	}
	if ev.Universal != nil {
		note := "does not read "
		if ev.Universal.Reads {
			note = "reads "
		}
		inv.out.print("  " + note + quotedPath(ev.Universal.Path))
	}
	for _, r := range ev.Readers {
		if r.Universal.Reads {
			inv.out.print("  read by " + r.Name)
		}
	}
	if len(ev.History.Changes) == 0 {
		return
	}
	inv.out.print(inv.out.paint(heading, "History"))
	changes := &table{}
	for _, change := range ev.History.Changes[:min(len(ev.History.Changes), shownChanges)] {
		what, to := filepath.Base(change.File), ""
		if change.Option != nil {
			if what, to = agentconfig.NameOf(change.Option), string(change.New); to == "" {
				to = "unset"
			}
		}
		at, _ := time.Parse(time.RFC3339, change.At)
		changes.add(c(at.Local().Format("2006-01-02 15:04"), muted), c(authorName(change.By), plain), c(sanitised(what), label), c(sanitised(to), plain))
	}
	inv.out.render(changes, "  ")
}

// shownChanges is how many of the newest changes agent show prints.
const shownChanges = 10

// authorName is who made a change, for a person to read; "" for a change of
// an instructions file, which names nobody.
func authorName(by string) string {
	switch by {
	case agenthistory.You:
		return "You"
	case agenthistory.Outside:
		return "Outside agentx"
	}
	return ""
}
