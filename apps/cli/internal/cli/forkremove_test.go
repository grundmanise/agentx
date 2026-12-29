package cli

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

// TestSkillRemoveOfAFork takes two forks off the machine. A merge pending
// refuses the removal, exit 4, and --remote beside --from is a usage error,
// both changing nothing; --remote of a skill of this machine, or of one
// with no source, is refused, exit 6. Then the removal takes the
// placements, the skill folder, which is the library entry, with its
// unpublished edit and ignored file, the branch and the copy mode, leaving
// nothing hidden. A skill folder outside the library, which the library
// entry links to, stays.
func TestSkillRemoveOfAFork(t *testing.T) {
	t.Parallel()
	a, _, _ := forkUpdateHarness(t)
	a.mustRun("skill", "fork", "alpha")
	a.mustRun("skill", "fork", "beta")
	lib := filepath.Join(a.library, "alpha")
	claude := filepath.Join(a.home, ".claude", "skills", "alpha")
	a.mustRun("skill", "place", "alpha", "--copy")
	equal(t, "copy_mode", copyModeOf(t, a, "alpha"), "claude-code")
	tip := a.ref(lineage.ForkRef("alpha"))

	pending := filepath.Join(a.agentx, "merges", "alpha")
	a.storeGit("worktree", "add", "--quiet", "--detach", "--lock", "--reason", pendingReason, pending, tip)
	out := a.run("skill", "remove", "alpha")
	equal(t, "a merge pending: exit", out.exit, 4)
	contains(t, "a merge pending: stderr", out.stderr, "alpha has a merge pending, so it cannot be removed")
	a.storeGit("worktree", "remove", "-f", "-f", pending)
	out = a.run("skill", "remove", "alpha", "--remote", "--from", "claude-code")
	equal(t, "--remote with --from: exit", out.exit, 1)
	contains(t, "--remote with --from: stderr", out.stderr, "--remote and --from claude-code cannot both be given")
	writeFile(t, mkdirs(t, filepath.Join(a.library, "mine"), "SKILL.md"), skill("mine", "My own"))
	for _, name := range []string{"alpha", "mine"} {
		out = a.run("--json", "skill", "remove", name, "--remote")
		equal(t, name+" --remote: exit", out.exit, 6)
		equal(t, name+" --remote: message", a.one(out.stdout, "error")["message"], name+" has no source, so there is nothing to delete remotely")
	}
	equal(t, "the branch, refused", a.ref(lineage.ForkRef("alpha")), tip)

	writeFile(t, filepath.Join(lib, "notes.md"), "edited, never committed\n")
	writeFile(t, filepath.Join(lib, ".DS_Store"), "ignored\n")
	// An update candidate a check pinned goes with its fork, and no other.
	a.storeGit("update-ref", lineage.CandidateRef("alpha"), tip)
	a.storeGit("update-ref", lineage.CandidateRef("beta"), tip)
	out = a.run("skill", "remove", "alpha")
	equal(t, "exit", out.exit, 0)
	equal(t, "alpha's candidate", a.ref(lineage.CandidateRef("alpha")), "")
	equal(t, "beta's candidate", a.ref(lineage.CandidateRef("beta")), tip)
	a.storeGit("update-ref", "-d", lineage.CandidateRef("beta"))
	equal(t, "the text", out.stdout, "✓ removed alpha from the library: 1 placement\n"+
		"  claude-code  copy  "+claude+"\n"+
		"  deleted "+lib+" and refs/heads/skills/alpha\n")
	for what, path := range map[string]string{"the skill folder": lib, "the placement": claude} {
		nothingAt(t, what, path)
	}
	equal(t, "the branch", a.ref(lineage.ForkRef("alpha")), "")
	equal(t, "copy_mode", copyModeOf(t, a, "alpha"), "")
	equal(t, "what is left in the library", strings.Join(hiddenEntries(t, a.library), " "), "")

	// beta's skill folder outside the library, which its library entry
	// links to, is the user's, and the removal takes the link alone.
	betaLib, betaFolder := filepath.Join(a.library, "beta"), filepath.Join(a.home, "folders", "beta")
	if err := os.MkdirAll(filepath.Dir(betaFolder), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(betaLib, betaFolder); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(betaFolder, betaLib); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(betaFolder, "precious.md"), "mine\n")
	a.mustRun("skill", "remove", "beta")
	nothingAt(t, "beta's library entry", betaLib)
	if _, err := os.Stat(filepath.Join(betaFolder, "precious.md")); err != nil {
		t.Errorf("beta's skill folder outside the library: %v", err)
	}
	equal(t, "beta's branch", a.ref(lineage.ForkRef("beta")), "")
	out = a.run("skill", "remove", "beta", "--remote")
	equal(t, "beta, no longer here: exit", out.exit, 5)
}

// TestSkillRemoveOfAForkRecoversWhereItWasKilled kills a fork's removal
// with SIGKILL at two of its durable boundaries: once its journal is on
// disk and its paths are gone, at the read of the branch its deletion goes
// last with, so the placement and the skill folder are gone and the branch
// is not; and right after that deletion, before the journal was told. The
// next command finishes either one.
func TestSkillRemoveOfAForkRecoversWhereItWasKilled(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, script string
		branch       bool // the branch is still there when the run is killed
	}{
		{"once the journal is on disk", `
for f in %MUTATIONS%/*.json; do
	if [ -e "$f" ] && [ ! -e %LIB% ]; then
		kill -9 $PPID
		exit 1
	fi
done
exec %GIT% "$@"
`, true},
		{"after the branch is deleted", `
case " $* " in
*" update-ref "*)
	%GIT% "$@"
	status=$?
	kill -9 $PPID
	exit $status
	;;
esac
exec %GIT% "$@"
`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			h, lib := forkHarness(t)
			tip := h.ref(lineage.ForkRef("notes"))
			out := killedChild(t, h, "TestRemoveChildProcess", removeChildEnv, "notes", strings.ReplaceAll(tc.script, "%LIB%", shellWord(lib)))
			_, kinds := journalKinds(t, h)
			equal(t, "the journal's steps", kinds, "ref, remove, remove, ref")
			nothingAt(t, "the skill folder", lib)
			want := ""
			if tc.branch {
				want = tip
			}
			equal(t, "the branch when the removal was killed", h.ref(lineage.ForkRef("notes")), want)

			if got := h.run("config", "set", "label", "recovered"); got.exit != 0 {
				t.Fatalf("the command after the killed removal: exit %d\n%s\nthe killed run:\n%s", got.exit, got.stderr, out)
			}
			equal(t, "journals after recovery", journalCount(t, h), 0)
			equal(t, "the branch", h.ref(lineage.ForkRef("notes")), "")
			equal(t, "what is left in the library", strings.Join(hiddenEntries(t, h.library), " "), "")
		})
	}
}
