package agentconfig

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// machine is a home directory with files in it.
type machine struct {
	*testing.T
	dirs home.Dirs
}

func newMachine(t *testing.T, files map[string]string) machine {
	t.Helper()
	user, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	m := machine{t, home.Dirs{User: user, Config: filepath.Join(user, ".config"), Home: filepath.Join(user, ".agentx"), Universal: filepath.Join(user, ".agents", "skills")}}
	schema, err := os.ReadFile("testdata/claude-code.json")
	if err != nil {
		t.Fatal(err)
	}
	schemas := m.path(".agentx/cache/schemas")
	if err := os.MkdirAll(schemas, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(schemas, "claude-code.json"), schema, 0o644); err != nil {
		t.Fatal(err)
	}
	for path, text := range files {
		if err := os.MkdirAll(filepath.Dir(m.path(path)), 0o755); err != nil {
			t.Fatal(err)
		}
		if to, ok := strings.CutPrefix(text, "-> "); ok {
			if !strings.HasPrefix(to, "../") {
				to = m.path(to)
			}
			err = os.Symlink(to, m.path(path))
		} else {
			err = os.WriteFile(m.path(path), []byte(text), 0o640)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	return m
}

func (m machine) path(rel string) string { return filepath.Join(m.dirs.User, rel) }

func (m machine) text(rel string) string {
	m.Helper()
	b, err := os.ReadFile(m.path(rel))
	if err != nil {
		m.Fatal(err)
	}
	return string(b)
}

func (m machine) agent(id string) Agent {
	m.Helper()
	dir := map[string]string{
		"claude-code": ".claude", "codex": ".codex", "gemini-cli": ".gemini", "antigravity-cli": ".gemini/antigravity-cli",
		"opencode": ".config/opencode", "github-copilot": ".copilot", "cline": ".cline", "devin": ".config/devin",
		"grok": ".grok", "junie": ".junie", "universal": ".agents",
	}[id]
	a, ok := For(id, m.path(dir), m.dirs)
	if !ok {
		m.Fatalf("no agent %s", id)
	}
	return a
}

func (m machine) option(a Agent, key string) OptionValue {
	for _, o := range a.Config().Options {
		if o.Key == key {
			return o
		}
	}
	return OptionValue{}
}

func (m machine) set(a Agent, key, value string) {
	m.Helper()
	if err := m.trySet(a, key, value); err != nil {
		m.Fatalf("set %s: %v", key, err)
	}
}

func (m machine) trySet(a Agent, key, value string) error {
	m.Helper()
	v, err := ParseValue([]byte(value))
	if err != nil {
		m.Fatal(err)
	}
	return a.Set(Edit{Key: key, Value: v})
}

func equal[T comparable](t *testing.T, what string, got, want T) {
	t.Helper()
	if got != want {
		t.Errorf("%s = %v, want %v", what, got, want)
	}
}

func TestTheOptionsOfASchema(t *testing.T) {
	t.Parallel()
	got := []string{}
	for _, o := range newMachine(t, nil).agent("claude-code").list().options {
		b, err := json.Marshal(o)
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, string(b))
	}
	want := `{"key":"autoUpdatesChannel","type":"enum","choices":["stable","latest"],"default":"latest"}
{"key":"env.ANTHROPIC_API_KEY","type":"string"}
{"key":"env.ANTHROPIC_MODEL","type":"string"}
{"key":"hooks","type":"object"}
{"key":"model","type":"string","description":"The model to use, e.g. opus"}
{"key":"permissions.allow","type":"list","description":"What runs without asking"}
{"key":"permissions.defaultMode","type":"string","choices":["plan"]}
{"key":"statusLine.command","type":"string"}
{"key":"statusLine.look","type":"object"}
{"key":"statusLine.type","type":"enum","choices":["command"]}
{"key":"timeout","type":"integer"}
{"key":"verbose","type":"boolean","accepts":["object"]}`
	equal(t, "the options", strings.Join(got, "\n"), want)
}

func TestASchemaWithoutOptionsIsNotKept(t *testing.T) {
	t.Parallel()
	a := newMachine(t, nil).agent("codex")
	for _, doc := range []string{`{}`, `<html>`} {
		if err := a.SaveSchema(Schema{Doc: []byte(doc)}); err == nil {
			t.Errorf("%s was kept", doc)
		}
	}
	equal(t, "the copy", len(a.Schema().Doc), 0)
}

func TestConfigShowsWhatTheFileSets(t *testing.T) {
	t.Parallel()
	m := newMachine(t, map[string]string{".claude/settings.json": `{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "model": "opus", // for now
  "permissions": {"allow": ["Read"], "ask.me": true},
  "env": {"ANTHROPIC_MODEL": "opus", "ANTHROPIC_API_KEY": "sk-x", "MINE": "a"},
  "statusLine": {"type": "command", "command": "date"},
  "new.option": 1,
}`})
	a := m.agent("claude-code")
	got := map[string]string{}
	for _, o := range a.Config().Options {
		if o.Value != nil {
			got[o.Key] = string(o.Value)
			equal(t, o.Key+" is listed", o.Listed, o.Key != "permissions.ask.me" && o.Key != "env.MINE" && o.Key != "new.option")
		}
	}
	for key, want := range map[string]string{
		"model": `"opus"`, "permissions.allow": `["Read"]`, "permissions.ask.me": "true", "new.option": "1",
		"env.ANTHROPIC_MODEL": `"opus"`, "env.ANTHROPIC_API_KEY": `"sk-x"`, "env.MINE": `"a"`,
	} {
		equal(t, key, got[key], want)
	}
	if _, ok := got["$schema"]; ok {
		t.Error("$schema is shown as an option")
	}
	if err := a.Set(Edit{Key: "new.option", Unlisted: true}); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(m.text(".claude/settings.json"), "new.option") {
		t.Error("an option with a dot in its name was not unset")
	}
}

func TestAClientWithoutAListTakesAnyOption(t *testing.T) {
	t.Parallel()
	m := newMachine(t, nil)
	a := m.agent("github-copilot")
	equal(t, "options of an empty file", len(a.Config().Options), 0)
	m.set(a, "model", `"a"`)
	m.set(a, "model", `{"name":"a"}`)
	o := m.option(a, "model")
	equal(t, "model", o.Value.String(), `{"name":"a"}`)
	equal(t, "the option is listed", o.Listed, false)
}

func TestADottedNameWithoutASchema(t *testing.T) {
	t.Parallel()
	m := newMachine(t, map[string]string{".gemini/settings.json": `{"ui":{"theme":"a"}}`})
	a := m.agent("gemini-cli")
	m.set(a, "ui.theme", `"b"`)
	m.set(a, "ui.my.name", `1`)
	equal(t, "names in an object of the file", m.text(".gemini/settings.json"), `{"ui":{"theme":"b", "my.name": 1}}`)
	if err := a.Set(Edit{Key: "ui.theme"}); err != nil {
		t.Fatal(err)
	}
	equal(t, "one taken out", m.text(".gemini/settings.json"), `{"ui":{"my.name": 1}}`)
	if err := a.Set(Edit{Key: "tools.shell", Value: &Value{Raw: "true"}}); err == nil {
		t.Error("an option that may belong in an object was set")
	}
}

func TestAValueThatHoldsACredentialSaysSo(t *testing.T) {
	t.Parallel()
	for value, want := range map[string]bool{
		`{"args":["-y","--api-key","s-1"]}`:                     true,
		`{"args":["--token=s-1"]}`:                              true,
		`{"args":["--header","X-Mine:s-1"]}`:                    true,
		`{"args":["-u","me:s-1"]}`:                              true,
		`{"env":{"HOST":"s-1"}}`:                                true,
		`{"http_headers":{"Authorization":"Bearer s-1"}}`:       true,
		`{"url":"https://user:s-1@example.com"}`:                true,
		`{"args":["--api-key",12345]}`:                          true,
		`{"args":["-y","--token-file","t"],"env":{"TOKEN":""}}`: false,
		`{"args":["--api-key",""]}`:                             false,
		`{"args":["--api-key","--verbose"]}`:                    false,
		`{"bearer_token_env_var":"B_TOKEN","timeout":5}`:        false,
	} {
		m := newMachine(t, map[string]string{".codex/config.toml": ""})
		a := m.agent("codex")
		m.set(a, "mcp_servers", `{"a":`+value+`}`)
		o := m.option(a, "mcp_servers")
		equal(t, value+" holds a credential", o.Secret, want)
		equal(t, "the value", string(o.Value), `{"a":`+value+`}`)
	}
}

func TestServerCredential(t *testing.T) {
	t.Parallel()
	equal(t, "an argument", ServerCredential("npx", []string{"mine", "--api-key", "s-1"}, ""), true)
	equal(t, "a URL", ServerCredential("", nil, "https://example.com/mcp?api_key=s-1"), true)
	equal(t, "neither", ServerCredential("npx", []string{"-y", "mine"}, ""), false)
}

func TestCredentialInAText(t *testing.T) {
	t.Parallel()
	for text, want := range map[string]bool{
		"https://mcp.exa.ai/mcp?exaApiKey=1234abcd-5678":               true,
		"https://example.com/sse?region=eu&api_key=abc":                true,
		"BRAVE_API_KEY=BSA1234567890":                                  true,
		"curl -s -H 'X-API-Key: 9f8e7d6c5b4a' https://example.com":     true,
		"notify --api-key 9f8e7d6c5b4a":                                true,
		"GITHUBTOKEN=9f8e7d6c5b4a notify":                              true,
		"curl -d done https://hooks.slack.com/services/T000/B000/XXXX": true,
		"https://example.com/mcp?api%5Fkey=abc123":                     true,
		"curl -u me:s3cret-word https://example.com":                   true,
		"curl --user=me:s3cret-word https://example.com":               true,

		"https://example.com/mcp?region=eu&readonly=true": false,
		"curl -H \"X-API-Key: $KEY\" https://example.com": false,
		"API_KEY=${KEY} run":                              false,
		"curl -u me:$PASSWORD https://example.com":        false,
		"docker run -u 1000:1000 image":                   false,
		"serve -u https://example.com:8080":               false,
		"Bash(npm run test:*)":                            false,
		"~/.claude/token-status.sh --token-file ~/.token": false,
		"MYTOKENFILE=token.txt run":                       false,
		"LOG_LEVEL=debug node server.js --port 3000":      false,
		"Never print a token: say that it is set.":        false,
	} {
		if got := credentialIn(text); got != want {
			t.Errorf("%q holds a credential: %t, want %t", text, got, want)
		}
	}
}

func TestSetRefusesWhatWouldHarmTheFile(t *testing.T) {
	t.Parallel()
	for name, tt := range map[string]struct{ text, key, value, reason string }{
		"a file that does not parse": {"{\n  \"model\": sk-secret\n}", "model", `"x"`, "~/.claude/settings.json cannot be edited: line 2, column 12 is not valid JSON"},
		"a value of another type":    {"{}", "permissions.allow", `"Read"`, "permissions.allow takes a list of texts"},
		"a value that is no choice":  {"{}", "autoUpdatesChannel", `"never"`, "autoUpdatesChannel takes one of "},
		"an option nobody knows":     {"{}", "mdoel", `"x"`, `claude-code has no option "mdoel"`},
		"a parent that is no object": {`{"permissions": 3}`, "permissions.allow", `["Read"]`, "~/.claude/settings.json cannot be edited: permissions is not an object in the file"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			m := newMachine(t, map[string]string{".claude/settings.json": tt.text})
			err := m.trySet(m.agent("claude-code"), tt.key, tt.value)
			if err == nil || !strings.HasPrefix(err.Error(), tt.reason) {
				t.Errorf("got %v, want %s", err, tt.reason)
			}
			equal(t, "the file", m.text(".claude/settings.json"), tt.text)
		})
	}
}

