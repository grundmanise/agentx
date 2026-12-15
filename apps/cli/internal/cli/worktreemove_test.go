package cli

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestTheFirstLockedCommandMovesWorktrees: a home an earlier version of
// agentx left, with each hub skill's directory in a worktree of the store
// and a symlink to it in the library, is moved by the first command that
// takes the lock. Each skill directory takes the place of its library
// symlink, an unpublished edit and an untracked file included, the
// worktrees and their registrations go, and the skill reads modified. A
// worktree in the middle of a git merge is moved as it is, conflict
// markers included, with a warning that the merge was given up.
func TestTheFirstLockedCommandMovesWorktrees(t *testing.T) {
	t.Parallel()
	h, lib := forkHarness(t)
	h.mustRun("skill", "new", "jot")
	worktrees := filepath.Join(h.agentx, "worktrees")
	for _, name := range []string{"notes", "jot"} {
		remove(t, filepath.Join(h.library, name))
		root := filepath.Join(worktrees, name)
		h.storeGit("worktree", "add", "--quiet", root, "skills/"+name)
		if err := os.Symlink(filepath.Join("..", "..", "..", "agentx", "worktrees", name, name), filepath.Join(h.library, name)); err != nil {
			t.Fatal(err)
		}
	}
	writeFile(t, filepath.Join(worktrees, "notes", "notes", "notes.md"), "an edit of mine\n")
	writeFile(t, filepath.Join(worktrees, "notes", "notes", ".env"), "TOKEN=1\n")
	conflicted := "<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> upstream\n"
	writeFile(t, filepath.Join(worktrees, "jot", "jot", "SKILL.md"), conflicted)
	writeFile(t, filepath.Join(h.agentx, "store.git", "worktrees", "jot", "MERGE_HEAD"), h.ref("refs/heads/skills/jot")+"\n")

	out := h.mustRun("--json", "config", "set", "label", "moved")
	jot := filepath.Join(h.library, "jot")
	equal(t, "the warnings", strings.Join(warnings(h, out.stderr), "\n"),
		"jot was in the middle of a git merge in "+filepath.Join(worktrees, "jot")+"; its files were moved to "+jot+" as they were, conflict markers included, and the merge was given up")
	for _, dir := range []string{lib, jot} {
		if info, err := os.Lstat(dir); err != nil || !info.IsDir() {
			t.Errorf("%s is not a directory: %v", dir, err)
		}
	}
	equal(t, "the edit", fileBody(t, filepath.Join(lib, "notes.md")), "an edit of mine\n")
	equal(t, "the untracked file", fileBody(t, filepath.Join(lib, ".env")), "TOKEN=1\n")
	equal(t, "the conflicted file", fileBody(t, filepath.Join(jot, "SKILL.md")), conflicted)
	if _, err := os.Lstat(worktrees); !os.IsNotExist(err) {
		t.Errorf("the worktrees directory is still there: %v", err)
	}
	equal(t, "the store's worktrees", strings.Count(h.storeGit("worktree", "list", "--porcelain"), "worktree "), 1)
	equal(t, "journals", journalCount(t, h), 0)
	equal(t, "state", h.listed("notes")["state"], stateModified)
}

// TestAMoveWhoseCleanupWasCutShortIsFinished: a move whose journal was
// applied, the skill directory at its library entry, but whose process
// died before the worktree went, leaves a worktree holding only its .git
// file. The next locked command drops its registration, its .git file and
// the directory, with no warning.
func TestAMoveWhoseCleanupWasCutShortIsFinished(t *testing.T) {
	t.Parallel()
	h, lib := forkHarness(t)
	worktrees := filepath.Join(h.agentx, "worktrees")
	root := filepath.Join(worktrees, "notes")
	remove(t, lib)
	h.storeGit("worktree", "add", "--quiet", "--lock", "--reason", "agentx fork", root, "skills/notes")
	writeFile(t, filepath.Join(root, "notes", "notes.md"), "an edit of mine\n")
	if err := os.Rename(filepath.Join(root, "notes"), lib); err != nil {
		t.Fatal(err)
	}

	out := h.mustRun("--json", "config", "set", "label", "moved")
	equal(t, "the warnings", strings.Join(warnings(h, out.stderr), "\n"), "")
	equal(t, "the edit", fileBody(t, filepath.Join(lib, "notes.md")), "an edit of mine\n")
	if _, err := os.Lstat(worktrees); !os.IsNotExist(err) {
		t.Errorf("the worktrees directory is still there: %v", err)
	}
	equal(t, "the store's worktrees", strings.Count(h.storeGit("worktree", "list", "--porcelain"), "worktree "), 1)
	equal(t, "journals", journalCount(t, h), 0)
}
