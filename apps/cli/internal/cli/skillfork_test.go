package cli

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

// TestSkillForkConvertsManagedSkills forks two managed skills in their
// place, one as it was installed and one edited beside a file the system
// file list names. Each import branch becomes the fork's: the tip is a
// creation commit of its own, with a new fork id, whose parent is the
// import and whose tree is the import's for the unedited skill and holds
// exactly the edit for the other. The library directory moved, the ignored
// file with it, into the worktree, whose status is clean, and the library
// holds a relative symlink to it; every placement is as it was, and the
// fork reads current, with the upstream it came from.
// The update candidate a check pinned stays; the upstream-removed marker
// goes.
func TestSkillForkConvertsManagedSkills(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--name", "beta")
	imports := map[string]string{"alpha": h.ref(lineage.ManagedRef("alpha")), "beta": h.ref(lineage.ManagedRef("beta"))}
	h.storeGit("update-ref", lineage.CandidateRef("alpha"), imports["beta"])
	h.storeGit("update-ref", lineage.UpstreamRemovedRef("alpha"), imports["beta"])
	writeFile(t, filepath.Join(h.library, "beta", "SKILL.md"), skill("beta", "The second skill, edited"))
	writeFile(t, filepath.Join(h.library, "beta", ".DS_Store"), "finder\n")
	placed := func(client, name string) string {
		target, _ := os.Readlink(filepath.Join(h.home, client, "skills", name))
		return target
	}
	for _, name := range []string{"alpha", "beta"} {
		before := h.listed(name)
		out := h.run("--json", "skill", "fork", name)
		equal(t, name+": exit", out.exit, 0)
		ev := h.librarySkill(out.stdout, name)
		equal(t, name+": kind", ev["kind"], lineage.KindManaged)
		equal(t, name+": state", ev["state"], stateCurrent)
		// It came from where the managed skill came from.
		for key, was := range map[string]string{"upstream": "source", "upstream_subpath": "subpath", "source_hash": "source_hash"} {
			equal(t, name+": "+key, ev[key], before[was])
		}
		if _, err := h.storeGitErr("rev-parse", "--verify", "-q", lineage.ManagedRef(name)); err == nil {
			t.Errorf("%s: the import branch is still there", name)
		}
		tip := h.ref(lineage.ForkRef(name))
		equal(t, name+": the parent", h.storeGit("rev-list", "--parents", "-1", tip), tip+" "+imports[name])
		equal(t, name+": the fork id", ev["fork_id"], h.trailer(tip, lineage.TrailerForkID))
		equal(t, name+": the subject", h.storeGit("log", "-1", "--format=%s", tip), "Fork "+name+" from "+s.url+"/skills/"+name+" at "+short(h.trailer(imports[name], lineage.TrailerHash)))
		root := filepath.Join(h.agentx, "worktrees", name)
		equal(t, name+": git status in the worktree", gitIn(t, h, root, "status", "--porcelain"), "")
		if link, _ := os.Readlink(filepath.Join(h.library, name)); link != "../../../agentx/worktrees/"+name+"/"+name {
			t.Errorf("%s: the library symlink is %q", name, link)
		}
		for _, client := range []string{".claude", ".snowflake/cortex"} {
			equal(t, name+": "+client+"'s placement", placed(client, name), filepath.Join(h.library, name))
		}
		// The skill of the source left the library and one of the user's
		// own entered it.
		if storedInstall(t, h, home.SourceInstall(name, s.url, name)).Removed == "" {
			t.Errorf("%s: no date it left the library as the source's skill", name)
		}
		if storedInstall(t, h, home.HubInstall(name)).Added == "" {
			t.Errorf("%s: no date it entered the library as a fork", name)
		}
	}
	alpha, beta := h.ref(lineage.ForkRef("alpha")), h.ref(lineage.ForkRef("beta"))
	equal(t, "the unedited fork's tree", h.storeGit("rev-parse", alpha+"^{tree}"), h.storeGit("rev-parse", imports["alpha"]+"^{tree}"))
	equal(t, "what the edited fork's creation commit changes", h.storeGit("diff-tree", "-r", "--name-status", imports["beta"], beta), "M\tbeta/SKILL.md")
	if b, err := os.ReadFile(filepath.Join(h.agentx, "worktrees", "beta", "beta", ".DS_Store")); err != nil || string(b) != "finder\n" {
		t.Errorf("the ignored file did not move with the skill: %q, %v", b, err)
	}
	equal(t, "the candidate", h.ref(lineage.CandidateRef("alpha")), imports["beta"])
	if _, err := h.storeGitErr("rev-parse", "--verify", "-q", lineage.UpstreamRemovedRef("alpha")); err == nil {
		t.Error("the upstream-removed marker is still there")
	}
	for _, dir := range []string{h.library, filepath.Join(h.agentx, "worktrees")} {
		equal(t, "what is left beside "+dir, strings.Join(hiddenEntries(t, dir), " "), "")
	}
}

