package cli

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/testshim"
)

func agentHome(t *testing.T) *harness {
	t.Helper()
	h := newHarness(t)
	h.build(t, fixture{files: map[string]string{
		".claude/settings.json": "{\n  // mine\n  \"model\": \"opus\",\n}\n",
		".claude/CLAUDE.md":     "# Mine\n",
		".codex/config.toml":    "model = \"gpt\"\n",
		".cursor/mcp.json":      "{}",
		".config/crush/x":       "",
	}})
	schema := fileBody(t, filepath.Join("..", "agentconfig", "testdata", "claude-code.json"))
	writeFile(t, mkdirs(t, filepath.Join(h.agentx, "cache", "schemas"), "claude-code.json"), schema)
	return h
}

func (h *harness) agent(out outcome) jsonEvent {
	h.t.Helper()
	equal(h.t, "exit", out.exit, 0)
	return h.one(out.stdout, "agent")
}

func TestAgentShow(t *testing.T) {
	t.Parallel()
	h := agentHome(t)

	e := h.agent(h.run("--json", "agent", "show", "claude-code"))
	equal(t, "config path", e["config"].(map[string]any)["path"], any(filepath.Join(h.home, ".claude", "settings.json")))
	equal(t, "text", e["instructions"].([]any)[0].(map[string]any)["text"], any("# Mine\n"))
	equal(t, "reads", e["universal"].(map[string]any)["reads"], any(false))

	e = h.agent(h.run("--json", "agent", "show", "cursor"))
	equal(t, "what is in the account", e["account_instructions"], any("User Rules"))
	equal(t, "options in the app", e["options_in_app"], any(true))
	contains(t, "stdout", h.run("agent", "show", "cursor").stdout, "other options are set and kept in the Grok Build app")
	equal(t, "universal", e["universal"], nil)
	equal(t, "making it read the universal file", h.run("agent", "universal", "cursor", "on").exit, exitRefused.exit)

	e = h.agent(h.run("--json", "agent", "show", "crush"))
	equal(t, "known", e["known"], any(false))

	e = h.agent(h.run("--json", "agent", "show", "universal"))
	equal(t, "config", e["config"], nil)
	var readers []string
	for _, r := range e["readers"].([]any) {
		readers = append(readers, r.(map[string]any)["id"].(string))
	}
	alike(t, "readers", readers, []string{"claude-code", "codex"})

	out := h.run("agent", "show", "claude-code")
	contains(t, "stdout", out.stdout, `model  "opus"`)
	equal(t, "an agent not on the machine", h.run("agent", "show", "junie").exit, exitNotFound.exit)
}

func TestAgentSet(t *testing.T) {
	t.Parallel()
	h := agentHome(t)
	file := filepath.Join(h.home, ".claude", "settings.json")
	version := mutationVersion(t, h)

	h.mustRun("agent", "set", "claude-code", "model", "sonnet")
	h.agent(h.runWith(`["Read"]`, "--json", "agent", "set", "claude-code", "allow", "--in", "permissions"))
	equal(t, "the file", fileBody(t, file),
		"{\n  // mine\n  \"model\": \"sonnet\",\n  \"permissions\": {\n    \"allow\": [\n      \"Read\"\n    ]\n  },\n}\n")
	equal(t, "version", mutationVersion(t, h), version+2)
	h.mustRun("agent", "unset", "claude-code", "allow", "--in", "permissions")

	h.mustRun("agent", "set", "codex", "model", "gpt-2")
	contains(t, "a text of an agent without a schema", fileBody(t, filepath.Join(h.home, ".codex", "config.toml")), `model = "gpt-2"`)
	h.mustRun("agent", "set", "codex", "approval_policy", `{"granular":{"rules":true}}`)
	if body := fileBody(t, filepath.Join(h.home, ".codex", "config.toml")); strings.Contains(body, `"{`) {
		t.Errorf("an object was set as a text: %s", body)
	}

	out := h.run("agent", "set", "claude-code", "b", "x", "--in", "a.b")
	equal(t, "exit", out.exit, 0)
	contains(t, "stderr", out.stderr, "warning: a.b is not in the schema")
	contains(t, "the file", fileBody(t, file), `"a.b": {`)

	equal(t, "exit", h.run("agent", "universal", "claude-code", "yes").exit, exitUsage.exit)
	for _, args := range [][]string{
		{"agent", "set", "crush", "model", "x"},
		{"agent", "write", "claude-code", "--base", "absent"},
	} {
		equal(t, "exit", h.run(args...).exit, exitRefused.exit)
	}
	equal(t, "version", mutationVersion(t, h), version+6)
	out = h.run("agent", "set", "claude-code", "permissions", `{"allow":1}`)
	contains(t, "stderr", out.stderr, "warning: permissions \u203a allow takes a list of texts")
}

