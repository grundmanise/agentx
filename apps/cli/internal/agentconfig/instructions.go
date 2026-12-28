package agentconfig

import (
	"bytes"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// InstructionFile is one global instructions file of an agent client.
type InstructionFile struct {
	Path   string `json:"path"`
	Exists bool   `json:"exists"`
	LinkTo string `json:"link_to,omitempty"` // where the path leads, when it is a symlink
	Unused bool   `json:"unused,omitempty"`  // the client does not read it, because it reads another file instead
	Text   string `json:"text"`
	Hash   string `json:"hash"`            // of the text, "absent" for a missing file: what a write gives back
	Error  string `json:"error,omitempty"` // why the text cannot be shown
}

// Universal is whether an agent reads the universal file, and how.
type Universal struct {
	Path       string `json:"path"`               // the universal file
	Reads      bool   `json:"reads"`              // the agent reads it
	How        string `json:"how"`                // always, import, option or link
	File       string `json:"file,omitempty"`     // the file of the agent's that turning it on or off changes
	Changeable bool   `json:"changeable"`         // agentx can turn it on or off
	Replaces   bool   `json:"replaces,omitempty"` // turning it on puts a symlink in place of a file that holds a text or is a symlink
	Reason     string `json:"reason,omitempty"`   // why it cannot
}

// maxRules is how many files of a rules folder are listed, and maxDepth how
// many levels of folders in it are read.
const (
	maxRules = 200
	maxDepth = 8
)

// InstructionPaths are the instruction files there are, the file agentx
// would write first whether or not it is there. Two names of one file, as
// a folder that ignores case gives, are one.
func (a Agent) InstructionPaths() []string {
	names := slices.Clone(a.instructions)
	if a.ID == "gemini-cli" {
		names = a.contextFiles(names)
	}
	if a.instead != "" {
		names = append(names, a.instead)
	}
	var out []string
	var seen []fs.FileInfo
	for i, name := range names {
		path := filepath.Join(a.dir, name)
		info, err := os.Lstat(path)
		if err != nil && i > 0 || err == nil && slices.ContainsFunc(seen, func(s fs.FileInfo) bool { return os.SameFile(s, info) }) {
			continue
		}
		if err == nil {
			seen = append(seen, info)
		}
		out = append(out, path)
	}
	for _, r := range a.rules {
		out = append(out, r.files(filepath.Join(a.dir, r.dir), 0, map[string]bool{})...)
	}
	return out
}

// contextFiles is the names Gemini CLI reads its instructions under: those
// its context.fileName option gives, or else names.
func (a Agent) contextFiles(names []string) []string {
	d, _, err := a.document(a.ConfigPath())
	if err != nil {
		return names
	}
	set := d.values.lookup([]string{"context", "fileName"})
	if set == nil {
		return names
	}
	var out []string
	for _, item := range append(slices.Clone(set.Items), set) {
		if name, ok := item.str(); ok && name != "" && filepath.Base(name) == name {
			out = append(out, name)
		}
	}
	if len(out) == 0 {
		return names
	}
	return out
}

// files are the files of a rules folder in name order. Folders in it that
// are symlinks count too, each folder once.
func (r rules) files(dir string, depth int, seen map[string]bool) []string {
	real, err := filepath.EvalSymlinks(dir)
	if err != nil || seen[real] || depth > maxDepth {
		return nil
	}
	seen[real] = true
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var out []string
	for _, e := range entries {
		path := filepath.Join(dir, e.Name())
		info, err := os.Stat(path)
		switch {
		case err != nil || len(out) >= maxRules:
		case info.IsDir() && r.deep:
			out = append(out, r.files(path, depth+1, seen)...)
		case info.Mode().IsRegular() && strings.HasSuffix(e.Name(), r.suffix):
			out = append(out, path)
		}
	}
	return out[:min(len(out), maxRules)]
}

// Instructions reads the instruction files.
func (a Agent) Instructions() []InstructionFile {
	paths := a.InstructionPaths()
	instead := a.readsInstead()
	out := make([]InstructionFile, len(paths))
	for i, path := range paths {
		f, err := a.read(path)
		out[i] = InstructionFile{Path: path, Exists: f.exists, Text: string(f.text), Hash: f.hash(), Unused: instead != "" && path != instead}
		if err != nil {
			out[i].Text, out[i].Error = "", err.Error()
		}
		if isLink(path) {
			out[i].LinkTo, _ = leadsTo(path)
		}
	}
	return out
}

// readsInstead is the file the client reads in place of its others, "" for
// none.
func (a Agent) readsInstead() string {
	if a.instead == "" {
		return ""
	}
	path := filepath.Join(a.dir, a.instead)
	if f, err := a.read(path); err == nil && len(bytes.TrimSpace(f.text)) == 0 {
		return ""
	}
	return path
}

// IsUniversal reports whether path is the universal file, itself or through
// symlinks.
func (a Agent) IsUniversal(path string) bool {
	file := UniversalFile(a.dirs)
	if path == file {
		return true
	}
	if to, err := leadsTo(path); err == nil && to == file {
		return true
	}
	mine, err := os.Stat(path)
	if err != nil {
		return false
	}
	universal, err := os.Stat(file)
	return err == nil && os.SameFile(mine, universal)
}

// WriteInstructions gives one of the agent's instruction files, "" for the
// one agentx would make, a new text. base is the hash of the text the new
// one was written from: a file that holds another by now is left alone.
// Call it under the lock of agentx home.
func (a Agent) WriteInstructions(path, base string, text []byte) error {
	paths := a.InstructionPaths()
	switch {
	case path == "" && len(a.instructions) == 0:
		return refused("agentx makes no instructions file for %s", a.ID)
	case path == "":
		path = paths[0]
	case !slices.Contains(paths, path):
		return invalid("%s is not an instructions file of %s", a.tilde(path), a.ID)
	}
	f, err := a.read(path)
	if err != nil {
		return err
	}
	if f.hash() != base {
		return a.changed(path)
	}
	text = likeLines(f.text, text)
	if f.exists && bytes.Equal(text, f.text) {
		return nil
	}
	return a.write(f, text, 0o644)
}

// likeLines is text with the line endings of old: an editor that shows a
// file with Windows line endings gives it back without them.
func likeLines(old, text []byte) []byte {
	lines := bytes.Count(old, []byte("\n"))
	if lines == 0 || bytes.Count(old, []byte("\r\n")) != lines || bytes.Contains(text, []byte("\r")) {
		return text
	}
	return bytes.ReplaceAll(text, []byte("\n"), []byte("\r\n"))
}

// importLine is the line that makes Claude Code read the universal file
// with its own.
const importLine = "@~/.agents/AGENTS.md"

// Universal says whether the agent reads the universal file, from what the
// files say now. It is nil for the universal agent itself.
func (a Agent) Universal() *Universal {
	if a.ID == UniversalID {
		return nil
	}
	u := &Universal{Path: UniversalFile(a.dirs), How: a.reads}
	if a.reads == ReadsAlways {
		u.Reads, u.Reason = true, "it always reads it"
		return u
	}
	paths := a.InstructionPaths()
	main, instead := paths[0], a.readsInstead()
	if instead != "" {
		main = instead
	}
	u.File = main
	for _, path := range paths {
		if (instead == "" || path == instead) && a.IsUniversal(path) {
			u.Reads = true
			to, _ := os.Readlink(path)
			if !filepath.IsAbs(to) {
				to = filepath.Join(filepath.Dir(path), to)
			}
			if u.Changeable = a.reads == ReadsLink && path == main && to == u.Path; !u.Changeable {
				u.Reason = a.tilde(path) + " links to it"
			}
			return u
		}
	}
	var err error
	switch a.reads {
	case ReadsImport:
		var f file
		if f, err = a.read(main); err == nil {
			line, within := a.imports(string(f.text), main)
			u.Reads = line >= 0 || within
			if u.Changeable = !within; within {
				u.Reason = a.tilde(main) + " imports it in the middle of a line"
			}
		}
	case ReadsOption:
		u.File = a.ConfigPath()
		var d *document
		if d, _, err = a.document(u.File); err == nil {
			u.Changeable = true
			if v := d.values.lookup([]string{"instructions"}); v != nil {
				u.Reads = slices.ContainsFunc(v.Items, a.listed)
			}
		} else {
			err = refused("%s cannot be edited: %s", a.tilde(u.File), err)
		}
	case ReadsLink:
		var f file
		if f, err = a.read(main); err == nil {
			u.Changeable, u.Replaces = true, isLink(main) || len(bytes.TrimSpace(f.text)) > 0
		}
	}
	if err != nil {
		u.Reason = err.Error()
	}
	return u
}

// fenceStart is the line that opens a block of code.
var fenceStart = regexp.MustCompile("^(?:(`{3,})[^`]*|(~{3,}).*)$")

// imports finds where the text of a CLAUDE.md at path imports the universal file: line is the
// line that does nothing else, -1 for none, and within whether another line
// does. An import in code is none.
func (a Agent) imports(text, path string) (line int, within bool) {
	line = -1
	names := []string{importLine, "@" + UniversalFile(a.dirs)}
	if relative, err := filepath.Rel(filepath.Dir(path), UniversalFile(a.dirs)); err == nil {
		names = append(names, "@"+relative)
	}
	fence := ""
	for i, l := range strings.Split(text, "\n") {
		trimmed := strings.TrimSpace(l)
		if fence != "" {
			if strings.HasPrefix(trimmed, fence) && strings.Trim(trimmed, fence[:1]) == "" {
				fence = ""
			}
			continue
		}
		if m := fenceStart.FindStringSubmatch(trimmed); m != nil {
			fence = m[1] + m[2]
			continue
		}
		if slices.Contains(names, trimmed) {
			if line < 0 {
				line = i
			}
			continue
		}
		for j, part := range strings.Split(l, "`") {
			if j%2 == 0 && slices.ContainsFunc(strings.Fields(part), func(word string) bool {
				return slices.Contains(names, strings.TrimRight(word, ".,;:)"))
			}) {
				within = true
			}
		}
	}
	return line, within
}

// listed reports whether an item of OpenCode's instructions option names the
// universal file.
func (a Agent) listed(item *Value) bool {
	s, _ := item.str()
	return s == importLine[1:] || s == UniversalFile(a.dirs)
}

// ReadUniversal makes the agent read the universal file. A file that holds a
// text gives way to a symlink only with replace. Call it under the lock of
// agentx home.
func (a Agent) ReadUniversal(replace bool) error {
	u, err := a.changeable(true)
	if err != nil {
		return err
	}
	if u.Replaces && !replace {
		return refused("%s already reads %s, and --replace was not given", a.ID, a.tilde(u.File))
	}
	f, err := a.read(u.Path)
	if err != nil {
		return err
	}
	if !f.exists {
		if err := a.write(f, nil, 0o644); err != nil {
			return err
		}
	}
	switch {
	case u.Reads:
		return nil
	case a.reads == ReadsImport:
		return a.setImport(u.File, true)
	case a.reads == ReadsOption:
		return a.setListed(true)
	}
	return a.link(u.File, u.Path)
}

// LeaveUniversal makes the agent stop reading the universal file. It takes
// away what ReadUniversal adds, and nothing else. A symlink gives way to a
// file with the text was, which the symlink replaced, or to nothing when was
// is nil. Call it under the lock of agentx home.
func (a Agent) LeaveUniversal(was []byte) error {
	u, err := a.changeable(false)
	switch {
	case err != nil:
		return err
	case !u.Reads:
		return nil
	case a.reads == ReadsImport:
		return a.setImport(u.File, false)
	case a.reads == ReadsOption:
		return a.setListed(false)
	case was == nil:
		return os.Remove(u.File)
	}
	return home.WriteFile(u.File, was, 0o644)
}

// changeable is Universal for an agent that is to read the universal file or
// to stop, refused where agentx cannot see to it.
func (a Agent) changeable(on bool) (*Universal, error) {
	u := a.Universal()
	switch {
	case u == nil:
		return nil, invalid("%s is the universal file's own agent", a.ID)
	case u.Reads != on && !u.Changeable:
		return nil, refused("%s: %s", a.ID, u.Reason)
	}
	return u, nil
}

func (a Agent) setImport(path string, on bool) error {
	f, err := a.read(path)
	if err != nil {
		return err
	}
	nl := newline(f.text)
	if on {
		text := importLine + nl
		if len(f.text) > 0 {
			text += nl
		}
		return a.write(f, append([]byte(text), f.text...), 0o644)
	}
	lines := strings.SplitAfter(string(f.text), "\n")
	for {
		at, _ := a.imports(strings.Join(lines, ""), path)
		if at < 0 {
			return a.write(f, []byte(strings.Join(lines, "")), 0o644)
		}
		end := at + 1
		if at == 0 && end < len(lines) && strings.TrimSpace(lines[end]) == "" {
			end++
		}
		lines = slices.Delete(lines, at, end)
	}
}

func (a Agent) setListed(on bool) error {
	path := []string{"instructions"}
	d, f, err := a.document(a.ConfigPath())
	if err != nil {
		return err
	}
	list := &Value{Kind: List}
	if v := d.values.lookup(path); v != nil && v.Kind != List {
		return refused("%s: instructions is not a list", a.tilde(f.path))
	} else if v != nil {
		list.Items = slices.Clone(v.Items)
	}
	if on {
		list.Items = append(list.Items, Text(importLine[1:]))
	} else {
		list.Items = slices.DeleteFunc(list.Items, a.listed)
	}
	next := d
	if len(list.Items) == 0 {
		next, err = d.unset(path)
	} else {
		next, err = d.set(path, list)
	}
	if err != nil {
		return refused("%s cannot be edited: %s", a.tilde(f.path), err)
	}
	return a.write(f, next.text, 0o600)
}

// link makes the symlink beside its place and renames it there, so that the
// client never finds nothing.
func (a Agent) link(path, to string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	dir, err := os.MkdirTemp(filepath.Dir(path), ".agentx-*")
	if err != nil {
		return refused("%s cannot be made: %s", a.tilde(path), reason(err))
	}
	defer os.RemoveAll(dir)
	tmp := filepath.Join(dir, filepath.Base(path))
	if err := os.Symlink(to, tmp); err != nil {
		return refused("%s cannot be made: %s", a.tilde(path), reason(err))
	}
	return os.Rename(tmp, path)
}
