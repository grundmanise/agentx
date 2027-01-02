package home

import (
	"reflect"
	"testing"
)

// TestMoveInSets: a skill that takes another logical id keeps its place in
// every set that holds it, and a set that holds the new id already does not
// hold the skill twice.
func TestMoveInSets(t *testing.T) {
	t.Parallel()
	pdf, docx, clients := SetSkill{"old", "pdf"}, SetSkill{"docx", "docx"}, SetSkill{"new", "client-pdf"}
	for _, c := range []struct {
		name    string
		skills  []SetSkill
		want    []SetSkill
		changed bool
	}{
		{"in its place", []SetSkill{pdf, docx}, []SetSkill{clients, docx}, true},
		{"beside the new id", []SetSkill{pdf, docx, clients}, []SetSkill{docx, clients}, true},
		{"in no set", []SetSkill{docx}, []SetSkill{docx}, false},
	} {
		sets := []Set{{Name: "Writing", Color: "red", Skills: c.skills}}
		if changed := moveInSets(sets, []SetMove{{From: "old", To: clients}}); changed != c.changed {
			t.Errorf("%s: changed = %v, want %v", c.name, changed, c.changed)
		}
		if !reflect.DeepEqual(sets[0].Skills, c.want) {
			t.Errorf("%s: skills = %v, want %v", c.name, sets[0].Skills, c.want)
		}
	}
}

// TestMoveDisabled: a disabled skill that takes another logical id is put
// back under it.
func TestMoveDisabled(t *testing.T) {
	t.Parallel()
	clients := SetSkill{"new", "client-pdf"}
	old := DisabledSkill{SetSkill: SetSkill{"old", "pdf"}, Configurations: []string{"claude-code"}}
	moved := DisabledSkill{SetSkill: clients, Configurations: []string{"claude-code"}}
	for _, c := range []struct {
		name    string
		skills  []DisabledSkill
		changed bool
	}{
		{"in its place", []DisabledSkill{old}, true},
		{"beside the new id", []DisabledSkill{old, moved}, true},
		{"under the new id already", []DisabledSkill{moved}, false},
	} {
		f := SetsFile{Disabled: c.skills}
		if changed := moveDisabled(&f, []SetMove{{From: "old", To: clients}}); changed != c.changed {
			t.Errorf("%s: changed = %v, want %v", c.name, changed, c.changed)
		}
		if !reflect.DeepEqual(f.Disabled, []DisabledSkill{moved}) {
			t.Errorf("%s: disabled = %v, want %v", c.name, f.Disabled, []DisabledSkill{moved})
		}
	}
}
