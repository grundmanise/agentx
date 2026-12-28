package agentconfig

import (
	"strings"
	"testing"
)

// edit is one change of a document: path set to value, or unset when value
// is "".
type edit struct {
	path  string
	value string
}

func (e edit) apply(t *testing.T, d *document) *document {
	t.Helper()
	path := strings.Split(e.path, "/")
	var next *document
	var err error
	if e.value == "" {
		next, err = d.unset(path)
	} else {
		var v *Value
		if v, err = ParseValue([]byte(e.value)); err != nil {
			t.Fatal(err)
		}
		next, err = d.set(path, v)
	}
	if err != nil {
		t.Fatalf("%s = %s: %v", e.path, e.value, err)
	}
	return next
}

func TestAnEditChangesOnlyItsOption(t *testing.T) {
	t.Parallel()
	for name, tt := range map[string]struct {
		format string
		text   string
		edit   edit
		want   string
	}{
		"json replaces a value and keeps the comment beside it": {
			JSON, "{\n  // the big one\n  \"model\": \"opus\", // for now\n  \"theme\": \"dark\",\n}\n",
			edit{"model", `"sonnet"`},
			"{\n  // the big one\n  \"model\": \"sonnet\", // for now\n  \"theme\": \"dark\",\n}\n",
		},
		"json adds after a trailing comma": {
			JSON, "{\n  \"a\": 1, // one\n}\n", edit{"b", "true"},
			"{\n  \"a\": 1, // one\n  \"b\": true,\n}\n",
		},
		"json adds no trailing comma to a file without one": {
			JSON, "{\n\t\"a\": 1 // one\n}", edit{"b/c", `["x"]`},
			"{\n\t\"a\": 1, // one\n\t\"b\": {\n\t\t\"c\": [\n\t\t\t\"x\"\n\t\t]\n\t}\n}",
		},
		"json keeps Windows line endings": {
			JSON, "{\r\n  \"a\": 1\r\n}\r\n", edit{"b", "2"}, "{\r\n  \"a\": 1,\r\n  \"b\": 2\r\n}\r\n",
		},
		"json on one line stays on one line": {
			JSON, `{"a": 1, "b": {"c": [1, 2]}}`, edit{"b/c", "[1, 3, 2]"}, `{"a": 1, "b": {"c": [1, 3, 2]}}`,
		},
		"json fills an empty file": {JSON, "", edit{"a", "1"}, "{\n  \"a\": 1\n}\n"},
		"json fills an empty object and keeps its comment": {
			JSON, "{\n  // nothing yet\n}\n", edit{"a", "1"}, "{\n  // nothing yet\n  \"a\": 1\n}\n",
		},
		"json removes the last member with the comma before it": {
			JSON, "{\n  \"a\": 1, // one\n  \"b\": 2 // two\n}\n", edit{"b", ""}, "{\n  \"a\": 1 // one\n  // two\n}\n",
		},
		"json removes a member on a shared line": {JSON, `{"a": 1, "b": 2}`, edit{"a", ""}, `{"b": 2}`},
		"json removes every member of the name":  {JSON, `{"a": 1, "a": 2, "b": 3}`, edit{"a", ""}, `{"b": 3}`},
		"json changes only the entries of a list that differ": {
			JSON, "{\n  \"allow\": [\n    \"Bash(ls)\", // safe\n    \"Read\",\n    \"Edit\"\n  ]\n}\n",
			edit{"allow", `["Bash(ls)","Edit","Write"]`},
			"{\n  \"allow\": [\n    \"Bash(ls)\", // safe\n    \"Edit\",\n    \"Write\"\n  ]\n}\n",
		},
		"json changes only the member of an object that differs": {
			JSON, "{\n  \"line\": {\n    \"type\": \"command\", // the only type\n    \"command\": \"a\"\n  }\n}\n",
			edit{"line", `{"command":"b","type":"command","padding":0}`},
			"{\n  \"line\": {\n    \"type\": \"command\", // the only type\n    \"command\": \"b\",\n    \"padding\": 0\n  }\n}\n",
		},
		"toml replaces a value and keeps the comment beside it": {
			TOML, "# top\nmodel = \"a\" # mine\n\n[tui]\ntheme = 'x'\n", edit{"model", `"b"`},
			"# top\nmodel = \"b\" # mine\n\n[tui]\ntheme = 'x'\n",
		},
		"toml adds below the statements of the table": {
			TOML, "a = 1\n\n[tui] # screen\ntheme = \"x\" # dark\n\n# servers\n[mcp]\n", edit{"tui/bell", "false"},
			"a = 1\n\n[tui] # screen\ntheme = \"x\" # dark\nbell = false\n\n# servers\n[mcp]\n",
		},
		"toml adds a first statement above the first table": {
			TOML, "# my config\n\n# screen\n[tui]\nx = 1\n", edit{"model", `"b"`},
			"# my config\n\nmodel = \"b\"\n\n# screen\n[tui]\nx = 1\n",
		},
		"toml adds a table at the end": {
			TOML, "a = 1\n", edit{"mcp_servers", `{"x.y":{"command":"npx","args":["-y"],"env":{"A":"1"}}}`},
			"a = 1\n\n[mcp_servers.\"x.y\"]\ncommand = \"npx\"\nargs = [\"-y\"]\n\n[mcp_servers.\"x.y\".env]\nA = \"1\"\n",
		},
		"toml adds to an inline table": {
			TOML, "tui = { theme = \"x\" }\n", edit{"tui/bell", "true"}, "tui = { theme = \"x\", bell = true }\n",
		},
		"toml adds beside dotted keys": {
			TOML, "tui.theme = \"x\"\nb = 1\n", edit{"tui/bell", "true"}, "tui.theme = \"x\"\ntui.bell = true\nb = 1\n",
		},
		"toml removes a statement and keeps the comment beside it": {
			TOML, "a = 1 # one\nb = 2\n", edit{"a", ""}, "# one\nb = 2\n",
		},
		"toml removes a table with what is below it": {
			TOML, "a = 1\n\n# old\n[s.x]\nc = 1 # in it\n\n[s.x.env]\nA = \"1\"\n\n[s.y]\nc = 2\n", edit{"s/x", ""},
			"a = 1\n\n# old\n[s.y]\nc = 2\n",
		},
		"toml changes a list over lines": {
			TOML, "a = [\n  \"x\", # first\n  \"y\",\n]\n", edit{"a", `["x","z","y"]`},
			"a = [\n  \"x\", # first\n  \"z\",\n  \"y\",\n]\n",
		},
		"toml keeps a text over lines over lines": {
			TOML, "a = \"\"\"\nBe \"terse\".\n\"\"\"\nb = 1\n", edit{"a", `"Be \"terse\".\n\tUse C:\\tmp.\n"`},
			"a = \"\"\"\nBe \"terse\".\n\tUse C:\\\\tmp.\n\"\"\"\nb = 1\n",
		},
		"toml keeps a date it does not change": {
			TOML, "[n]\nat = 2026-01-02\nb = 1\n", edit{"n", `{"at":"2026-01-02T00:00:00Z","b":2}`},
			"[n]\nat = 2026-01-02\nb = 2\n",
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			d, err := parse(tt.format, []byte(tt.text))
			if err != nil {
				t.Fatal(err)
			}
			if got := string(tt.edit.apply(t, d).text); got != tt.want {
				t.Errorf("got:\n%s\nwant:\n%s", got, tt.want)
			}
		})
	}
}