// TestForksOfOneVersionShareTheImport forks one version of a skill on two
// machines, in its place on one and beside it under a new name on the
// other, where the skill also has a copy in one client. The forks have ids
// of their own and the same import as their parent. The fork beside the
// skill writes its name into SKILL.md, keeps the upstream's directory in
// its branch and is placed as the skill is, the copy included, which
// stays as it was. Forked in its place on the second machine too, the
// skill is a third fork of the version, with an id of its own, though its
// name is the first machine's: a publish of one over the other is refused,
// see TestPublishRefusesADifferentFork.
func TestForksOfOneVersionShareTheImport(t *testing.T) {
	t.Parallel()
	a, s := installHarness(t)
	b, _ := installHarness(t)
	for _, h := range []*harness{a, b} {
		h.mustRun("skill", "add", s.url, "--name", "alpha")
	}
	b.mustRun("skill", "place", "alpha", "--to", "cortex", "--copy")
	a.mustRun("skill", "fork", "alpha")
	out := b.mustRun("skill", "fork", "alpha", "--name", "my-alpha")
	contains(t, "the text output", out.stdout, "✓ forked alpha as my-alpha: 4 placements; alpha stays as it was\n")

	tipA, tipB := a.ref(lineage.ForkRef("alpha")), b.ref(lineage.ForkRef("my-alpha"))
	equal(t, "the shared import", b.storeGit("rev-parse", tipB+"^"), a.storeGit("rev-parse", tipA+"^"))
	if idA, idB := a.trailer(tipA, lineage.TrailerForkID), b.trailer(tipB, lineage.TrailerForkID); idA == idB || idB == "" {
		t.Errorf("the fork ids are %q and %q", idA, idB)
	}
	equal(t, "the original", b.ref(lineage.ManagedRef("alpha")), a.storeGit("rev-parse", tipA+"^"))
	equal(t, "the renamed fork's directory", b.storeGit("ls-tree", "--name-only", tipB), "alpha")
	equal(t, "what the rename changes", b.storeGit("diff-tree", "-r", "--name-status", tipB+"^", tipB), "M\talpha/SKILL.md")
	renamed, err := renameFrontmatter([]byte(b.storeGit("cat-file", "blob", tipB+"^:alpha/SKILL.md")+"\n"), "my-alpha")
	if err != nil {
		t.Fatal(err)
	}
	equal(t, "the renamed SKILL.md", b.storeGit("cat-file", "blob", tipB+":alpha/SKILL.md")+"\n", string(renamed))
	contains(t, "the renamed SKILL.md", string(renamed), "name: my-alpha\n")
	ev := b.listed("my-alpha")
	equal(t, "the renamed fork's base hash", ev["source_hash"], b.listed("alpha")["source_hash"])
	modes := map[string]string{}
	for _, p := range ev["placements"].([]any) {
		place := p.(map[string]any)
		modes[place["configuration"].(string)] = place["mode"].(string)
	}
	equal(t, "the renamed fork's placements", fmt.Sprint(modes), fmt.Sprint(map[string]string{"claude-code": modeSymlink, "cortex": modeCopy, "codex": modeLibrary, "gemini-cli": modeLibrary}))
	if info, err := os.Lstat(filepath.Join(b.home, ".snowflake/cortex", "skills", "alpha")); err != nil || !info.IsDir() {
		t.Errorf("the original's copy is not as it was: %v", err)
	}
	if info, err := os.Lstat(filepath.Join(b.library, "alpha")); err != nil || !info.IsDir() {
		t.Errorf("the original's library directory is not as it was: %v", err)
	}

	b.mustRun("skill", "fork", "alpha")
	tipB = b.ref(lineage.ForkRef("alpha"))
	equal(t, "the import of b's alpha", b.storeGit("rev-parse", tipB+"^"), a.storeGit("rev-parse", tipA+"^"))
	if idA, idB := a.trailer(tipA, lineage.TrailerForkID), b.trailer(tipB, lineage.TrailerForkID); idA == idB {
		t.Errorf("both machines' alpha have the fork id %q", idA)
	}
}