func TestSetWritesTheFileASymlinkLeadsTo(t *testing.T) {
	t.Parallel()
	m := newMachine(t, map[string]string{
		"dotfiles/claude.json": "{}\n", ".claude/settings.json": "-> dotfiles/claude.json",
	})
	a := m.agent("claude-code")
	m.set(a, "model", `"opus"`)
	equal(t, "the file", m.text("dotfiles/claude.json"), "{\n  \"model\": \"opus\"\n}\n")
	if !isLink(m.path(".claude/settings.json")) {
		t.Error("the symlink is gone")
	}
	info, err := os.Stat(m.path("dotfiles/claude.json"))
	if err != nil {
		t.Fatal(err)
	}
	equal(t, "the permissions", info.Mode().Perm(), 0o640)

	if err := os.Chmod(m.path("dotfiles/claude.json"), 0o444); err != nil {
		t.Fatal(err)
	}
	var no *Refused
	if err := m.trySet(a, "model", `"sonnet"`); !errors.As(err, &no) || no.Reason != "~/dotfiles/claude.json is read-only" {
		t.Errorf("a read-only file gave %v", err)
	}
}

func TestWriteInstructions(t *testing.T) {
	t.Parallel()
	m := newMachine(t, map[string]string{".claude/CLAUDE.md": "a\r\nb\r\n", ".claude/rules/go/style.md": "tabs\n"})
	a := m.agent("claude-code")
	files := a.Instructions()
	equal(t, "files", len(files), 2)
	equal(t, "the rule", files[1].Path, m.path(".claude/rules/go/style.md"))

	if err := a.WriteInstructions("", files[0].Hash, []byte("a\nc\n")); err != nil {
		t.Fatal(err)
	}
	equal(t, "the text keeps its line endings", m.text(".claude/CLAUDE.md"), "a\r\nc\r\n")

	var no *Refused
	if err := a.WriteInstructions("", files[0].Hash, []byte("d")); !errors.As(err, &no) {
		t.Errorf("a write over a newer text gave %v", err)
	}
	var bad *Invalid
	if err := a.WriteInstructions(m.path(".claude/settings.json"), Absent, []byte("d")); !errors.As(err, &bad) {
		t.Errorf("a write to another file gave %v", err)
	}
}

