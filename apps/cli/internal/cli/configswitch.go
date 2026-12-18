package cli

import (
	"context"
	"os"
	"path/filepath"
	"slices"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

// takenOutPlace is one placement turning a configuration off took out: whose
// it was, the skill, where it was, how it was placed, and whether it was a
// copy that differs from the library and was set aside rather than deleted.
type takenOutPlace struct {
	id       string
	name     string
	path     string
	mode     string
	setAside bool
}

// switched is what config enable or config disable did, per configuration
// in the order the command named them: the placements it took out or put
// back, and the paths it left as they were.
type switched struct {
	places  []takenOutPlace
	skipped []string
}

// count is how many skills the run took out of, or put back into, the
// configuration id.
func (d switched) count(id string) int {
	n := 0
	for _, p := range d.places {
		if p.id == id {
			n++
		}
	}
	return n
}

// disableAndTakeOut is `agentx config disable <id>...`: the configurations
// go into disabled_configurations, and every placement agentx made in them
// comes out, in one journaled mutation, so that the client no longer sees
// a skill agentx placed there. The settings record which skills each one
// had, so that turning it on puts back exactly those.
//
// What comes out is what a removal with --from would delete: a symlink
// naming the library entry, and a copy copy_mode records. A copy that
// differs from the library holds edits the user would lose, so it is moved
// into agentx home, see home.SetAsidePath, and moved back when the
// configuration is turned on. Anything else at a place is the user's and
// stays. A place two configurations share is taken out only when every one
// of them is off, since the other still reads it. A client that reads
// Universal has no placement of its own, and turning it off changes only
// the settings.
func (inv *invocation) disableAndTakeOut(ctx context.Context, ids []string) error {
	var s home.Settings
	var done switched
	err := home.Mutate(inv.dirs.Home, inv.refs(ctx), func() error {
		skills, warnings := readLibrary(inv.dirs.Library)
		for _, w := range warnings {
			inv.out.warn(w)
		}
		edit, err := inv.beginSettings()
		if err != nil {
			return err
		}
		edit.disable(ids)
		targets := edit.placing(inv.detectedTargets())
		m := home.NewMutation(inv.dirs.Home)
		done = switched{}
		for _, lib := range skills {
			for _, site := range ownPlaces(targets, lib.Name, edit.s.DisabledConfigurations, edit.copiesOf(lib.Name)) {
				turning := slices.DeleteFunc(targetIDs(site.targets), func(id string) bool { return !slices.Contains(ids, id) })
				if len(turning) == 0 || site.asked() {
					continue
				}
				place, ok, err := inv.stageTakeOut(m, site, lib, turning[0])
				if err != nil {
					m.Discard()
					return err
				}
				if !ok {
					continue
				}
				edit.dropCopies(lib.Name, targetIDs(site.targets))
				for _, id := range turning {
					edit.addTakenOut(id, lib.Name)
					place.id = id
					done.places = append(done.places, place)
				}
			}
		}
		if err := edit.stage(m, inv.dirs.Home); err != nil {
			m.Discard()
			return err
		}
		if err := m.Apply(inv.refs(ctx)); err != nil {
			return err
		}
		s = edit.settings()
		return nil
	})
	if err != nil {
		return mutationFailure(err)
	}
	inv.emitSettings(s)
	inv.reportSwitched(ids, false, done)
	return nil
}

// stageTakeOut plans, into m, taking the placement of lib at site out for
// the configuration id, and reports whether there was one of agentx's
// there to take out.
func (inv *invocation) stageTakeOut(m *home.Mutation, site placeSite, lib scan.LibrarySkill, id string) (takenOutPlace, bool, error) {
	place := takenOutPlace{name: lib.Name, path: site.path}
	state, err := home.State(site.path)
	if err != nil {
		return place, false, err
	}
	switch {
	case home.IsAbsent(state):
		return place, false, nil
	case sameTarget(site.path, lib.Path):
		place.mode = modeSymlink
		m.Remove(site.path, state)
	case home.IsDir(state) && site.copied && !isLibraryDirectory(site.path, lib.Path):
		place.mode = modeCopy
		if contentHashAt(site.path) == lib.ContentHash {
			m.Remove(site.path, state)
			break
		}
		aside := home.SetAsidePath(inv.dirs.Home, id, lib.Name)
		if held, err := home.State(aside); err != nil || !home.IsAbsent(held) {
			inv.out.warn(id + "'s copy of " + lib.Name + " differs from the library and stays in " + site.path +
				", since " + aside + " already holds something")
			return place, false, nil
		}
		if err := inv.stageMoveDir(m, site.path, aside, state); err != nil {
			return place, false, err
		}
		place.setAside = true
	default:
		return place, false, nil
	}
	return place, true, nil
}

// stageMoveDir plans, into m, moving the directory at from, which holds
// state, to the absent path to: a rename when both are on one file system,
// and a copy published at to and the original removed when they are not.
func (inv *invocation) stageMoveDir(m *home.Mutation, from, to, state string) error {
	if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
		return err
	}
	same, err := home.SameDevice(filepath.Dir(from), filepath.Dir(to))
	if err != nil {
		return err
	}
	if fp, ok := home.DirFingerprint(state); ok && same {
		m.Move(from, to, fp)
		return nil
	}
	staged := m.Sibling(to, "staged")
	if err := copyTreeTo(from, staged); err != nil {
		_ = home.RemoveTree(staged)
		return err
	}
	copied, err := home.Fingerprint(staged)
	if err != nil {
		_ = home.RemoveTree(staged)
		return err
	}
	m.Publish(to, staged, copied)
	m.Remove(from, state)
	return nil
}