// pluginHome gives h's user a plugin called formatter, which provides a
// skill called format to Claude Code and to Codex, and another, linter,
// which provides a skill of the same name to Claude Code alone. Both come
// from the marketplace acme, a GitHub repository; formatter's manifest
// names a repository of its own, linter's none. It returns the
// directories the two Claude Code plugins are installed in.
func pluginHome(t *testing.T, h *harness) []string {
	t.Helper()
	formatter := filepath.Join(h.home, ".claude", "plugins", "cache", "acme", "formatter", "1.0.0")
	linter := filepath.Join(h.home, ".claude", "plugins", "cache", "acme", "linter", "2.0.0")
	writeFile(t, mkdirs(t, filepath.Join(h.home, ".claude", "plugins"), "installed_plugins.json"),
		`{"version": 2, "plugins": {"formatter@acme": [{"installPath": "`+formatter+`", "version": "1.0.0"}], "linter@acme": [{"installPath": "`+linter+`", "version": "2.0.0"}]}}`)
	writeFile(t, filepath.Join(h.home, ".claude", "plugins", "known_marketplaces.json"),
		`{"acme": {"source": {"source": "github", "repo": "acme/plugins"}, "installLocation": "/nowhere"}}`)
	for dir, manifest := range map[string]string{
		formatter: `{"name": "formatter", "version": "1.0.0", "repository": {"type": "git", "url": "git+https://github.com/acme/formatter.git"}}`,
		linter:    `{"name": "linter", "version": "1.0.0"}`,
	} {
		writeFile(t, mkdirs(t, filepath.Join(dir, ".claude-plugin"), "plugin.json"), manifest)
		writeFile(t, mkdirs(t, filepath.Join(dir, "skills", "format"), "SKILL.md"), skill("format", "Format the code with "+filepath.Base(filepath.Dir(dir))))
	}
	codex := filepath.Join(h.home, ".codex", "plugins", "cache", "acme", "formatter", "1.0.0")
	writeFile(t, mkdirs(t, filepath.Join(codex, ".codex-plugin"), "plugin.json"), `{"name": "formatter", "version": "1.0.0"}`)
	writeFile(t, mkdirs(t, filepath.Join(codex, "skills", "format"), "SKILL.md"), skill("format", "Format the code with formatter"))
	writeFile(t, filepath.Join(h.home, ".codex", "config.toml"), "[plugins.\"formatter@acme\"]\nenabled = true\n")
	return []string{formatter, linter, codex}
}

