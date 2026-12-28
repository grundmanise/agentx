package cli

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// machineEvent is the machine as the inventory's machine field has it,
// with the store and its size, which the inventory leaves out: every git
// write changes the size, and a scan reports no change of it. The store
// and its size are absent until the repo is created. Sources is the folder
// of the repositories of the shared sources, see source.ReposDir, with
// their size, absent while the machine has no shared source.
type machineEvent struct {
	event
	scan.Machine
	Store        string `json:"store,omitempty"`
	StoreBytes   int64  `json:"store_bytes,omitempty"`
	Sources      string `json:"sources,omitempty"`
	SourcesBytes int64  `json:"sources_bytes,omitempty"`
}

func newMachineCommand(inv *invocation) *cobra.Command {
	cmd := &cobra.Command{
		Use:         "machine",
		Short:       "Print this machine's id, label and agentx's paths",
		Annotations: map[string]string{annotationSection: "machines"},
		Args:        cobra.NoArgs,
		Example: examples(
			"agentx machine", "this machine's id, label and paths",
			`agentx machine rename "work laptop"`, "change the label",
			"agentx machine reset-id", "give the machine a new id",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			m, err := inv.machine(cmd.Context())
			if err != nil {
				return err
			}
			inv.out.emit(m)
			inv.printMachine(m)
			return nil
		},
	}
	cmd.AddCommand(&cobra.Command{
		Use:     "rename <label>",
		Short:   "Change this machine's label",
		Args:    cobra.ExactArgs(1),
		Example: examples(`agentx machine rename "work laptop"`, "change the label"),
		RunE: func(cmd *cobra.Command, args []string) error {
			if err := validLabel(args[0]); err != nil {
				return err
			}
			m, err := inv.mutateMachine(cmd.Context(), func() error {
				s, err := inv.loadSettings()
				if err != nil {
					return err
				}
				s.Label = args[0]
				return home.SaveSettings(inv.dirs.Home, s)
			})
			if err != nil {
				return err
			}
			inv.out.done("machine label is now " + inv.out.paint(heading, m.Label))
			return nil
		},
	})
	cmd.AddCommand(&cobra.Command{
		Use:     "reset-id",
		Short:   "Replace this machine's id with a new random one",
		Args:    cobra.NoArgs,
		Example: examples("agentx machine reset-id", "replace the id with a new random one"),
		RunE: func(cmd *cobra.Command, args []string) error {
			inventory, err := inv.scan(cmd.Context(), "", false)
			if err != nil {
				return err
			}
			m, err := inv.mutateMachine(cmd.Context(), func() error {
				_, err := home.ResetMachineID(inv.dirs.Home, func(m *home.Mutation, id string) {
					sets, _ := home.LoadSets(inv.dirs.Home) // moveInSets warns of a file that cannot be read
					inv.moveInSets(m, movesToMachine(sets, inventory, id))
				})
				return err
			})
			if err != nil {
				return err
			}
			inv.out.done("machine id is now " + inv.out.paint(heading, m.ID))
			return nil
		},
	})
	return cmd
}

// movesToMachine are the skills of sets whose logical id names the machine
// of inventory, each under the id the machine with the id to gives it, for
// moveInSets: the machine's own skills, and those of its plugins that come
// from no marketplace. Pure.
func movesToMachine(sets []home.Set, inventory scan.Inventory, to string) []home.SetMove {
	ids := []func(machine, dir string) string{scan.MachineSkillID}
	for _, p := range inventory.Plugins {
		if p.Marketplace == "" {
			ids = append(ids, func(machine, dir string) string { return scan.LocalPluginSkillID(machine, p.LogicalID, dir) })
		}
	}
	var moves []home.SetMove
	for _, set := range sets {
		for _, sk := range set.Skills {
			for _, id := range ids {
				if sk.ID == id(inventory.Machine.ID, sk.Name) {
					moves = append(moves, home.SetMove{From: sk.ID, To: home.SetSkill{ID: id(to, sk.Name), Name: sk.Name}})
				}
			}
		}
	}
	return moves
}

