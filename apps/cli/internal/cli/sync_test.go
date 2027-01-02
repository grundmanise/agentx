package cli

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// twoMachines are machines that save their setups to one empty repository.
func twoMachines(t *testing.T) (work, home *harness, repo string) {
	t.Helper()
	repo = filepath.Join(t.TempDir(), "setup.git")
	if out, err := exec.Command("git", "init", "--quiet", "--bare", repo).CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	work, home = newHarness(t), newHarness(t)
	for name, h := range map[string]*harness{"work": work, "home": home} {
		h.env["AGENTX_HOSTNAME"] = name
	}
	return work, home, repo
}

func (h *harness) put(rel, text string) {
	h.t.Helper()
	path := filepath.Join(h.home, rel)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		h.t.Fatal(err)
	}
	writeFile(h.t, path, text)
}

func (h *harness) at(rel string) string { return readText(h.t, filepath.Join(h.home, rel)) }

// setupOf is what the machine is set up with, but for its own name and
// paths.
func (h *harness) setupOf(name string) string {
	h.t.Helper()
	file := filepath.Join(h.t.TempDir(), name+".json")
	h.mustRun("sync", "export", file)
	return strings.ReplaceAll(readText(h.t, file), h.home, "~")
}

func TestSyncAppliesTheSetupOfAnotherMachineAndGoesBack(t *testing.T) {
	t.Parallel()
	work, home, repo := twoMachines(t)
	work.build(t, fixture{dirs: []string{".claude", ".copilot", ".codex"}})
	home.build(t, fixture{dirs: []string{".claude", ".copilot"}})
	home.mustRun("machine", "reset-id")
	s, _, _ := work.standardSource(true)

	work.mustRun("skill", "add", s.url, "--all")
	work.mustRun("skill", "remove", "alpha", "--from", "github-copilot")
	writeFile(t, filepath.Join(work.library, "beta", "SKILL.md"), "---\nname: beta\ndescription: edited\n---\n")
	work.mustRun("skill", "new", "own-notes")
	writeFile(t, filepath.Join(work.library, "own-notes", "extra.md"), "more\n")
	work.mustRun("set", "create", "Daily", "alpha", "own-notes")
	work.put(".agents/AGENTS.md", "Be brief.\n")
	work.put(".claude/CLAUDE.md", "See "+work.home+"/notes.\n")
	work.put(".claude/settings.json", "{\n  // mine\n  \"model\": \"opus\",\n}\n")
	work.put(".claude.json", `{"userID": "work-user", "mcpServers": {"db": {"command": "`+work.home+`/bin/db", "env": {"KEY": "k-123"}}}}`)
	work.put(".codex/config.toml", "model = \"gpt\"\n")
	if err := os.Symlink(filepath.Join(work.home, ".agents/AGENTS.md"), filepath.Join(work.home, ".copilot/copilot-instructions.md")); err != nil {
		t.Fatal(err)
	}

	home.mustRun("skill", "new", "only-home")
	home.put(".claude/CLAUDE.md", "Home.\n")
	home.put(".claude/rules/old.md", "Old rule.\n")
	home.put(".claude.json", "{\n  \"userID\": \"home-user\",\n  \"projects\": {\"a\": 1}\n}\n")
	before := home.setupOf("before")

	work.mustRun("sync", "connect", repo)
	home.mustRun("sync", "connect", repo)
	machines := home.one(home.mustRun("--json", "sync", "list").stdout, "sync")["machines"].([]any)
	equal(t, "machines", len(machines), 2)
	equal(t, "this machine first", machines[0].(map[string]any)["label"], "home")

	out := home.mustRun("--json", "sync", "apply", "work", "--yes")
	for _, ch := range home.eventsOfType(out.stdout, "setup_change") {
		if ch["action"] == setupSkipped {
			equal(t, "the agent that is not here", ch["name"], "Codex")
		}
	}
	equal(t, "the library", names(t, home.library), "alpha beta only-home own-notes")
	equal(t, "the edit", readText(t, filepath.Join(home.library, "beta", "SKILL.md")), readText(t, filepath.Join(work.library, "beta", "SKILL.md")))
	equal(t, "the file of an own skill", readText(t, filepath.Join(home.library, "own-notes", "extra.md")), "more\n")
	_, err := os.Lstat(filepath.Join(home.home, ".copilot/skills/alpha"))
	equal(t, "alpha is not in Copilot", os.IsNotExist(err), true)
	equal(t, "instructions", home.at(".claude/CLAUDE.md"), "See "+home.home+"/notes.\n")
	equal(t, "configuration", home.at(".claude/settings.json"), work.at(".claude/settings.json"))
	equal(t, "the symlink to the universal file", home.at(".copilot/copilot-instructions.md"), "Be brief.\n")
	_, err = os.Lstat(filepath.Join(home.home, ".claude/rules/old.md"))
	equal(t, "a rule the other machine lacks", os.IsNotExist(err), true)
	state := home.at(".claude.json")
	contains(t, "its own sign-in", state, `"userID": "home-user"`)
	contains(t, "the servers", state, home.home+"/bin/db")
	contains(t, "the sets", home.mustRun("set", "list").stdout, "own-notes")
	equal(t, "its own name", home.one(home.mustRun("--json", "machine").stdout, "machine")["label"], "home")

	again := home.mustRun("--json", "sync", "apply", "work", "--yes")
	for _, ch := range home.eventsOfType(again.stdout, "setup_change") {
		equal(t, "a second apply changes nothing", ch["action"], setupSkipped)
	}
	home.mustRun("sync", "undo", "--yes")
	equal(t, "the setup after an undo", home.setupOf("undone"), before)
	home.mustRun("sync", "undo", "--yes")
	equal(t, "the library after another undo", names(t, home.library), "alpha beta only-home own-notes")
	equal(t, "the instructions after another undo", home.at(".claude/CLAUDE.md"), "See "+home.home+"/notes.\n")
}