func TestUniversalOnAndOffLeavesTheFilesAsTheyWere(t *testing.T) {
	t.Parallel()
	for name, tt := range map[string]struct{ id, file, text, on string }{
		"an import line": {"claude-code", ".claude/CLAUDE.md", "# Mine\n", "@~/.agents/AGENTS.md\n\n# Mine\n"},
		"an entry of an option": {
			"opencode", ".config/opencode/opencode.jsonc", "{\n  // mine\n  \"instructions\": [\"a.md\"]\n}\n",
			"{\n  // mine\n  \"instructions\": [\"a.md\", \"~/.agents/AGENTS.md\"]\n}\n",
		},
		"a symlink": {"codex", ".codex/AGENTS.md", "", "# All\n"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			files := map[string]string{".agents/AGENTS.md": "# All\n"}
			if tt.text != "" {
				files[tt.file] = tt.text
			} else {
				files[".codex/config.toml"] = ""
			}
			m := newMachine(t, files)
			a := m.agent(tt.id)
			equal(t, "reads it at first", a.Universal().Reads, false)
			if err := a.ReadUniversal(false); err != nil {
				t.Fatal(err)
			}
			equal(t, "reads it", a.Universal().Reads, true)
			equal(t, "the file", m.text(tt.file), tt.on)
			if err := a.LeaveUniversal(); err != nil {
				t.Fatal(err)
			}
			equal(t, "reads it at last", a.Universal().Reads, false)
			if tt.text != "" {
				equal(t, "the file", m.text(tt.file), tt.text)
			} else if isLink(m.path(tt.file)) {
				t.Error("the symlink is still there")
			}
			equal(t, "the universal file", m.text(".agents/AGENTS.md"), "# All\n")
		})
	}
}