// TestSkillForkOfAPluginSkill forks a skill two plugins provide under one
// name: the bare name is not found, since a plugin's skill is named
// <plugin>:<skill> alone.
// The fork is a branch of its own, placed into the configuration that
// has the plugin, and the text output names the configurations that now
// see more than one skill of the name: those with the plugin that have the fork,
// placed or read through the library. With the one configuration that
// has the plugin disabled, the fork has no placement. Every plugin
// directory is left byte for byte as it was. The history of each fork
// says where it came from: the plugin, its marketplace, the original
// skill's name under a new name too, and the URL of the plugin's
// repository, else of its marketplace.
func TestSkillForkOfAPluginSkill(t *testing.T) {
	t.Parallel()
	h, _ := installHarness(t)
	plugins := pluginHome(t, h)
	before := map[string]string{}
	for _, dir := range plugins {
		before[dir], _ = home.Fingerprint(dir)
	}
	out := h.run("--json", "skill", "fork", "format")
	equal(t, "a bare name: exit", out.exit, exitNotFound.exit)
	contains(t, "a bare name: hint", h.one(out.stdout, "error")["hint"].(string), "name a plugin's skill as <plugin>:<skill>")

	out = h.run("skill", "fork", "formatter:format")
	equal(t, "exit", out.exit, 0)
	contains(t, "the text output", out.stdout, "• claude-code, codex now see more than one skill named format; rename the fork with 'agentx skill rename format <new>' to keep them apart\n")
	tip := h.ref(lineage.ForkRef("format"))
	equal(t, "the history", h.storeGit("rev-list", lineage.ForkRef("format")), tip)
	equal(t, "the subject", h.storeGit("log", "-1", "--format=%s", tip), "Fork format from plugin formatter")
	if target, _ := os.Readlink(filepath.Join(h.home, ".claude", "skills", "format")); target != filepath.Join(h.library, "format") {
		t.Errorf("claude-code's placement points at %q", target)
	}
	for _, dir := range plugins {
		if after, _ := home.Fingerprint(dir); after != before[dir] {
			t.Errorf("the plugin directory %s changed", dir)
		}
	}
	h.mustRun("config", "disable", "claude-code")
	text := h.mustRun("skill", "fork", "linter:format", "--name", "lint-format")
	contains(t, "the text output", text.stdout, "✓ forked format from plugin linter as lint-format: 0 placements; the plugin's copy stays as it was\n")
	for name, want := range map[string]map[string]any{
		"format":      {"kind": "plugin", "skill": "format", "plugin": "formatter", "marketplace": "acme", "url": "https://github.com/acme/formatter"},
		"lint-format": {"kind": "plugin", "skill": "format", "plugin": "linter", "marketplace": "acme", "url": "https://github.com/acme/plugins"},
	} {
		events := h.eventsOfType(h.mustRun("--json", "skill", "history", name).stdout, "history")
		equal(t, name+": the creation commit's origin", fmt.Sprint(events[len(events)-1]["origin"]), fmt.Sprint(want))
	}
}

// TestSkillForkOfAFork forks a fork, which only a new name can do: with
// no name or its own it is refused, and so is one whose edits leave
// SKILL.md no frontmatter to write the new name into, recording nothing.
// An edit not yet published is recorded
// on the fork's branch first, over a commit made with git in its
// worktree, and the new fork's branch starts at that tip, so its history
// and the edit are kept in both, with a creation commit of its own that
// writes the new name and leaves out the file the commit made with git
// put beside the skill directory, and the new fork reads the upstream its
// source came from and goes where its source is.
func TestSkillForkOfAFork(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha")
	h.mustRun("skill", "fork", "alpha")
	refuses := func(what string, args []string, st status, says string) {
		t.Helper()
		out := h.run(append([]string{"--json", "skill", "fork"}, args...)...)
		equal(t, what+": exit", out.exit, st.exit)
		contains(t, what+": error", h.one(out.stdout, "error")["message"].(string), says)
	}
	refuses("no new name", []string{"alpha"}, exitRefused, "alpha is already a hub skill")
	refuses("its own name", []string{"alpha", "--name", "alpha"}, exitRefused, "the fork is already called alpha")
	root := filepath.Join(h.agentx, "worktrees", "alpha")
	writeFile(t, filepath.Join(root, "README.md"), "beside\n")
	gitIn(t, h, root, "add", "README.md")
	gitIn(t, h, root, "-c", "user.name=Grace Hopper", "-c", "user.email=grace@example.com", "commit", "-q", "-m", "Beside the skill")
	// A fork refused for what the edits hold records none of them.
	skillMD := filepath.Join(h.library, "alpha", "SKILL.md")
	body := fileBody(t, skillMD)
	writeFile(t, skillMD, "---\nname: alpha\n")
	before := h.ref(lineage.ForkRef("alpha"))
	refuses("an unclosed frontmatter", []string{"alpha", "--name", "alpha-two"}, exitRefused, "cannot write the name alpha-two into SKILL.md")
	equal(t, "an unclosed frontmatter: the tip", h.ref(lineage.ForkRef("alpha")), before)
	writeFile(t, skillMD, body)
	writeFile(t, filepath.Join(h.library, "alpha", "notes.md"), "edited\n")

	h.mustRun("skill", "fork", "alpha", "--name", "alpha-two")
	source, tip := h.ref(lineage.ForkRef("alpha")), h.ref(lineage.ForkRef("alpha-two"))
	equal(t, "the parent", h.storeGit("rev-parse", tip+"^"), source)
	equal(t, "what the recorded edit changes", h.storeGit("diff-tree", "--no-commit-id", "--name-only", "-r", source), "alpha/notes.md")
	equal(t, "the edit in the fork", fileBody(t, filepath.Join(h.library, "alpha", "notes.md")), "edited\n")
	equal(t, "the edit in the new fork", fileBody(t, filepath.Join(h.library, "alpha-two", "notes.md")), "edited\n")
	equal(t, "the kept history", h.storeGit("rev-list", "--count", tip), "5")
	if a, b := h.trailer(source+"^^", lineage.TrailerForkID), h.trailer(tip, lineage.TrailerForkID); a == b || b == "" {
		t.Errorf("the fork ids are %q and %q", a, b)
	}
	equal(t, "the origin", h.trailer(tip, lineage.TrailerOriginSkill), "alpha")
	equal(t, "what the creation commit changes", h.storeGit("diff-tree", "-r", "--name-status", source, tip), "D\tREADME.md\nM\talpha/SKILL.md")
	contains(t, "SKILL.md", h.storeGit("cat-file", "blob", tip+":alpha/SKILL.md"), "name: alpha-two\n")
	equal(t, "the base hash", h.listed("alpha-two")["source_hash"], h.listed("alpha")["source_hash"])
	for _, client := range []string{".claude", ".snowflake/cortex"} {
		if target, _ := os.Readlink(filepath.Join(h.home, client, "skills", "alpha-two")); target != filepath.Join(h.library, "alpha-two") {
			t.Errorf("%s's placement points at %q", client, target)
		}
	}
	equal(t, "git status in the new worktree", gitIn(t, h, filepath.Join(h.agentx, "worktrees", "alpha-two"), "status", "--porcelain"), "")
}

