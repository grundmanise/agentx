package cli

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

func newSetDisableCommand(inv *invocation) *cobra.Command {
	return &cobra.Command{
		Use:         "disable <set>",
		Short:       "Take a set's skills out of every agent",
		Annotations: map[string]string{annotationSection: "skills"},
		Long: "Take the skills of a set out of every agent configuration. They stay in the\n" +
			"library, and 'agentx set enable' puts each one back where it was. A skill that\n" +
			"is in another set too is taken out all the same.\n\n" +
			"Only skills of the library can be disabled: a plugin's skill and one that is\n" +
			"not managed by agentx stay, with a warning. So does a copy whose files differ\n" +
			"from the library's.",
		Args:    cobra.ExactArgs(1),
		Example: examples(`agentx set disable "Client work"`, "take its skills out of every agent"),
		RunE:    func(cmd *cobra.Command, args []string) error { return inv.setDisable(cmd.Context(), args[0]) },
	}
}

func newSetEnableCommand(inv *invocation) *cobra.Command {
	return &cobra.Command{
		Use:         "enable <set>",
		Short:       "Put a disabled set's skills back",
		Annotations: map[string]string{annotationSection: "skills"},
		Long: "Put the skills of a disabled set back into the agent configurations each one\n" +
			"was in. A configuration that is no longer on this machine is skipped.",
		Args:    cobra.ExactArgs(1),
		Example: examples(`agentx set enable "Client work"`, "put its skills back where they were"),
		RunE:    func(cmd *cobra.Command, args []string) error { return inv.setEnable(cmd.Context(), args[0]) },
	}
}

// setSwitch is one run of set disable or set enable, under the lock.
type setSwitch struct {
	set     *home.Set
	file    *home.SetsFile
	here    []skillHere                  // the skills of the set that are on this machine
	library map[string]scan.LibrarySkill // the library, by directory name
	targets []placeTarget                // every detected configuration with a placement of its own
	edit    *settingsEdit
	m       *home.Mutation
	changed []string // the names of the skills it placed or took out
}

// setDisable takes the placements of the set's library skills away and
// records where each was, in one journaled mutation, beside what an earlier
// run recorded.
func (inv *invocation) setDisable(ctx context.Context, name string) error {
	return inv.switchSet(ctx, name, false, func(sw *setSwitch) error {
		var outside []string
		for _, sk := range sw.here {
			if len(sk.library) == 0 {
				outside = append(outside, sanitised(sk.Name))
				continue
			}
			was := home.DisabledSkill{SetSkill: sk.SetSkill}
			for _, dir := range sk.library {
				if lib, ok := sw.library[dir]; ok {
					if err := inv.takeOut(sw, lib, &was); err != nil {
						return err
					}
				}
			}
			if len(was.Configurations) == 0 {
				continue
			}
			sw.changed = append(sw.changed, sk.Name)
			if i := sw.file.DisabledSkill(sk.ID); i >= 0 {
				sw.file.Disabled[i] = withEarlier(was, sw.file.Disabled[i])
			} else {
				sw.file.Disabled = append(sw.file.Disabled, was)
			}
		}
		switch {
		case len(sw.here) == len(outside):
			return fail(exitRefused, sanitised(sw.set.Name)+" holds no skill of the library, so there is nothing to disable", "")
		case len(outside) > 0:
			slices.Sort(outside)
			stay := " stay"
			if len(outside) == 1 {
				stay = " stays"
			}
			inv.out.warn(andList(outside) + stay + " enabled: only skills in the library can be disabled")
		}
		return nil
	})
}

// withEarlier is was with the configurations of earlier, the record of the
// same skill, that was does not name.
func withEarlier(was, earlier home.DisabledSkill) home.DisabledSkill {
	for _, id := range earlier.Configurations {
		if slices.Contains(was.Configurations, id) {
			continue
		}
		was.Configurations = addSorted(was.Configurations, id)
		if slices.Contains(earlier.Copies, id) {
			was.Copies = addSorted(was.Copies, id)
		}
	}
	return was
}

// takeOut stages the removal of each placement agentx made of lib and
// records its configuration in was. Anything else at a placement path, and
// a copy whose files differ from the library's, is kept with a warning. So is
// the library's own directory, which a skills directory that leads to the
// library holds.
func (inv *invocation) takeOut(sw *setSwitch, lib scan.LibrarySkill, was *home.DisabledSkill) error {
	copies := slices.Clone(sw.edit.copiesOf(lib.Name))
	staged := map[string]bool{}
	for _, t := range sw.targets {
		path := t.ownPlace(lib.Name)
		state, err := home.State(path)
		if err != nil {
			return err
		}
		if home.IsAbsent(state) {
			continue
		}
		if isLibraryDirectory(path, lib.Path) {
			inv.out.warn(t.id + " reads " + lib.Name + " from the library itself, so it still sees it (" + path + ")")
			continue
		}
		mode := agentxPlacement(t, path, state, lib.Path, copies)
		if mode == "" {
			inv.out.warn(inv.whyKept(path, state, lib.Path, t.id, lib.Name, nil))
			continue
		}
		if mode == modeCopy {
			if contentHashAt(path) != lib.ContentHash {
				inv.out.warn(t.id + "'s copy of " + lib.Name + " is different from the library, so it was kept (" + path + ")")
				continue
			}
			was.Copies = addSorted(was.Copies, t.id)
			sw.edit.dropCopies(lib.Name, []string{t.id})
		}
		was.Configurations = addSorted(was.Configurations, t.id)
		if key := canonicalPath(path); !staged[key] {
			staged[key] = true
			sw.m.Remove(path, state)
		}
	}
	return nil
}

