package cli

import (
	"context"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

// setEvent is one set as it is once the command ran, or, for set delete, as
// it was: every skill it holds, those no longer on this machine included.
type setEvent struct {
	event
	Name   string          `json:"name"`
	Color  string          `json:"color"`
	Skills []home.SetSkill `json:"skills"`
	// Disabled is set while the set is disabled, see set disable.
	Disabled bool `json:"disabled,omitempty"`
}

func newSetEvent(s home.Set) setEvent {
	return setEvent{event: newEvent("set"), Name: s.Name, Color: s.Color, Skills: s.Skills, Disabled: s.Disabled}
}

func newSetCommand(inv *invocation) *cobra.Command {
	cmd := &cobra.Command{
		Use:         "set",
		Short:       "Group skills into sets",
		Annotations: map[string]string{annotationGroup: "true", annotationSection: "skills"},
		Args:        cobra.NoArgs,
		Example: examples(
			`agentx set create "Client work" client-brief pdf`, "make a set of two skills",
			`agentx set add "Client work" formatter:format`, "add a plugin's skill to it",
			"agentx set list", "every set and its skills",
		),
		RunE: needSubcommand(inv, "no set command given", ""),
	}
	cmd.AddCommand(&cobra.Command{
		Use:         "list",
		Short:       "List the sets and their skills",
		Annotations: map[string]string{annotationSection: "skills"},
		Long: "List the sets of this machine by name, each with its color and those of its\n" +
			"skills that are on this machine. A skill that left the machine keeps its place\n" +
			"in its sets and is listed again once it is back; --json carries it all the same.",
		Args:    cobra.NoArgs,
		Example: examples("agentx set list", "every set and its skills"),
		RunE:    func(cmd *cobra.Command, args []string) error { return inv.setList(cmd.Context()) },
	})
	cmd.AddCommand(newSetCreateCommand(inv))
	cmd.AddCommand(newSetEditCommand(inv))
	cmd.AddCommand(&cobra.Command{
		Use:         "delete <set>",
		Short:       "Delete a set and keep its skills",
		Annotations: map[string]string{annotationSection: "skills"},
		Args:        cobra.ExactArgs(1),
		Example:     examples(`agentx set delete "Client work"`, "its skills stay where they are"),
		RunE:        func(cmd *cobra.Command, args []string) error { return inv.setDelete(cmd.Context(), args[0]) },
	})
	cmd.AddCommand(&cobra.Command{
		Use:         "add <set> <skill>...",
		Short:       "Add skills to a set",
		Annotations: map[string]string{annotationSection: "skills"},
		Long: "Add skills to a set. A skill can be in several sets, and one already in this set\n" +
			"stays there. Nothing is added when one of the skills is not found.\n\n" + setSkillHelp,
		Args: cobra.MinimumNArgs(2),
		Example: examples(
			`agentx set add "Client work" pdf`, "add a skill of the library",
			`agentx set add "Client work" formatter:format pdf`, "add a plugin's skill and another one",
		),
		RunE: func(cmd *cobra.Command, args []string) error { return inv.setAdd(cmd.Context(), args[0], args[1:]) },
	})
	cmd.AddCommand(&cobra.Command{
		Use:         "remove <set> <skill>...",
		Short:       "Remove skills from a set",
		Annotations: map[string]string{annotationSection: "skills"},
		Long: "Remove skills from a set. The skills stay on this machine, and one that is not in\n" +
			"the set changes nothing. Nothing is removed when one of the skills is not found.\n\n" + setSkillHelp + "\n" +
			"A skill that left this machine is named as it was when it was added.",
		Args:    cobra.MinimumNArgs(2),
		Example: examples(`agentx set remove "Client work" pdf`, "take a skill out of the set"),
		RunE:    func(cmd *cobra.Command, args []string) error { return inv.setRemove(cmd.Context(), args[0], args[1:]) },
	})
	cmd.AddCommand(newSetDisableCommand(inv), newSetEnableCommand(inv))
	return cmd
}

// setSkillHelp says what <skill> is to the commands that take one.
const setSkillHelp = "<skill> is the name of a skill in the library, <plugin>:<skill> for a plugin's,\n" +
	"the name of its directory when no other skill has it, or its logical id."

func newSetCreateCommand(inv *invocation) *cobra.Command {
	var color string
	var disabled bool
	cmd := &cobra.Command{
		Use:         "create <name> [<skill>...]",
		Short:       "Make a set, with the skills given",
		Annotations: map[string]string{annotationSection: "skills"},
		Long: "Make a set called <name>, with the skills given. A name has 1 to 60 characters, and\n" +
			"no two sets have the same name, whatever its case.\n\n" + setSkillHelp,
		Args: cobra.MinimumNArgs(1),
		Example: examples(
			`agentx set create "Client work"`, "an empty set",
			"agentx set create writing pdf docx --color teal", "a set of two skills, in a color of your choice",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			if cmd.Flags().Changed("color") {
				if err := validSetColor(color); err != nil {
					return err
				}
			}
			return inv.setCreate(cmd.Context(), args[0], args[1:], color, disabled)
		},
	}
	cmd.Flags().StringVar(&color, "color", "", "the color: "+strings.Join(home.SetColors, ", ")+"; left out, one no other set has")
	cmd.Flags().BoolVar(&disabled, "disabled", false, "make it a disabled set; its skills stay where they are")
	return cmd
}

func newSetEditCommand(inv *invocation) *cobra.Command {
	var name, color string
	cmd := &cobra.Command{
		Use:         "edit <set>",
		Short:       "Rename a set or change its color",
		Annotations: map[string]string{annotationSection: "skills"},
		Args:        cobra.ExactArgs(1),
		Example: examples(
			`agentx set edit "Client work" --name Clients`, "rename it",
			"agentx set edit Clients --color pink", "change its color",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			var newName, newColor *string
			if cmd.Flags().Changed("name") {
				valid, err := validSetName(name)
				if err != nil {
					return err
				}
				newName = &valid
			}
			if cmd.Flags().Changed("color") {
				if err := validSetColor(color); err != nil {
					return err
				}
				newColor = &color
			}
			if newName == nil && newColor == nil {
				return fail(exitUsage, "give the set a new --name, a new --color or both", "")
			}
			return inv.setEdit(cmd.Context(), args[0], newName, newColor)
		},
	}
	cmd.Flags().StringVar(&name, "name", "", "the new name")
	cmd.Flags().StringVar(&color, "color", "", "the new color: "+strings.Join(home.SetColors, ", "))
	return cmd
}

// setNameLimit is how many characters the name of a set can have.
const setNameLimit = 60

// validSetName is name as a set takes it, trimmed, or the usage error of a
// name no set can have.
func validSetName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" || !utf8.ValidString(name) || strings.IndexFunc(name, unicode.IsControl) >= 0 {
		return "", fail(exitUsage, "the name of a set must be one non-empty line with no control character in it", "")
	}
	if n := utf8.RuneCountInString(name); n > setNameLimit {
		return "", fail(exitUsage, fmt.Sprintf("the name of a set must be at most %d characters, and this one is %d", setNameLimit, n), "")
	}
	return name, nil
}