// mutateMachine runs fn as a mutation and then reports the machine as it now is.
func (inv *invocation) mutateMachine(ctx context.Context, fn func() error) (machineEvent, error) {
	if err := home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), fn); err != nil {
		return machineEvent{}, err
	}
	m, err := inv.machine(ctx)
	if err != nil {
		return machineEvent{}, err
	}
	inv.out.emit(m)
	return m, nil
}

// printMachine writes the machine as a key-value table.
func (inv *invocation) printMachine(m machineEvent) {
	t := &table{}
	t.add(c("Machine id", label), c(m.ID, heading))
	t.add(c("Label", label), c(m.Label, plain))
	t.add(c("Derivation", label), c(m.Derivation, muted))
	t.add(c("Home", label), c(m.Home, plain))
	t.add(c("Settings", label), c(m.SettingsFile, plain))
	t.add(c("Library", label), c(m.Library, plain))
	t.add(c("Universal", label), c(m.Universal, plain))
	if m.Store == "" {
		t.add(c("Store", label), c("not created yet", muted))
	} else {
		t.add(c("Store", label), c(m.Store+" ("+formatBytes(m.StoreBytes)+")", plain))
	}
	if m.Sources != "" {
		t.add(c("Sources", label), c(m.Sources+" ("+formatBytes(m.SourcesBytes)+")", plain))
	}
	inv.out.render(t, "")
}

func (inv *invocation) machine(ctx context.Context) (machineEvent, error) {
	s, err := inv.loadSettings()
	if err != nil {
		return machineEvent{}, err
	}
	id, derivation, err := home.MachineID(ctx, inv.dirs.Home, inv.env, inv.refs(ctx))
	if err != nil {
		return machineEvent{}, err
	}
	m := machineEvent{event: newEvent("machine"), Machine: inv.machineOf(id, derivation, s)}
	// The store and the sources are reported from files alone, without a
	// git process: a present directory is the repo whether or not git can
	// read it, which is doctor's question, and its size is the one the user
	// asks about.
	repo := gitx.StorePath(inv.dirs.Home)
	size, err := dirSize(repo)
	switch {
	case errors.Is(err, fs.ErrNotExist):
	case err != nil:
		return machineEvent{}, err
	default:
		m.Store, m.StoreBytes = repo, size
	}
	repos := source.ReposDir(inv.dirs.Home)
	size, err = dirSize(repos)
	switch {
	case errors.Is(err, fs.ErrNotExist):
	case err != nil:
		return machineEvent{}, err
	default:
		m.Sources, m.SourcesBytes = repos, size
	}
	return m, nil
}

// machineOf is this machine, with id and derivation, as the settings s
// label it.
func (inv *invocation) machineOf(id, derivation string, s home.Settings) scan.Machine {
	return scan.Machine{ID: id, Label: inv.label(s), Derivation: derivation,
		Home: inv.dirs.Home, SettingsFile: home.SettingsPath(inv.dirs.Home), Library: inv.dirs.Library, Universal: inv.dirs.Universal}
}

// dirSize is the size on disk of the tree under root: the sizes of the
// regular files it holds, added up. A symlink counts nothing and is never
// followed, so the store's size is that of store.git alone, and
// nothing a worktree outside it holds. A missing root is fs.ErrNotExist.
func dirSize(root string) (int64, error) {
	var total int64
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.Type().IsRegular() {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		total += info.Size()
		return nil
	})
	return total, err
}

// formatBytes renders a size for a person: whole bytes below a kibibyte,
// then one decimal in the largest binary unit that keeps the number above 1.
func formatBytes(n int64) string {
	const unit = 1024
	if n < unit {
		return fmt.Sprintf("%d B", n)
	}
	value, suffix := float64(n)/unit, "KiB"
	for _, next := range []string{"MiB", "GiB", "TiB"} {
		if value < unit {
			break
		}
		value, suffix = value/unit, next
	}
	return fmt.Sprintf("%.1f %s", value, suffix)
}
