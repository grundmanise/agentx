package agentconfig

import (
	"encoding/json"
	"maps"
	"os"
	"path/filepath"
	"slices"
)

// Shared stands for the text of an instructions file that leads to the
// universal file, whose text is the universal agent's.
const Shared = "universal"

// State is what the files of an agent say at one moment, for telling later
// what changed.
type State struct {
	// Config is nil for a client without a configuration file, and for one
	// whose file cannot be read just now.
	Config *ConfigState `json:"config,omitempty"`
	// Instructions is what each instructions file holds: the hash of its
	// text, Absent or Shared. A file that cannot be read has no entry.
	Instructions map[string]string `json:"instructions"`
}

// ConfigState is what a configuration file sets.
type ConfigState struct {
	Path   string          `json:"path"`
	Hash   string          `json:"hash"`
	Values json.RawMessage `json:"values"` // a JSON object
}

// State reads the agent's files. texts holds the text of each hash in it.
func (a Agent) State() (s State, texts map[string]string) {
	s.Instructions, texts = map[string]string{}, map[string]string{}
	if path := a.ConfigPath(); path != "" {
		if d, f, err := a.document(path); err == nil {
			s.Config = &ConfigState{Path: path, Hash: f.hash(), Values: json.RawMessage(d.values.String())}
		}
	}
	for _, path := range a.InstructionPaths() {
		if a.ID != UniversalID && a.IsUniversal(path) {
			s.Instructions[path] = Shared
			continue
		}
		f, err := a.read(path)
		if err != nil {
			continue
		}
		s.Instructions[path] = f.hash()
		if f.exists {
			texts[f.hash()] = string(f.text)
		}
	}
	return s, texts
}

// Difference is an option that two states of a file give another value, or a
// group that only one of them has.
type Difference struct {
	Path     []string
	Old, New json.RawMessage // absent where the option is not set
	Secret   bool            // either is a credential or holds one
}

// Differences is what is different from the values old to the values new.
func (a Agent) Differences(old, new json.RawMessage) []Difference {
	from, errFrom := ParseValue(old)
	to, errTo := ParseValue(new)
	if errFrom != nil || errTo != nil {
		return nil
	}
	s := a.schema()
	return s.differences(nil, s.doc, true, from, to)
}

func (s *schema) differences(path []string, p map[string]any, listed bool, old, new *Value) []Difference {
	if Equal(old, new) {
		return nil
	}
	if old.isGroup() && new.isGroup() || old == nil && new.isGroup() && len(new.Keys) == 1 || new == nil && old.isGroup() && len(old.Keys) == 1 {
		names := map[string]bool{}
		for _, v := range []*Value{old, new} {
			if v != nil {
				for _, name := range v.Keys {
					names[name] = true
				}
			}
		}
		var out []Difference
		for _, name := range slices.Sorted(maps.Keys(names)) {
			if len(path) == 0 && name == "$schema" {
				continue
			}
			about, listed, _ := s.below(p, name)
			out = append(out, s.differences(below(path, name), about, listed, old.member(name), new.member(name))...)
		}
		return out
	}
	d := Difference{Path: path}
	if old != nil {
		d.Old, d.Secret = json.RawMessage(old.String()), s.secret(path, p, listed, old)
	}
	if new != nil {
		d.New, d.Secret = json.RawMessage(new.String()), d.Secret || s.secret(path, p, listed, new)
	}
	return []Difference{d}
}

// secret reports whether the value v at path, which p is about, is or holds
// a credential, in any option of a group.
func (s *schema) secret(path []string, p map[string]any, listed bool, v *Value) bool {
	if !v.isGroup() {
		return secret(path, v, listed)
	}
	for i, name := range v.Keys {
		about, listed, _ := s.below(p, name)
		if s.secret(below(path, name), about, listed, v.Items[i]) {
			return true
		}
	}
	return false
}

func (v *Value) isGroup() bool { return v != nil && v.Kind == Object }

// member is the value of the option name in a group, nil without either.
func (v *Value) member(name string) *Value {
	if v == nil {
		return nil
	}
	return v.lookup([]string{name})
}

// count is how many options a file with the values v sets.
func (v *Value) count() int {
	if !v.isGroup() {
		return 1
	}
	n := 0
	for i, name := range v.Keys {
		if i == v.index(name) {
			n += v.Items[i].count()
		}
	}
	return n
}

// Facts are what an inventory says of an agent's files.
type Facts struct {
	Config       *ConfigFacts `json:"config"`       // null for a client without a configuration file agentx knows
	Instructions []string     `json:"instructions"` // the instruction files of its own that are there and that it reads
	Universal    *bool        `json:"universal"`    // whether it reads the universal file; null for universal itself, and for a client agentx cannot make read it
	// Account is what the client calls the instructions it keeps in the
	// user's account, absent for one that keeps none there.
	Account string `json:"account_instructions,omitempty"`
}

// ConfigFacts are what an inventory says of a configuration file.
type ConfigFacts struct {
	Path   string `json:"path"`
	Exists bool   `json:"exists"`
	Set    int    `json:"set"`              // how many options it sets
	Schema string `json:"schema,omitempty"` // the hash of the schema agentx knows its options from, absent without one
	Error  string `json:"error,omitempty"`  // why it cannot be read
}

// Facts reads the agent's files.
func (a Agent) Facts() Facts {
	facts := Facts{Instructions: []string{}, Account: a.account}
	if path := a.ConfigPath(); path != "" {
		facts.Config = &ConfigFacts{Path: path, Schema: a.schema().hash}
		d, f, err := a.document(path)
		facts.Config.Exists = f.exists
		if err != nil {
			facts.Config.Error = err.Error()
		} else {
			facts.Config.Set = d.values.with([]string{"$schema"}, nil).count()
		}
	}
	instead := a.readsInstead()
	for _, path := range a.InstructionPaths() {
		if _, err := os.Stat(path); err != nil || instead != "" && path != instead || a.ID != UniversalID && a.IsUniversal(path) {
			continue
		}
		facts.Instructions = append(facts.Instructions, path)
	}
	if u := a.Universal(); u != nil {
		facts.Universal = &u.Reads
	}
	return facts
}

// Watched are the paths the agent's files are read from, there or not: the
// files, and the folders of rules with how many levels below them count.
func (a Agent) Watched() (files []string, folders map[string]int) {
	for _, name := range a.config {
		files = append(files, filepath.Join(a.dir, name))
	}
	names := a.instructions
	if a.ID == "gemini-cli" {
		names = append(slices.Clone(names), a.contextFiles(names)...)
	}
	for _, name := range names {
		files = append(files, filepath.Join(a.dir, name))
	}
	if a.instead != "" {
		files = append(files, filepath.Join(a.dir, a.instead))
	}
	folders = map[string]int{}
	for _, r := range a.rules {
		folders[filepath.Join(a.dir, r.dir)] = 0
		if r.deep {
			folders[filepath.Join(a.dir, r.dir)] = maxDepth
		}
	}
	return files, folders
}
