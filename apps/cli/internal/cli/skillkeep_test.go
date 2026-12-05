package cli

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestSkillUpdateKeepsOneSidePerFile: skill show reports a pending merge
// with the content of both versions of every file left to resolve, none
// for a side that deleted it, and the files the update changes that merged
// on their own. --keep-local and --keep-remote set each file to one side,
// a deletion and a merged file included, and apply the merge: a file not
// named comes in as the checkout holds it, an edit made there included,
// the checkout goes and the update is no longer offered. A path the update
// does not change is refused before anything is written.
func TestSkillUpdateKeepsOneSidePerFile(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("keep", true)
	s.skill("skills/keep-dir", "keep", "One side per file", map[string]string{
		"notes.md": "one\ntwo\nthree\n",
		"gone.md":  "gone\n",
		"other.md": "other\n",
		"more.md":  "more\n",
		"same.md":  "same\n",
	})
	s.commit("first version")
	h.mustRun("skill", "add", s.url)
	s.write("skills/keep-dir/notes.md", "one\ntwo, upstream\nthree\n")
	s.write("skills/keep-dir/other.md", "other, upstream\n")
	s.write("skills/keep-dir/more.md", "more, upstream\n")
	s.run("rm", "--quiet", "skills/keep-dir/gone.md")
	s.commit("second version")
	h.mustRun("skill", "check-updates")
	editLibrary(t, h, "keep", "notes.md", "one\ntwo, mine\nthree\n")
	editLibrary(t, h, "keep", "gone.md", "gone, edited here\n")
	equal(t, "exit of the update", h.run("skill", "update", "keep").exit, 4)

	show := h.mustRun("--json", "skill", "show", "keep")
	ev := h.one(show.stdout, "conflict")
	equal(t, "files", conflictPaths(ev), "gone.md,notes.md")
	notes := fileOf(t, ev, "notes.md")
	equal(t, "mine_text", notes["mine_text"], "one\ntwo, mine\nthree\n")
	equal(t, "theirs_text", notes["theirs_text"], "one\ntwo, upstream\nthree\n")
	var merged []string
	for _, f := range ev["merged"].([]any) {
		merged = append(merged, f.(map[string]any)["path"].(string))
	}
	equal(t, "merged", strings.Join(merged, ","), "more.md,other.md")
	gone := fileOf(t, ev, "gone.md")
	equal(t, "gone mine_text", gone["mine_text"], "gone, edited here\n")
	if _, ok := gone["theirs_text"]; ok {
		t.Errorf("a file the update deleted carries theirs_text %v", gone["theirs_text"])
	}

	refused := h.run("--json", "skill", "update", "keep", "--keep-local", "same.md")
	equal(t, "exit of a path the update does not change", refused.exit, 6)
	equal(t, "message", h.one(refused.stdout, "error")["message"], "same.md is not a file the update of keep changes")

	more := strings.TrimSpace(checkoutGit(t, h, "keep", "ls-files", "*more.md"))
	writeFile(t, filepath.Join(pendingCheckout(h, "keep"), filepath.FromSlash(more)), "more, edited in the merge\n")
	out := h.run("--json", "skill", "update", "keep", "--keep-local", "notes.md", "--keep-local", "other.md", "--keep-remote", "gone.md")
	equal(t, "exit", out.exit, 0)
	lib := filepath.Join(h.library, "keep")
	equal(t, "notes.md", string(readFile(t, filepath.Join(lib, "notes.md"))), "one\ntwo, mine\nthree\n")
	equal(t, "other.md", string(readFile(t, filepath.Join(lib, "other.md"))), "other\n")
	equal(t, "more.md", string(readFile(t, filepath.Join(lib, "more.md"))), "more, edited in the merge\n")
	if _, err := os.Lstat(filepath.Join(lib, "gone.md")); !os.IsNotExist(err) {
		t.Errorf("gone.md is still there: %v", err)
	}
	noCheckout(t, h, "keep")
	again := h.mustRun("--json", "skill", "update", "keep")
	equal(t, "the update once applied", h.one(again.stdout, "result")["summary"], "keep is up to date as of the last update check; run 'agentx skill check-updates' to look again")
}