func validSetColor(color string) error {
	if !slices.Contains(home.SetColors, color) {
		return fail(exitUsage, fmt.Sprintf("unknown color %q, use one of %s", color, strings.Join(home.SetColors, ", ")), "")
	}
	return nil
}

// nextSetColor is the color a new set takes beside sets: the first none of
// them has, or, once every color is taken, each in turn.
func nextSetColor(sets []home.Set) string {
	for _, color := range home.SetColors {
		if !slices.ContainsFunc(sets, func(s home.Set) bool { return s.Color == color }) {
			return color
		}
	}
	return home.SetColors[len(sets)%len(home.SetColors)]
}

// setCalled is the index in sets of the one called name, whatever its case,
// or -1.
func setCalled(sets []home.Set, name string) int {
	name = strings.TrimSpace(name)
	return slices.IndexFunc(sets, func(s home.Set) bool { return strings.EqualFold(s.Name, name) })
}

// loadSets reads the sets file, turning one that cannot be read into exit
// code 10.
func (inv *invocation) loadSets() ([]home.Set, error) {
	f, err := inv.loadSetsFile()
	return f.Sets, err
}

// loadSetsFile is loadSets with the disabled skills.
func (inv *invocation) loadSetsFile() (home.SetsFile, error) {
	f, err := home.LoadSetsFile(inv.dirs.Home)
	if err != nil {
		return home.SetsFile{}, fail(exitInternal, err.Error(), "")
	}
	return f, nil
}

