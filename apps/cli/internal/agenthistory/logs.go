package agenthistory

import (
	"bufio"
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"io"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// How much of the session logs one look reads.
const (
	maxLog  = 64 << 20  // of one log, from its end
	maxLogs = 256 << 20 // of all of them
	maxHead = 1 << 20   // of the start of a log, which says what session it is
	maxTail = 64 << 10  // of the end of a log, where a title is written again
)

// slack is how far the time a file system gives a file and the time a
// program writes down can be apart.
const slack = 100 * time.Millisecond

// Log is where an agent client writes the logs of its sessions.
type Log struct {
	Agent string // the configuration id
	Dir   string // its configuration directory
}

// Edit is a change to look for in the logs.
type Edit struct {
	User  string   // the user's home directory
	Names []string // every path the file can be written by
	At    time.Time
}

// format is how one agent client logs its sessions: one JSON object a line,
// in the order things happened.
type format struct {
	globs []string // the logs, below the configuration directory
	// marks are what a line that starts or ends a tool call holds. A line
	// with none of them is not parsed.
	marks []string
	// start reads the lines a log starts with into the session.
	start func(line []byte, s *session)
	// tools reads the tool calls a line starts and ends.
	tools func(line []byte) step
	title func(dir, path, id string) string
}

type session struct {
	id, cwd string
	began   time.Time
}

// step is a line of a log.
type step struct {
	at    time.Time
	id    string // the session, when the line says it
	cwd   string // where the session works, when the line says it
	calls []call
	ended []string // the ids of the calls that ended
}

// call is a tool call that can change a file.
type call struct {
	id    string
	input []string  // the texts that can name the file: a path, a command or a patch
	cwd   string    // where it runs, when it says it
	ended time.Time // when it ended, for a log that says it with the call
}

var formats = map[string]format{
	"claude-code": {
		globs: []string{"projects/*/*.jsonl", "projects/*/*/subagents/*.jsonl"},
		marks: []string{`"tool_use"`, `"tool_result"`},
		start: claudeStart, tools: claudeTools, title: claudeTitle,
	},
	"codex": {
		globs: []string{"sessions/*/*/*/*.jsonl"},
		marks: []string{`_call"`, `_call_output"`},
		start: codexStart, tools: codexTools, title: codexTitle,
	},
	"github-copilot": {
		globs: []string{"session-state/*/events.jsonl"},
		marks: []string{`"tool.execution_`},
		start: copilotStart, tools: copilotTools,
	},
	"gemini-cli": {
		globs: []string{"tmp/*/chats/*.jsonl"},
		marks: []string{`"toolCalls"`},
		start: geminiStart, tools: geminiTools, title: geminiTitle,
	},
}

// Look is what the logs show of an edit.
type Look struct {
	By      *Author // nil when no log shows an agent made it
	Running bool    // a call that names the file has not ended yet, so a later look may
}

// Find looks in the logs for the tool call that made the edit: one that
// names the file, and that was running when the file changed.
func Find(ctx context.Context, logs []Log, e Edit) (look Look) {
	budget := int64(maxLogs)
	var began time.Time // of the call found: the one that started last is the closest
	for _, l := range logs {
		f, ok := formats[l.Agent]
		if !ok {
			continue
		}
		for _, glob := range f.globs {
			paths, _ := filepath.Glob(filepath.Join(l.Dir, glob))
			for _, path := range paths {
				if ctx.Err() != nil {
					return Look{}
				}
				// The end of the call is written after the file.
				info, err := os.Stat(path)
				if err != nil || !info.Mode().IsRegular() || info.ModTime().Before(e.At.Add(-slack)) || budget <= 0 {
					continue
				}
				s := f.read(path)
				if s.began.After(e.At.Add(slack)) {
					continue
				}
				m, open := f.search(path, info.Size(), &budget, s, e)
				look.Running = look.Running || open
				if m != nil && (look.By == nil || m.at.After(began)) {
					began = m.at
					id := cmp.Or(m.id, s.id)
					look.By = &Author{By: ByAgent, Agent: l.Agent, Session: id}
					if f.title != nil {
						look.By.Title = f.title(l.Dir, path, id)
					}
				}
			}
		}
	}
	return look
}

// read reads what a log starts with.
func (f format) read(path string) session {
	var s session
	for line := range lines(path, 0, maxHead) {
		f.start(line, &s)
		if !s.began.IsZero() && s.id != "" {
			break
		}
	}
	return s
}

// search reads a log from its end back to the edit, and past it until it
// has seen every call that ended after it start.
func (f format) search(path string, size int64, budget *int64, s session, e Edit) (found *step, running bool) {
	in, err := os.Open(path)
	if err != nil {
		return nil, false
	}
	defer in.Close()
	from, to := e.At.Add(-slack), e.At.Add(slack)
	ended := map[string]bool{}  // the calls that ended after the edit
	before := map[string]bool{} // and before it
	for line, read := range backwards(in, size) {
		*budget -= read
		if !slices.ContainsFunc(f.marks, func(mark string) bool { return bytes.Contains(line, []byte(mark)) }) {
			continue
		}
		at := f.tools(line)
		if at.at.IsZero() {
			continue
		}
		for _, id := range at.ended {
			ended[id] = !at.at.Before(from)
			before[id] = !ended[id]
		}
		cwd := cmp.Or(at.cwd, s.cwd)
		for _, c := range at.calls {
			done := ended[c.id] || !c.ended.IsZero() && !c.ended.Before(from)
			over := before[c.id] || !c.ended.IsZero() && !done
			delete(ended, c.id)
			before[c.id] = over
			if over || at.at.After(to) || !e.namedIn(c.input, cmp.Or(c.cwd, cwd)) {
				continue
			}
			if done {
				return &at, false
			}
			running = true
		}
		if at.at.Before(from) && !slices.Contains(slices.Collect(maps.Values(ended)), true) || *budget <= 0 {
			break
		}
	}
	return nil, running
}

// namedIn reports whether the input of a call names the file: by its path,
// by its path in the user's home directory or in the folder the session
// works in, or by its folder and its name.
func (e Edit) namedIn(input []string, cwd string) bool {
	for _, name := range e.Names {
		dir, base := filepath.Split(name)
		dir = strings.TrimSuffix(dir, "/")
		paths, dirs := []string{name}, []string{dir}
		for _, home := range []string{"~", "$HOME", "${HOME}"} {
			if rest, ok := strings.CutPrefix(name, e.User+"/"); ok {
				paths = append(paths, home+"/"+rest)
				if dir != e.User {
					dirs = append(dirs, home+strings.TrimPrefix(dir, e.User))
				}
			}
		}
		if rel, err := filepath.Rel(cwd, name); err == nil && cwd != "" {
			paths = append(paths, rel)
		}
		for _, text := range input {
			has := func(path string) bool { return holds(text, path) }
			if slices.ContainsFunc(paths, has) || holds(text, base) && slices.ContainsFunc(dirs, has) {
				return true
			}
		}
	}
	return false
}

// holds reports whether text has path as a whole path of its own.
func holds(text, path string) bool {
	part := func(c byte) bool {
		return c == '/' || c == '.' || c == '-' || c == '_' || c == '~' || c >= '0' && c <= '9' || c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z' || c >= 0x80
	}
	for at := 0; ; {
		i := strings.Index(text[at:], path)
		if i < 0 {
			return false
		}
		start, end := at+i, at+i+len(path)
		// A path at the end of a sentence has a dot after it.
		after := strings.TrimLeft(text[end:], ".")
		if (start == 0 || !part(text[start-1]) || strings.HasSuffix(text[:start], "./")) && (after == "" || !part(after[0]) || after[0] == '/') {
			return true
		}
		at = start + 1
	}
}

// backwards yields the lines of the first size bytes of a log from the last
// one to the first, with how much was read for each.
func backwards(in io.ReaderAt, size int64) func(yield func(line []byte, read int64) bool) {
	return func(yield func([]byte, int64) bool) {
		chunk := int64(256 << 10)
		var rest []byte // the start of the line that the chunk before began in
		for end, least := size, max(size-maxLog, 0); end > least; {
			start := max(end-chunk, least)
			buf := make([]byte, end-start, int(end-start)+len(rest))
			if n, err := in.ReadAt(buf, start); err != nil && (err != io.EOF || n < len(buf)) {
				return
			}
			read := end - start
			if bytes.IndexByte(buf, '\n') < 0 {
				chunk *= 2 // a long line is not put together over and over
			}
			buf, end = append(buf, rest...), start
			for {
				i := bytes.LastIndexByte(buf, '\n')
				if i < 0 {
					break
				}
				if line := buf[i+1:]; len(line) > 0 {
					if !yield(line, read) {
						return
					}
					read = 0
				}
				buf = buf[:i]
			}
			rest = buf
			if start == 0 && len(rest) > 0 {
				yield(rest, read)
			}
		}
	}
}

// lines yields the lines of at most limit bytes of the file from offset on.
func lines(path string, offset, limit int64) func(yield func([]byte) bool) {
	return func(yield func([]byte) bool) {
		f, err := os.Open(path)
		if err != nil {
			return
		}
		defer f.Close()
		r := bufio.NewReader(io.NewSectionReader(f, offset, limit))
		for {
			line, err := r.ReadBytes('\n')
			if len(line) > 0 && !yield(line) || err != nil {
				return
			}
		}
	}
}

// tail is lines for the end of the file.
func tail(path string) func(yield func([]byte) bool) {
	info, err := os.Stat(path)
	if err != nil {
		return func(func([]byte) bool) {}
	}
	return lines(path, max(info.Size()-maxTail, 0), maxTail)
}

// texts are the texts in a JSON value, those of a list of words as one.
func texts(raw json.RawMessage) []string {
	var v any
	if json.Unmarshal(raw, &v) != nil {
		return nil
	}
	var out []string
	var walk func(v any)
	walk = func(v any) {
		switch v := v.(type) {
		case string:
			out = append(out, v)
		case []any:
			words := make([]string, 0, len(v))
			for _, item := range v {
				if s, ok := item.(string); ok {
					words = append(words, s)
				} else {
					walk(item)
				}
			}
			out = append(out, strings.Join(words, " "))
		case map[string]any:
			for _, item := range v {
				walk(item)
			}
		}
	}
	walk(v)
	return out
}

// field is the text a call gives under one name.
func field(raw json.RawMessage, name string) []string {
	var m map[string]json.RawMessage
	if json.Unmarshal(raw, &m) != nil {
		return nil
	}
	return texts(m[name])
}
