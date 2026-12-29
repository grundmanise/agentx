package cli

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

// TestAdoptAFolderInItsPlace imports a folder that holds two skill folders
// and no SKILL.md of its own: each becomes a skill of this machine in its
// place, its library entry a symlink to it, the .git at one's root left out
// of its first commit. Once that folder moves, the listing and the
// inventory keep the skill, folder missing at the path it expected; skill
// relink points it at the folder again, and, once the folder is gone, lays
// the branch tip out in a new one, or as the library entry itself.
func TestAdoptAFolderInItsPlace(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	skills := filepath.Join(h.home, "Code", "skills")
	pdf, notes := filepath.Join(skills, "pdf"), filepath.Join(skills, "notes")
	writeFile(t, mkdirs(t, pdf, "SKILL.md"), skill("pdf", "Read PDFs"))
	writeFile(t, filepath.Join(pdf, "forms.md"), "forms\n")
	writeFile(t, mkdirs(t, filepath.Join(pdf, ".git"), "HEAD"), "ref: refs/heads/main\n")
	writeFile(t, mkdirs(t, notes, "SKILL.md"), skill("notes", "Take notes"))
	kit := filepath.Join(skills, "docs-kit")
	writeFile(t, mkdirs(t, kit, "SKILL.md"), skill("docs", "Write docs"))

	// A dry run plans each skill folder as the import does, refuses one
	// alone, and changes nothing. A Git repository nested in a skill folder
	// refuses it, as the import would, unless an ignore rule covers it.
	file := filepath.Join(h.home, "Code", "readme.md")
	writeFile(t, file, "not a skill\n")
	twin := filepath.Join(h.home, "Twin", "notes")
	writeFile(t, mkdirs(t, twin, "SKILL.md"), skill("notes", "Other notes"))
	vendored, covered := filepath.Join(h.home, "Vendored", "vendored"), filepath.Join(h.home, "Vendored", "covered")
	for _, folder := range []string{vendored, covered} {
		writeFile(t, mkdirs(t, folder, "SKILL.md"), skill(filepath.Base(folder), "Vendors a library"))
		writeFile(t, mkdirs(t, filepath.Join(folder, "lib", ".git"), "HEAD"), "ref: refs/heads/main\n")
	}
	writeFile(t, filepath.Join(covered, ".gitignore"), "lib/\n")
	out := h.mustRun("--json", "skill", "import", "--dry-run", "~/Code/skills", "~/Twin/notes", "~/Code/readme.md", "~/Vendored")
	previews := h.eventsOfType(out.stdout, "folder_import")
	equal(t, "dry run: the skill folders", len(previews), 7)
	for i, want := range []struct{ name, folder, state string }{
		{"covered", realPath(covered), adoptCandidate},
		{"docs-kit", realPath(kit), adoptCandidate},
		{"notes", realPath(notes), adoptCandidate},
		{"notes", realPath(twin), adoptRefused},
		{"pdf", realPath(pdf), adoptCandidate},
		{"readme.md", realPath(file), adoptRefused},
		{"vendored", realPath(vendored), adoptRefused},
	} {
		equal(t, want.name+": name", previews[i]["name"], want.name)
		equal(t, want.name+": folder", previews[i]["folder"], want.folder)
		equal(t, want.name+": state", previews[i]["state"], want.state)
	}
	equal(t, "dry run: the name its SKILL.md gives", previews[1]["as"], "docs")
	equal(t, "dry run: stays where it is", previews[2]["action"], folderKeep)
	equal(t, "dry run: one name", previews[3]["reason"], realPath(twin)+" and "+realPath(notes)+" would both be imported as notes")
	contains(t, "dry run: a file", previews[5]["reason"].(string), "is a file; use a skill folder")
	equal(t, "dry run: a nested repository", previews[6]["reason"], "vendored holds a Git repository")
	equal(t, "dry run: the summary", h.one(out.stdout, "result")["summary"], "4 to import, 3 that cannot be imported")
	if lexists(filepath.Join(h.library, "pdf")) || lexists(filepath.Join(h.agentx, "store.git")) {
		t.Error("the dry run changed the machine")
	}
	remove(t, filepath.Dir(twin))
	remove(t, filepath.Dir(vendored))

	out = h.mustRun("--json", "skill", "import", "~/Code/skills")
	equal(t, "the adoption events", len(h.eventsOfType(out.stdout, "adoption")), 0)
	docs := filepath.Join(skills, "docs")
	contains(t, "the rename", out.stderr, "docs-kit: renamed to docs to match its SKILL.md")
	nothingAt(t, "the renamed folder", kit)
	equal(t, "the summary", h.one(out.stdout, "result")["summary"],
		"imported docs skill from "+realPath(docs)+"; imported notes skill from "+realPath(notes)+"; imported pdf skill from "+realPath(pdf))
	for _, folder := range []string{pdf, notes, docs} {
		name := filepath.Base(folder)
		if target, _ := os.Readlink(filepath.Join(h.library, name)); target != realPath(folder) {
			t.Errorf("%s's library entry links to %q", name, target)
		}
		ev := h.librarySkill(out.stdout, name)
		equal(t, name+": kind", ev["kind"], lineage.KindManaged)
		equal(t, name+": skill folder", ev["skill_folder"], realPath(folder))
	}
	equal(t, "pdf's first commit", h.storeGit("ls-tree", "-r", "--name-only", h.ref(lineage.ForkRef("pdf"))), "pdf/SKILL.md\npdf/forms.md")
	equal(t, "pdf's subject", h.storeGit("log", "-1", "--format=%s", h.ref(lineage.ForkRef("pdf"))), "Adopt pdf")

	moved := filepath.Join(h.home, "Moved", "pdf")
	if err := os.MkdirAll(filepath.Dir(moved), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(pdf, moved); err != nil {
		t.Fatal(err)
	}
	ev := h.listed("pdf")
	equal(t, "moved: folder missing", ev["folder_missing"], true)
	equal(t, "moved: skill folder", ev["skill_folder"], realPath(pdf))
	equal(t, "moved: the inventory", h.inventoryLibrary("pdf")["folder_missing"], true)
	contains(t, "moved: the row", h.mustRun("skill", "list").stdout, "folder missing")
	out = h.run("--json", "skill", "relink", "notes", pdf)
	equal(t, "pdf's missing folder: exit", out.exit, exitRefused.exit)
	contains(t, "pdf's missing folder: the error", lastError(t, h.events(out.stdout))["message"].(string), "is already pdf's skill folder")

	out = h.mustRun("--json", "skill", "relink", "pdf", moved)
	equal(t, "relinked: summary", h.one(out.stdout, "result")["summary"], "linked pdf to "+realPath(moved))
	ev = h.librarySkill(out.stdout, "pdf")
	equal(t, "relinked: skill folder", ev["skill_folder"], realPath(moved))
	equal(t, "relinked: state", ev["state"], stateCurrent)

	remove(t, filepath.Dir(moved))
	restored := filepath.Join(h.home, "Restored", "pdf")
	out = h.mustRun("--json", "skill", "relink", "pdf", restored)
	equal(t, "restored: summary", h.one(out.stdout, "result")["summary"],
		"restored pdf in "+realPath(restored))
	equal(t, "restored: the file", fileBody(t, filepath.Join(restored, "forms.md")), "forms\n")
	equal(t, "restored: state", h.librarySkill(out.stdout, "pdf")["state"], stateCurrent)

	out = h.mustRun("--json", "skill", "relink", "pdf", filepath.Join(h.library, "pdf"))
	if info, err := os.Lstat(filepath.Join(h.library, "pdf")); err != nil || !info.IsDir() {
		t.Fatalf("the library entry is not a directory: %v", err)
	}
	equal(t, "in the library: the file", fileBody(t, filepath.Join(h.library, "pdf", "forms.md")), "forms\n")
	equal(t, "in the library: the folder kept", fileBody(t, filepath.Join(restored, "forms.md")), "forms\n")

	other := filepath.Join(h.home, "Other")
	writeFile(t, mkdirs(t, other, "SKILL.md"), skill("xlsx", "Read spreadsheets"))
	writeFile(t, mkdirs(t, filepath.Join(h.library, "loose"), "SKILL.md"), skill("loose", "A loose skill"))
	refs := h.storeGit("for-each-ref")
	for _, c := range []struct {
		args []string
		exit status
		want string
	}{
		{[]string{"notes", other}, exitRefused, "SKILL.md in " + realPath(other) + " is named xlsx, not notes"},
		{[]string{"pdf", restored}, exitRefused, filepath.Join(h.library, "pdf") + " already holds pdf's skill folder"},
		{[]string{"loose", other}, exitNotFound, "agentx manages no skill called loose on this machine"},
		{[]string{"notes", "~/.claude/skills/notes-folder"}, exitRefused, "is Claude Code's skills directory, so it cannot hold notes's skill folder"},
	} {
		out := h.run(append([]string{"--json", "skill", "relink"}, c.args...)...)
		equal(t, c.args[0]+": exit", out.exit, c.exit.exit)
		contains(t, c.args[0]+": the error", lastError(t, h.events(out.stdout))["message"].(string), c.want)
	}
	equal(t, "the refs after the refusals", h.storeGit("for-each-ref"), refs)

	outer := filepath.Join(h.home, "Nest", "outer")
	writeFile(t, mkdirs(t, outer, "SKILL.md"), skill("outer", "Holds another"))
	writeFile(t, mkdirs(t, filepath.Join(outer, "inner"), "SKILL.md"), skill("inner", "Held by another"))
	out = h.run("--json", "skill", "import", "~/Nest/outer", "~/Nest/outer/inner")
	equal(t, "nested folders: exit", out.exit, exitRefused.exit)
	contains(t, "nested folders: the error", lastError(t, h.events(out.stdout))["message"].(string),
		realPath(outer)+" holds inner's skill folder")
	equal(t, "the refs after the nested folders", h.storeGit("for-each-ref"), refs)
}

func TestEmptyFolder(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, ".DS_Store"), "")
	equal(t, "a system file", emptyFolder(dir), true)
	other := t.TempDir()
	writeFile(t, mkdirs(t, filepath.Join(other, ".DS_Store"), "notes.md"), "mine\n")
	equal(t, "a directory named like one", emptyFolder(other), false)
}

