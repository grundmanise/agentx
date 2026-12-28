package cli

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func agentHome(t *testing.T) *harness {
	t.Helper()
	h := newHarness(t)
	h.build(t, fixture{files: map[string]string{
		".claude/settings.json": "{\n  // mine\n  \"model\": \"opus\",\n}\n",
		".claude/CLAUDE.md":     "# Mine\n",
		".codex/config.toml":    "model = \"gpt\"\n",
		".cursor/mcp.json":      "{}",
	}})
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
	h.agent(h.runWith(`["Read"]`, "--json", "agent", "set", "claude-code", "permissions.allow"))
	equal(t, "the file", fileBody(t, file),
		"{\n  // mine\n  \"model\": \"sonnet\",\n  \"permissions\": {\n    \"allow\": [\n      \"Read\"\n    ]\n  },\n}\n")
	equal(t, "version", mutationVersion(t, h), version+2)
	h.mustRun("agent", "unset", "claude-code", "permissions.allow")

	h.mustRun("agent", "set", "codex", "approval_policy", `{"granular":{"rules":true}}`)
	if body := fileBody(t, filepath.Join(h.home, ".codex", "config.toml")); strings.Contains(body, `"{`) {
		t.Errorf("an object was set as a text: %s", body)
	}

	for _, args := range [][]string{
		{"agent", "set", "claude-code", "mdoel", "x"},
		{"agent", "set", "claude-code", "permissions.allow", "Read"},
		{"agent", "set", "claude-code", "permissions.allow", "3"},
		{"agent", "universal", "claude-code", "yes"},
	} {
		equal(t, "exit", h.run(args...).exit, exitUsage.exit)
	}
	for _, args := range [][]string{
		{"agent", "set", "cursor", "model", "x"},
		{"agent", "write", "claude-code", "--base", "absent"},
	} {
		equal(t, "exit", h.run(args...).exit, exitRefused.exit)
	}
	equal(t, "version", mutationVersion(t, h), version+4)
}

func TestAgentInstructionsUniversal(t *testing.T) {
	t.Parallel()
	h := agentHome(t)
	h.agent(h.runWith("# All\n", "--json", "agent", "write", "universal", "--base", "absent"))
	h.mustRun("agent", "universal", "codex", "on")
	equal(t, "what Codex reads", fileBody(t, filepath.Join(h.home, ".codex", "AGENTS.md")), "# All\n")

	readers := h.agent(h.run("--json", "agent", "show", "universal"))["readers"].([]any)
	equal(t, "Codex reads it", readers[1].(map[string]any)["universal"].(map[string]any)["reads"], any(true))
}

// sessionEdit writes what Claude Code logs of an edit of the file at path
// that ends now, and the text the edit gives the file.
func (h *harness) sessionEdit(path, text string) {
	h.t.Helper()
	line := func(at time.Time, content string) string {
		return fmt.Sprintf(`{"timestamp":%q,"sessionId":"s1","cwd":%q,"message":{"content":[%s]}}`+"\n", at.UTC().Format(time.RFC3339Nano), h.home, content)
	}
	logs := filepath.Join(h.home, ".claude", "projects", "p")
	if err := os.MkdirAll(logs, 0o755); err != nil {
		h.t.Fatal(err)
	}
	log := line(time.Now(), fmt.Sprintf(`{"type":"tool_use","id":"t1","name":"Edit","input":{"file_path":%q}}`, path)) +
		`{"type":"custom-title","customTitle":"Tidy up"}` + "\n"
	write := func(path, text string) {
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			h.t.Fatal(err)
		}
	}
	write(filepath.Join(logs, "s1.jsonl"), log)
	write(path, text)
	write(filepath.Join(logs, "s1.jsonl"), log+line(time.Now(), `{"type":"tool_result","tool_use_id":"t1"}`))
}

func TestAgentHistory(t *testing.T) {
	t.Parallel()
	h := agentHome(t)
	h.mustRun("agent", "set", "codex", "model", "gpt-2")
	h.sessionEdit(filepath.Join(h.home, ".codex", "config.toml"), "model = \"gpt-3\"\n")
	h.mustRun("agent", "write", "codex", "--base", "absent")

	history := h.agent(h.run("--json", "agent", "show", "codex"))["history"].(map[string]any)
	var got []string
	for _, c := range history["changes"].([]any) {
		c := c.(map[string]any)
		got = append(got, fmt.Sprint(c["by"], " ", c["agent"], " ", c["title"], " ", c["old"], " ", c["new"], " ", c["new_text"] != nil))
	}
	equal(t, "changes", strings.Join(got, "\n"),
		"you <nil> <nil> <nil> <nil> true\nagent claude-code Tidy up gpt-2 gpt-3 false\nyou <nil> <nil> gpt gpt-2 false")
	contains(t, "stdout", h.run("agent", "show", "codex").stdout, `Claude Code (Tidy up)  model`)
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
	h.sessionEdit(file, "model = \"gpt-3\"\n")
	p.nextMatching("inventory with the agent's change", func(e jsonEvent) bool {
		if e["type"] != "inventory" {
			return false
		}
		path, by := last(e)
		return path == file && by == "agent"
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