// changeSets runs change over the sets under the lock and writes what it
// returns. A change that returns no sets changed nothing: nothing is
// written, and nothing watching agentx home rescans.
func (inv *invocation) changeSets(ctx context.Context, change func(sets []home.Set) ([]home.Set, error)) error {
	return home.MutateQuiet(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		f, err := inv.loadSetsFile()
		if err != nil {
			return err
		}
		sets, err := change(f.Sets)
		if err != nil || sets == nil {
			return err
		}
		f.Sets = sets
		if err := home.SaveSets(inv.dirs.Home, f); err != nil {
			return err
		}
		return home.BumpVersion(inv.dirs.Home)
	})
}

// changeSet is changeSets for a change of the set called name, which change
// makes in place, reporting whether it made one. It returns the set as it is
// then.
func (inv *invocation) changeSet(ctx context.Context, name string, change func(set *home.Set, sets []home.Set) (bool, error)) (home.Set, error) {
	var set home.Set
	err := inv.changeSets(ctx, func(sets []home.Set) ([]home.Set, error) {
		i := setCalled(sets, name)
		if i < 0 {
			return nil, noSet(name)
		}
		changed, err := change(&sets[i], sets)
		set = sets[i]
		if err != nil || !changed {
			return nil, err
		}
		return sets, nil
	})
	return set, err
}

func noSet(name string) error {
	return fail(exitNotFound, fmt.Sprintf("there is no set called %q", sanitised(name)), "")
}

func setTaken(set home.Set) error {
	return fail(exitRefused, fmt.Sprintf("there is a set called %q already", sanitised(set.Name)), "")
}

// reportSet emits the event of a set a command changed or found as it was
// asked to be, and confirms it with line.
func (inv *invocation) reportSet(set home.Set, line string) {
	inv.out.emit(newSetEvent(set))
	inv.summary = line
	inv.out.done(line)
}

func (inv *invocation) setList(ctx context.Context) error {
	sets, err := inv.loadSets()
	if err != nil {
		return err
	}
	out := inv.out
	for _, s := range sets {
		out.emit(newSetEvent(s))
	}
	if out.json {
		return nil
	}
	if len(sets) == 0 {
		out.print("No sets.")
		return nil
	}
	here, err := inv.skillsHere(ctx)
	if err != nil {
		return err
	}
	out.print(out.paint(heading, plural(len(sets), "set")))
	t := &table{}
	for _, s := range sets {
		var names []string
		for _, sk := range here {
			if s.Has(sk.ID) {
				names = append(names, sanitised(sk.Name))
			}
		}
		slices.Sort(names)
		count := plural(len(names), "skill")
		if s.Disabled {
			count += ", disabled"
		}
		t.add(c(sanitised(s.Name), heading), c(s.Color, muted), c(count, noteStyle), c(strings.Join(names, ", "), plain))
	}
	out.render(t, "")
	return nil
}

func (inv *invocation) setCreate(ctx context.Context, name string, args []string, color string, disabled bool) error {
	name, err := validSetName(name)
	if err != nil {
		return err
	}
	skills, err := inv.skillsNamed(ctx, args)
	if err != nil {
		return err
	}
	set := home.Set{Name: name, Color: color, Skills: skills, Disabled: disabled}
	err = inv.changeSets(ctx, func(sets []home.Set) ([]home.Set, error) {
		if i := setCalled(sets, name); i >= 0 {
			return nil, setTaken(sets[i])
		}
		if set.Color == "" {
			set.Color = nextSetColor(sets)
		}
		return append(sets, set), nil
	})
	if err != nil {
		return err
	}
	line := "created " + name
	if len(skills) > 0 {
		line += " with " + plural(len(skills), "skill")
	}
	inv.reportSet(set, line)
	return nil
}

func (inv *invocation) setEdit(ctx context.Context, name string, newName, newColor *string) error {
	var old home.Set
	set, err := inv.changeSet(ctx, name, func(set *home.Set, sets []home.Set) (bool, error) {
		old = *set
		if newName != nil {
			if i := setCalled(sets, *newName); i >= 0 && sets[i].Name != set.Name {
				return false, setTaken(sets[i])
			}
			set.Name = *newName
		}
		if newColor != nil {
			set.Color = *newColor
		}
		return set.Name != old.Name || set.Color != old.Color, nil
	})
	if err != nil {
		return err
	}
	line := sanitised(set.Name) + " is " + set.Color
	if set.Name != old.Name {
		line = "renamed " + sanitised(old.Name) + " to " + sanitised(set.Name)
		if set.Color != old.Color {
			line += ", now " + set.Color
		}
	}
	inv.reportSet(set, line)
	return nil
}

