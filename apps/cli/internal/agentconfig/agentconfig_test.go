package agentconfig

import (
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
	m := machine{t, home.Dirs{User: user, Config: filepath.Join(user, ".config"), Universal: filepath.Join(user, ".agents", "skills")}}
	for path, text := range files {
		if err := os.MkdirAll(filepath.Dir(m.path(path)), 0o755); err != nil {
			t.Fatal(err)
		}
		if to, ok := strings.CutPrefix(text, "-> "); ok {
			err = os.Symlink(m.path(to), m.path(path))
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

func TestOptionListsAreWellFormed(t *testing.T) {
	t.Parallel()
	for id := range clients {
		list := optionsOf(id)
		if id != "cline" && len(list.options) == 0 {
			t.Errorf("%s has no options", id)
		}
		for _, o := range list.options {
			if o.Default == nil {
				continue
			}
			v, err := ParseValue(o.Default)
			if err != nil {
				t.Errorf("%s %s: the default is not JSON", id, o.Key)
			} else if want := o.check(v); want != "" {
				t.Errorf("%s %s takes %s, and its default is %s", id, o.Key, want, v)
			}
		}
	}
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
		"env.ANTHROPIC_MODEL": `"opus"`, "env.ANTHROPIC_API_KEY": `"(hidden)"`, "env.MINE": `"(hidden)"`,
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

func TestCredentialsAreHiddenAndKept(t *testing.T) {
	t.Parallel()
	m := newMachine(t, map[string]string{".codex/config.toml": `
[mcp_servers.a]
command = "npx"
args = ["-y", "--api-key", "secret-1", "--token=secret-2", "--header", "X-Mine:secret-7"]
env = { TOKEN = "secret-3", HOST = "secret-4" }

[mcp_servers.b]
url = "https://user:secret-5@example.com"
bearer_token_env_var = "B_TOKEN"
http_headers = { Authorization = "Bearer secret-6" }
startup_timeout_sec = 5
`})
	a := m.agent("codex")
	o := m.option(a, "mcp_servers")
	if !o.Hidden || strings.Contains(string(o.Value), "secret-") {
		t.Fatalf("a credential shows: %s", o.Value)
	}
	for _, shown := range []string{"npx", "B_TOKEN", `"TOKEN"`} {
		if !strings.Contains(string(o.Value), shown) {
			t.Errorf("%s does not show: %s", shown, o.Value)
		}
	}

	// Written back as it was shown but for one number, the file keeps them.
	before := m.text(".codex/config.toml")
	m.set(a, "mcp_servers", strings.Replace(string(o.Value), `"startup_timeout_sec":5`, `"startup_timeout_sec":9`, 1))
	equal(t, "the file", m.text(".codex/config.toml"), strings.Replace(before, "= 5", "= 9", 1))

	var bad *Invalid
	if err := m.trySet(a, "mcp_servers", `{"c": {"env": {"X": "(hidden)"}}}`); !errors.As(err, &bad) {
		t.Errorf("a hidden value with nothing in its place gave %v", err)
	}
}

func TestCredentialInAText(t *testing.T) {
	t.Parallel()
	for text, want := range map[string]bool{
		"https://mcp.exa.ai/mcp?exaApiKey=1234abcd-5678":               true,
		"https://example.com/sse?region=eu&api_key=abc":                true,
		"BRAVE_API_KEY=BSA1234567890":                                  true,
		"curl -s -H 'X-API-Key: 9f8e7d6c5b4a' https://example.com":     true,
		"notify --api-key 9f8e7d6c5b4a":                                true,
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
		"LOG_LEVEL=debug node server.js --port 3000":      false,
		"Never print a token: say that it is set.":        false,
	} {
		if got := credentialIn(text); got != want {
			t.Errorf("%q holds a credential: %t, want %t", text, got, want)
		}
	}
}

func TestHiddenItemsOfAListStayWithTheirFlags(t *testing.T) {
	t.Parallel()
	for name, tt := range map[string]struct{ args, to, want string }{
		"another order":     {`["--api-key","s-1","--token","s-2"]`, `["--token","(hidden)","--api-key","(hidden)"]`, `["--token","s-2","--api-key","s-1"]`},
		"one flag less":     {`["--api-key","s-1","--token","s-2"]`, `["--token","(hidden)"]`, `["--token","s-2"]`},
		"one flag more":     {`["--api-key","s-1","--token","s-2"]`, `["-y","--api-key","(hidden)","--token","(hidden)"]`, `["-y","--api-key","s-1","--token","s-2"]`},
		"one item at last":  {`["API_KEY=s-1","API_KEY=s-2"]`, `["(hidden)","(hidden)","x"]`, `["API_KEY=s-1","API_KEY=s-2","x"]`},
		"one of two alike":  {`["API_KEY=s-1","API_KEY=s-2"]`, `["(hidden)"]`, ""},
		"a user's password": {`["-u","me:s-1","x"]`, `["-u","(hidden)","y"]`, `["-u","me:s-1","y"]`},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			m := newMachine(t, map[string]string{".claude/settings.json": `{"hooks":{"args":` + tt.args + `}}`})
			a := m.agent("claude-code")
			if shown := string(m.option(a, "hooks").Value); strings.Contains(shown, "s-") {
				t.Fatalf("a credential shows: %s", shown)
			}
			err := m.trySet(a, "hooks", `{"args":`+tt.to+`}`)
			if tt.want == "" {
				if err == nil {
					t.Fatal("it was set")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			got := strings.Join(strings.Fields(m.text(".claude/settings.json")), "")
			equal(t, "the file", got, `{"hooks":{"args":`+tt.want+`}}`)
		})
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
			if err := a.SetUniversal(true); err != nil {
				t.Fatal(err)
			}
			equal(t, "reads it", a.Universal().Reads, true)
			equal(t, "the file", m.text(tt.file), tt.on)
			if err := a.SetUniversal(false); err != nil {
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
	if err := a.SetUniversal(true); err != nil {
		t.Fatal(err)
	}
	equal(t, "the universal file", m.text(".agents/AGENTS.md"), "")
	if err := a.SetUniversal(false); err != nil {
		t.Fatal(err)
	}
	equal(t, "reads it", a.Universal().Reads, false)
	equal(t, "instructions", string(m.option(a, "instructions").Value), `["a.md"]`)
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
		"it has a file of its own":          {"codex", map[string]string{".codex/AGENTS.md": "mine"}, false, false, "it has instructions of its own in ~/.codex/AGENTS.md"},
		"it reads another file instead":     {"codex", map[string]string{".codex/AGENTS.override.md": "mine"}, false, false, "it reads ~/.codex/AGENTS.override.md instead of ~/.codex/AGENTS.md"},
		"its own file is empty":             {"codex", map[string]string{".codex/AGENTS.md": "\n"}, false, true, ""},
		"another agent's link":              {"antigravity-cli", map[string]string{".gemini/GEMINI.md": "-> .agents/AGENTS.md"}, true, false, "~/.gemini/GEMINI.md leads to it"},
		"an import within a text":           {"claude-code", map[string]string{".claude/CLAUDE.md": "See @~/.agents/AGENTS.md."}, true, false, "~/.claude/CLAUDE.md imports it within a text of its own"},
		"an import in code":                 {"claude-code", map[string]string{".claude/CLAUDE.md": "```\n@~/.agents/AGENTS.md\n```\n`@~/.agents/AGENTS.md`"}, false, true, ""},
		"an import in code that shows code": {"claude-code", map[string]string{".claude/CLAUDE.md": "````\n```\n@~/.agents/AGENTS.md\n```\n````"}, false, true, ""},
		"an import line and one in a text": {
			"claude-code", map[string]string{".claude/CLAUDE.md": "@~/.agents/AGENTS.md\nSee @~/.agents/AGENTS.md."}, true, false,
			"~/.claude/CLAUDE.md imports it within a text of its own",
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
