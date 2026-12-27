package agentconfig

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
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
	Path    string                 `json:"path"`
	Hash    string                 `json:"hash"`
	Options map[string]OptionState `json:"options"`
}

// OptionState is the value of an option that is set, without its
// credentials.
type OptionState struct {
	Value json.RawMessage `json:"value"`
	Mark  string          `json:"mark,omitempty"` // differs when a hidden credential does; absent without one
}

// State reads the agent's files. texts holds the text of each hash in it.
func (a Agent) State() (s State, texts map[string]string) {
	s.Instructions, texts = map[string]string{}, map[string]string{}
	if path := a.ConfigPath(); path != "" {
		if d, f, err := a.document(path); err == nil {
			s.Config = &ConfigState{Path: path, Hash: f.hash(), Options: map[string]OptionState{}}
			list := optionsOf(a.ID)
			for key, set := range list.settings(d.values) {
				shown, hidden := list.shown(set)
				o := OptionState{Value: json.RawMessage(shown.String())}
				if hidden {
					// Enough to tell two values apart, and too little to
					// find one by.
					sum := sha256.Sum256([]byte(set.value.canonical()))
					o.Mark = hex.EncodeToString(sum[:4])
				}
				s.Config.Options[key] = o
			}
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

// SameValue reports whether two option values say the same.
func (o OptionState) SameValue(other OptionState) bool {
	if o.Mark != other.Mark {
		return false
	}
	a, errA := ParseValue(o.Value)
	b, errB := ParseValue(other.Value)
	return errA == nil && errB == nil && Equal(a, b)
}

// Names are the paths by which one of the agent's files can be written: its
// own and the one it leads to.
func Names(path string) []string {
	names := []string{path}
	if to, err := leadsTo(path); err == nil && to != path {
		names = append(names, to)
	}
	if real, err := filepath.EvalSymlinks(path); err == nil && !slices.Contains(names, real) {
		names = append(names, real)
	}
	return names
}

// Facts are what an inventory says of an agent's files.
type Facts struct {
	Config       *ConfigFacts `json:"config"`       // null for a client without a configuration file agentx knows
	Instructions []string     `json:"instructions"` // the instruction files of its own that are there and that it reads
	Universal    *bool        `json:"universal"`    // whether it reads the universal file; null for universal itself
}

// ConfigFacts are what an inventory says of a configuration file.
type ConfigFacts struct {
	Path   string `json:"path"`
	Exists bool   `json:"exists"`
	Set    int    `json:"set"`             // how many options it sets
	Error  string `json:"error,omitempty"` // why it cannot be read
}

// Facts reads the agent's files.
func (a Agent) Facts() Facts {
	facts := Facts{Instructions: []string{}}
	if path := a.ConfigPath(); path != "" {
		facts.Config = &ConfigFacts{Path: path}
		d, f, err := a.document(path)
		facts.Config.Exists = f.exists
		if err != nil {
			facts.Config.Error = err.Error()
		} else {
			facts.Config.Set = len(optionsOf(a.ID).settings(d.values))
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