func (inv *invocation) setDelete(ctx context.Context, name string) error {
	var set home.Set
	err := inv.changeSets(ctx, func(sets []home.Set) ([]home.Set, error) {
		i := setCalled(sets, name)
		if i < 0 {
			return nil, noSet(name)
		}
		set = sets[i]
		return slices.Delete(sets, i, i+1), nil
	})
	if err != nil {
		return err
	}
	line := "deleted " + sanitised(set.Name) + "; its skills stay"
	if set.Disabled {
		line += " disabled"
	}
	inv.reportSet(set, line)
	return nil
}

func (inv *invocation) setAdd(ctx context.Context, name string, args []string) error {
	skills, err := inv.skillsNamed(ctx, args)
	if err != nil {
		return err
	}
	var added []home.SetSkill
	set, err := inv.changeSet(ctx, name, func(set *home.Set, _ []home.Set) (bool, error) {
		for _, sk := range skills {
			if !set.Has(sk.ID) {
				added = append(added, sk)
			}
		}
		set.Skills = append(set.Skills, added...)
		return len(added) > 0, nil
	})
	if err != nil {
		return err
	}
	if len(added) == 0 {
		inv.reportSet(set, sanitised(set.Name)+" holds "+namesOf(skills)+" already")
		return nil
	}
	inv.reportSet(set, "added "+namesOf(added)+" to "+sanitised(set.Name))
	return nil
}

func (inv *invocation) setRemove(ctx context.Context, name string, args []string) error {
	here, err := inv.skillsHere(ctx)
	if err != nil {
		return err
	}
	var removed []home.SetSkill
	set, err := inv.changeSet(ctx, name, func(set *home.Set, _ []home.Set) (bool, error) {
		members := membersOf(*set, here)
		for _, arg := range args {
			found := skillsMatching(members, arg)
			switch {
			case len(found) > 1:
				return false, ambiguousSkill(arg, found)
			case len(found) == 1:
				removed = append(removed, found[0].SetSkill)
			default:
				if _, err := skillNamed(here, arg); err != nil {
					return false, err
				}
			}
		}
		set.Skills = slices.DeleteFunc(slices.Clone(set.Skills), func(sk home.SetSkill) bool {
			return slices.ContainsFunc(removed, func(r home.SetSkill) bool { return r.ID == sk.ID })
		})
		return len(removed) > 0, nil
	})
	if err != nil {
		return err
	}
	if len(removed) == 0 {
		inv.reportSet(set, sanitised(set.Name)+" does not hold "+sanitised(strings.Join(args, ", ")))
		return nil
	}
	inv.reportSet(set, "removed "+namesOf(removed)+" from "+sanitised(set.Name))
	return nil
}

func namesOf(skills []home.SetSkill) string {
	var names []string
	for _, sk := range skills {
		names = append(names, sanitised(sk.Name))
	}
	return strings.Join(slices.Compact(names), ", ")
}

// moveInSets stages on m the skills that take another logical id in every
// set that holds them, see home.MoveInSets. A sets file that cannot be read
// is a warning and stays as it is: the skills change all the same.
func (inv *invocation) moveInSets(m *home.Mutation, moves []home.SetMove) {
	if err := home.MoveInSets(m, moves); err != nil {
		inv.out.warn(err.Error() + ", so no set was changed")
	}
}

// ownSetSkill is the skill of this machine called name, as a set keeps it.
func ownSetSkill(name string) home.SetSkill {
	return home.SetSkill{ID: scan.OwnSkillID(name), Name: name}
}

// machineSkillID is the logical id of the machine's own skill whose
// directory is named dir, "" for a machine that has no id yet, and so no
// sets.
func (inv *invocation) machineSkillID(dir string) string {
	machine, err := home.KnownMachineID(inv.dirs.Home, inv.env)
	if err != nil || machine == "" {
		return ""
	}
	return scan.MachineSkillID(machine, dir)
}

// skillHere is one skill a set command can name: what a set keeps of it,
// its name the one it has in the library, or its directory's.
type skillHere struct {
	home.SetSkill
	library []string // its names in the library, none for a skill outside it
	plugin  string   // the plugin that provides it, "" for any other skill
}