// TestSkillForkRefusals refuses, in one home and changing nothing, a skill
// nothing provides, an unmanaged one, which is sent to agentx skill import, a
// name another branch holds, a library entry that is a symlink of the
// user's, a worktree path that is taken, a skill holding a repository git
// would record as a link, a skill that is itself a repository, which its
// own .gitignore naming .git does not let move, and a skill whose update
// left a merge pending, which is asked about before anything is committed.
func TestSkillForkRefusals(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--name", "beta")
	writeFile(t, mkdirs(t, filepath.Join(h.library, "beta", "vendor", ".git"), "HEAD"), "ref: refs/heads/main\n")
	// Three more managed skills, each with a branch of its own at beta's
	// import: what refuses them is asked before their content is read.
	for _, name := range []string{"gamma", "held", "cloned"} {
		h.storeGit("update-ref", lineage.ManagedRef(name), h.ref(lineage.ManagedRef("beta")))
	}
	writeFile(t, mkdirs(t, filepath.Join(h.home, "mine", "gamma"), "SKILL.md"), skill("gamma", "Mine"))
	if err := os.Symlink(filepath.Join(h.home, "mine", "gamma"), filepath.Join(h.library, "gamma")); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(h.agentx, "worktrees", "held"), 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(t, mkdirs(t, filepath.Join(h.library, "held"), "SKILL.md"), skill("held", "Held"))
	writeFile(t, mkdirs(t, filepath.Join(h.library, "cloned"), "SKILL.md"), skill("cloned", "A clone"))
	writeFile(t, mkdirs(t, filepath.Join(h.library, "cloned", ".git"), "HEAD"), "ref: refs/heads/main\n")
	writeFile(t, filepath.Join(h.library, "cloned", ".gitignore"), ".git\n")
	writeFile(t, mkdirs(t, filepath.Join(h.library, "loose"), "SKILL.md"), skill("loose", "No branch records it"))
	refs := h.storeGit("for-each-ref")
	for _, tc := range []struct {
		args []string
		exit status
		says string
	}{
		{[]string{"nothing"}, exitNotFound, `neither the library nor any plugin holds a skill called "nothing"`},
		{[]string{"loose", "--name", "tight"}, exitRefused, "loose is not managed by agentx, so it cannot be forked"},
		{[]string{"alpha", "--name", "beta"}, exitRefused, "the store already holds beta as a skill of a shared source"},
		{[]string{"gamma"}, exitRefused, "is a symlink to"},
		{[]string{"held"}, exitRefused, "worktrees/held already exists"},
		{[]string{"beta"}, exitRefused, "beta holds a Git repository at vendor/.git"},
		{[]string{"cloned"}, exitRefused, "cloned has a Git repository"},
	} {
		out := h.run(append([]string{"--json", "skill", "fork"}, tc.args...)...)
		equal(t, strings.Join(tc.args, " ")+": exit", out.exit, tc.exit.exit)
		e := h.one(out.stdout, "error")
		contains(t, strings.Join(tc.args, " ")+": error", e["message"].(string), tc.says)
		if tc.args[0] == "loose" {
			equal(t, "an unmanaged skill: hint", e["hint"], "import it first with 'agentx skill import loose'")
		}
	}
	if err := os.MkdirAll(filepath.Join(h.agentx, "merges", "alpha"), 0o755); err != nil {
		t.Fatal(err)
	}
	objects := h.storeGit("count-objects")
	out := h.run("--json", "skill", "fork", "alpha", "--name", "my-alpha")
	equal(t, "a merge pending: exit", out.exit, exitPendingMerge.exit)
	contains(t, "a merge pending", h.one(out.stdout, "error")["message"].(string), "alpha has a merge with its update pending, so it cannot be forked")
	equal(t, "the objects", h.storeGit("count-objects"), objects)
	equal(t, "the refs", h.storeGit("for-each-ref"), refs)
	if entries, _ := os.ReadDir(filepath.Join(h.agentx, "worktrees")); len(entries) != 1 {
		t.Errorf("a refused fork left %d entries in the worktrees directory, want the one the test made", len(entries))
	}
}