// enableAndPutBack is `agentx config enable <id>...`: the configurations
// leave disabled_configurations, and every skill turning them off took out
// of them is placed again, in one journaled mutation. A copy that was set
// aside is moved back as it was, and recorded in copy_mode again when the
// library still holds its skill; every other skill is placed as the
// configuration places now, a symlink or a fresh copy. With all, every
// skill the library holds is placed too, see enableAndPlaceAll.
//
// A place that holds something else by now is left as it is and named, as
// every placement leaves it, and a copy set aside for it stays where it was
// set aside.
func (inv *invocation) enableAndPutBack(ctx context.Context, ids []string, all bool) error {
	var s home.Settings
	var done switched
	var names []string
	err := home.Mutate(inv.dirs.Home, inv.refs(ctx), func() error {
		skills, warnings := readLibrary(inv.dirs.Library)
		for _, w := range warnings {
			inv.out.warn(w)
		}
		edit, err := inv.beginSettings()
		if err != nil {
			return err
		}
		targets := edit.placing(slices.DeleteFunc(inv.detectedTargets(), func(t placeTarget) bool { return !slices.Contains(ids, t.id) }))
		for _, t := range targets {
			sweepStaged(t.dir)
		}
		back := map[string][]string{}
		for _, id := range ids {
			back[id] = edit.takenOut(id)
			edit.enable(id)
		}
		m := home.NewMutation(inv.dirs.Home)
		done, names = switched{}, nil
		held := map[string]bool{}
		for _, lib := range skills {
			held[lib.Name] = true
			if all {
				names = append(names, lib.Name)
			}
			for _, t := range targets {
				if !all && !slices.Contains(back[t.id], lib.Name) {
					continue
				}
				var one placements
				moved, err := inv.stagePutBack(m, t, lib.Name, &one)
				if err != nil {
					m.Discard()
					return err
				}
				if moved {
					edit.addCopies(lib.Name, []string{t.id})
				} else {
					inv.stagePlacement(m, libraryPlaceable(lib), t, lib.Path, false, edit.copiesOf(lib.Name), &one)
					edit.addCopies(lib.Name, one.copies)
				}
				done.skipped = append(done.skipped, one.skipped...)
				if len(one.placed) > 0 {
					done.places = append(done.places, takenOutPlace{id: t.id, name: lib.Name, path: t.ownPlace(lib.Name), mode: placedMode(moved, one), setAside: moved})
				}
			}
		}
		// A skill that left the library while the configuration was off has
		// nothing to be placed from; a copy of it set aside goes back as the
		// directory it was, the user's own from now on.
		for _, t := range targets {
			for _, name := range back[t.id] {
				if held[name] {
					continue
				}
				var one placements
				if _, err := inv.stagePutBack(m, t, name, &one); err != nil {
					m.Discard()
					return err
				}
				done.skipped = append(done.skipped, one.skipped...)
			}
		}
		if err := edit.stage(m, inv.dirs.Home); err != nil {
			m.Discard()
			return err
		}
		if err := m.Apply(inv.refs(ctx)); err != nil {
			return err
		}
		s = edit.settings()
		return nil
	})
	if err != nil {
		return mutationFailure(err)
	}
	inv.emitSettings(s)
	if all {
		return inv.reportPlacedAll(ctx, ids[0], inv.detectedTargetsNamed(ids), names, placements{skipped: done.skipped})
	}
	inv.reportSwitched(ids, true, done)
	return nil
}

