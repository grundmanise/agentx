package cli

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

// lockEntry is one entry of the Vercel skills lock file, written as that
// tool writes it.
type lockEntry struct {
	Source          string `json:"source"`
	SourceType      string `json:"sourceType"`
	SourceURL       string `json:"sourceUrl"`
	Ref             string `json:"ref,omitempty"`
	SkillPath       string `json:"skillPath,omitempty"`
	SkillFolderHash string `json:"skillFolderHash"`
	InstalledAt     string `json:"installedAt"`
	UpdatedAt       string `json:"updatedAt"`
	PluginName      string `json:"pluginName,omitempty"`
}

// lockPath is where the Vercel skills CLI keeps its lock file when
// XDG_STATE_HOME is not set, beside the skills folder it installs into.
func (h *harness) lockPath() string {
	return filepath.Join(h.home, ".agents", ".skill-lock.json")
}

// writeLock writes a lock file the way that tool does and returns its bytes,
// so that a test can prove afterwards that agentx did not touch it.
func (h *harness) writeLock(path string, skills map[string]lockEntry) []byte {
	h.t.Helper()
	return h.writeRecordFile(path, map[string]any{"version": 3, "skills": skills})
}

// writeRecordFile writes another tool's record file as JSON and returns its
// bytes.
func (h *harness) writeRecordFile(path string, content any) []byte {
	h.t.Helper()
	b, err := json.MarshalIndent(content, "", "  ")
	if err != nil {
		h.t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		h.t.Fatal(err)
	}
	if err := os.WriteFile(path, b, 0o644); err != nil {
		h.t.Fatal(err)
	}
	return b
}

// lockUnchanged fails the test when another tool's file is not byte for
// byte what it was. agentx reads those files and never writes them, on any
// path.
func (h *harness) lockUnchanged(path string, want []byte) {
	h.t.Helper()
	got, err := os.ReadFile(path)
	if err != nil {
		h.t.Fatalf("the file is gone: %v", err)
	}
	if string(got) != string(want) {
		h.t.Errorf("agentx wrote another tool's file:\n--- before\n%s\n--- after\n%s", want, got)
	}
}

