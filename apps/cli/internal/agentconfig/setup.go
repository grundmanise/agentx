package agentconfig

import (
	"bytes"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// Plain is the agent of a client whose files agentx does not know, for one
// whose other files it reads and writes.
func Plain(id, dir string, d home.Dirs) Agent { return Agent{ID: id, dir: dir, dirs: d} }

// Files are the files there are of those the agent is set up with: its
// configuration file and its instruction files.
func (a Agent) Files() []string {
	var out []string
	for _, path := range append([]string{a.ConfigPath()}, a.InstructionPaths()...) {
		if _, err := os.Lstat(path); err == nil && path != "" && !slices.Contains(out, path) {
			out = append(out, path)
		}
	}
	return out
}

// Relative is path as another machine finds it, from the agent's
// configuration directory.
func (a Agent) Relative(path string) string {
	rel, err := filepath.Rel(a.dir, path)
	if err != nil {
		return path
	}
	return filepath.ToSlash(rel)
}

// Path is the file Relative named on this machine.
func (a Agent) Path(rel string) string { return filepath.Join(a.dir, filepath.FromSlash(rel)) }

// Takes reports whether path is a file the client is set up with, there or
// not.
func (a Agent) Takes(path string) bool {
	names := slices.Concat(a.config, a.instructions)
	if a.ID == "gemini-cli" {
		names = append(names, a.contextFiles(nil)...)
	}
	if a.instead != "" {
		names = append(names, a.instead)
	}
	if slices.ContainsFunc(names, func(name string) bool { return filepath.Join(a.dir, name) == path }) {
		return true
	}
	return slices.ContainsFunc(a.rules, func(r rules) bool {
		rel, err := filepath.Rel(filepath.Join(a.dir, r.dir), path)
		return err == nil && filepath.IsLocal(rel) && strings.HasSuffix(rel, r.suffix) &&
			(r.deep || filepath.Base(rel) == rel)
	})
}

// IsConfig reports whether path is a name of the client's configuration
// file.
func (a Agent) IsConfig(path string) bool {
	return slices.ContainsFunc(a.config, func(name string) bool { return filepath.Join(a.dir, name) == path })
}

// ReadFile is the text of a file, and whether it is there and is a symlink
// to the universal file.
func (a Agent) ReadFile(path string) (text string, exists, universal bool, err error) {
	if isLink(path) && path != UniversalFile(a.dirs) && a.IsUniversal(path) {
		return "", true, true, nil
	}
	f, err := a.read(path)
	return string(f.text), f.exists, false, err
}

// ReplaceFile gives the file at path the text. A symlink to the universal
// file gives way to a file of the agent's own, and any other one is written
// through. Call it under the lock of agentx home.
func (a Agent) ReplaceFile(path, text string) (changed bool, err error) {
	old, exists, universal, err := a.ReadFile(path)
	switch {
	case err != nil:
		return false, err
	case universal:
		if err := os.Remove(path); err != nil {
			return false, refused("%s cannot be replaced: %s", a.tilde(path), reason(err))
		}
	case exists && old == text:
		return false, nil
	}
	f, err := a.read(path)
	if err != nil {
		return false, err
	}
	perm := fs.FileMode(0o600)
	if a.Takes(path) && !a.IsConfig(path) {
		perm = 0o644
	}
	return true, a.write(f, []byte(text), perm)
}

// LinkFile makes path a symlink to the universal file. A file there that
// cannot be read stays. Call it under the lock of agentx home.
func (a Agent) LinkFile(path string) (changed bool, err error) {
	if _, _, universal, err := a.ReadFile(path); err != nil || universal {
		return false, err
	}
	return true, a.link(path, UniversalFile(a.dirs))
}

// RemoveFile deletes the file at path, and of a symlink the symlink alone.
// Call it under the lock of agentx home.
func (a Agent) RemoveFile(path string) error {
	if err := os.Remove(path); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return refused("%s cannot be removed: %s", a.tilde(path), reason(err))
	}
	return nil
}

// ReadMember is the member name of the JSON object in the file at path, nil
// when it has none. The file can hold what is none of agentx's business, and
// be of any size.
func (a Agent) ReadMember(path, name string) (json.RawMessage, error) {
	_, d, err := a.member(path)
	if err != nil {
		return nil, err
	}
	v := d.values.lookup([]string{name})
	if v == nil {
		return nil, nil
	}
	return v.MarshalJSON()
}

// WriteMember gives the member name of the JSON object in the file at path
// the value, or takes it out for nil, and leaves every other byte of the
// file as it is. Call it under the lock of agentx home.
func (a Agent) WriteMember(path, name string, value json.RawMessage) (changed bool, err error) {
	old, d, err := a.member(path)
	if err != nil {
		return false, err
	}
	at := []string{name}
	next := d
	if value != nil {
		v, parseErr := ParseValue(value)
		if parseErr != nil {
			return false, refused("%s cannot be edited: %s", a.tilde(path), parseErr)
		}
		next, err = d.set(at, v)
	} else if d.values.lookup(at) != nil {
		next, err = d.unset(at)
	}
	if err != nil {
		return false, refused("%s cannot be edited: %s", a.tilde(path), err)
	}
	if bytes.Equal(next.text, old) {
		return false, nil
	}
	to, err := leadsTo(path)
	if err != nil {
		return false, refused("%s is a symlink that leads nowhere", a.tilde(path))
	}
	perm := fs.FileMode(0o600)
	if info, err := os.Stat(to); err == nil {
		perm = info.Mode().Perm()
	}
	if now, err := os.ReadFile(to); err == nil && !bytes.Equal(now, old) {
		return false, a.changed(path)
	}
	if err := home.WriteFile(to, next.text, perm); err != nil {
		return false, refused("%s cannot be written: %s", a.tilde(path), reason(err))
	}
	return true, nil
}

func (a Agent) member(path string) ([]byte, *document, error) {
	text, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, nil, refused("%s cannot be read: %s", a.tilde(path), reason(err))
	}
	d, err := parse(JSON, text)
	if err != nil {
		return nil, nil, refused("%s cannot be read: %s", a.tilde(path), err)
	}
	return text, d, nil
}
