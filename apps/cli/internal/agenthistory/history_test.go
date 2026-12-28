package agenthistory

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/agentconfig"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

type machine struct {
	*testing.T
	dirs home.Dirs
}

func newMachine(t *testing.T) machine {
	t.Helper()
	user := t.TempDir()
	schema, err := os.ReadFile("../agentconfig/testdata/claude-code.json")
	if err != nil {
		t.Fatal(err)
	}
	m := machine{t, home.Dirs{User: user, Config: user + "/.config", Home: user + "/.agentx", Universal: user + "/.agents/skills"}}
	m.write(".agentx/cache/schemas/claude-code.json", string(schema), time.Now())
	return m
}

func (m machine) write(rel, text string, at time.Time) {
	m.Helper()
	path := filepath.Join(m.dirs.User, rel)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		m.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		m.Fatal(err)
	}
	if err := os.Chtimes(path, at, at); err != nil {
		m.Fatal(err)
	}
}

// record loads, records and saves the history of Claude Code, as each
// command does, and returns its changes, newest first.
func (m machine) record(by string) ([]Change, map[string]string) {
	m.Helper()
	a, _ := agentconfig.For("claude-code", filepath.Join(m.dirs.User, ".claude"), m.dirs)
	h, err := Load(m.dirs.Home, a.ID)
	if err != nil {
		m.Fatal(err)
	}
	if h.Record(a, by) {
		if err := h.Save(); err != nil {
			m.Fatal(err)
		}
	}
	return h.List()
}

func equal[T comparable](t *testing.T, what string, got, want T) {
	t.Helper()
	if got != want {
		t.Errorf("%s: got %v, want %v", what, got, want)
	}
}

func TestRecord(t *testing.T) {
	t.Parallel()
	m := newMachine(t)
	old := time.Now().Add(-time.Hour)
	m.write(".claude/settings.json", `{"model": "opus", "env": {"MY_TOKEN": "a"}}`, old)
	m.write(".claude/CLAUDE.md", "one\n", old)
	changes, _ := m.record(Outside)
	equal(t, "changes of a first read", len(changes), 0)

	at := time.Now()
	m.write(".claude/settings.json", `{"model": "sonnet", "env": {"MY_TOKEN": "b"} /* mine */}`, at)
	m.write(".claude/CLAUDE.md", "two\n", at)
	changes, texts := m.record(Outside)
	equal(t, "changes", len(changes), 3)
	text, model, token := changes[0], changes[1], changes[2]
	equal(t, "option", strings.Join(model.Option, " "), "model")
	equal(t, "values", string(model.Old)+" "+string(model.New), `"opus" "sonnet"`)
	equal(t, "when", model.At, stamp(at))
	equal(t, "who", model.By, Outside)
	equal(t, "the credential", string(token.Old)+" "+string(token.New), `"a" "b"`)
	equal(t, "holds a credential", token.Secret && !model.Secret, true)
	equal(t, "texts", texts[text.OldText]+texts[text.NewText], "one\ntwo\n")

	m.write(".claude/settings.json", `{"env": {"MY_TOKEN": "b"}, "model": "sonnet"}`, time.Now())
	changes, _ = m.record(Outside)
	equal(t, "after a change of the order alone", len(changes), 3)

	m.write(".claude/settings.json", `{"env": {"MY_TOKEN": "b"}}`, time.Now())
	changes, _ = m.record(You)
	equal(t, "who", changes[0].By, You)
	equal(t, "an option taken out", string(changes[0].New), "")

	// A file from before the last record, put back, says nothing of when.
	before := stamp(time.Now())
	m.write(".claude/CLAUDE.md", "one\n", old)
	changes, _ = m.record(Outside)
	equal(t, "dated by its own time", changes[0].At < before, false)

	info, err := os.Stat(Path(m.dirs.Home, "claude-code"))
	if err != nil {
		t.Fatal(err)
	}
	equal(t, "who can read the history", info.Mode().Perm(), 0o600)
}

func TestAGroupThatComesOrGoesIsOneChange(t *testing.T) {
	t.Parallel()
	m := newMachine(t)
	last := func(text string) string {
		m.write(".claude/settings.json", text, time.Now())
		changes, _ := m.record(Outside)
		var out []string
		for _, c := range changes {
			out = append(out, fmt.Sprintf("%s: %s to %s %t", agentconfig.NameOf(c.Option), string(c.Old), string(c.New), c.Secret))
		}
		return strings.Join(out, "\n")
	}
	equal(t, "at first", last(`{}`), "")
	first := `mcp › a:  to {"command":"x","env":{"K":"s"}} true`
	equal(t, "a group with several options", last(`{"mcp": {"a": {"command": "x", "env": {"K": "s"}}}}`), first)
	second := `mcp › a › command: "x" to "y" false`
	equal(t, "one option in it", last(`{"mcp": {"a": {"command": "y", "env": {"K": "s"}}}}`), second+"\n"+first)
	equal(t, "the group gone", last(`{}`), `mcp › a: {"command":"y","env":{"K":"s"}} to  true`+"\n"+second+"\n"+first)
}

func TestRecordLeavesOutWhatIsUniversals(t *testing.T) {
	t.Parallel()
	m := newMachine(t)
	m.write(".agents/AGENTS.md", "all\n", time.Now())
	m.write(".claude/settings.json", "{}", time.Now())
	m.record(Outside)
	link := filepath.Join(m.dirs.User, ".claude", "CLAUDE.md")
	if err := os.Symlink(filepath.Join(m.dirs.User, ".agents", "AGENTS.md"), link); err != nil {
		t.Fatal(err)
	}
	changes, texts := m.record(You)
	equal(t, "texts", changes[0].OldText+" "+changes[0].NewText, "absent universal")
	equal(t, "texts kept", len(texts), 0)
	m.write(".agents/AGENTS.md", "more\n", time.Now())
	changes, _ = m.record(Outside)
	equal(t, "changes", len(changes), 1)
}

func TestHistoryIsBounded(t *testing.T) {
	t.Parallel()
	m := newMachine(t)
	m.record(Outside)
	h, _ := Load(m.dirs.Home, "claude-code")
	for i := range maxChanges + 10 {
		text := strings.Repeat("x", i)
		h.Texts[agentconfig.Hash([]byte(text))] = text
		h.add(Change{NewText: agentconfig.Hash([]byte(text))}, Outside)
	}
	h.trim()
	equal(t, "changes", len(h.Changes), maxChanges)
	equal(t, "texts", len(h.Texts), maxChanges)

	h.add(Change{Old: []byte(strings.Repeat("1", maxBytes+1))}, Outside)
	h.trim()
	equal(t, "changes after one larger than the bound", len(h.Changes), 1)
	equal(t, "texts", len(h.Texts), 0)
}