// vercelInstall lays a skill out the way the Vercel skills CLI does: a
// plain directory copy of the source's files in Universal's skills folder,
// with nothing anywhere that says where it came from but the lock file, and
// in each client's folder a relative symlink to that directory.
func vercelInstall(t *testing.T, h *harness, s *sourceRepo, subpath, name string) {
	t.Helper()
	if err := os.MkdirAll(h.universal, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := copyTreeTo(filepath.Join(s.work, subpath), filepath.Join(h.universal, name)); err != nil {
		t.Fatal(err)
	}
	client := filepath.Join(h.home, ".claude", "skills")
	if err := os.MkdirAll(client, 0o755); err != nil {
		t.Fatal(err)
	}
	rel, err := filepath.Rel(client, filepath.Join(h.universal, name))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(rel, filepath.Join(client, name)); err != nil {
		t.Fatal(err)
	}
}

// adoptHarness is a machine the Vercel skills CLI installed a skill on: a
// source with two versions of alpha, Universal's skills folder holding the
// first of them, and no agentx state at all. Codex reads that folder, so
// Universal is detected. It returns the two commits.
func adoptHarness(t *testing.T) (*harness, *sourceRepo, string, string) {
	t.Helper()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude", ".codex"}})
	s := h.newSourceRepo("skills", true)
	ids := s.advance("adoptHarness", func(s *sourceRepo) []string {
		s.skill("skills/alpha", "alpha", "The first skill", map[string]string{"notes.md": "alpha notes\n", "_template.md": "a template\n"})
		s.write("README.md", "# skills\n")
		return []string{s.commit("the version the other tool installed")}
	})
	vercelInstall(t, h, s, "skills/alpha", "alpha")
	revised := s.advance("adoptHarness, revised", func(s *sourceRepo) []string {
		s.skill("skills/alpha", "alpha", "The first skill, revised", map[string]string{"notes.md": "alpha notes, revised\n"})
		return []string{s.commit("a version nobody on this machine has")}
	})
	return h, s, ids[0], revised[0]
}

// editLibrary changes a file of a library directory by hand, the way a user
// does after installing a skill.
func editLibrary(t *testing.T, h *harness, name, file, content string) {
	t.Helper()
	writeFile(t, filepath.Join(h.library, name, file), content)
}

// libraryTree is the content of a directory, path by path.
func libraryTree(t *testing.T, dir string) map[string]string {
	t.Helper()
	files := map[string]string{}
	err := filepath.Walk(dir, func(p string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() {
			return err
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(dir, p)
		if err != nil {
			return err
		}
		files[rel] = string(b)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return files
}

func sameTree(t *testing.T, what string, got, want map[string]string) {
	t.Helper()
	if len(got) != len(want) {
		t.Errorf("%s holds %d files, want %d: %v", what, len(got), len(want), got)
		return
	}
	for path, content := range want {
		if got[path] != content {
			t.Errorf("%s: %s is %q, want %q", what, path, got[path], content)
		}
	}
}

// adoptPhases is the progress a run that adds one source and adopts one
// skill reports: the fetch of the source, then the three steps of an
// install and the rescan that ends it.
const adoptPhases = "fetch,blobs,import,install,rescan"

// TestAdoptInstallsTheVersionTheSourceHoldsNow is the rule the whole
// command turns on. Universal's skills folder holds the version the other
// tool installed, with an edit of the user's on top, and the source has
// moved on since. Adopting installs the skill from its source as skill add
// does: the library directory is the version the source holds now, the
// other tool's directory, the edit included, gives way to Universal's
// placement, and the skill is managed and current afterwards. Adopting
// again changes nothing.
func TestAdoptInstallsTheVersionTheSourceHoldsNow(t *testing.T) {
	t.Parallel()
	h, s, _, _ := adoptHarness(t)
	writeFile(t, filepath.Join(h.universal, "alpha", "notes.md"), "an edit of mine\n")
	lock := h.writeLock(h.lockPath(), map[string]lockEntry{"alpha": {
		Source: "owner/repo", SourceType: "github", SourceURL: s.url, SkillPath: "skills/alpha/SKILL.md",
	}})

	out := h.run("--json", "skill", "import", "--all")
	equal(t, "exit", out.exit, 0)
	h.lockUnchanged(h.lockPath(), lock)
	sameTree(t, "the library directory", libraryTree(t, filepath.Join(h.library, "alpha")), map[string]string{
		"SKILL.md":     "---\nname: alpha\ndescription: The first skill, revised\n---\n\n# alpha\n",
		"notes.md":     "alpha notes, revised\n",
		"_template.md": "a template\n",
	})
	adoption := h.one(out.stdout, "adoption")
	equal(t, "state", adoption["state"], adoptAdopted)
	equal(t, "tool", adoption["tool"], toolVercel)
	equal(t, "file", adoption["file"], h.lockPath())
	installed := h.one(out.stdout, "library_skill")
	equal(t, "kind", installed["kind"], "managed")
	equal(t, "state", installed["state"], stateCurrent)
	if phases := progressPhases(h.eventsOfType(out.stdout, "progress")); strings.Join(phases, ",") != adoptPhases {
		t.Errorf("progress phases = %v, want %s", phases, adoptPhases)
	}
	contains(t, "the summary", h.one(out.stdout, "result")["summary"].(string), "imported alpha from "+s.url)
	// The Vercel CLI's directory in Universal's folder, and its link to that
	// directory in the client's folder, give way to links to the library.
	library := filepath.Join(h.library, "alpha")
	for _, place := range []string{filepath.Join(h.universal, "alpha"), filepath.Join(h.home, ".claude", "skills", "alpha")} {
		if target, err := os.Readlink(place); err != nil || target != library {
			t.Errorf("%s is %q (%v), want a link to %s", place, target, err, library)
		}
	}

	preview := h.run("--json", "skill", "import")
	equal(t, "exit", preview.exit, 0)
	equal(t, "state afterwards", h.one(preview.stdout, "adoption")["state"], adoptManaged)
	human := h.run("skill", "import")
	equal(t, "preview", human.stdout, "Already managed by agentx (1)\n  alpha\n\n"+
		"Nothing to import: this machine has no unmanaged skill.\n")
	again := h.run("skill", "import", "--all")
	equal(t, "exit", again.exit, 0)
	contains(t, "stdout", again.stdout, "Already imported.")
}

// TestAdoptReplacesTheToolsCopiesInClientsFolders: the other tool copied
// the version it installed into each client's own skills folder, and the
// source has moved on since, which is the usual case. Whatever those copies
// hold, an older version or an edit, each gives way to a link to the
// library's version, as the directory in Universal's folder does. Junie's
// skills folder is Claude Code's, so the copy both read is replaced once.
func TestAdoptReplacesTheToolsCopiesInClientsFolders(t *testing.T) {
	t.Parallel()
	h, s, _, _ := adoptHarness(t)
	installed := filepath.Join(h.universal, "alpha")
	claude := filepath.Join(h.home, ".claude", "skills", "alpha")
	if err := os.Remove(claude); err != nil {
		t.Fatal(err)
	}
	if err := copyTreeTo(installed, claude); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(claude, "_template.md")); err != nil {
		t.Fatal(err)
	}
	cortex := filepath.Join(h.home, ".snowflake", "cortex", "skills", "alpha")
	if err := copyTreeTo(installed, cortex); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(cortex, "notes.md"), "an edit of mine\n")
	if err := os.MkdirAll(filepath.Join(h.home, ".junie"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Dir(claude), filepath.Join(h.home, ".junie", "skills")); err != nil {
		t.Fatal(err)
	}
	h.writeLock(h.lockPath(), map[string]lockEntry{"alpha": {
		Source: "owner/repo", SourceType: "github", SourceURL: s.url, SkillPath: "skills/alpha/SKILL.md",
	}})

	out := h.run("--json", "skill", "import", "alpha")
	equal(t, "exit", out.exit, 0)
	library := filepath.Join(h.library, "alpha")
	for _, dir := range []string{installed, claude, cortex} {
		if target, err := os.Readlink(dir); err != nil || target != library {
			t.Errorf("the copy at %s became %q (%v), want a link to %s", dir, target, err, library)
		}
	}
	contains(t, "the summary", h.one(out.stdout, "result")["summary"].(string), "3 placements replaced")
}

// TestAdoptKeepsACopyThatHoldsALibrarySkill: the library entry beta leads
// into the copy the other tool made of alpha in Claude Code's folder, so
// replacing that copy would delete beta's files. The import leaves it.
func TestAdoptKeepsACopyThatHoldsALibrarySkill(t *testing.T) {
	t.Parallel()
	h, s, _, _ := adoptHarness(t)
	claude := filepath.Join(h.home, ".claude", "skills", "alpha")
	if err := os.Remove(claude); err != nil {
		t.Fatal(err)
	}
	nested := filepath.Join(claude, "nested-beta")
	writeFile(t, mkdirs(t, nested, "SKILL.md"), skill("beta", "A skill inside alpha"))
	writeFile(t, filepath.Join(claude, "SKILL.md"), skill("alpha", "An older alpha"))
	if err := os.Symlink(nested, filepath.Join(h.library, "beta")); err != nil {
		t.Fatal(err)
	}
	h.writeLock(h.lockPath(), map[string]lockEntry{"alpha": {
		Source: "owner/repo", SourceType: "github", SourceURL: s.url, SkillPath: "skills/alpha/SKILL.md",
	}})

	out := h.run("--json", "skill", "import", "alpha")
	equal(t, "exit", out.exit, 0)
	equal(t, "the warning", h.one(out.stderr, "log")["message"],
		claude+" holds what the library entry "+filepath.Join(h.library, "beta")+" leads to and was kept; no placement was made for claude-code")
	if _, err := os.Stat(filepath.Join(nested, "SKILL.md")); err != nil {
		t.Errorf("beta's files: %v", err)
	}
}

// TestAdoptPlacesASkillOverTheFolderAnEarlierImportLeft: an import from
// before agentx replaced the other tool's copies left Claude Code's copy
// in place of a placement. Importing again places the skill over it.
func TestAdoptPlacesASkillOverTheFolderAnEarlierImportLeft(t *testing.T) {
	t.Parallel()
	h, s, _, _ := adoptHarness(t)
	h.writeLock(h.lockPath(), map[string]lockEntry{"alpha": {
		Source: "owner/repo", SourceType: "github", SourceURL: s.url, SkillPath: "skills/alpha/SKILL.md",
	}})
	equal(t, "the first import: exit", h.run("--json", "skill", "import", "alpha").exit, 0)
	library := filepath.Join(h.library, "alpha")
	claude := filepath.Join(h.home, ".claude", "skills", "alpha")
	if err := os.Remove(claude); err != nil {
		t.Fatal(err)
	}
	writeFile(t, mkdirs(t, claude, "SKILL.md"), skill("alpha", "An older alpha"))

	out := h.run("--json", "skill", "import", "--all")
	equal(t, "exit", out.exit, 0)
	if target, err := os.Readlink(claude); err != nil || target != library {
		t.Errorf("the folder left at %s became %q (%v), want a link to %s", claude, target, err, library)
	}
	contains(t, "the summary", h.one(out.stdout, "result")["summary"].(string), "placed alpha")

	// A skill whose source cannot be reached fails the run, after the
	// folder left in alpha's place is placed over all the same.
	if err := os.Remove(claude); err != nil {
		t.Fatal(err)
	}
	writeFile(t, mkdirs(t, claude, "SKILL.md"), skill("alpha", "An older alpha"))
	writeFile(t, mkdirs(t, filepath.Join(h.universal, "beta"), "SKILL.md"), skill("beta", "From nowhere"))
	h.writeLock(h.lockPath(), map[string]lockEntry{
		"alpha": {Source: "owner/repo", SourceType: "github", SourceURL: s.url, SkillPath: "skills/alpha/SKILL.md"},
		"beta":  {Source: "owner/gone", SourceType: "github", SourceURL: s.url + "-gone", SkillPath: "skills/beta/SKILL.md"},
	})
	failed := h.run("--json", "skill", "import", "--all")
	if failed.exit == 0 {
		t.Errorf("a run whose source failed: exit 0, want a failure")
	}
	if target, err := os.Readlink(claude); err != nil || target != library {
		t.Errorf("after a source failed, the folder left at %s became %q (%v), want a link to %s", claude, target, err, library)
	}
}

// TestAdoptPreviewWritesNothing: with no flag the command only looks, an
// entry whose directory is gone is no candidate at all, and nor is an
// unmanaged skill no tool recorded.
func TestAdoptPreviewWritesNothing(t *testing.T) {
	t.Parallel()
	h, s, _, _ := adoptHarness(t)
	lock := h.writeLock(h.lockPath(), map[string]lockEntry{
		"alpha": {Source: "owner/repo", SourceType: "github", SourceURL: s.url, SkillPath: "skills/alpha/SKILL.md"},
		"gone":  {Source: "owner/repo", SourceType: "github", SourceURL: s.url, SkillPath: "skills/gone"},
	})
	writeFile(t, mkdirs(t, filepath.Join(h.library, "notes"), "SKILL.md"), skill("notes", "Take notes"))
	before := names(t, h.agentx)

	out := h.run("--json", "skill", "import")
	equal(t, "exit", out.exit, 0)
	h.lockUnchanged(h.lockPath(), lock)
	if after := names(t, h.agentx); after != before {
		t.Errorf("the preview changed agentx home: it held %q and now holds %q", before, after)
	}
	// Nothing was taken, created or signalled: no store, no lock file,
	// no mutation counter and no journals directory.
	for _, gone := range []string{"store.git", "lock", "version", "mutations"} {
		if _, err := os.Stat(filepath.Join(h.agentx, gone)); err == nil {
			t.Errorf("the preview created %s in agentx home", gone)
		}
	}
	events := h.eventsOfType(out.stdout, "adoption")
	if len(events) != 1 {
		t.Fatalf("%d adoption events, want one per entry this machine holds:\n%s", len(events), out.stdout)
	}
	ev := events[0]
	equal(t, "name", ev["name"], "alpha")
	equal(t, "tool", ev["tool"], toolVercel)
	equal(t, "state", ev["state"], adoptCandidate)
	equal(t, "source", ev["source"], s.url)
	equal(t, "subpath", ev["subpath"], "skills/alpha")
	equal(t, "file", ev["file"], h.lockPath())
	contains(t, "the reason", ev["reason"].(string), "is not added yet")
	contains(t, "the summary", h.one(out.stdout, "result")["summary"].(string), "1 no longer on this machine")
}

// names lists what a directory holds, for a test that has to prove a
// command changed nothing in it.
func names(t *testing.T, dir string) string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var found []string
	for _, e := range entries {
		found = append(found, e.Name())
	}
	return strings.Join(found, " ")
}

// TestAdoptPrintsWhatItAdopted pins the lines a run prints: the source it
// added and the skill it adopted, without the commit, the fetch time or the
// write access that source add and skill add print.
func TestAdoptPrintsWhatItAdopted(t *testing.T) {
	t.Parallel()
	h, s, _, _ := adoptHarness(t)
	h.writeLock(h.lockPath(), map[string]lockEntry{
		"alpha": {Source: "owner/repo", SourceType: "github", SourceURL: s.url, SkillPath: "skills/alpha"},
	})

	out := h.run("skill", "import", "alpha")
	equal(t, "exit", out.exit, 0)
	lines := strings.SplitN(out.stdout, "\n", 3)
	equal(t, "the source line", lines[0], "✓ added source "+s.url+": 1 skill")
	equal(t, "the skill line", lines[1], "✓ imported alpha from "+s.url+" under skills/alpha: 2 placements")
}

// TestAdoptAddsTheSourceItNeeds: the source the lock file names has never
// been added on this machine, and adopting adds it the way the user would,
// settings entry, remote and all, pinned to the ref the lock file recorded.
func TestAdoptAddsTheSourceItNeeds(t *testing.T) {
	t.Parallel()
	h, s, _, _ := adoptHarness(t)
	s.tag("v1")
	h.rewrite(s, "https://github.com/owner/repo")
	lock := h.writeLock(h.lockPath(), map[string]lockEntry{"alpha": {
		Source: "owner/repo", SourceType: "github", SourceURL: "https://github.com/owner/repo",
		SkillPath: "skills/alpha", Ref: "v1",
	}})

	out := h.run("--json", "skill", "import", "--all")
	equal(t, "exit", out.exit, 0)
	h.lockUnchanged(h.lockPath(), lock)
	settings, err := os.ReadFile(filepath.Join(h.agentx, "settings.json"))
	if err != nil {
		t.Fatal(err)
	}
	contains(t, "the settings", string(settings), `"url": "https://github.com/owner/repo"`)
	contains(t, "the settings", string(settings), `"pin": "v1"`)
	sourceEvent := h.one(out.stdout, "source")
	equal(t, "the source added", sourceEvent["url"], "https://github.com/owner/repo")
	equal(t, "the adoption", h.one(out.stdout, "adoption")["state"], adoptAdopted)
	if phases := progressPhases(h.eventsOfType(out.stdout, "progress")); strings.Join(phases, ",") != adoptPhases {
		t.Errorf("progress phases = %v, want %s", phases, adoptPhases)
	}
}

func progressPhases(events []jsonEvent) []string {
	var phases []string
	for _, e := range events {
		phases = append(phases, e["phase"].(string))
	}
	return phases
}

// TestAdoptRefusesAName refuses, in one home and changing nothing, every
// --skill that cannot be adopted. A name can miss in two ways: no record
// names it and nothing holds it, or a record holds it for a directory this
// machine no longer has. The rest name a skill no record covers, which is
// refused as agentx skill import refuses an unmanaged skill: one agentx manages
// already, a name the library, the store or the hub
// holds for another skill, directories that differ between two clients, a
// symlink where the directory would be, and what keeps a directory from
// moving into the library. Then folders named by their path, refused for
// where they are and what they hold.
func TestAdoptRefusesAName(t *testing.T) {
	t.Parallel()
	h, s, _, _ := adoptHarness(t)
	h.writeLock(h.lockPath(), map[string]lockEntry{
		"alpha": {Source: "owner/repo", SourceType: "github", SourceURL: s.url, SkillPath: "skills/alpha"},
		"gone":  {Source: "owner/repo", SourceType: "github", SourceURL: s.url, SkillPath: "skills/gone"},
	})
	h.mustRun("skill", "new", "mine")
	h.setHub(newHubRemote(t, h))
	// Branches for the names the store and the hub hold.
	tip := h.ref(lineage.ForkRef("mine"))
	for _, ref := range []string{
		lineage.ManagedRef("shared"), lineage.ManagedRef("lost"),
		lineage.RemoteForkPrefix(hubRemoteName(t, h)) + "published",
	} {
		h.storeGit("update-ref", ref, tip)
	}
	claude, cortex := filepath.Join(h.home, ".claude", "skills"), filepath.Join(h.home, ".snowflake/cortex", "skills")
	for _, dir := range []string{
		filepath.Join(h.library, "shared"),
		filepath.Join(claude, "lost"), filepath.Join(claude, "published"), filepath.Join(claude, "differs"),
		filepath.Join(h.home, "elsewhere"), filepath.Join(h.library, "cloned"),
		filepath.Join(h.library, "who?"), filepath.Join(claude, "occupied"),
	} {
		writeFile(t, mkdirs(t, dir, "SKILL.md"), skill(filepath.Base(dir), "A skill"))
	}
	writeFile(t, mkdirs(t, filepath.Join(cortex, "differs"), "SKILL.md"), skill("differs", "Another skill"))
	for link, target := range map[string]string{
		filepath.Join(claude, "linked"):     filepath.Join(h.home, "elsewhere"),
		filepath.Join(h.library, "liblink"): filepath.Join(h.home, "elsewhere"),
	} {
		if err := os.Symlink(target, link); err != nil {
			t.Fatal(err)
		}
	}
	writeFile(t, mkdirs(t, filepath.Join(h.library, "cloned", ".git"), "HEAD"), "ref: refs/heads/main\n")
	if err := os.MkdirAll(filepath.Join(h.library, "occupied"), 0o755); err != nil {
		t.Fatal(err)
	}
	// A skills directory this machine cannot write, which root can all the
	// same, so the row is left out for root.
	if err := os.MkdirAll(filepath.Join(h.home, ".gemini"), 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(t, mkdirs(t, filepath.Join(h.universal, "locked"), "SKILL.md"), skill("locked", "A skill"))
	if err := os.Chmod(h.universal, 0o555); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(h.universal, 0o755) }) // so the temporary home can be removed
	// A plugin's skill, which only Claude Code's plugin provides: adopt, like
	// every command, reads a bare name as no plugin's.
	plugin := pluginHome(t, h)[0]
	writeFile(t, mkdirs(t, filepath.Join(plugin, "skills", "tidy"), "SKILL.md"), skill("tidy", "Tidy up"))
	// Folders named by their path: one inside agentx home, one in the
	// library, one inside the folder a library entry links to, one holding
	// such a folder, one under a hub skill's name, one with a repository
	// below its root, one holding no skill, one that is not there, and two
	// of one name.
	folders := filepath.Join(h.home, "folders")
	for _, dir := range []string{
		filepath.Join(h.agentx, "kept"), filepath.Join(h.home, "elsewhere", "inner"),
		filepath.Join(folders, "holder"), filepath.Join(folders, "holder", "held"),
		filepath.Join(folders, "mine"), filepath.Join(folders, "deep"),
		filepath.Join(folders, "one", "twin"), filepath.Join(folders, "two", "twin"),
	} {
		writeFile(t, mkdirs(t, dir, "SKILL.md"), skill(filepath.Base(dir), "A skill"))
	}
	if err := os.Symlink(filepath.Join(folders, "holder", "held"), filepath.Join(h.library, "held")); err != nil {
		t.Fatal(err)
	}
	writeFile(t, mkdirs(t, filepath.Join(folders, "deep", "vendor", ".git"), "HEAD"), "ref: refs/heads/main\n")
	if err := os.MkdirAll(filepath.Join(folders, "empty"), 0o755); err != nil {
		t.Fatal(err)
	}
	refs := h.storeGit("for-each-ref")

	for _, c := range []struct {
		name string
		exit status
		want string
	}{
		{filepath.Join(h.agentx, "kept"), exitRefused, "is inside agentx home"},
		{filepath.Join(h.library, "shared"), exitRefused, "is inside the library"},
		{filepath.Join(h.home, "elsewhere", "inner"), exitRefused, "is inside liblink's skill folder"},
		{filepath.Join(folders, "holder"), exitRefused, "holds held's skill folder"},
		{filepath.Join(folders, "mine"), exitRefused, "agentx already manages a skill called mine, so " + realPath(filepath.Join(folders, "mine")) + " cannot be imported under that name"},
		{filepath.Join(folders, "deep"), exitRefused, "deep holds a Git repository"},
		{filepath.Join(folders, "empty"), exitRefused, "no skill found at " + realPath(filepath.Join(folders, "empty"))},
		{filepath.Join(folders, "nowhere"), exitNotFound, "does not exist"},
		{"nowhere", exitNotFound, `no skill called "nowhere" can be imported: no record names it`},
		{"gone", exitNotFound, "this machine no longer holds it"},
		{"shared", exitRefused, "shared is already managed by agentx"},
		{"mine", exitRefused, "mine is already a hub skill"},
		{"lost", exitRefused, "agentx already manages a skill called lost, so " + filepath.Join(claude, "lost") + " cannot be imported under that name"},
		{"published", exitRefused, "a skill called published is already published"},
		{"differs", exitRefused, "differs is in several agents' skills folders, with different files: " + filepath.Join(claude, "differs") + " (claude-code), " + filepath.Join(cortex, "differs") + " (cortex)"},
		{"linked", exitRefused, "so there is no folder of linked to import"},
		{"liblink", exitRefused, "liblink is a symlink to " + filepath.Join(h.home, "elsewhere") + ", and agentx imports folders only"},
		{"cloned", exitRefused, "cloned is a Git repository of its own, which agentx cannot import"},
		{"occupied", exitRefused, filepath.Join(h.library, "occupied") + " already exists"},
		{"locked", exitRefused, "locked cannot be imported: agentx cannot write to " + h.universal + " (permission denied)"},
		{"who?", exitRefused, "is not a name the store can hold as a branch"},
		{"tidy", exitNotFound, `no skill called "tidy" can be imported: no record names it`},
	} {
		if c.name == "locked" && os.Geteuid() == 0 {
			continue
		}
		out := h.run("--json", "skill", "import", c.name)
		equal(t, c.name+": exit", out.exit, c.exit.exit)
		e := lastError(t, h.events(out.stdout))
		contains(t, c.name+": the error", e["message"].(string), c.want)
	}
	out := h.run("--json", "skill", "import", filepath.Join(folders, "one", "twin"), filepath.Join(folders, "two", "twin"))
	equal(t, "two folders of one name: exit", out.exit, exitRefused.exit)
	contains(t, "two folders of one name: the error", lastError(t, h.events(out.stdout))["message"].(string), "would both be imported as twin")
	equal(t, "the refs", h.storeGit("for-each-ref"), refs)

	// Adopting every skill lists, in the preview's words, each one that
	// only the run finds cannot be adopted, and succeeds.
	all := h.run("--json", "skill", "import", "--all")
	equal(t, "every skill: exit", all.exit, 0)
	for _, row := range []string{
		"published could not be imported: " + filepath.Join(claude, "published") + " has the name of a skill you already published. To import it, rename that folder",
		"differs could not be imported: in several agents' skills folders, with different files: " + filepath.Join(claude, "differs") + " (claude-code), " + filepath.Join(cortex, "differs") + " (cortex). To import it, keep one and remove or rename the others",
	} {
		contains(t, "every skill: stderr", all.stderr, row)
	}
}

// TestAdoptTakesOverAnUnmanagedSkill adopts, in one home, three skills
// with their files as they are. One the library holds, which no tool
// recorded, becomes a hub skill in its place: its content is the
// first commit of a branch of its own, by the user, and its directory
// stays in the library as its skill folder. One three clients hold the
// same directory of comes out of the first client's skills directory into
// the library: the two clients that keep placements of their own get a
// symlink to the library where their directory was, and Codex, which sees
// what Universal holds instead, loses its directory to a placement in
// Universal. Neither run reports an adoption event. One the Vercel skills CLI recorded as installed from
// no git repository comes out of Universal's skills folder the same way,
// the user's edit included, by a run that names the tool: it reports the
// record as adopted, that tool's file is left as it was, and the next run
// finds the skill managed.
func TestAdoptTakesOverAnUnmanagedSkill(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.withIdentity("Ada Lovelace", "ada@example.com")
	writeFile(t, mkdirs(t, filepath.Join(h.library, "notes"), "SKILL.md"), skill("notes", "Take notes"))
	text := h.mustRun("skill", "import", "notes")
	// No hub is set, so the adoption ends with how to publish it.
	equal(t, "the text output", text.stdout, "✓ imported notes\n"+
		"No hub is set: run 'agentx source add <url> --hub', then 'agentx skill publish notes' to publish it.\n")
	tip := h.ref(lineage.ForkRef("notes"))
	equal(t, "the history", h.storeGit("rev-list", "--parents", lineage.ForkRef("notes")), tip)
	equal(t, "the author", h.storeGit("log", "-1", "--format=%an <%ae>", tip), "Ada Lovelace <ada@example.com>")
	equal(t, "the subject", h.storeGit("log", "-1", "--format=%s", tip), "Adopt notes")
	equal(t, "the tree", h.storeGit("ls-tree", "-r", "--name-only", tip), "notes/SKILL.md")
	if info, err := os.Lstat(filepath.Join(h.library, "notes")); err != nil || !info.IsDir() {
		t.Errorf("the skill folder is not the library's directory: %v", err)
	}
	ev := h.listed("notes")
	equal(t, "kind", ev["kind"], lineage.KindManaged)

	// A SKILL.md that gives a name a skill already has keeps the folder's.
	writeFile(t, mkdirs(t, filepath.Join(h.library, "more-notes"), "SKILL.md"), skill("notes", "More notes"))
	taken := h.run("skill", "import", "more-notes")
	equal(t, "a taken name: exit", taken.exit, 0)
	contains(t, "a taken name: the warning", taken.stderr, "more-notes: its SKILL.md names it notes, which is taken, so it keeps the name more-notes")
	equal(t, "a taken name: kind", h.listed("more-notes")["kind"], lineage.KindManaged)

	// A folder whose SKILL.md names the skill otherwise, as Skillshare names
	// a skill of a group, owner__skill, is renamed to that name and imported
	// under it.
	clients := map[string]string{}
	for _, client := range []string{".claude", ".codex", ".snowflake/cortex"} {
		clients[client] = filepath.Join(h.home, client, "skills", "owner__jot")
		writeFile(t, mkdirs(t, clients[client], "SKILL.md"), skill("jot", "Jot things down"))
		writeFile(t, filepath.Join(clients[client], "pad.md"), "a pad\n")
	}
	missing := h.run("skill", "import", "owner__jot", "zzz-missing")
	equal(t, "with a name that is missing: exit", missing.exit, exitNotFound.exit)
	for _, folder := range clients {
		if !lexists(folder) {
			t.Errorf("a refused run renamed %s", folder)
		}
	}
	out := h.run("--json", "skill", "import", "owner__jot")
	equal(t, "from the clients: exit", out.exit, 0)
	equal(t, "from the clients: adoption events", len(h.eventsOfType(out.stdout, "adoption")), 0)
	contains(t, "from the clients: the rename", out.stderr, "owner__jot: renamed to jot to match its SKILL.md")
	equal(t, "from the clients: kind", h.librarySkill(out.stdout, "jot")["kind"], lineage.KindManaged)
	jot := map[string]string{}
	for client, folder := range clients {
		jot[client] = filepath.Join(filepath.Dir(folder), "jot")
		nothingAt(t, "from the clients: the old folder", folder)
	}
	equal(t, "from the clients: the summary", h.one(out.stdout, "result")["summary"],
		"imported jot from "+jot[".claude"]+" in 3 configurations")
	equal(t, "from the clients: the tree", h.storeGit("ls-tree", "-r", "--name-only", h.ref(lineage.ForkRef("jot"))), "jot/SKILL.md\njot/pad.md")
	equal(t, "from the clients: the moved file", fileBody(t, filepath.Join(h.library, "jot", "pad.md")), "a pad\n")
	for _, client := range []string{".claude", ".snowflake/cortex"} {
		if target, _ := os.Readlink(jot[client]); target != filepath.Join(h.library, "jot") {
			t.Errorf("from the clients: %s's placement points at %q", client, target)
		}
		equal(t, "what is left in "+client, strings.Join(hiddenEntries(t, filepath.Dir(clients[client])), " "), "")
	}
	equal(t, "what is left in .codex", strings.Join(hiddenEntries(t, filepath.Dir(clients[".codex"])), " "), "")
	nothingAt(t, "from the clients: Codex's own directory", jot[".codex"])
	if target, _ := os.Readlink(filepath.Join(h.universal, "jot")); target != filepath.Join(h.library, "jot") {
		t.Errorf("from the clients: Universal's placement points at %q", target)
	}

	vercelInstall(t, h, s, "skills/beta", "beta")
	writeFile(t, filepath.Join(h.universal, "beta", "notes.md"), "an edit of mine\n")
	lock := h.writeLock(h.lockPath(), map[string]lockEntry{"beta": {
		Source: "owner/repo", SourceType: "well-known", SourceURL: s.url, SkillPath: "skills/beta/SKILL.md",
	}})
	out = h.run("--json", "skill", "import", "beta", "--from", "skills-cli")
	equal(t, "installed from no git repository: exit", out.exit, 0)
	h.lockUnchanged(h.lockPath(), lock)
	equal(t, "installed from no git repository: the events", strings.Join(h.types(h.events(out.stdout)), ", "), "library_skill, adoption, result")
	equal(t, "installed from no git repository: the adoption", h.one(out.stdout, "adoption")["state"], adoptAdopted)
	equal(t, "installed from no git repository: the summary", h.one(out.stdout, "result")["summary"],
		"imported beta from "+filepath.Join(h.universal, "beta")+" in 1 configuration")
	equal(t, "installed from no git repository: the edit", fileBody(t, filepath.Join(h.library, "beta", "notes.md")), "an edit of mine\n")
	if target, _ := os.Readlink(filepath.Join(h.universal, "beta")); target != filepath.Join(h.library, "beta") {
		t.Errorf("installed from no git repository: Universal's placement points at %q", target)
	}
	equal(t, "installed from no git repository: the subject", h.storeGit("log", "-1", "--format=%s", h.ref(lineage.ForkRef("beta"))), "Adopt beta")
	again := h.run("--json", "skill", "import", "--all")
	equal(t, "adopted already: exit", again.exit, 0)
	equal(t, "adopted already: the adoption", h.one(again.stdout, "adoption")["state"], adoptManaged)
}

// TestAdoptReplacesAClientsCopyOfALibrarySkill adopts a skill the library
// holds, which an agent client's own skills directory holds too, as a
// tool that installs into both leaves it. The client's directory that holds
// the same files, a system file such as Finder's .DS_Store aside, is a
// copy: it is removed and gets the library's symlink, as a placement, so
// the client no longer sees a directory agentx did not place. One that
// holds other files refuses the adoption, and nothing changes, but under
// --force, which replaces it as well.
func TestAdoptReplacesAClientsCopyOfALibrarySkill(t *testing.T) {
	t.Parallel()
	h, _ := installHarness(t)
	library := filepath.Join(h.library, "rex")
	writeFile(t, mkdirs(t, library, "SKILL.md"), skill("rex", "Run things"))
	claude := filepath.Join(h.home, ".claude", "skills", "rex")
	writeFile(t, mkdirs(t, claude, "SKILL.md"), skill("rex", "Run things"))
	writeFile(t, filepath.Join(claude, ".DS_Store"), "finder\n")
	cortex := filepath.Join(h.home, ".snowflake", "cortex", "skills", "rex")
	writeFile(t, mkdirs(t, cortex, "SKILL.md"), skill("rex", "Run other things"))

	out := h.run("skill", "import", "rex")
	equal(t, "other files: exit", out.exit, 6)
	equal(t, "other files: stderr", out.stderr, "error: rex cannot be imported: \""+cortex+"\" contains files that differ from the skill version\n")
	for _, dir := range []string{library, claude, cortex} {
		if info, err := os.Lstat(dir); err != nil || !info.IsDir() {
			t.Errorf("the refused adoption changed %s: %v", dir, err)
		}
	}
	equal(t, "the other files", fileBody(t, filepath.Join(cortex, "SKILL.md")), skill("rex", "Run other things"))

	out = h.run("--json", "skill", "import", "rex", "--force")
	equal(t, "exit", out.exit, 0)
	equal(t, "warnings", out.stderr, "")
	equal(t, "kind", h.librarySkill(out.stdout, "rex")["kind"], lineage.KindManaged)
	contains(t, "the summary", h.one(out.stdout, "result")["summary"].(string), "imported rex in 2 configurations")
	if info, err := os.Lstat(library); err != nil || !info.IsDir() {
		t.Errorf("the skill folder is not the library's directory: %v", err)
	}
	for _, place := range []string{claude, cortex} {
		if target, _ := os.Readlink(place); target != library {
			t.Errorf("%s points at %q", place, target)
		}
	}
	equal(t, "what is left in .claude", strings.Join(hiddenEntries(t, filepath.Dir(claude)), " "), "")
}

// TestAdoptKeepsAClientsCopyWhereItPlacesCopies adopts a library skill
// that a client holds a copy of, where that client's configuration places
// copies: the copy stays where it is, and copy_mode records it as agentx's
// copy, a placement of the adopted skill. A copy that holds other files
// gets the library's files under --force, and is agentx's copy too.
func TestAdoptKeepsAClientsCopyWhereItPlacesCopies(t *testing.T) {
	t.Parallel()
	h, _ := installHarness(t)
	h.mustRun("config", "placement", "claude-code", "copy")
	writeFile(t, mkdirs(t, filepath.Join(h.library, "rex"), "SKILL.md"), skill("rex", "Run things"))
	claude := filepath.Join(h.home, ".claude", "skills", "rex")
	writeFile(t, mkdirs(t, claude, "SKILL.md"), skill("rex", "Run things"))
	writeFile(t, mkdirs(t, filepath.Join(h.library, "max"), "SKILL.md"), skill("max", "Run more"))
	edited := filepath.Join(h.home, ".claude", "skills", "max")
	writeFile(t, mkdirs(t, edited, "SKILL.md"), skill("max", "Run more, edited"))
	writeFile(t, filepath.Join(edited, "notes.md"), "mine\n")

	out := h.run("--json", "skill", "import", "max", "--force")
	equal(t, "--force: exit", out.exit, 0)
	equal(t, "--force: the copy", fileBody(t, filepath.Join(edited, "SKILL.md")), skill("max", "Run more"))
	if _, err := os.Lstat(filepath.Join(edited, "notes.md")); !os.IsNotExist(err) {
		t.Errorf("--force kept the copy's own file: %v", err)
	}

	out = h.run("--json", "skill", "import", "rex")
	equal(t, "exit", out.exit, 0)
	equal(t, "warnings", out.stderr, "")
	contains(t, "the summary", h.one(out.stdout, "result")["summary"].(string), "imported rex in 1 configuration")
	if info, err := os.Lstat(claude); err != nil || !info.IsDir() {
		t.Fatalf("claude-code's copy is gone or no directory: %v", err)
	}
	equal(t, "the copy", fileBody(t, filepath.Join(claude, "SKILL.md")), skill("rex", "Run things"))
	s, err := home.LoadSettings(h.agentx)
	if err != nil {
		t.Fatal(err)
	}
	modes, _ := s.CopyModes()
	deep(t, "copy_mode", modes, map[string][]string{"max": {"claude-code"}, "rex": {"claude-code"}})
	mode := ""
	for _, p := range h.librarySkill(out.stdout, "rex")["placements"].([]any) {
		if p := p.(map[string]any); p["configuration"] == "claude-code" {
			mode, _ = p["mode"].(string)
		}
	}
	equal(t, "claude-code's placement", mode, "copy")
}

// TestChooseAdoptions sorts the names of a run into the skills a record
// holds, whatever the record says of them, and the ones none holds, which
// are looked for as unmanaged skills, once each and in name order. With a
// tool named, a name its records do not hold is not found.
func TestChooseAdoptions(t *testing.T) {
	t.Parallel()
	cands := []*candidate{
		{rec: record{name: "alpha"}, state: adoptCandidate},
		{rec: record{name: "beta"}, state: adoptRefused},
	}
	names := []string{"notes", "beta", "alpha", "beta"}
	for _, tc := range []struct {
		name        string
		sel         adoptSelection
		chosen, own string
		exit        int
	}{
		{"by name", adoptSelection{names: names}, "alpha beta", "notes", 0},
		{"by name, of one tool", adoptSelection{tool: toolVercel, names: names}, "", "", exitNotFound.exit},
		{"every record", adoptSelection{all: true}, "alpha beta", "", 0},
	} {
		chosen, own, err := (&invocation{}).chooseAdoptions(cands, nil, tc.sel)
		var got []string
		for _, c := range chosen {
			got = append(got, c.rec.name)
		}
		code := 0
		if f := (*failure)(nil); errors.As(err, &f) {
			code = f.status.exit
		}
		if strings.Join(got, " ") != tc.chosen || strings.Join(own, " ") != tc.own || code != tc.exit {
			t.Errorf("%s: chosen %v, own %v, exit %d, want %q, %q, exit %d", tc.name, got, own, code, tc.chosen, tc.own, tc.exit)
		}
	}
}

// TestAsItIsRefusal judges, in one home, every shape a skill can have on
// this machine when it was installed from somewhere agentx cannot install
// from: a folder in the library or in a client's skills directory is
// adopted as it is, and anything else is refused in a row of the preview
// that says what it is and what to do, under the code an inventory names
// the refusal by.
func TestAsItIsRefusal(t *testing.T) {
	t.Parallel()
	root := t.TempDir()
	lib, claude, store := filepath.Join(root, "agentx", "skills"), filepath.Join(root, ".claude", "skills"), filepath.Join(root, "store")
	inv := &invocation{dirs: home.Dirs{User: root, Home: filepath.Join(root, "agentx"), Library: lib, Config: filepath.Join(root, "config")}}
	for _, dir := range []string{
		filepath.Join(lib, "folder"), filepath.Join(claude, "client"), filepath.Join(lib, "who?"),
		filepath.Join(lib, "cloned"), filepath.Join(root, "work", "linked"), filepath.Join(store, "apart"),
	} {
		writeFile(t, mkdirs(t, dir, "SKILL.md"), skill(filepath.Base(dir), "A skill"))
	}
	writeFile(t, mkdirs(t, filepath.Join(lib, "cloned", ".git"), "HEAD"), "ref: refs/heads/main\n")
	writeFile(t, mkdirs(t, filepath.Join(lib, "bare"), "README.md"), "no skill\n")
	writeFile(t, filepath.Join(lib, "file"), "no folder\n")
	for link, target := range map[string]string{
		filepath.Join(lib, "linked"):       filepath.Join(root, "work", "linked"),
		filepath.Join(claude, "elsewhere"): "../../work/linked",
	} {
		if err := os.Symlink(target, link); err != nil {
			t.Fatal(err)
		}
	}
	at := func(name string) string { return filepath.Join(lib, name) }
	for _, tc := range []struct {
		rec     record
		managed bool
		code    string // "" for a skill adopted as it is
		path    string // the path an inventory lists with the code
		link    string // the symlink an inventory lists with it
		reason  string
	}{
		{rec: record{name: "folder"}},
		{rec: record{name: "client"}},
		{rec: record{name: "linked"}, code: refusedSymlink, path: filepath.Join(root, "work", "linked"),
			reason: "a symlink to " + filepath.Join(root, "work", "linked") + ". To import it, move that folder to " + at("linked")},
		{rec: record{name: "elsewhere"}, code: refusedSymlink, path: filepath.Join(root, "work", "linked"), link: filepath.Join(claude, "elsewhere"),
			reason: "a symlink to " + filepath.Join(root, "work", "linked") + ". To import it, move that folder to " + filepath.Join(claude, "elsewhere")},
		{rec: record{name: "file"}, code: refusedFile, reason: "a file, and a skill is a folder. To import it, put the skill's folder at " + at("file")},
		{rec: record{name: "bare"}, code: refusedNoSkillFile, reason: "a folder with no SKILL.md file. To import it, add a SKILL.md to " + at("bare")},
		{rec: record{name: "who?"}, code: refusedInvalidName, path: at("who?"), reason: "a name agentx cannot store a skill under. To import it, rename " + at("who?")},
		{rec: record{name: "cloned"}, code: refusedRepository, path: filepath.Join(at("cloned"), ".git"),
			reason: "a Git repository of its own. To import it, move " + filepath.Join(at("cloned"), ".git") + " out of the folder"},
		{rec: record{name: "apart", dir: filepath.Join(store, "apart")}, code: refusedUnplaced, path: filepath.Join(store, "apart"),
			reason: "only in " + filepath.Join(store, "apart") + ", where no agent looks for skills. To import it, move that folder to " + at("apart")},
		{rec: record{name: "apart", dir: filepath.Join(store, "apart"), tracked: true}, code: refusedTracked,
			reason: "a whole repository that Skillshare tracks. Add it with 'agentx source add <url>', then install its skills"},
		{rec: record{name: "folder"}, managed: true, code: refusedNameTaken,
			reason: "agentx already manages a skill of this name, whose folder " + at("folder") + " is missing. To import this one, first run 'agentx skill remove folder'"},
	} {
		want := scan.RefusedAdoption{Reason: tc.code, Path: tc.path, Link: tc.link}
		if tc.code != "" {
			want.Name = tc.rec.name
		}
		as, reason, f := inv.asItIsRefusal(tc.rec, tc.managed, inv.adoptSites)
		if as != want || reason != tc.reason || (f == nil) != (tc.reason == "") {
			t.Errorf("%s: asItIsRefusal = %+v, %q, %v, want %+v, %q", tc.rec.name, as, reason, f, want, tc.reason)
		}
	}
}

// TestAdoptable is what an inventory says of the skills the other tools
// installed, judged in one home with no git: a skill an import can adopt is
// named under its tool and the source its record names, one agentx manages
// already too, and one an import cannot adopt with the code of what is in
// the way and the path it is about, under its tool and no source. A skill
// this machine no longer holds is under none. The Vercel skills CLI comes
// first, and the records that name no source before the others. A file that
// is no record file is one warning, and nothing is listed.
func TestAdoptable(t *testing.T) {
	t.Parallel()
	root := t.TempDir()
	lib, universal, config := filepath.Join(root, "agentx", "skills"), filepath.Join(root, ".agents", "skills"), filepath.Join(root, ".config")
	inv := &invocation{dirs: home.Dirs{User: root, Home: filepath.Join(root, "agentx"), Library: lib, Universal: universal, Config: config}}
	h := &harness{t: t, home: root, config: config}
	shared := h.skillshareSkills()
	// Codex reads Universal's skills folder, so Universal is detected.
	if err := os.MkdirAll(filepath.Join(root, ".codex"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{
		filepath.Join(universal, "alpha"), filepath.Join(universal, "other"), filepath.Join(universal, "kept"), filepath.Join(lib, "kept"),
		filepath.Join(root, "work", "linked"), filepath.Join(shared, "beta"), filepath.Join(shared, "apart"),
	} {
		writeFile(t, mkdirs(t, dir, "SKILL.md"), skill(filepath.Base(dir), "A skill"))
	}
	for link, target := range map[string]string{
		filepath.Join(universal, "linked"):            filepath.Join(root, "work", "linked"),
		filepath.Join(root, ".claude", "skills", "x"): filepath.Join(shared, "beta"),
	} {
		if err := os.MkdirAll(filepath.Dir(link), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(target, link); err != nil {
			t.Fatal(err)
		}
	}
	github := lockEntry{Source: "owner/repo", SourceType: "github", SourceURL: "https://github.com/owner/repo.git"}
	h.writeLock(h.lockPath(), map[string]lockEntry{
		"alpha":  github,
		"other":  {Source: "owner/more", SourceType: "github", SourceURL: "https://github.com/owner/more.git"},
		"kept":   github,
		"gone":   github,
		"linked": {Source: "/work/linked", SourceType: "local"},
	})
	h.writeStore(shared, map[string]storeEntry{
		"beta":  {Source: "github.com/team/skills/beta", Type: "github-subdir", RepoURL: "https://github.com/team/skills.git", Subdir: "beta"},
		"apart": {Source: "/work/apart", Type: "local"},
	})
	managed := map[string]lineage.Record{"kept": {Name: "kept", Kind: lineage.KindManaged}}
	var warnings []string
	warn := func(w string) { warnings = append(warnings, w) }

	got := inv.adoptable(managed, home.Settings{}, warn)
	want := []scan.Adoptable{
		{Tool: toolVercel, Skills: []string{}, Refused: []scan.RefusedAdoption{
			{Name: "linked", Reason: refusedSymlink, Path: filepath.Join(root, "work", "linked"), Link: filepath.Join(universal, "linked")},
		}},
		{Tool: toolVercel, Source: "https://github.com/owner/more", Skills: []string{"other"}},
		{Tool: toolVercel, Source: "https://github.com/owner/repo", Skills: []string{"alpha"}, Managed: []string{"kept"}},
		{Tool: toolSkillshare, Skills: []string{}, Refused: []scan.RefusedAdoption{
			{Name: "apart", Reason: refusedUnplaced, Path: filepath.Join(shared, "apart")},
		}},
		{Tool: toolSkillshare, Source: "https://github.com/team/skills", Skills: []string{"beta"}},
	}
	if !reflect.DeepEqual(got, want) || len(warnings) > 0 {
		t.Errorf("adoptable = %+v, warnings %q, want %+v and no warning", got, warnings, want)
	}

	writeFile(t, h.lockPath(), "not a lock file")
	got = inv.adoptable(managed, home.Settings{}, warn)
	if len(got) != 0 || len(warnings) != 1 || !strings.Contains(warnings[0], h.lockPath()) || !strings.HasSuffix(warnings[0], "; the skills another tool installed are not listed") {
		t.Errorf("with a file that is no lock file: adoptable = %+v, warnings %q, want none listed and one warning naming the file", got, warnings)
	}
}

// TestLooseSkillReason says, of an unmanaged skill no tool recorded, why a
// preview lists it as one it cannot adopt, and nothing of one it can: a
// folder of the library or of an agent client's skills directory.
func TestLooseSkillReason(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name   string
		skill  looseSkill
		reason string
	}{
		{"a folder of the library", looseSkill{name: "notes", path: "/lib/notes"}, ""},
		{"a folder of a client", looseSkill{name: "jot", path: "/claude/jot"}, ""},
		{"a symlink in the library", looseSkill{name: "linked", path: "/lib/linked", link: "/work/linked"},
			"a symlink to /work/linked. To import it, move that folder to /lib/linked"},
		{"a folder named as Skillshare names a skill of a group", looseSkill{name: "owner__Notes", path: "/claude/owner__Notes"}, ""},
		{"a name the store cannot hold", looseSkill{name: "who?", path: "/lib/who?"},
			"a name agentx cannot store a skill under. To import it, rename /lib/who?"},
		{"a folder that is a Git repository", looseSkill{name: "cloned", path: "/lib/cloned", repo: "/lib/cloned/.git"},
			"a Git repository of its own. To import it, move /lib/cloned/.git out of the folder"},
		{"a client's folder named as a managed skill", looseSkill{name: "pdf", path: "/claude/pdf", managed: true},
			"/claude/pdf has the name of a skill agentx already manages. To import it, rename that folder"},
		{"a client's folder whose library path is taken", looseSkill{name: "pdf", path: "/claude/pdf", blocked: "/lib/pdf"},
			"/lib/pdf already exists and is not a skill. To import it, move /lib/pdf somewhere else"},
	} {
		if got := tc.skill.reason(); got != tc.reason {
			t.Errorf("%s: reason = %q, want %q", tc.name, got, tc.reason)
		}
	}
}

// TestPreviewSummary is what the result of a preview says it found.
func TestPreviewSummary(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		ready, refused, managed, gone int
		want                          string
	}{
		{0, 0, 0, 0, "nothing to import"},
		{2, 1, 1, 1, "3 unmanaged skills, 2 to import, 1 that cannot be imported, 1 already managed, 1 no longer on this machine"},
		{1, 0, 0, 0, "1 unmanaged skill, 1 to import"},
		{0, 0, 2, 0, "no unmanaged skill, 2 already managed"},
	} {
		if got := previewSummary(tc.ready, tc.refused, tc.managed, tc.gone); got != tc.want {
			t.Errorf("previewSummary(%d, %d, %d, %d) = %q, want %q", tc.ready, tc.refused, tc.managed, tc.gone, got, tc.want)
		}
	}
}

// TestAdoptPlacesDiffer compares the directories an adoption found in the
// clients' own skills directories: by the tree git would record, and by
// their bytes where git cannot record everything one of them holds.
func TestAdoptPlacesDiffer(t *testing.T) {
	t.Parallel()
	whole := func(tree, state string) adoptPlace { return adoptPlace{tree: tree, state: state, whole: true} }
	partial := func(tree, state string) adoptPlace { return adoptPlace{tree: tree, state: state} }
	for _, tc := range []struct {
		name   string
		places []adoptPlace
		differ bool
	}{
		{"one directory", []adoptPlace{whole("t1", "s1")}, false},
		{"the same tree", []adoptPlace{whole("t1", "s1"), whole("t1", "s1")}, false},
		{"the same tree and an empty directory git leaves out", []adoptPlace{whole("t1", "s1"), whole("t1", "s2")}, false},
		{"another tree", []adoptPlace{whole("t1", "s1"), whole("t2", "s2")}, true},
		{"the third differs", []adoptPlace{whole("t1", "s1"), whole("t1", "s1"), whole("t2", "s2")}, true},
		{"what git cannot record, the same bytes", []adoptPlace{partial("t1", "s1"), partial("t1", "s1")}, false},
		{"what git cannot record, other bytes", []adoptPlace{whole("t1", "s1"), partial("t1", "s2")}, true},
	} {
		if got := adoptPlacesDiffer(tc.places); got != tc.differ {
			t.Errorf("%s: adoptPlacesDiffer = %v, want %v", tc.name, got, tc.differ)
		}
	}
}

// TestAdoptSelectionCheck covers the combination of flags that contradicts
// itself, a usage error before anything is read, and the ones that do not.
func TestAdoptSelectionCheck(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name string
		sel  adoptSelection
		says string // "" for a selection that is sound
	}{
		{"a preview", adoptSelection{}, ""},
		{"every skill", adoptSelection{all: true}, ""},
		{"two skills", adoptSelection{names: []string{"alpha", "beta"}}, ""},
		{"every skill and one", adoptSelection{all: true, names: []string{"alpha"}}, "--all and a skill name"},
		{"every skill and a folder", adoptSelection{all: true, folders: []string{"~/pdf"}}, "--all and a folder"},
		{"one skill, forced", adoptSelection{names: []string{"alpha"}, force: true}, ""},
		{"every skill, forced", adoptSelection{all: true, force: true}, "--force needs a skill name"},
		{"a folder, dry", adoptSelection{folders: []string{"~/pdf"}, dryRun: true}, ""},
		{"nothing, dry", adoptSelection{dryRun: true}, "--dry-run needs a folder"},
		{"a skill, dry", adoptSelection{names: []string{"alpha"}, folders: []string{"~/pdf"}, dryRun: true}, "--dry-run expects a skill folder, got a skill name"},
		{"a tool's, dry", adoptSelection{tool: toolVercel, folders: []string{"~/pdf"}, dryRun: true}, "--dry-run and --from"},
	} {
		err := tc.sel.check()
		if tc.says == "" {
			if err != nil {
				t.Errorf("%s: %v, want none", tc.name, err)
			}
			continue
		}
		var f *failure
		if !errors.As(err, &f) || f.status != exitUsage {
			t.Errorf("%s: %v, want a usage error", tc.name, err)
			continue
		}
		contains(t, tc.name, f.message, tc.says)
	}
}

// TestAdoptFlagsThatAskForTwoThings is that check as the command answers
// it: a usage error before any record is read.
func TestAdoptFlagsThatAskForTwoThings(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	out := h.run("--json", "skill", "import", "alpha", "--all")
	equal(t, "exit", out.exit, exitUsage.exit)
	equal(t, "error.code", lastError(t, h.events(out.stdout))["code"], "usage")

	// The argument names a tool; a skill name there is pointed at --skill.
	out = h.run("--json", "skill", "import", "--from", "zoom;out")
	equal(t, "exit", out.exit, exitUsage.exit)
	contains(t, "the hint", lastError(t, h.events(out.stdout))["hint"].(string), "agentx skill import "+shellWord("zoom;out"))
}

// TestMixedPlacements names the configurations that read one directory
// and place skills differently, by name, the ones that place copies first.
func TestMixedPlacements(t *testing.T) {
	t.Parallel()
	zencoder := placeTarget{id: "zencoder", name: "Zencoder"}
	zenflow := placeTarget{id: "zenflow", name: "Zenflow", copies: true}
	other := placeTarget{id: "other", name: "Other", copies: true}
	equal(t, "one each", mixedPlacements([]placeTarget{zencoder, zenflow}),
		"is also read by Zenflow agent which is set to copy files, while Zencoder uses symlinks")
	equal(t, "two that copy", mixedPlacements([]placeTarget{zenflow, zencoder, other}),
		"is also read by Zenflow and Other agents which are set to copy files, while Zencoder uses symlinks")
}

// TestAdoptAddsItsSourcesTogetherInOrder is an import from three sources
// this machine does not hold. Their network runs at once, and each source
// takes two fetches: its ref, and one batch of the SKILL.md blobs with the
// files of the skill installed from it. What the run records still comes
// in the order of the sources: the settings entries, their added times and
// the source events.
func TestAdoptAddsItsSourcesTogetherInOrder(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude", ".codex"}})
	names := []string{"alpha", "beta", "gamma"}
	entries := map[string]lockEntry{}
	var urls []string
	for _, name := range names {
		s := h.newSourceRepo(name+"-skills", true)
		s.skill("skills/"+name, name, "The "+name+" skill", map[string]string{"notes.md": name + " notes\n"})
		s.skill("skills/other", "other", "A skill nobody installed", nil)
		s.commit("skills")
		vercelInstall(t, h, s, "skills/"+name, name)
		entries[name] = lockEntry{Source: "owner/" + name, SourceType: "github", SourceURL: s.url, SkillPath: "skills/" + name + "/SKILL.md"}
		urls = append(urls, s.url)
	}
	h.writeLock(h.lockPath(), entries)

	out := h.run("--json", "--verbose", "skill", "import", "--all")
	equal(t, "exit", out.exit, 0)
	equal(t, "fetches", fetches(out.stderr), 2*len(names))
	equal(t, "installed", len(h.eventsOfType(out.stdout, "library_skill")), len(names))
	var events []string
	for _, ev := range h.eventsOfType(out.stdout, "source") {
		events = append(events, ev["url"].(string))
	}
	equal(t, "source events", strings.Join(events, " "), strings.Join(urls, " "))
	s, err := home.LoadSettings(h.agentx)
	if err != nil {
		t.Fatal(err)
	}
	equal(t, "sources", len(s.Sources), len(urls))
	for i, src := range s.Sources {
		equal(t, "source", src.URL, urls[i])
		if i > 0 && src.Added <= s.Sources[i-1].Added {
			t.Errorf("%s was added at %s, not after %s at %s", src.URL, src.Added, s.Sources[i-1].URL, s.Sources[i-1].Added)
		}
	}
}

// TestAdoptInstallsASkillsCLISkillUnderItsSkillMDName: a skill the Vercel
// skills CLI installed under a folder name its SKILL.md does not give is
// installed from its source under the SKILL.md's name, and the tool's
// folder under the old name goes from the library, so no client lists the
// skill twice; it is never taken as a skill no tool recorded.
func TestAdoptInstallsASkillsCLISkillUnderItsSkillMDName(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("skills", true)
	s.skill("skills/writer", "writer", "Writes", nil)
	s.commit("one skill")
	vercelInstall(t, h, s, "skills/writer", "old-writer")
	h.writeLock(h.lockPath(), map[string]lockEntry{"old-writer": {
		Source: "owner/repo", SourceType: "github", SourceURL: s.url, SkillPath: "skills/writer/SKILL.md",
	}})

	out := h.mustRun("--json", "skill", "import", "--all")
	contains(t, "the rename", out.stderr, "old-writer: renamed to writer to match its SKILL.md")
	equal(t, "kind", h.listed("writer")["kind"], lineage.KindManaged)
	nothingAt(t, "the tool's folder", filepath.Join(h.library, "old-writer"))
	nothingAt(t, "the tool's link", filepath.Join(h.home, ".claude", "skills", "old-writer"))
}