// stagePutBack plans, into m, moving the copy turning t off set aside for
// the skill called name back to its place, and reports whether there was one
// to move. A place that holds something by now keeps it, and the copy stays
// set aside, which a warning says, counted as skipped.
func (inv *invocation) stagePutBack(m *home.Mutation, t placeTarget, name string, done *placements) (bool, error) {
	aside := home.SetAsidePath(inv.dirs.Home, t.id, name)
	state, err := home.State(aside)
	if err != nil {
		return false, err
	}
	if !home.IsDir(state) {
		return false, nil
	}
	place := t.ownPlace(name)
	held, err := home.State(place)
	if err != nil {
		return false, err
	}
	if !home.IsAbsent(held) {
		done.skipped = append(done.skipped, place)
		inv.out.warn(place + " holds something else, so " + t.id + "'s copy of " + name + " stays in " + aside)
		return false, nil
	}
	if err := inv.stageMoveDir(m, aside, place, state); err != nil {
		return false, err
	}
	done.placed = append(done.placed, t)
	done.copies = append(done.copies, t.id)
	return true, nil
}

// placedMode is how a placement put back was made.
func placedMode(moved bool, one placements) string {
	if moved || len(one.copies) > 0 {
		return modeCopy
	}
	return modeSymlink
}

// detectedTargetsNamed are the detected placement targets among ids.
func (inv *invocation) detectedTargetsNamed(ids []string) []placeTarget {
	return slices.DeleteFunc(inv.detectedTargets(), func(t placeTarget) bool { return !slices.Contains(ids, t.id) })
}

// reportSwitched says, for each configuration in the order the command
// named them, that it is now enabled or disabled and how many skills the
// run put back into it or took out of it, with one row per placement.
func (inv *invocation) reportSwitched(ids []string, enabled bool, done switched) {
	verb, past, back, into := "took", "taken", "out", " of "
	if enabled {
		verb, past, back, into = "put", "put", "back", " in "
	}
	var summaries []string
	for _, id := range ids {
		inv.printEnabled(id, enabled)
		n := done.count(id)
		if n == 0 {
			summaries = append(summaries, id+" is now "+enabledWord(enabled))
			continue
		}
		t := &table{}
		aside := 0
		for _, p := range done.places {
			if p.id != id {
				continue
			}
			mode := p.mode
			if p.setAside {
				aside++
				mode += ", edited"
			}
			t.add(c("  "+sanitised(p.name), heading), c(mode, muted), c(quotedPath(p.path), plain))
		}
		line := verb + " " + inv.out.paint(noteStyle, plural(n, "skill")) + " " + back + into + inv.out.paint(heading, id)
		summary := id + " is now " + enabledWord(enabled) + ", " + plural(n, "skill") + " " + past + " " + back
		if aside > 0 && !enabled {
			tail := ", " + plural(aside, "edited copy") + " set aside"
			line += tail
			summary += tail
		}
		inv.out.done(line)
		inv.out.render(t, "")
		summaries = append(summaries, summary)
	}
	if n := len(done.skipped); n > 0 {
		summaries = append(summaries, plural(n, "placement")+" skipped")
	}
	inv.summary = andList(summaries)
}

func enabledWord(enabled bool) string {
	if enabled {
		return "enabled"
	}
	return "disabled"
}