// TestDefaultSkillsFolder sets the default skills folder: skill new and an
// import out of an agent client's own skills directory put the skill in
// <folder>/<name>, its library entry a symlink to it, and the setting is in
// the settings the inventory carries. --library sets it back, which moves
// nothing, and a folder inside the library
// is refused.
func TestDefaultSkillsFolder(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	folder := filepath.Join(h.home, "Code", "skills")
	out := h.mustRun("--json", "config", "skills-folder", "~/Code/skills")
	equal(t, "the setting", h.one(out.stdout, "settings")["settings"].(map[string]any)["skills_folder"], folder)
	equal(t, "the inventory's setting", h.inventory(t)["settings"].(map[string]any)["skills_folder"], folder)

	h.mustRun("skill", "new", "release-notes")
	jot := filepath.Join(h.home, ".claude", "skills", "jot")
	writeFile(t, mkdirs(t, jot, "SKILL.md"), skill("jot", "Jot things down"))
	preview := h.one(h.mustRun("--json", "skill", "import", "--dry-run", "~/.claude/skills/jot").stdout, "folder_import")
	equal(t, "dry run: moves", preview["action"], folderMove)
	equal(t, "dry run: to", preview["to"], filepath.Join(folder, "jot"))
	h.mustRun("skill", "import", "jot")
	for _, name := range []string{"release-notes", "jot"} {
		if target, _ := os.Readlink(filepath.Join(h.library, name)); target != filepath.Join(folder, name) {
			t.Errorf("%s's library entry links to %q", name, target)
		}
		if !holdsSkillFile(filepath.Join(folder, name)) {
			t.Errorf("%s holds no SKILL.md", filepath.Join(folder, name))
		}
	}
	linksToLibrary(t, "jot's placement", jot, filepath.Join(h.library, "jot"))

	out = h.run("--json", "config", "skills-folder", filepath.Join(h.library, "mine"))
	equal(t, "inside the library: exit", out.exit, exitRefused.exit)
	contains(t, "inside the library: the error", lastError(t, h.events(out.stdout))["message"].(string), "is inside the library")
	out = h.run("--json", "config", "skills-folder", "~/.claude/skills")
	equal(t, "a client's skills directory: exit", out.exit, exitRefused.exit)
	contains(t, "a client's skills directory: the error", lastError(t, h.events(out.stdout))["message"].(string), "is Claude Code's skills directory")

	mine := filepath.Join(h.home, "Mine")
	h.mustRun("config", "skills-folder", "~/Mine")
	writeFile(t, mkdirs(t, mine, "SKILL.md"), skill("Mine", "A skill of its own"))
	h.mustRun("skill", "import", "~/Mine")
	out = h.run("--json", "skill", "new", "child")
	equal(t, "inside a skill's folder: exit", out.exit, exitRefused.exit)
	contains(t, "inside a skill's folder: the error", lastError(t, h.events(out.stdout))["message"].(string), "is inside Mine's skill folder")
	if lexists(filepath.Join(mine, "child")) {
		t.Error("child was created inside Mine's folder")
	}
	writeFile(t, mkdirs(t, filepath.Join(h.home, ".claude", "skills", "pad"), "SKILL.md"), skill("pad", "A scratch pad"))
	preview = h.one(h.mustRun("--json", "skill", "import", "--dry-run", "~/.claude/skills/pad").stdout, "folder_import")
	equal(t, "dry run into a skill's folder: state", preview["state"], adoptRefused)
	contains(t, "dry run into a skill's folder: the reason", preview["reason"].(string), "is inside Mine's skill folder")

	out = h.mustRun("--json", "config", "skills-folder", "--library")
	if _, set := h.one(out.stdout, "settings")["settings"].(map[string]any)["skills_folder"]; set {
		t.Error("the setting is still there")
	}
	equal(t, "kept where it was", strings.Join(skillFolders(folder), " "), "jot release-notes")
}

