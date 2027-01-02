package home

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// setsSchemaVersion is the version of the sets file this agentx reads and
// writes.
const setsSchemaVersion = 1

// SetColors are the colors a set can have, in the order new sets take them.
var SetColors = []string{"red", "orange", "amber", "lime", "green", "teal", "sky", "blue", "violet", "pink"}

// Set is a named, colored group of skills the user made, kept in sets.json
// (ADR 0031). Its name is its identity, whatever its case.
type Set struct {
	Name   string     `json:"name"`
	Color  string     `json:"color"`  // one of SetColors
	Skills []SetSkill `json:"skills"` // in the order they were added
	// Disabled is set by set disable, which takes the skills out of every
	// configuration, and cleared by set enable.
	Disabled bool `json:"disabled,omitempty"`
}

// SetSkill is one skill of a set: its logical id (ADR 0027), and the name
// it had when it was added, for a skill no longer on this machine. A skill
// that leaves the machine keeps its place in its sets.
type SetSkill struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Has reports whether the set holds the skill with the logical id.
func (s Set) Has(id string) bool {
	return slices.ContainsFunc(s.Skills, func(sk SetSkill) bool { return sk.ID == id })
}

// DisabledSkill is a skill set disable took out of the configurations, and
// where it was: what set enable puts back. A skill has one however many
// sets hold it.
type DisabledSkill struct {
	SetSkill
	Configurations []string `json:"configurations"`   // the configurations it had a placement in, sorted
	Copies         []string `json:"copies,omitempty"` // those of them whose placement was a copy
}

// SetsFile is what sets.json holds.
type SetsFile struct {
	Sets     []Set
	Disabled []DisabledSkill
}

// DisabledSkill is the index in f.Disabled of the skill with the logical
// id, or -1.
func (f SetsFile) DisabledSkill(id string) int {
	return slices.IndexFunc(f.Disabled, func(d DisabledSkill) bool { return d.ID == id })
}

// setsFile is sets.json as it is written.
type setsFile struct {
	SchemaVersion int             `json:"schema_version"`
	Sets          []Set           `json:"sets"`
	Disabled      []DisabledSkill `json:"disabled_skills,omitempty"`
}

func setsPath(dir string) string { return filepath.Join(dir, "sets.json") }

// LoadSets is the sets of LoadSetsFile alone.
func LoadSets(dir string) ([]Set, error) {
	f, err := LoadSetsFile(dir)
	return f.Sets, err
}

// LoadSetsFile reads the sets file of agentx home dir, its sets sorted by
// name ignoring case; a missing file is empty.
func LoadSetsFile(dir string) (SetsFile, error) {
	path := setsPath(dir)
	b, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return SetsFile{Sets: []Set{}}, nil
	}
	if err != nil {
		return SetsFile{}, err
	}
	var f setsFile
	if err := json.Unmarshal(b, &f); err != nil {
		return SetsFile{}, fmt.Errorf("parse %s: not a sets file", path)
	}
	if f.SchemaVersion != setsSchemaVersion {
		return SetsFile{}, fmt.Errorf("parse %s: it has schema version %d, and this agentx reads version %d", path, f.SchemaVersion, setsSchemaVersion)
	}
	for i, s := range f.Sets {
		if !slices.Contains(SetColors, s.Color) {
			return SetsFile{}, fmt.Errorf("parse %s: set %q has the unknown color %q", path, s.Name, s.Color)
		}
		if s.Skills == nil {
			f.Sets[i].Skills = []SetSkill{}
		}
	}
	return SetsFile{Sets: sortSets(f.Sets), Disabled: f.Disabled}, nil
}

// SaveSets replaces the sets file of agentx home dir as one journaled
// mutation. Call it under the exclusive lock.
func SaveSets(dir string, f SetsFile) error {
	b, err := marshalSets(f)
	if err != nil {
		return err
	}
	return replaceFile(dir, setsPath(dir), b)
}

// StageSets stages on m the sets file as f has it. Call it under the
// exclusive lock.
func StageSets(m *Mutation, f SetsFile) error {
	b, err := marshalSets(f)
	if err != nil {
		return err
	}
	return m.ReplaceFile(setsPath(m.dir), b)
}

// SetMove is a skill that takes another logical id and stays the skill the
// user knows: From is the id it had, To the skill it is now.
type SetMove struct {
	From string
	To   SetSkill
}

// MoveInSets stages on m the sets file with each skill of moves in every
// set that holds it under its new id, so that its sets follow it in the
// mutation that gives it the id. It stages nothing when the file names none
// of them. Call it under the exclusive lock.
func MoveInSets(m *Mutation, moves []SetMove) error {
	f, err := LoadSetsFile(m.dir)
	if err != nil {
		return err
	}
	inSets, disabled := moveInSets(f.Sets, moves), moveDisabled(&f, moves)
	if !inSets && !disabled {
		return nil
	}
	return StageSets(m, f)
}

// moveDisabled applies moves to the disabled skills of f and reports
// whether one changed. A disabled skill already under the new id stays, and
// the old one goes.
func moveDisabled(f *SetsFile, moves []SetMove) bool {
	changed := false
	for _, mv := range moves {
		at := f.DisabledSkill(mv.From)
		switch {
		case at < 0 || f.Disabled[at].SetSkill == mv.To:
			continue
		case mv.From != mv.To.ID && f.DisabledSkill(mv.To.ID) >= 0:
			f.Disabled = slices.Delete(f.Disabled, at, at+1)
		default:
			f.Disabled[at].SetSkill = mv.To
		}
		changed = true
	}
	return changed
}

// moveInSets applies moves to sets, see MoveInSets, and reports whether a
// set changed. A set that holds the new id already loses only the old one.
func moveInSets(sets []Set, moves []SetMove) bool {
	changed := false
	for i := range sets {
		s := &sets[i]
		for _, mv := range moves {
			at := slices.IndexFunc(s.Skills, func(sk SetSkill) bool { return sk.ID == mv.From })
			switch {
			case at < 0 || s.Skills[at] == mv.To:
				continue
			case mv.From != mv.To.ID && s.Has(mv.To.ID):
				s.Skills = slices.Delete(s.Skills, at, at+1)
			default:
				s.Skills[at] = mv.To
			}
			changed = true
		}
	}
	return changed
}

func marshalSets(f SetsFile) ([]byte, error) {
	b, err := json.MarshalIndent(setsFile{SchemaVersion: setsSchemaVersion, Sets: sortSets(f.Sets), Disabled: f.Disabled}, "", "  ")
	if err != nil {
		return nil, err
	}
	return append(b, '\n'), nil
}

// sortSets is sets sorted by name ignoring case, never nil.
func sortSets(sets []Set) []Set {
	sorted := append([]Set{}, sets...)
	slices.SortFunc(sorted, func(a, b Set) int {
		return cmp.Or(cmp.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)), cmp.Compare(a.Name, b.Name))
	})
	return sorted
}