func TestAgentUniversalWithoutAnAgentThatUsesItsSkills(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{files: map[string]string{".claude/settings.json": "{}"}})
	h.mustRun("agent", "universal", "claude-code", "on")
	e := h.agent(h.run("--json", "agent", "show", "universal"))
	equal(t, "readers", len(e["readers"].([]any)), 1)
}

func TestAgentInstructionsUniversal(t *testing.T) {
	t.Parallel()
	h := agentHome(t)
	h.agent(h.runWith("# All\n", "--json", "agent", "write", "universal", "--base", "absent"))
	h.mustRun("agent", "universal", "codex", "on")
	equal(t, "what Codex reads", fileBody(t, filepath.Join(h.home, ".codex", "AGENTS.md")), "# All\n")

	readers := h.agent(h.run("--json", "agent", "show", "universal"))["readers"].([]any)
	equal(t, "Codex reads it", readers[1].(map[string]any)["universal"].(map[string]any)["reads"], any(true))
	h.mustRun("agent", "universal", "codex", "off")

	file := filepath.Join(h.home, ".codex", "AGENTS.md")
	writeFile(t, file, "# Mine\n")
	equal(t, "exit", h.run("agent", "universal", "codex", "on").exit, exitRefused.exit)
	equal(t, "what Codex still reads", fileBody(t, file), "# Mine\n")
	h.mustRun("agent", "universal", "codex", "on", "--replace")
	equal(t, "what Codex reads instead", fileBody(t, file), "# All\n")
}

func TestAgentHistory(t *testing.T) {
	t.Parallel()
	h := agentHome(t)
	h.mustRun("agent", "set", "codex", "model", "gpt-2")
	writeFile(t, filepath.Join(h.home, ".codex", "config.toml"), "model = \"gpt-3\"\n")
	h.mustRun("agent", "write", "codex", "--base", "absent")

	history := h.agent(h.run("--json", "agent", "show", "codex"))["history"].(map[string]any)
	var got []string
	for _, c := range history["changes"].([]any) {
		c := c.(map[string]any)
		got = append(got, fmt.Sprint(c["by"], " ", c["old"], " ", c["new"], " ", c["new_text"] != nil))
	}
	equal(t, "changes", strings.Join(got, "\n"),
		"<nil> <nil> <nil> true\noutside gpt-2 gpt-3 false\nyou gpt gpt-2 false")
	contains(t, "stdout", h.run("agent", "show", "codex").stdout, `Outside agentx  model`)
}