func TestUniversalOffTakesOutEveryEntry(t *testing.T) {
	t.Parallel()
	m := newMachine(t, map[string]string{".config/opencode/opencode.json": ""})
	a := m.agent("opencode")
	m.set(a, "instructions", `["~/.agents/AGENTS.md","a.md","`+m.path(".agents/AGENTS.md")+`"]`)
	if err := a.ReadUniversal(false); err != nil {
		t.Fatal(err)
	}
	equal(t, "the universal file", m.text(".agents/AGENTS.md"), "")
	if err := a.LeaveUniversal(); err != nil {
		t.Fatal(err)
	}
	equal(t, "reads it", a.Universal().Reads, false)
	equal(t, "instructions", string(m.option(a, "instructions").Value), `["a.md"]`)
}

func TestUniversalReplacesAFileOnlyWhenAsked(t *testing.T) {
	t.Parallel()
	for name, tt := range map[string]struct {
		files map[string]string
		file  string
	}{
		"a file with a text":              {map[string]string{".codex/AGENTS.md": "mine"}, ".codex/AGENTS.md"},
		"a symlink to another file":       {map[string]string{".codex/AGENTS.md": "-> ../notes.md", "notes.md": "mine"}, ".codex/AGENTS.md"},
		"a file it reads instead of that": {map[string]string{".codex/AGENTS.md": "other", ".codex/AGENTS.override.md": "mine"}, ".codex/AGENTS.override.md"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			tt.files[".agents/AGENTS.md"] = "# All\n"
			m := newMachine(t, tt.files)
			a := m.agent("codex")
			u := a.Universal()
			equal(t, "replaces", u.Replaces, true)
			equal(t, "file", u.File, m.path(tt.file))
			var no *Refused
			if err := a.ReadUniversal(false); !errors.As(err, &no) {
				t.Fatalf("without replace: %v", err)
			}
			equal(t, "the file still", m.text(tt.file), "mine")
			if err := a.ReadUniversal(true); err != nil {
				t.Fatal(err)
			}
			equal(t, "the file", m.text(tt.file), "# All\n")
			equal(t, "reads it", a.Universal().Reads, true)
			equal(t, "the universal file", m.text(".agents/AGENTS.md"), "# All\n")
			if _, there := tt.files["notes.md"]; there {
				equal(t, "the file it linked to", m.text("notes.md"), "mine")
			}
		})
	}
}

