package cli

import (
	"fmt"
	"path/filepath"
	"strings"
	"testing"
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
	h.mustRun("agent", "universal", "codex", "off")
	equal(t, "what Codex reads again", fileBody(t, file), "# Mine\n")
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
		"you <nil> <nil> true\noutside gpt-2 gpt-3 false\nyou gpt gpt-2 false")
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