// renameCases are renameFrontmatter's edge cases.
var renameCases = []struct {
	name, md, want string
	err            error
}{
	{"a plain value", "---\nname: alpha\ndescription: d\n---\n# alpha\n", "---\nname: my-alpha\ndescription: d\n---\n# alpha\n", nil},
	{"a quoted value and a comment", "---\n# top\nname: \"alpha\" # old\ndescription: d\n---\n", "---\n# top\nname: my-alpha\ndescription: d\n---\n", nil},
	{"a value over several lines", "---\nname: >\n  alpha\n  skill\ndescription: d\n---\n", "---\nname: my-alpha\ndescription: d\n---\n", nil},
	{"a nested name is kept", "---\nmetadata:\n  name: x\nname: alpha\n---\n", "---\nmetadata:\n  name: x\nname: my-alpha\n---\n", nil},
	{"a key that starts with name", "---\nnamespace: x\n---\n", "---\nname: my-alpha\nnamespace: x\n---\n", nil},
	{"CRLF line endings", "---\r\nname: alpha\r\ndescription: d\r\n---\r\n", "---\r\nname: my-alpha\r\ndescription: d\r\n---\r\n", nil},
	{"no name key", "---\ndescription: d\n---\nbody\n", "---\nname: my-alpha\ndescription: d\n---\nbody\n", nil},
	{"no frontmatter", "# alpha\n", "---\nname: my-alpha\n---\n# alpha\n", nil},
	{"an empty file", "", "---\nname: my-alpha\n---\n", nil},
	{"a duplicate key", "---\nname: a\nname: b\n---\n", "---\nname: my-alpha\n---\n", nil},
	{"a closing line with blanks after it", "---\nname: a\n--- \n", "---\nname: my-alpha\n--- \n", nil},
	{"a block that is not closed", "---\nname: a\n", "", errUnclosedFrontmatter},
	{"bytes that are not UTF-8", "---\nname: \xff\n---\n", "", errNotText},
}

func TestRenameFrontmatter(t *testing.T) {
	t.Parallel()
	for _, tc := range renameCases {
		got, err := renameFrontmatter([]byte(tc.md), "my-alpha")
		if err != tc.err || string(got) != tc.want {
			t.Errorf("%s: renameFrontmatter = %q, %v, want %q, %v", tc.name, got, err, tc.want, tc.err)
		}
	}
	// A name YAML would read as something other than a string is quoted.
	if got, _ := renameFrontmatter([]byte("---\nname: a\n---\n"), "null"); string(got) != "---\nname: \"null\"\n---\n" {
		t.Errorf("a name YAML reads as null is written %q", got)
	}
	got, _ := renameFrontmatter([]byte("---\nname: >-\n  a\n  b\ndescription: d\n---\n"), "my-alpha")
	if name, description, err := scan.SkillFrontmatter(string(got)); name != "my-alpha" || description != "d" || err != nil {
		t.Errorf("the scan reads the rewritten frontmatter as %q, %q, %v", name, description, err)
	}
}

