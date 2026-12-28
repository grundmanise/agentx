// Package agenthistory keeps who changed what in the files of an agent
// client, and when. For each agent it holds in agentx home what the files
// last said and the changes seen since: agentx records its own as it makes
// them, and any other when it finds the files different.
package agenthistory

import (
	"encoding/json"
	"errors"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/agentconfig"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// Who made a change.
const (
	You     = "you"     // the user, in agentx
	Outside = "outside" // anyone else
)

// How much one agent's history holds: the oldest changes beyond it go.
const (
	maxChanges = 500
	maxBytes   = 1 << 20 // of the changes and the texts they name
)

// slack is how far the time a file system gives a file and the clock can be
// apart.
const slack = 100 * time.Millisecond

// Change is one change of one option, or of one instructions file.
type Change struct {
	ID      int             `json:"id"` // grows with every change of the agent
	At      string          `json:"at"` // RFC 3339 in UTC
	By      string          `json:"by"` // you or outside
	File    string          `json:"file"`
	Option  string          `json:"option,omitempty"`   // the option's key; absent for an instructions file
	Old     json.RawMessage `json:"old,omitempty"`      // the option's value before, absent when it was not set
	New     json.RawMessage `json:"new,omitempty"`      // and after
	Secret  bool            `json:"secret,omitempty"`   // either value is a credential or holds one
	OldText string          `json:"old_text,omitempty"` // of an instructions file: the hash of its text before, absent, or universal for a file that led to the universal instructions
	NewText string          `json:"new_text,omitempty"` // and after
}

// History is what agentx keeps of one agent.
type History struct {
	Next    int               `json:"next"`
	Read    time.Time         `json:"read"` // when the state was read
	State   agentconfig.State `json:"state"`
	Texts   map[string]string `json:"texts"`   // by hash: those of the state and of the changes
	Changes []Change          `json:"changes"` // oldest first

	path  string
	isNew bool
}

// Path is the history file of the agent in agentx home dir.
func Path(dir, id string) string { return filepath.Join(dir, "history", id+".json") }

// Load reads the history of the agent, a new one when there is none or it
// cannot be parsed.
func Load(dir, id string) (*History, error) {
	path := Path(dir, id)
	b, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	h := &History{}
	if err != nil || json.Unmarshal(b, h) != nil {
		return &History{Next: 1, Texts: map[string]string{}, path: path, isNew: true}, nil
	}
	h.path = path
	if h.Texts == nil {
		h.Texts = map[string]string{}
	}
	return h, nil
}

// Save writes the history. Call it under the lock of agentx home.
func (h *History) Save() error {
	h.trim()
	b, err := json.Marshal(h)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(h.path), 0o700); err != nil {
		return err
	}
	return home.WriteFile(h.path, b, 0o600)
}

