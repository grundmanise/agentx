package cli

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestSkillPlaceLaysOutAMissingSkillFolder: a hub skill's skill folder may
// sit outside the library, its library entry a symlink to it, and is read
// there: skill diff shows an edit made in it. Once that folder is deleted,
// skill list names it as missing, skill diff refuses for it, exit 6, and
// skill place lays the branch tip out again as a directory in the library,
// in place of the symlink, and places it, the skill current again.
func TestSkillPlaceLaysOutAMissingSkillFolder(t *testing.T) {
	t.Parallel()
	h, lib := forkHarness(t)
	claude := filepath.Join(h.home, ".claude", "skills", "notes")
	tip := libraryTree(t, lib)
	folder := filepath.Join(h.home, "folders", "notes")
	if err := os.MkdirAll(filepath.Dir(folder), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(lib, folder); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(folder, lib); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(folder, "notes.md"), "notes kept elsewhere\n")
	contains(t, "skill diff of the folder", h.mustRun("skill", "diff", "notes").stdout, "+notes kept elsewhere")
	equal(t, "state with the edit", h.listed("notes")["state"], stateModified)

	remove(t, folder)
	list := h.mustRun("--json", "skill", "list")
	contains(t, "skill list's warnings", strings.Join(warnings(h, list.stderr), "\n"),
		"notes's skill folder "+folder+" is missing; run 'agentx skill place notes' to lay it out again from its branch")
	out := h.run("--json", "skill", "diff", "notes")
	equal(t, "skill diff: exit", out.exit, 6)
	equal(t, "skill diff: message", h.one(out.stdout, "error")["message"], "notes's skill folder "+folder+" is missing")

	out = h.mustRun("--json", "skill", "place", "notes")
	if info, err := os.Lstat(lib); err != nil || !info.IsDir() {
		t.Fatalf("%s is not a directory: %v", lib, err)
	}
	sameTree(t, "the skill folder", libraryTree(t, lib), tip)
	linksToLibrary(t, "claude's placement", claude, lib)
	contains(t, "summary", h.one(out.stdout, "result")["summary"].(string), "; laid notes's skill folder out again from its branch")
	equal(t, "state", h.listed("notes")["state"], stateCurrent)
	cleanAfterPlace(t, h, h.library)
}