// TestAdoptFoldersRefusedBeforeAnyIsImported refuses a run whose skill
// folders would hold one another once a skill out of an agent client's own
// skills directory moves to the default skills folder, and one whose
// folder holds a Git repository the import would refuse: no skill of the
// run is imported.
func TestAdoptFoldersRefusedBeforeAnyIsImported(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	outer := filepath.Join(h.home, "Code", "outer")
	writeFile(t, mkdirs(t, outer, "SKILL.md"), skill("outer", "Holds the default folder"))
	foo := filepath.Join(h.home, ".claude", "skills", "foo")
	writeFile(t, mkdirs(t, foo, "SKILL.md"), skill("foo", "An agent's own skill"))
	h.mustRun("config", "skills-folder", "~/Code/outer")
	out := h.run("--json", "skill", "import", "foo", "~/Code/outer")
	equal(t, "folders held: exit", out.exit, exitRefused.exit)
	contains(t, "folders held: the error", lastError(t, h.events(out.stdout))["message"].(string), "holds foo's skill folder")

	batch := filepath.Join(h.home, "Batch")
	writeFile(t, mkdirs(t, filepath.Join(batch, "a"), "SKILL.md"), skill("a", "Fine"))
	writeFile(t, mkdirs(t, filepath.Join(batch, "b"), "SKILL.md"), skill("b", "Vendors a library"))
	writeFile(t, mkdirs(t, filepath.Join(batch, "b", "lib", ".git"), "HEAD"), "ref: refs/heads/main\n")
	out = h.run("--json", "skill", "import", "~/Batch")
	equal(t, "a nested repository: exit", out.exit, exitRefused.exit)
	contains(t, "a nested repository: the error", lastError(t, h.events(out.stdout))["message"].(string), "b holds a Git repository")

	for _, name := range []string{"foo", "outer", "a", "b"} {
		if lexists(filepath.Join(h.library, name)) {
			t.Errorf("%s was imported", name)
		}
	}
	if !holdsSkillFile(foo) {
		t.Error("foo left the agent's skills directory")
	}
}