// TestPluginOccurrence picks the plugin's skill <plugin>:<skill> names among
// what a scan found, and finds no bare name, which is no plugin's.
func TestPluginOccurrence(t *testing.T) {
	t.Parallel()
	inventory := scan.Inventory{Configurations: []scan.Configuration{{ID: "claude-code", SkillDirs: []string{"/u/skills"}}}}
	plugin := func(name, config, path string) scan.Plugin {
		p := scan.Plugin{PhysicalID: "plugin:" + config + ":" + name, LogicalID: "plugin:" + name, Name: name, Configuration: config, Path: path}
		inventory.Plugins = append(inventory.Plugins, p)
		return p
	}
	skill := func(origin scan.SkillOrigin, paths []string, plugins ...scan.Plugin) {
		node := scan.Skill{PhysicalID: "skill:" + paths[0], Origin: origin}
		for _, path := range paths {
			node.Placements = append(node.Placements, scan.Placement{Path: path, ResolvedPath: path})
		}
		for _, p := range plugins {
			inventory.Edges = append(inventory.Edges, scan.Edge{From: p.PhysicalID, To: node.PhysicalID})
		}
		inventory.Skills = append(inventory.Skills, node)
	}
	inPlugin := func(name string) scan.SkillOrigin {
		return scan.SkillOrigin{Kind: scan.OriginPlugin, Plugin: "plugin:" + name}
	}
	skill(inPlugin("fmt"), []string{"/c/fmt/skills/format", "/a/fmt/skills/format"}, plugin("fmt", "codex", "/c/fmt"), plugin("fmt", "claude-code", "/a/fmt"))
	skill(inPlugin("lint"), []string{"/a/lint/skills/check"}, plugin("lint", "claude-code", "/a/lint"))
	skill(scan.SkillOrigin{Kind: scan.OriginMachine}, []string{"/u/skills/check"})
	skill(inPlugin("style"), []string{"/a/style/skills/check"}, plugin("style", "claude-code", "/a/style"))
	for _, tc := range []struct {
		arg, path string
		exit      int
	}{
		{"format", "", exitNotFound.exit},
		{"fmt:format", "/a/fmt/skills/format", 0},
		{"check", "", exitNotFound.exit},
		{"lint:check", "/a/lint/skills/check", 0},
		{"lint:format", "", exitNotFound.exit},
	} {
		o, err := pluginOccurrence(inventory, tc.arg)
		code := 0
		if f := (*failure)(nil); errors.As(err, &f) {
			code = f.status.exit
		}
		if code != tc.exit || o.Path != tc.path {
			t.Errorf("%s: pluginOccurrence = %q, exit %d, want %q, exit %d", tc.arg, o.Path, code, tc.path, tc.exit)
		}
	}
}

// forkChildEnv marks the process TestSkillForkRecoversWhereItWasKilled and
// TestAdoptRecoversWhereItWasKilled start, which runs the command line it
// holds, its words separated by spaces, and is killed part way.
const forkChildEnv = "AGENTX_TEST_FORK_CHILD"

// TestForkChildProcess is not a test: it is the body of that process. It
// does nothing when the variable that marks it is not set.
func TestForkChildProcess(t *testing.T) {
	line := os.Getenv(forkChildEnv)
	if line == "" {
		t.Skip("not the skill fork child process")
	}
	os.Exit(Run(context.Background(), strings.Fields(line), processEnv(), strings.NewReader(""), os.Stdout, os.Stderr))
}

