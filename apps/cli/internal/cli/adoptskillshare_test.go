package cli

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/skillshare"
)

// storeEntry is one entry of Skillshare's metadata store, written as that
// tool writes it; the fields agentx never reads are left out.
type storeEntry struct {
	Source  string `json:"source"`
	Type    string `json:"type,omitempty"`
	RepoURL string `json:"repo_url,omitempty"`
	Subdir  string `json:"subdir,omitempty"`
	Branch  string `json:"branch,omitempty"`
	Tracked bool   `json:"tracked,omitempty"`
	Kind    string `json:"kind,omitempty"`
	Group   string `json:"group,omitempty"`
}

// skillshareSkills is the folder Skillshare installs into when nothing
// moves it: skills below its base directory under the XDG config home.
func (h *harness) skillshareSkills() string {
	return filepath.Join(h.config, "skillshare", "skills")
}

// writeStore writes Skillshare's store in dir and returns its bytes.
func (h *harness) writeStore(dir string, entries map[string]storeEntry) []byte {
	h.t.Helper()
	return h.writeRecordFile(filepath.Join(dir, skillshare.StoreName), map[string]any{"version": 1, "entries": entries})
}

// skillshareInstall lays a skill out the way Skillshare does: a copy of
// the source's files below its skills folder at key, and, as its default
// merge sync leaves it, a symlink to that copy in the library under the
// flat name.
func skillshareInstall(t *testing.T, h *harness, s *sourceRepo, subpath, key string) {
	t.Helper()
	dir := filepath.Join(h.skillshareSkills(), filepath.FromSlash(key))
	if err := copyTreeTo(filepath.Join(s.work, subpath), dir); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(h.library, 0o755); err != nil {
		t.Fatal(err)
	}
	for _, folder := range []string{h.library, filepath.Join(h.home, ".claude", "skills")} {
		if err := os.MkdirAll(folder, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(dir, filepath.Join(folder, skillshare.LibraryName(key))); err != nil {
			t.Fatal(err)
		}
	}
}

// TestAdoptAgainAfterSkillshareTookTheSkillBack: a Skillshare sync after
// the adoption puts its link back in the library, or removes the directory
// once the skill is uninstalled there, and the source may have moved on.
// Adopting again installs the skill again, moving the branch to the version
// installed, so the adoption is whole afterwards.
func TestAdoptAgainAfterSkillshareTookTheSkillBack(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("skills", true)
	s.skill("skills/alpha", "alpha", "The first skill", nil)
	s.skill("skills/beta", "beta", "The second skill", nil)
	s.commit("two skills")
	skillshareInstall(t, h, s, "skills/alpha", "alpha")
	skillshareInstall(t, h, s, "skills/beta", "beta")
	h.writeStore(h.skillshareSkills(), map[string]storeEntry{
		"alpha": {Source: "github.com/owner/repo/skills/alpha", Type: "github-subdir", RepoURL: s.url, Subdir: "skills/alpha"},
		"beta":  {Source: "github.com/owner/repo/skills/beta", Type: "github-subdir", RepoURL: s.url, Subdir: "skills/beta"},
	})
	h.mustRun("skill", "import", "--all")
	first := h.storeGit("rev-parse", "--verify", "refs/heads/managed/alpha")

	// Skillshare's sync put its link back for alpha and pruned beta, and
	// the source has a newer alpha since.
	if err := os.RemoveAll(filepath.Join(h.library, "alpha")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(h.skillshareSkills(), "alpha"), filepath.Join(h.library, "alpha")); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(filepath.Join(h.library, "beta")); err != nil {
		t.Fatal(err)
	}
	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	s.commit("alpha revised")
	h.mustRun("source", "fetch", s.url)

	preview := h.run("--json", "skill", "import")
	for _, ev := range h.eventsOfType(preview.stdout, "adoption") {
		equal(t, ev["name"].(string)+" state", ev["state"], adoptCandidate)
		contains(t, ev["name"].(string)+" reason", ev["reason"].(string), "the library no longer holds it")
	}
	out := h.run("--json", "skill", "import", "--all")
	equal(t, "exit", out.exit, 0)
	for _, name := range []string{"alpha", "beta"} {
		if info, err := os.Lstat(filepath.Join(h.library, name)); err != nil || !info.IsDir() {
			t.Errorf("%s is not a real directory of the library after adopting again: %v", name, err)
		}
	}
	if again := h.storeGit("rev-parse", "--verify", "refs/heads/managed/alpha"); again == first {
		t.Error("alpha's branch did not move to the revised version")
	}
	equal(t, "alpha's SKILL.md", fileBody(t, filepath.Join(h.library, "alpha", "SKILL.md")), skill("alpha", "The first skill, revised"))
	list := h.run("--json", "skill", "list")
	for _, ev := range h.eventsOfType(list.stdout, "library_skill") {
		equal(t, ev["name"].(string)+" kind", ev["kind"], "managed")
		equal(t, ev["name"].(string)+" state", ev["state"], stateCurrent)
	}
}

// TestAdoptInstallsWhatSkillshareInstalled: Skillshare keeps the real
// directory in its own folder and links it into the library, and a grouped
// skill lives below a group folder there. Adopting installs each from its
// source under the name the library already shows it as: the link gives way
// to a real directory, so does Skillshare's link in a client's folder,
// Skillshare's folder and store stay as they are, and a record of a tracked
// repository, a local path or an agent is left alone: the first two are
// reported as not adopted, which fails nothing.
func TestAdoptInstallsWhatSkillshareInstalled(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("skills", true)
	s.skill("skills/alpha", "alpha", "The first skill", map[string]string{"notes.md": "alpha notes\n"})
	s.skill("skills/beta", "beta", "The second skill", nil)
	s.commit("two skills")
	skillshareInstall(t, h, s, "skills/alpha", "alpha")
	skillshareInstall(t, h, s, "skills/beta", "team/beta")
	for _, dir := range []string{"_tracked", "local"} {
		writeFile(t, mkdirs(t, filepath.Join(h.skillshareSkills(), dir), "SKILL.md"), skill(dir, "Not adoptable"))
	}
	store := h.writeStore(h.skillshareSkills(), map[string]storeEntry{
		"alpha":     {Source: "github.com/owner/repo/skills/alpha", Type: "github-subdir", RepoURL: s.url, Subdir: "skills/alpha"},
		"team/beta": {Source: "github.com/owner/repo/skills/beta", Type: "github-subdir", RepoURL: s.url, Subdir: "skills/beta", Group: "team"},
		"_tracked":  {Source: "github.com/owner/repo", Tracked: true},
		"local":     {Source: "/somewhere/local", Type: "local"},
		"reviewer":  {Source: "github.com/owner/agents/reviewer.md", Type: "github-subdir", Kind: "agent"},
		"../escape": {Source: "github.com/owner/repo/skills/alpha", Type: "github-subdir", RepoURL: s.url, Subdir: "skills/alpha"},
	})
	before := libraryTree(t, h.skillshareSkills())

	out := h.run("--json", "skill", "import", "--all")
	equal(t, "exit", out.exit, 0)
	h.lockUnchanged(filepath.Join(h.skillshareSkills(), skillshare.StoreName), store)
	sameTree(t, "Skillshare's folder", libraryTree(t, h.skillshareSkills()), before)
	contains(t, "stderr", out.stderr, "../escape")
	states := map[string]string{}
	reasons := map[string]string{}
	as := map[string]any{}
	for _, ev := range h.eventsOfType(out.stdout, "adoption") {
		as[ev["name"].(string)] = ev["as"]
		equal(t, ev["name"].(string)+" tool", ev["tool"], toolSkillshare)
		equal(t, ev["name"].(string)+" file", ev["file"], filepath.Join(h.skillshareSkills(), skillshare.StoreName))
		states[ev["name"].(string)] = ev["state"].(string)
		reasons[ev["name"].(string)], _ = ev["reason"].(string)
	}
	for _, c := range []struct{ name, state, reason string }{
		{"alpha", adoptAdopted, ""},
		{"team__beta", adoptAdopted, ""},
		{"_tracked", adoptRefused, "a whole repository that Skillshare tracks"},
		{"local", adoptRefused, "only in " + filepath.Join(h.skillshareSkills(), "local") + ", where no agent looks for skills"},
	} {
		if states[c.name] != c.state {
			t.Errorf("%s is %q, want %q", c.name, states[c.name], c.state)
		}
		if c.reason != "" && !strings.Contains(reasons[c.name], c.reason) {
			t.Errorf("%s: reason %q, want one about %q", c.name, reasons[c.name], c.reason)
		}
	}
	equal(t, "team__beta's new name", as["team__beta"], "beta")
	contains(t, "the rename", out.stderr, "team__beta: renamed to beta to match its SKILL.md")
	if _, reported := states["reviewer"]; reported {
		t.Error("an agent was reported as a skill")
	}
	for name, subpath := range map[string]string{"alpha": "skills/alpha", "beta": "skills/beta"} {
		path := filepath.Join(h.library, name)
		if info, err := os.Lstat(path); err != nil || !info.IsDir() {
			t.Errorf("%s is not a real directory of the library after adopting: %v", path, err)
		}
		sameTree(t, name, libraryTree(t, path), libraryTree(t, filepath.Join(s.work, subpath)))
		if h.storeGit("rev-parse", "--verify", "refs/heads/managed/"+name) == "" {
			t.Errorf("%s has no import branch", name)
		}
		if link, err := os.Readlink(filepath.Join(h.home, ".claude", "skills", name)); err != nil || link != path {
			t.Errorf("the client's placement of %s is %q (%v), want a link to the library", name, link, err)
		}
	}
	list := h.run("--json", "skill", "list")
	kinds := map[string]any{}
	for _, ev := range h.eventsOfType(list.stdout, "library_skill") {
		kinds[ev["name"].(string)] = ev["kind"]
	}
	equal(t, "alpha", kinds["alpha"], "managed")
	equal(t, "beta", kinds["beta"], "managed")
	// The grouped skill takes its own folder name: Skillshare's links under
	// the name it joined of group and folder are gone, so no agent lists it twice.
	for _, folder := range []string{h.library, filepath.Join(h.home, ".claude", "skills")} {
		nothingAt(t, "Skillshare's link under the joined name", filepath.Join(folder, "team__beta"))
	}
}

// TestAdoptFindsSkillshareWhereItsConfigurationSays: Skillshare's
// configuration can move the folder it installs into, and the store with
// it. The preview reads the record there and reports it under the tool's
// name.
func TestAdoptFindsSkillshareWhereItsConfigurationSays(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("skills", true)
	s.skill("skills/alpha", "alpha", "The first skill", nil)
	s.commit("one skill")
	moved := filepath.Join(h.home, "my-skills")
	writeFile(t, mkdirs(t, filepath.Join(h.config, "skillshare"), "config.yaml"), "sources:\n  skills: ~/my-skills\nmode: merge\n")
	if err := copyTreeTo(filepath.Join(s.work, "skills/alpha"), filepath.Join(moved, "alpha")); err != nil {
		t.Fatal(err)
	}
	h.writeStore(moved, map[string]storeEntry{
		"alpha": {Source: "github.com/owner/repo/skills/alpha", Type: "github-subdir", RepoURL: s.url, Subdir: "skills/alpha"},
	})

	out := h.run("--json", "skill", "import")
	equal(t, "exit", out.exit, 0)
	ev := h.one(out.stdout, "adoption")
	equal(t, "name", ev["name"], "alpha")
	equal(t, "tool", ev["tool"], toolSkillshare)
	equal(t, "state", ev["state"], adoptCandidate)
	equal(t, "file", ev["file"], filepath.Join(moved, skillshare.StoreName))
	contains(t, "stdout", out.stdout, "skillshare")
}

// TestAdoptKeepsSkillshareNameWhenItsOwnIsTaken: a grouped skill keeps the
// name Skillshare joined of its group and folder when its own folder name
// is taken: by another grouped skill of that folder name, or by a skill the
// library already holds from another source.
func TestAdoptKeepsSkillshareNameWhenItsOwnIsTaken(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("skills", true)
	s.skill("skills/review", "review", "Reviews", nil)
	s.skill("skills/lint", "lint", "Lints", nil)
	s.commit("two skills")
	other := h.newSourceRepo("other", true)
	other.skill("tools/lint", "lint", "Another lint", nil)
	other.commit("lint elsewhere")
	h.mustRun("source", "add", other.url)
	h.mustRun("skill", "add", other.url, "--name", "lint")

	skillshareInstall(t, h, s, "skills/review", "a/review")
	skillshareInstall(t, h, s, "skills/review", "b/review")
	skillshareInstall(t, h, s, "skills/lint", "team/lint")
	h.writeStore(h.skillshareSkills(), map[string]storeEntry{
		"a/review":  {Source: "github.com/owner/repo/skills/review", Type: "github-subdir", RepoURL: s.url, Subdir: "skills/review", Group: "a"},
		"b/review":  {Source: "github.com/owner/repo/skills/review", Type: "github-subdir", RepoURL: s.url, Subdir: "skills/review", Group: "b"},
		"team/lint": {Source: "github.com/owner/repo/skills/lint", Type: "github-subdir", RepoURL: s.url, Subdir: "skills/lint", Group: "team"},
	})

	out := h.mustRun("skill", "import", "--all")
	contains(t, "the warning", out.stderr, "team__lint: its SKILL.md names it lint, which is taken, so it keeps the name team__lint")
	kinds := map[string]any{}
	for _, ev := range h.eventsOfType(h.mustRun("--json", "skill", "list").stdout, "library_skill") {
		kinds[ev["name"].(string)] = ev["kind"]
	}
	for _, name := range []string{"a__review", "b__review", "team__lint", "lint"} {
		equal(t, name, kinds[name], "managed")
	}
	if _, ok := kinds["review"]; ok {
		t.Error("one of two grouped skills of one folder name took that name")
	}
}

// TestUpdateOfASkillImportedUnderSkillshareName: a grouped skill whose own
// name is taken keeps Skillshare's flat name in the library, which its
// SKILL.md never gave it. Its updates check and apply with no warning about
// its name.
func TestUpdateOfASkillImportedUnderSkillshareName(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("skills", true)
	s.skill("skills/beta", "beta", "The second skill", nil)
	s.commit("one skill")
	skillshareInstall(t, h, s, "skills/beta", "a/beta")
	skillshareInstall(t, h, s, "skills/beta", "b/beta")
	h.writeStore(h.skillshareSkills(), map[string]storeEntry{
		"a/beta": {Source: "github.com/owner/repo/skills/beta", Type: "github-subdir", RepoURL: s.url, Subdir: "skills/beta", Group: "a"},
		"b/beta": {Source: "github.com/owner/repo/skills/beta", Type: "github-subdir", RepoURL: s.url, Subdir: "skills/beta", Group: "b"},
	})
	h.mustRun("skill", "import", "--all")

	s.skill("skills/beta", "beta", "The second skill, revised", nil)
	s.commit("beta revised")
	out := h.mustRun("--json", "skill", "check-updates")
	h.updateOf(out.stdout, "a__beta")
	equal(t, "the warnings of the check", strings.Join(warnings(h, out.stderr), "\n"), "")
	out = h.mustRun("--json", "skill", "update", "a__beta")
	equal(t, "the warnings of the update", strings.Join(warnings(h, out.stderr), "\n"), "")
	equal(t, "the updated skill", h.one(out.stdout, "library_skill")["name"], "a__beta")
}
