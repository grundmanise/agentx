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

// setsFile is sets.json.
type setsFile struct {
	SchemaVersion int   `json:"schema_version"`
	Sets          []Set `json:"sets"`
}

func setsPath(dir string) string { return filepath.Join(dir, "sets.json") }

// LoadSets reads the sets file of agentx home dir, sorted by name ignoring
// case; a missing file is empty.
func LoadSets(dir string) ([]Set, error) {
	path := setsPath(dir)
	b, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return []Set{}, nil
	}
	if err != nil {
		return nil, err
	}
	var f setsFile
	if err := json.Unmarshal(b, &f); err != nil {
		return nil, fmt.Errorf("parse %s: not a sets file", path)
	}
	if f.SchemaVersion != setsSchemaVersion {
		return nil, fmt.Errorf("parse %s: it has schema version %d, and this agentx reads version %d", path, f.SchemaVersion, setsSchemaVersion)
	}
	for i, s := range f.Sets {
		if !slices.Contains(SetColors, s.Color) {
			return nil, fmt.Errorf("parse %s: set %q has the unknown color %q", path, s.Name, s.Color)
		}
		if s.Skills == nil {
			f.Sets[i].Skills = []SetSkill{}
		}
	}
	return sortSets(f.Sets), nil
}

// SaveSets replaces the sets file of agentx home dir as one journaled
// mutation. Call it under the exclusive lock.
func SaveSets(dir string, sets []Set) error {
	b, err := marshalSets(sets)
	if err != nil {
		return err
	}
	return replaceFile(dir, setsPath(dir), b)
}

// SetMove is a skill that takes another logical id and stays the skill the
// user knows: From is the id it had, To the skill it is now.
type SetMove struct {
	From string
	To   SetSkill
}

// MoveInSets stages on m the sets file with each skill of moves in every
// set that holds it under its new id, so that its sets follow it in the
// mutation that gives it the id. It stages nothing when no set holds any of
// them. Call it under the exclusive lock.
func MoveInSets(m *Mutation, moves []SetMove) error {
	sets, err := LoadSets(m.dir)
	if err != nil {
		return err
	}
	if !moveInSets(sets, moves) {
		return nil
	}
	b, err := marshalSets(sets)
	if err != nil {
		return err
	}
	return m.ReplaceFile(setsPath(m.dir), b)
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

func marshalSets(sets []Set) ([]byte, error) {
	b, err := json.MarshalIndent(setsFile{SchemaVersion: setsSchemaVersion, Sets: sortSets(sets)}, "", "  ")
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