// TestSkillForkRecoversWhereItWasKilled kills a fork of a managed skill in
// its place with SIGKILL at two of its boundaries: once its journal is on
// disk and before anything was applied, and right after git added the
// worktree. Every boundary between is the journal's, which
// home.TestConversionRecoversFromEveryBoundary replays without git. The
// next command finishes it, and the skill's directory, which only moved,
// is in the worktree with its edit and its ignored file.
func TestSkillForkRecoversWhereItWasKilled(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, script string
	}{
		{"once the journal is on disk", `
for f in %MUTATIONS%/*.json; do
	if [ -e "$f" ]; then
		kill -9 $PPID
		exit 1
	fi
done
exec %GIT% "$@"
`},
		{"after the worktree was added", `
case " $* " in
*" worktree add "*)
	%GIT% "$@"
	kill -9 $PPID
	exit 1 ;;
esac
exec %GIT% "$@"
`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			h, s := installHarness(t)
			h.mustRun("skill", "add", s.url, "--name", "alpha")
			writeFile(t, filepath.Join(h.library, "alpha", "notes.md"), "my notes\n")
			writeFile(t, filepath.Join(h.library, "alpha", ".DS_Store"), "finder\n")
			out := killedChild(t, h, "TestForkChildProcess", forkChildEnv, "skill fork alpha", tc.script)
			_, kinds := journalKinds(t, h)
			equal(t, "the journal's steps", kinds, "ref, ref, worktree, move, link")
			if got := h.run("config", "set", "label", "recovered"); got.exit != 0 {
				t.Fatalf("the command after the killed fork: exit %d\n%s\nthe killed run:\n%s", got.exit, got.stderr, out)
			}
			equal(t, "journals after recovery", journalCount(t, h), 0)
			root := filepath.Join(h.agentx, "worktrees", "alpha")
			if !home.WorktreeAt(root, "skills/alpha") {
				t.Error("the worktree is not on the branch after recovery")
			}
			if _, err := h.storeGitErr("rev-parse", "--verify", "-q", lineage.ManagedRef("alpha")); err == nil {
				t.Error("the import branch is still there")
			}
			equal(t, "git status in the worktree", gitIn(t, h, root, "status", "--porcelain"), "")
			for file, want := range map[string]string{"notes.md": "my notes\n", ".DS_Store": "finder\n"} {
				if b, err := os.ReadFile(filepath.Join(h.library, "alpha", file)); err != nil || string(b) != want {
					t.Errorf("%s through the library symlink is %q, %v", file, b, err)
				}
			}
			equal(t, "kind", h.listed("alpha")["kind"], lineage.KindManaged)
		})
	}
}

// TestAdoptRecoversWhereItWasKilled kills, right after git added the
// worktree, the adoption of a skill two clients hold the same directory
// of. Every other boundary is the journal's, which
// home.TestAdoptionRecoversFromEveryBoundary replays without git. The next
// command finishes it: the first directory, which only moved, is in the
// worktree, the other is gone, and both clients have the library's
// symlink.
func TestAdoptRecoversWhereItWasKilled(t *testing.T) {
	t.Parallel()
	h, _ := installHarness(t)
	for _, client := range []string{".claude", ".snowflake/cortex"} {
		writeFile(t, mkdirs(t, filepath.Join(h.home, client, "skills", "jot"), "SKILL.md"), skill("jot", "Jot things down"))
	}
	out := killedChild(t, h, "TestForkChildProcess", forkChildEnv, "skill import jot", `
case " $* " in
*" worktree add "*)
	%GIT% "$@"
	kill -9 $PPID
	exit 1 ;;
esac
exec %GIT% "$@"
`)
	_, kinds := journalKinds(t, h)
	equal(t, "the journal's steps", kinds, "ref, worktree, move, link, link, remove, link")
	if got := h.run("config", "set", "label", "recovered"); got.exit != 0 {
		t.Fatalf("the command after the killed adoption: exit %d\n%s\nthe killed run:\n%s", got.exit, got.stderr, out)
	}
	equal(t, "journals after recovery", journalCount(t, h), 0)
	if !home.WorktreeAt(filepath.Join(h.agentx, "worktrees", "jot"), "skills/jot") {
		t.Error("the worktree is not on the branch after recovery")
	}
	for _, client := range []string{".claude", ".snowflake/cortex"} {
		if target, _ := os.Readlink(filepath.Join(h.home, client, "skills", "jot")); target != filepath.Join(h.library, "jot") {
			t.Errorf("%s's placement points at %q", client, target)
		}
		equal(t, "what is left in "+client, strings.Join(hiddenEntries(t, filepath.Join(h.home, client, "skills")), " "), "")
	}
	equal(t, "SKILL.md through the library symlink", fileBody(t, filepath.Join(h.library, "jot", "SKILL.md")), skill("jot", "Jot things down"))
	equal(t, "kind", h.listed("jot")["kind"], lineage.KindManaged)
}
