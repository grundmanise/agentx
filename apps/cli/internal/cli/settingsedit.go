package cli

import (
	"slices"
	"sort"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// settingsEdit collects the machine-settings changes of one command so that
// a mutation stages the file once however many things the command changed.
// Two replacements of one path in one journal would build the second from
// the content the first displaced and lose it, which is what a command that
// both enables a configuration and records copy modes would do.
type settingsEdit struct {
	s       home.Settings
	modes   map[string][]string
	changed bool
}

// beginSettings reads the settings for a command that is about to change
// them. Call it under the exclusive lock, so that what is staged is built
// from what the file holds now.
func (inv *invocation) beginSettings() (*settingsEdit, error) {
	s, err := inv.loadSettings()
	if err != nil {
		return nil, err
	}
	modes, err := inv.copyModes(s)
	if err != nil {
		return nil, err
	}
	return &settingsEdit{s: s, modes: modes}, nil
}

// copyModes reads copy_mode out of settings already loaded, skill name to
// the configurations that hold a copy of it, turning an entry of another
// shape into exit 10 as an unreadable settings file is.
func (inv *invocation) copyModes(s home.Settings) (map[string][]string, error) {
	modes, err := s.CopyModes()
	if err != nil {
		return nil, fail(exitInternal, "parse "+home.SettingsPath(inv.dirs.Home)+": copy_mode must map skill names to configuration ids",
			"fix copy_mode in the settings file")
	}
	return modes, nil
}

// addCopies records that the named configurations hold a copy of the skill
// instead of a symlink.
func (e *settingsEdit) addCopies(name string, ids []string) {
	for _, id := range ids {
		if !slices.Contains(e.modes[name], id) {
			e.modes[name] = append(e.modes[name], id)
			e.changed = true
		}
	}
	sort.Strings(e.modes[name])
}

// dropCopies takes the named configurations out of the skill's copy modes,
// for a removal that took those placements away. A skill left with no copy
// anywhere leaves no entry behind, so the file says what is rather than
// what once was.
func (e *settingsEdit) dropCopies(name string, ids []string) {
	have, ok := e.modes[name]
	if !ok {
		return
	}
	kept := make([]string, 0, len(have))
	for _, id := range have {
		if !slices.Contains(ids, id) {
			kept = append(kept, id)
		}
	}
	if len(kept) == len(have) {
		return
	}
	e.changed = true
	if len(kept) == 0 {
		delete(e.modes, name)
		return
	}
	e.modes[name] = kept
}

// copiesOf are the configurations the settings record as holding a copy of
// the skill, which is what tells a copy agentx placed from a directory it
// did not.
func (e *settingsEdit) copiesOf(name string) []string { return e.modes[name] }

// placing is targets as the settings read under the lock would have them
// placed into, see withCopies.
func (e *settingsEdit) placing(targets []placeTarget) []placeTarget {
	return withCopies(targets, e.s.CopyConfigurations)
}

// withCopies is targets with copies set on each one copy_configurations,
// ids, lists, so that a placement made there is a copy, and cleared on
// every other.
func withCopies(targets []placeTarget, ids []string) []placeTarget {
	out := make([]placeTarget, len(targets))
	for i, t := range targets {
		t.copies = slices.Contains(ids, t.id)
		out[i] = t
	}
	return out
}

// dropSkill takes every copy mode of the skill away, for a removal that
// takes the skill off the machine, and every record of a placement that
// turning a configuration off took out, since there is nothing left to put
// back.
func (e *settingsEdit) dropSkill(name string) {
	if _, ok := e.modes[name]; ok {
		delete(e.modes, name)
		e.changed = true
	}
	for id, names := range e.s.DisabledPlacements {
		if slices.Contains(names, name) {
			e.setTakenOut(id, slices.DeleteFunc(slices.Clone(names), func(x string) bool { return x == name }))
		}
	}
}

// disable puts configurations into disabled_configurations. It is always a
// write, as enable is.
func (e *settingsEdit) disable(ids []string) {
	e.s.DisabledConfigurations = append(e.s.DisabledConfigurations, ids...)
	slices.Sort(e.s.DisabledConfigurations)
	e.s.DisabledConfigurations = slices.Compact(e.s.DisabledConfigurations)
	e.changed = true
}

// takenOut are the skills whose placement turning the configuration off
// took out, which turning it on puts back.
func (e *settingsEdit) takenOut(id string) []string { return e.s.DisabledPlacements[id] }

// addTakenOut records that turning the configuration off took out the
// placement of the skill called name.
func (e *settingsEdit) addTakenOut(id, name string) {
	if !slices.Contains(e.takenOut(id), name) {
		e.setTakenOut(id, append(slices.Clone(e.takenOut(id)), name))
	}
}

// setTakenOut replaces what the settings record as taken out of the
// configuration. A configuration with nothing taken out leaves no entry
// behind.
func (e *settingsEdit) setTakenOut(id string, names []string) {
	e.changed = true
	if len(names) == 0 {
		delete(e.s.DisabledPlacements, id)
		if len(e.s.DisabledPlacements) == 0 {
			e.s.DisabledPlacements = nil
		}
		return
	}
	if e.s.DisabledPlacements == nil {
		e.s.DisabledPlacements = map[string][]string{}
	}
	slices.Sort(names)
	e.s.DisabledPlacements[id] = names
}

// enable takes a configuration out of disabled_configurations, and forgets
// what turning it off took out, which the command puts back. It is always a
// write: the user asked for the state, and a command that reports it
// changed something rewrites the file.
func (e *settingsEdit) enable(id string) {
	e.s.DisabledConfigurations = slices.DeleteFunc(e.s.DisabledConfigurations, func(x string) bool { return x == id })
	e.setTakenOut(id, nil)
}

// setPlacement records whether the configuration places copies or
// symlinks from now on. It is always a write, as config placement on its
// own is.
func (e *settingsEdit) setPlacement(id string, copies bool) {
	setCopyConfiguration(&e.s, id, copies)
	e.changed = true
}

// dropConfiguration takes a configuration that left the machine out of the
// settings: out of disabled_configurations and copy_configurations, and out
// of the copy modes of every skill, since the copies went with its
// directory. It reports whether the settings held anything of it.
func (e *settingsEdit) dropConfiguration(id string) bool {
	held := false
	for _, list := range []*[]string{&e.s.DisabledConfigurations, &e.s.CopyConfigurations} {
		if slices.Contains(*list, id) {
			*list = slices.DeleteFunc(*list, func(x string) bool { return x == id })
			e.changed, held = true, true
		}
	}
	for name, ids := range e.modes {
		if slices.Contains(ids, id) {
			held = true
		}
		e.dropCopies(name, []string{id})
	}
	if _, ok := e.s.DisabledPlacements[id]; ok {
		e.setTakenOut(id, nil)
		held = true
	}
	return held
}

// stage records the one settings write of the command, and nothing when
// nothing changed, so that a command that changed no setting leaves no
// journal entry for the file.
func (e *settingsEdit) stage(m *home.Mutation, dir string) error {
	if !e.changed {
		return nil
	}
	if err := e.s.SetCopyModes(e.modes); err != nil {
		return err
	}
	b, err := home.MarshalSettings(e.s)
	if err != nil {
		return err
	}
	return m.ReplaceFile(home.SettingsPath(dir), b)
}

// settings is what the file now holds, for the event a command emits after
// its mutation.
func (e *settingsEdit) settings() home.Settings { return e.s }