// skillsHere are the skills on this machine.
func (inv *invocation) skillsHere(ctx context.Context) ([]skillHere, error) {
	inventory, err := inv.scanMachine(ctx, "", false, false, true)
	if err != nil {
		return nil, err
	}
	return skillsOf(inventory, inv.dirs.Library), nil
}

// skillsOf are the skills of inventory, whose library is at library. Pure.
func skillsOf(inventory scan.Inventory, library string) []skillHere {
	plugins := map[string]string{}
	for _, p := range inventory.Plugins {
		plugins[p.LogicalID] = p.Name
	}
	here := make([]skillHere, 0, len(inventory.Skills))
	for _, node := range inventory.Skills {
		sk := skillHere{SetSkill: home.SetSkill{ID: node.LogicalID, Name: node.Name}, plugin: plugins[node.Origin.Plugin]}
		for _, o := range node.Occurrences {
			if filepath.Dir(o.Path) == library {
				sk.library = append(sk.library, filepath.Base(o.Path))
			}
		}
		slices.Sort(sk.library)
		if len(sk.library) > 0 {
			sk.Name = sk.library[0]
		}
		here = append(here, sk)
	}
	return here
}

// membersOf are the skills of set: each as it is here, or, for one that is
// no longer on this machine, as the set keeps it. Pure.
func membersOf(set home.Set, here []skillHere) []skillHere {
	members := make([]skillHere, 0, len(set.Skills))
	for _, sk := range set.Skills {
		if i := slices.IndexFunc(here, func(h skillHere) bool { return h.ID == sk.ID }); i >= 0 {
			members = append(members, here[i])
		} else {
			members = append(members, skillHere{SetSkill: sk})
		}
	}
	return members
}

// skillsMatching are the skills of list arg names, by the first of these
// that names any: a logical id, a name in the library, a plugin's skill as
// <plugin>:<skill>, or a name. Pure.
func skillsMatching(list []skillHere, arg string) []skillHere {
	for _, names := range []func(skillHere) bool{
		func(sk skillHere) bool { return sk.ID == arg },
		func(sk skillHere) bool { return slices.Contains(sk.library, arg) },
		func(sk skillHere) bool { return sk.plugin != "" && sk.plugin+":"+sk.Name == arg },
		func(sk skillHere) bool { return sk.Name == arg },
	} {
		var found []skillHere
		for _, sk := range list {
			if names(sk) {
				found = append(found, sk)
			}
		}
		if len(found) > 0 {
			return found
		}
	}
	return nil
}

// skillsNamed are the skills on this machine args name, each once, or the
// refusal of the first one that names none or several.
func (inv *invocation) skillsNamed(ctx context.Context, args []string) ([]home.SetSkill, error) {
	skills := []home.SetSkill{}
	if len(args) == 0 {
		return skills, nil
	}
	here, err := inv.skillsHere(ctx)
	if err != nil {
		return nil, err
	}
	for _, arg := range args {
		sk, err := skillNamed(here, arg)
		if err != nil {
			return nil, err
		}
		if !slices.Contains(skills, sk) {
			skills = append(skills, sk)
		}
	}
	return skills, nil
}

// skillNamed is the one skill of here arg names, or the refusal of an arg
// that names none or several. Pure.
func skillNamed(here []skillHere, arg string) (home.SetSkill, error) {
	found := skillsMatching(here, arg)
	switch len(found) {
	case 0:
		return home.SetSkill{}, noSkillHere(arg)
	case 1:
		return found[0].SetSkill, nil
	}
	return home.SetSkill{}, ambiguousSkill(arg, found)
}

func noSkillHere(arg string) error {
	return fail(exitNotFound, fmt.Sprintf("this machine has no skill called %q", sanitised(arg)), "")
}

// ambiguousSkill refuses arg, which names every skill of found, each by
// what names it alone: <plugin>:<skill>, or its logical id when that names
// another one too.
func ambiguousSkill(arg string, found []skillHere) error {
	var names []string
	for _, sk := range found {
		qualified := sk.plugin + ":" + sk.Name
		if sk.plugin == "" || len(skillsMatching(found, qualified)) > 1 {
			qualified = sk.ID
		}
		names = append(names, sanitised(qualified))
	}
	slices.Sort(names)
	return fail(exitRefused, fmt.Sprintf("%q names %s: %s", sanitised(arg), plural(len(found), "skill"), strings.Join(names, ", ")), "")
}