func TestRelinkAgain(t *testing.T) {
	t.Parallel()
	equal(t, "a name", relinkAgain("pdf"), "run 'agentx skill relink pdf <folder>' to point it at its folder")
	equal(t, "a name with a dash", relinkAgain("-mine"), "run 'agentx skill relink -- -mine <folder>' to point it at its folder")
}

func TestIsFolderArg(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		arg  string
		want bool
	}{
		{"pdf", false},
		{"owner__pdf", false},
		{"./pdf", true},
		{"..", true},
		{"~", true},
		{"~/Code/pdf", true},
		{"Code/pdf", true},
		{"/abs/pdf", true},
	} {
		equal(t, c.arg, isFolderArg(c.arg), c.want)
	}
}

func TestWithin(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		path, dir string
		want      bool
	}{
		{"/a/b", "/a/b", true},
		{"/a/b/c", "/a/b", true},
		{"/a/bc", "/a/b", false},
		{"/a", "/a/b", false},
		{"/a/b", "/", true},
	} {
		equal(t, c.path+" in "+c.dir, within(c.path, c.dir), c.want)
	}
}

// TestAdoptRenamesOneFolderToAName: two folders whose SKILL.md give one
// name, in two parents, cannot both take it. The dry run promises the
// name to the first alone, and the import renames that one and keeps the
// other's name.
func TestAdoptRenamesOneFolderToAName(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	one, two := filepath.Join(h.home, "One", "a"), filepath.Join(h.home, "Two", "b")
	for _, folder := range []string{one, two} {
		writeFile(t, mkdirs(t, folder, "SKILL.md"), skill("x", "One name"))
	}
	out := h.mustRun("--json", "skill", "import", "--dry-run", "~/One/a", "~/Two/b")
	previews := h.eventsOfType(out.stdout, "folder_import")
	equal(t, "dry run: the skill folders", len(previews), 2)
	equal(t, "dry run: the first takes the name", previews[0]["as"], "x")
	equal(t, "dry run: the second keeps its own", previews[1]["as"], nil)

	out = h.mustRun("--json", "skill", "import", "~/One/a", "~/Two/b")
	contains(t, "the rename", out.stderr, "a: renamed to x to match its SKILL.md")
	contains(t, "the name kept", out.stderr, "b: its SKILL.md names it x, which is taken, so it keeps the name b")
	equal(t, "x", h.librarySkill(out.stdout, "x")["skill_folder"], realPath(filepath.Join(h.home, "One", "x")))
	equal(t, "b", h.librarySkill(out.stdout, "b")["skill_folder"], realPath(two))
}