func TestUniversalSaysWhyItCannotChange(t *testing.T) {
	t.Parallel()
	universal := map[string]string{".agents/AGENTS.md": "# All\n"}
	for name, tt := range map[string]struct {
		id     string
		files  map[string]string
		reads  bool
		change bool
		reason string
	}{
		"it always reads it":                {"cline", nil, true, false, "it always reads it"},
		"its file is not a text":            {"codex", map[string]string{".codex/AGENTS.md": "\xff"}, false, false, "~/.codex/AGENTS.md is not a UTF-8 text"},
		"its own file is empty":             {"codex", map[string]string{".codex/AGENTS.md": "\n"}, false, true, ""},
		"a relative link":                   {"codex", map[string]string{".codex/config.toml": "", ".codex/AGENTS.md": "-> ../.agents/AGENTS.md"}, true, true, ""},
		"another agent's link":              {"antigravity-cli", map[string]string{".gemini/GEMINI.md": "-> .agents/AGENTS.md"}, true, false, "~/.gemini/GEMINI.md is a symlink to it"},
		"an import within a text":           {"claude-code", map[string]string{".claude/CLAUDE.md": "See @~/.agents/AGENTS.md."}, true, false, "~/.claude/CLAUDE.md imports it in the middle of a line"},
		"an import by a relative path":      {"claude-code", map[string]string{".claude/CLAUDE.md": "# Mine\n@../.agents/AGENTS.md"}, true, true, ""},
		"an import in code":                 {"claude-code", map[string]string{".claude/CLAUDE.md": "```\n@~/.agents/AGENTS.md\n```\n`@~/.agents/AGENTS.md`"}, false, true, ""},
		"an import in code that shows code": {"claude-code", map[string]string{".claude/CLAUDE.md": "````\n```\n@~/.agents/AGENTS.md\n```\n````"}, false, true, ""},
		"an import line and one in a text": {
			"claude-code", map[string]string{".claude/CLAUDE.md": "@~/.agents/AGENTS.md\nSee @~/.agents/AGENTS.md."}, true, false,
			"~/.claude/CLAUDE.md imports it in the middle of a line",
		},
		"another name for the file": {
			"gemini-cli", map[string]string{".gemini/settings.json": `{"context":{"fileName":["RULES.md"]}}`, ".gemini/RULES.md": "-> .agents/AGENTS.md"}, true, true, "",
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			m := newMachine(t, universal)
			if tt.files != nil {
				for path, text := range universal {
					tt.files[path] = text
				}
				m = newMachine(t, tt.files)
			}
			u := m.agent(tt.id).Universal()
			equal(t, "reads", u.Reads, tt.reads)
			equal(t, "changeable", u.Changeable, tt.change)
			equal(t, "reason", u.Reason, tt.reason)
		})
	}
}