func TestSyncSavesOnlyWhatChanged(t *testing.T) {
	t.Parallel()
	h, _, repo := twoMachines(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	h.mustRun("sync", "connect", repo)
	contains(t, "nothing changed", h.mustRun("sync", "save").stdout, "up to date")
	h.put(".claude/CLAUDE.md", "Be brief.\n")
	contains(t, "a change", h.mustRun("sync", "save").stdout, "saved")
	out, err := exec.Command("git", "--git-dir="+repo, "rev-list", "--count", "--all").CombinedOutput()
	if err != nil {
		t.Fatal(err)
	}
	equal(t, "saves", strings.TrimSpace(string(out)), "2")
}

func TestSyncRefusals(t *testing.T) {
	t.Parallel()
	h, _, repo := twoMachines(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s, _, _ := h.standardSource(true)
	h.mustRun("source", "add", s.url)
	file := func(name, text string) string {
		path := filepath.Join(t.TempDir(), name)
		writeFile(t, path, text)
		return path
	}
	good := filepath.Join(t.TempDir(), "setup.json")
	h.mustRun("sync", "export", good)
	escapes := strings.Replace(readText(t, good), `"skills": []`,
		`"skills": [{"name": "x", "kind": "unmanaged", "placements": [], "files": [{"path": "../../y", "text": "z"}]}]`, 1)
	for _, tc := range []struct {
		name string
		args []string
		exit int
		why  string
	}{
		{"save before connect", []string{"save"}, 6, "no repository is connected"},
		{"a source", []string{"connect", s.url}, 6, "is a source of skills"},
		{"undo before apply", []string{"undo", "--yes"}, 5, "nothing to undo"},
		{"without an answer", []string{"import", good}, 6, "needs --yes"},
		{"another document", []string{"import", file("other.json", `{"schema_version": 9}`), "--yes"}, 6, "schema version"},
		{"a file outside its skill", []string{"import", file("escapes.json", escapes), "--yes"}, 6, "no file of a skill"},
	} {
		out := h.run(append([]string{"sync"}, tc.args...)...)
		equal(t, tc.name+": exit", out.exit, tc.exit)
		contains(t, tc.name, out.stderr, tc.why)
	}
	h.mustRun("sync", "connect", repo)
	again := h.run("sync", "connect", repo)
	contains(t, "connect twice", again.stderr, "already saves")
	contains(t, "an unknown machine", h.run("sync", "apply", "nobody", "--yes").stderr, "no machine called nobody")
}

func TestSyncLeavesAFileItCannotKeep(t *testing.T) {
	t.Parallel()
	from, to, _ := twoMachines(t)
	path := filepath.Join(t.TempDir(), "setup.json")
	from.build(t, fixture{dirs: []string{".codex", ".claude"}})
	to.build(t, fixture{dirs: []string{".codex", ".claude"}})
	from.put(".agents/AGENTS.md", "Be brief.\n")
	if err := os.Symlink(filepath.Join(from.home, ".agents/AGENTS.md"), filepath.Join(from.home, ".codex/AGENTS.md")); err != nil {
		t.Fatal(err)
	}
	large := strings.Repeat("a", 1<<20+1)
	to.put(".codex/AGENTS.md", large)
	to.put(".claude/CLAUDE.md", large)
	from.mustRun("sync", "export", path)
	contains(t, "the report", to.mustRun("sync", "import", path, "--yes").stdout, "larger than 1 MB")
	equal(t, "the file a symlink would replace", len(to.at(".codex/AGENTS.md")), len(large))
	equal(t, "the file the other machine lacks", len(to.at(".claude/CLAUDE.md")), len(large))
}

func TestSyncLeavesFilesNoAgentHas(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	h.put(".claude/CLAUDE.md", "Be brief.\n")
	path := filepath.Join(t.TempDir(), "setup.json")
	h.mustRun("sync", "export", path)
	writeFile(t, path, strings.Replace(readText(t, path), `"path": "CLAUDE.md"`, `"path": "../.zshrc"`, 1))
	contains(t, "the report", h.mustRun("sync", "import", path, "--yes").stdout, "not a file agentx knows")
	_, err := os.Lstat(filepath.Join(h.home, ".zshrc"))
	equal(t, "no file", os.IsNotExist(err), true)
}