// setEnable places each skill set disable took out again, in one journaled
// mutation: in every configuration it was in that is still detected, as a
// copy where it was one. A configuration that could not take it back stays
// recorded for a later run, and so does a skill none of them could.
func (inv *invocation) setEnable(ctx context.Context, name string) error {
	return inv.switchSet(ctx, name, true, func(sw *setSwitch) error {
		for _, t := range sw.targets {
			sweepStaged(t.dir)
		}
		for _, sk := range sw.here {
			i := sw.file.DisabledSkill(sk.ID)
			if i < 0 || len(sk.library) == 0 {
				continue
			}
			was := sw.file.Disabled[i]
			targets := slices.DeleteFunc(slices.Clone(sw.targets), func(t placeTarget) bool {
				return !slices.Contains(was.Configurations, t.id)
			})
			if len(targets) == 0 {
				inv.out.warn(sanitised(sk.Name) + " stays disabled: no agent it was in is on this machine")
				continue
			}
			var done placements
			for _, dir := range sk.library {
				if lib, ok := sw.library[dir]; ok {
					inv.putBack(sw, lib, targets, was.Copies, &done)
				}
			}
			if len(done.placed) == 0 {
				continue
			}
			sw.changed = append(sw.changed, sk.Name)
			left := func(ids []string) []string {
				return slices.DeleteFunc(slices.Clone(ids), func(id string) bool {
					is := func(t placeTarget) bool { return t.id == id }
					return !slices.ContainsFunc(targets, is) || slices.ContainsFunc(done.placed, is)
				})
			}
			was.Configurations, was.Copies = left(was.Configurations), left(was.Copies)
			if len(was.Configurations) > 0 {
				sw.file.Disabled[i] = was
			} else {
				sw.file.Disabled = slices.Delete(sw.file.Disabled, i, i+1)
			}
		}
		return nil
	})
}

// putBack stages the placement of lib in each of targets, as skill add
// makes one, a copy in those of copies. Targets that share a skills
// directory share the placement.
func (inv *invocation) putBack(sw *setSwitch, lib scan.LibrarySkill, targets []placeTarget, copies []string, done *placements) {
	staged := map[string]placements{}
	for _, t := range targets {
		key := canonicalPath(t.ownPlace(lib.Name))
		one, shared := staged[key]
		switch {
		case !shared:
			inv.stagePlacement(sw.m, libraryPlaceable(lib), t, lib.Path, slices.Contains(copies, t.id), sw.edit.copiesOf(lib.Name), &one)
			staged[key] = one
		case len(one.placed) > 0:
			one.placed = []placeTarget{t}
			if len(one.copies) > 0 {
				one.copies = []string{t.id}
			}
		}
		sw.edit.addCopies(lib.Name, one.copies)
		done.placed = append(done.placed, one.placed...)
	}
}

// switchSet runs change over the set called name, which it leaves enabled
// or disabled, and applies what it staged with the sets file and the
// settings in one journaled mutation.
func (inv *invocation) switchSet(ctx context.Context, name string, enabled bool, change func(sw *setSwitch) error) error {
	here, err := inv.skillsHere(ctx)
	if err != nil {
		return err
	}
	var sw setSwitch
	err = home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		file, err := inv.loadSetsFile()
		if err != nil {
			return err
		}
		i := setCalled(file.Sets, name)
		if i < 0 {
			return noSet(name)
		}
		edit, err := inv.beginSettings()
		if err != nil {
			return err
		}
		library, warnings := readLibrary(inv.dirs.Library)
		for _, w := range warnings {
			inv.out.warn(w)
		}
		sw = setSwitch{
			set:     &file.Sets[i],
			file:    &file,
			here:    slices.DeleteFunc(slices.Clone(here), func(sk skillHere) bool { return !file.Sets[i].Has(sk.ID) }),
			library: map[string]scan.LibrarySkill{},
			targets: edit.placing(inv.detectedTargets()),
			edit:    edit,
			m:       home.NewMutation(inv.dirs.Home),
		}
		for _, lib := range library {
			sw.library[lib.Name] = lib
		}
		sw.set.Disabled = !enabled
		err = change(&sw)
		if err == nil {
			err = edit.stage(sw.m, inv.dirs.Home)
		}
		if err == nil {
			err = home.StageSets(sw.m, file)
		}
		if err != nil {
			sw.m.Discard()
			return err
		}
		return sw.m.Apply(inv.refs(ctx))
	})
	if err != nil {
		return mutationFailure(err)
	}
	verb := "disabled"
	if enabled {
		verb = "enabled"
	}
	inv.reportSet(*sw.set, fmt.Sprintf("%s %s: %s", verb, sanitised(sw.set.Name), plural(len(sw.changed), "skill")))
	return nil
}

// addSorted is ids with id in it, sorted, each once.
func addSorted(ids []string, id string) []string {
	if at, found := slices.BinarySearchFunc(ids, id, strings.Compare); !found {
		return slices.Insert(ids, at, id)
	}
	return ids
}