// Serve notices a change of an agent's file, and its inventory says who made
// it. What a command changed is recorded once.
func TestServeRecordsTheChangesOfAgentsFiles(t *testing.T) {
	t.Parallel()
	h := agentHome(t)
	p := h.serve(t, "--json")
	p.next("inventory")
	last := func(e jsonEvent) (path, by string) {
		for _, c := range e["configurations"].([]any) {
			c := c.(map[string]any)
			if c["id"] == "codex" {
				files := c["files"].(map[string]any)
				if change, ok := files["last_change"].(map[string]any); ok {
					by = change["by"].(string)
				}
				return files["config"].(map[string]any)["path"].(string), by
			}
		}
		return "", ""
	}
	file := filepath.Join(h.home, ".codex", "config.toml")
	writeFile(t, file, "model = \"gpt-3\"\n")
	p.nextMatching("inventory with the outside change", func(e jsonEvent) bool {
		if e["type"] != "inventory" {
			return false
		}
		path, by := last(e)
		return path == file && by == "outside"
	})
	h.mustRun("agent", "set", "codex", "model", "gpt-4")
	p.nextMatching("inventory with the user's change", func(e jsonEvent) bool {
		if e["type"] != "inventory" {
			return false
		}
		_, by := last(e)
		return by == "you"
	})
	equal(t, "exit", p.close(), 0)
	history := h.agent(h.run("--json", "agent", "show", "codex"))["history"].(map[string]any)
	equal(t, "changes", len(history["changes"].([]any)), 2)
}

// It swaps schemaSite, so it is not parallel.
func TestAgentShowFetchesTheOptionsOfTheInstalledVersion(t *testing.T) {
	h := agentHome(t)
	bin := t.TempDir()
	h.env["PATH"] = bin + string(filepath.ListSeparator) + h.env["PATH"]
	testshim.Write(t, filepath.Join(bin, "codex"), "#!/bin/sh\n")
	var asked []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, r.URL.Path+" "+r.Header.Get("If-None-Match"))
		_, release, _ := strings.Cut(r.URL.Path, "/rust-v")
		release, _, _ = strings.Cut(release, "/")
		if release == "9.9.9" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("ETag", `"one"`)
		if r.Header.Get("If-None-Match") == `"one"` {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		fmt.Fprintf(w, `{"properties":{"model":{"type":"string"},"since_%s":{"type":"boolean"}}}`, strings.ReplaceAll(release, ".", "_"))
	}))
	t.Cleanup(srv.Close)
	site := schemaSite
	schemaSite = srv.URL
	t.Cleanup(func() { schemaSite = site })

	options := func(args ...string) string {
		var keys []string
		e := h.agent(h.run(append([]string{"--json", "agent", "show", "codex"}, args...)...))
		for _, o := range e["config"].(map[string]any)["options"].([]any) {
			keys = append(keys, o.(map[string]any)["path"].([]any)[0].(string))
		}
		return strings.Join(keys, " ")
	}
	const path = "/openai/codex/%s/codex-rs/core/config.schema.json "
	equal(t, "before any fetch", options(), "model")
	equal(t, "a codex that prints no version", options("--fetch"), "model since_")
	equal(t, "the same again", options("--fetch"), "model since_")
	testshim.Write(t, filepath.Join(bin, "codex"), "#!/bin/sh\necho codex-cli 1.2.3-alpha.4\n")
	equal(t, "an installed version", options("--fetch"), "model since_1_2_3-alpha_4")
	equal(t, "the same version again", options("--fetch"), "model since_1_2_3-alpha_4")
	testshim.Write(t, filepath.Join(bin, "codex"), "#!/bin/sh\necho codex-cli 9.9.9\n")
	equal(t, "a version without a schema", h.run("agent", "show", "codex", "--fetch").exit, exitSource.exit)
	equal(t, "after it", options(), "model since_1_2_3-alpha_4")
	equal(t, "the requests", strings.Join(asked, "\n"), strings.Join([]string{
		fmt.Sprintf(path, "main"), fmt.Sprintf(path, "main") + `"one"`,
		fmt.Sprintf(path, "rust-v1.2.3-alpha.4"), fmt.Sprintf(path, "rust-v9.9.9"),
	}, "\n"))

	testshim.Write(t, filepath.Join(bin, "codex"), "#!/bin/sh\necho codex-cli 2.0.0\n")
	p := h.serve(t, "--json")
	p.next("inventory")
	p.nextMatching("the inventory after the fetch", func(e jsonEvent) bool { return e["type"] == "inventory" })
	equal(t, "what serve fetched", options(), "model since_2_0_0")
	equal(t, "exit", p.close(), 0)
}