// Remove deletes the history of the agent.
func Remove(dir, id string) error {
	if err := os.Remove(Path(dir, id)); !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

// Behind reports whether the agent's files say something else than the
// history last recorded.
func (h *History) Behind(a agentconfig.Agent) bool {
	state, _ := a.State()
	return h.isNew || !same(h.State, state)
}

func same(a, b agentconfig.State) bool {
	if b.Config != nil {
		if a.Config == nil || a.Config.Path != b.Config.Path || a.Config.Hash != b.Config.Hash ||
			!maps.EqualFunc(a.Config.Options, b.Config.Options, agentconfig.OptionState.SameValue) {
			return false
		}
	}
	for path, text := range b.Instructions {
		if was, known := a.Instructions[path]; !known && text != agentconfig.Absent || known && was != text {
			return false
		}
	}
	for path, text := range a.Instructions {
		if _, listed := b.Instructions[path]; !listed && text != agentconfig.Absent && gone(path) {
			return false
		}
	}
	return true
}

// gone reports whether nothing is at path.
func gone(path string) bool {
	_, err := os.Lstat(path)
	return errors.Is(err, fs.ErrNotExist)
}

// Record adds what changed in the agent's files since the last record, made
// by by, and reports whether the history has to be saved. The first record
// of an agent is where its history starts, and holds no change.
func (h *History) Record(a agentconfig.Agent, by string) bool {
	read := time.Now()
	state, texts := a.State()
	if !h.isNew && same(h.State, state) {
		return false
	}
	for hash, text := range texts {
		h.Texts[hash] = text
	}
	if !h.isNew {
		h.compare(state, by)
	}
	if state.Config == nil {
		state.Config = h.State.Config
	}
	for path, text := range h.State.Instructions {
		if _, listed := state.Instructions[path]; !listed && !gone(path) {
			state.Instructions[path] = text
		}
	}
	h.State, h.Read, h.isNew = state, read, false
	return true
}

func (h *History) compare(state agentconfig.State, by string) {
	was, is := h.State.Config, state.Config
	// The same text read as other options is a newer agentx that knows the
	// options better, and no change.
	if was != nil && is != nil && (was.Hash != is.Hash || was.Path != is.Path) {
		keys := slices.Collect(maps.Keys(was.Options))
		for key := range is.Options {
			if _, ok := was.Options[key]; !ok {
				keys = append(keys, key)
			}
		}
		slices.Sort(keys)
		at := h.changedAt(is.Path, by)
		for _, key := range keys {
			from, wasSet := was.Options[key]
			to, isSet := is.Options[key]
			if wasSet && isSet && from.SameValue(to) {
				continue
			}
			h.add(Change{At: at, File: is.Path, Option: key, Old: from.Value, New: to.Value, Secret: from.Secret || to.Secret}, by)
		}
	}
	paths := slices.Collect(maps.Keys(h.State.Instructions))
	for path := range state.Instructions {
		if _, ok := h.State.Instructions[path]; !ok {
			paths = append(paths, path)
		}
	}
	slices.Sort(paths)
	for _, path := range paths {
		from, known := h.State.Instructions[path]
		to, listed := state.Instructions[path]
		if !known {
			from = agentconfig.Absent
		}
		if !listed {
			if !gone(path) {
				continue
			}
			to = agentconfig.Absent
		}
		if from != to {
			h.add(Change{At: h.changedAt(path, by), File: path, OldText: from, NewText: to}, by)
		}
	}
}

func (h *History) add(c Change, by string) {
	c.ID, c.By = h.Next, by
	h.Next++
	h.Changes = append(h.Changes, c)
}

// changedAt is when the file at path changed. A change made in agentx is made
// now. For another it is when the file was written, or, once the file is
// gone, when its folder last changed. A time from before the last record is
// that of an older file put in its place since, which says nothing.
func (h *History) changedAt(path, by string) string {
	now := time.Now()
	info, err := os.Stat(path)
	if err != nil {
		info, err = os.Stat(filepath.Dir(path))
	}
	if by == You || err != nil || info.ModTime().After(now) || info.ModTime().Before(h.Read.Add(-slack)) {
		return stamp(now)
	}
	return stamp(info.ModTime())
}

func stamp(t time.Time) string { return t.UTC().Format("2006-01-02T15:04:05.000Z") }

// List is the changes, newest first, and the texts they name by hash.
func (h *History) List() (changes []Change, texts map[string]string) {
	changes, texts = make([]Change, 0, len(h.Changes)), map[string]string{}
	for _, c := range slices.Backward(h.Changes) {
		changes = append(changes, c)
		for _, hash := range []string{c.OldText, c.NewText} {
			if text, ok := h.Texts[hash]; ok {
				texts[hash] = text
			}
		}
	}
	return changes, texts
}

// Replaced is the text the instructions file at path held before it led to
// the universal file, nil when it does not lead there or held none.
func (h *History) Replaced(path string) []byte {
	for _, c := range slices.Backward(h.Changes) {
		if c.File != path || c.Option != "" {
			continue
		}
		if text, ok := h.Texts[c.OldText]; ok && c.NewText == agentconfig.Shared {
			return []byte(text)
		}
		return nil
	}
	return nil
}

// trim drops the oldest changes beyond the bounds, and the texts nothing
// names any more. The newest change always stays.
func (h *History) trim() {
	used := map[string]bool{}
	size, from := 0, len(h.Changes)
	for i, c := range slices.Backward(h.Changes) {
		size += len(c.Old) + len(c.New)
		for _, hash := range []string{c.OldText, c.NewText} {
			if !used[hash] {
				size += len(h.Texts[hash])
			}
		}
		if from < len(h.Changes) && (size > maxBytes || len(h.Changes)-i > maxChanges) {
			break
		}
		from = i
		used[c.OldText], used[c.NewText] = true, true
	}
	h.Changes = slices.Clone(h.Changes[from:])
	for _, hash := range h.State.Instructions {
		used[hash] = true
	}
	maps.DeleteFunc(h.Texts, func(hash, _ string) bool { return !used[hash] })
}
