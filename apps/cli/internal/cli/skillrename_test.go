package cli

import (
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

// TestSkillRenameIsAForkAndARemoval renames a skill of this machine. Every
// refusal of either step comes before anything changes: a name outside the
// grammar, a name another skill has, a skill that is not managed and a
// merge pending. The rename is then a fork of the skill under the new name,
// with the old branch's commits as its history and the edit the old one
// held recorded on it, placed where the old one was with its copy mode,
// even once that recorded edit left the copy behind; and the old skill's
// removal, which installs.json records as the old name leaving the library
// and the new one entering it.
func TestSkillRenameIsAForkAndARemoval(t *testing.T) {
	t.Parallel()
	a, _, _ := forkUpdateHarness(t)
	a.mustRun("skill", "fork", "alpha")
	a.commitFork("alpha", "edited since its creation\n")
	a.mustRun("skill", "place", "alpha", "--copy")
	writeFile(t, mkdirs(t, filepath.Join(a.library, "mine"), "SKILL.md"), skill("mine", "My own"))
	old := a.ref(lineage.ForkRef("alpha"))
	before := a.refLines()

	pending := filepath.Join(a.agentx, "merges", "alpha")
	for _, tc := range []struct {
		name string
		args []string
		exit int
		says string
	}{
		{"a name outside the grammar", []string{"alpha", "Renamed"}, 6, "Renamed"},
		{"a name taken", []string{"alpha", "beta"}, 6, "choose another name with 'agentx skill rename alpha <new>'"},
		{"not managed", []string{"mine", "yours"}, 6, "mine is not managed by agentx, so it cannot be renamed"},
		{"a merge pending", []string{"alpha", "renamed"}, 4, "alpha has a merge pending"},
	} {
		if tc.name == "a merge pending" {
			a.storeGit("worktree", "add", "--quiet", "--detach", "--lock", "--reason", pendingReason, pending, old)
		}
		out := a.run(append([]string{"skill", "rename"}, tc.args...)...)
		equal(t, tc.name+": exit", out.exit, tc.exit)
		contains(t, tc.name+": stderr", out.stderr, tc.says)
		equal(t, tc.name+": refs", a.refLines(), before)
	}
	a.storeGit("worktree", "remove", "-f", "-f", pending)
	// An edit the rename records itself, as a commit that leaves the copy
	// behind the library, which a listing no longer counts as a placement;
	// the rename keeps it all the same.
	writeFile(t, filepath.Join(a.forkDir("alpha"), "notes.md"), "edited after the copy\n")

	out := a.run("--json", "skill", "rename", "alpha", "renamed")
	equal(t, "exit", out.exit, 0)
	equal(t, "summary", a.one(out.stdout, "result")["summary"],
		"renamed alpha to renamed in 1 configuration")
	renamed := a.ref(lineage.ForkRef("renamed"))
	recorded := a.parents(renamed)
	equal(t, "the recorded commit's parent", a.parents(recorded), old)
	equal(t, "the rename's subject", a.storeGit("log", "-1", "--format=%s", renamed), "Rename alpha to renamed")
	equal(t, "the renamed skill's edit", fileBody(t, filepath.Join(a.forkDir("renamed"), "notes.md")), "edited after the copy\n")
	equal(t, "the renamed skill's state, edited since its creation", a.listed("renamed")["state"], stateModified)
	diff := a.mustRun("skill", "diff", "renamed").stdout
	contains(t, "the renamed skill's diff: the edit", diff, "notes.md")
	contains(t, "its SKILL.md", fileBody(t, filepath.Join(a.forkDir("renamed"), "SKILL.md")), "name: renamed")
	equal(t, "copy_mode of the renamed skill", copyModeOf(t, a, "renamed"), "claude-code")
	equal(t, "copy_mode of the old one", copyModeOf(t, a, "alpha"), "")
	if _, ok := isSymlink(t, filepath.Join(a.home, ".claude", "skills", "renamed")); ok || !lexists(filepath.Join(a.home, ".claude", "skills", "renamed", "SKILL.md")) {
		t.Error("the renamed skill is not copied where the old one was")
	}
	equal(t, "the old branch", a.ref(lineage.ForkRef("alpha")), "")
	nothingAt(t, "the old library entry", filepath.Join(a.library, "alpha"))
	// By its name the renamed skill is another skill: it entered the
	// library, and the old one left it.
	if storedInstall(t, a, home.OwnInstall("renamed")).Added == "" || storedInstall(t, a, home.OwnInstall("alpha")).Removed == "" {
		t.Error("installs.json holds no add of renamed or no removal of alpha")
	}
}

// TestSkillRenameNamesTheCommandThatFinishesIt: a removal that fails once
// the fork is made says so and names the command that finishes the rename,
// and here, since that command would drop a commit the new fork lacks,
// how to keep it first.
// A git wrapper moves the old fork's branch at the last moment it can, as
// a commit made with git on its branch would: after the removal read it
// under its lock, at the journal's first transaction, which holds the
// branch to the commit the fork was made from. The removal refuses there,
// before anything of the old fork goes, rather than delete a commit the
// new fork lacks, and leaves no journal for every later command to refuse
// at.
func TestSkillRenameNamesTheCommandThatFinishesIt(t *testing.T) {
	t.Parallel()
	real, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	h, lib := forkHarness(t)
	tip := h.ref(lineage.ForkRef("notes"))
	moved := h.storeGit("commit-tree", tip+"^{tree}", "-p", tip, "-m", "made with git")
	marker := filepath.Join(t.TempDir(), "moved")
	stubGit(t, h, `#!/bin/sh
case " $* " in
*" for-each-ref --format=%(refname)%00%(objectname) refs/heads/skills/notes ")
	if [ ! -e `+shellWord(marker)+` ]; then
		: > `+shellWord(marker)+`
		`+real+` --git-dir=`+shellWord(gitx.StorePath(h.agentx))+` update-ref refs/heads/skills/notes `+moved+` || exit 1
	fi ;;
esac
exec `+real+` "$@"
`)
	out := h.run("--json", "skill", "rename", "notes", "jottings")
	equal(t, "exit", out.exit, 6)
	e := h.one(out.stdout, "error")
	equal(t, "message", e["message"], "jottings was created, but notes could not be removed: notes changed while it was being removed, so nothing was removed")
	contains(t, "hint", e["hint"].(string), "to keep what it holds now, run 'agentx skill remove jottings' and 'agentx skill rename notes jottings' again")
	if made := h.ref(lineage.ForkRef("jottings")); made == "" || h.parents(made) != tip {
		t.Error("the new fork is not there, made from the old one's tip")
	}
	equal(t, "the old branch", h.ref(lineage.ForkRef("notes")), moved)
	equal(t, "journals", journalCount(t, h), 0)
	if !lexists(filepath.Join(lib, "SKILL.md")) || len(hiddenEntries(t, h.library)) > 0 {
		t.Error("the refused removal took something of the old fork")
	}
}

// TestRenameFinish: the hint of a rename whose removal failed finishes it,
// unless the old skill holds work the new one lacks, which it says how to
// keep before naming the removal that drops it.
func TestRenameFinish(t *testing.T) {
	t.Parallel()
	finish := skillCommand("remove", "notes")
	for _, tc := range []struct {
		name string
		err  error
		want string
	}{
		{"another failure", refuse(exitStore, "cannot read", ""),
			"run 'agentx skill remove notes' to finish the rename"},
		{"unpublished edits", uncommittedRefusal("notes", "removed"),
			"to keep the edits, run 'agentx skill remove jottings' and 'agentx skill rename notes jottings' again, which records them; to drop them, run 'agentx skill remove notes'"},
		{"a branch that moved", movedWhileRemoved("notes"),
			"notes's branch moved since jottings was forked from it; to keep what it holds now, run 'agentx skill remove jottings' and 'agentx skill rename notes jottings' again; to drop it, run 'agentx skill remove notes'"},
	} {
		equal(t, tc.name, renameFinish("notes", "jottings", finish, tc.err), tc.want)
	}
}
