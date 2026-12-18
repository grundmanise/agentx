package cli

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
)

// absentHarness installs alpha with links in Claude Code and Universal and
// a copy in Cortex Code, which copy_mode records, then deletes its library
// directory the way something outside agentx would: the import branch and
// the three placements are what is left of the skill.
func absentHarness(t *testing.T) (h *harness, claude, cortex string) {
	t.Helper()
	h, _, _ = absentHome.copy(t)
	return h, filepath.Join(h.home, ".claude", "skills", "alpha"), filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")
}

// absentHome is the home absentHarness hands out.
var absentHome = &fixtureHome{
	source: installHome.source,
	dirs:   installHome.dirs,
	build: func(h *harness, s *sourceRepo) []string {
		installHome.build(h, s)
		h.mustRun("skill", "add", s.url, "--name", "alpha")
		h.mustRun("skill", "remove", "alpha", "--from", "cortex")
		h.mustRun("skill", "place", "alpha", "--to", "cortex", "--copy")
		remove(h.t, filepath.Join(h.library, "alpha"))
		return nil
	},
}

// refValue is what a ref of the store holds, empty when it holds
// nothing: the removal under test may have deleted it, which is the thing
// being measured rather than a reason to fail on the spot.
func refValue(t *testing.T, h *harness, ref string) string {
	t.Helper()
	out, err := h.storeGitErr("for-each-ref", "--format=%(objectname)", ref)
	if err != nil {
		t.Fatalf("for-each-ref %s: %v", ref, err)
	}
	return strings.TrimSpace(out)
}

// TestSkillRemoveTakesAwayWhatIsLeftOfASkillTheLibraryNoLongerHolds: the
// listing warns about a managed skill whose library directory is gone until
// it is installed again or removed, and the removal always works, whatever
// the source holds by now. It deletes the import branch, the links into the
// library, dangling now, and the copy this machine recorded, with its copy
// mode. --from is refused, Universal's included: with no library entry
// there is no skill for one configuration to keep while another loses it.
func TestSkillRemoveTakesAwayWhatIsLeftOfASkillTheLibraryNoLongerHolds(t *testing.T) {
	t.Parallel()
	h, claude, cortex := absentHarness(t)
	universal := filepath.Join(h.universal, "alpha")

	for _, from := range []string{"cortex", "universal"} {
		one := h.run("--json", "skill", "remove", "alpha", "--from", from)
		equal(t, "exit of --from "+from, one.exit, 6)
		e := h.one(one.stdout, "error")
		equal(t, "message", e["message"], "the library holds no skill directory for alpha, so it cannot be removed from "+from+" alone")
		equal(t, "hint", e["hint"], "take what is left of it off the machine with 'agentx skill remove alpha'")
	}
	if _, err := os.Lstat(cortex); err != nil {
		t.Errorf("the refused removal took cortex's copy: %v", err)
	}
	if _, ok := isSymlink(t, universal); !ok {
		t.Error("the refused removal took Universal's link")
	}
	equal(t, "copy_mode after the refusal", copyModeOf(t, h, "alpha"), "cortex")

	out := h.run("--json", "skill", "remove", "alpha")
	if out.exit != 0 {
		t.Fatalf("remove: exit %d\n%s", out.exit, out.stderr)
	}
	nothingAt(t, "claude-code's link", claude)
	nothingAt(t, "cortex's copy", cortex)
	nothingAt(t, "Universal's link", universal)
	equal(t, "the import branch", refValue(t, h, "refs/heads/managed/alpha"), "")
	equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "")
	equal(t, "summary", h.one(out.stdout, "result")["summary"], "removed alpha, which the library no longer held: its import branch and 3 placements")
	equal(t, "warnings", strings.Join(warnings(h, out.stderr), "\n"), "")
	equal(t, "journals", journalCount(t, h), 0)
	for _, dir := range []string{h.library, filepath.Dir(claude), filepath.Dir(cortex), h.universal} {
		equal(t, "what is left beside "+dir, strings.Join(hiddenEntries(t, dir), " "), "")
	}
	equal(t, "the listing's warnings", strings.Join(warnings(h, h.mustRun("--json", "skill", "list").stderr), "\n"), "")

	// With the branch gone the name is in neither the library nor the
	// store.
	equal(t, "a second removal", h.run("skill", "remove", "alpha").exit, 5)
}

// TestSkillRemoveOfAnAbsentSkillSaysAnEditedCopyWent: with the library
// directory gone, a recorded copy may be the last of the skill on the
// machine and hold the user's changes. It is compared with the base
// version the import branch names, and a copy that differs from it goes
// with the warning a removal gives a copy that differs, naming the base
// version, since there is no library to differ from.
func TestSkillRemoveOfAnAbsentSkillSaysAnEditedCopyWent(t *testing.T) {
	t.Parallel()
	h, claude, cortex := absentHarness(t)
	writeFile(t, filepath.Join(cortex, "SKILL.md"), skill("alpha", "Edited in the copy"))

	out := h.run("--json", "skill", "remove", "alpha")
	if out.exit != 0 {
		t.Fatalf("remove: exit %d\n%s", out.exit, out.stderr)
	}
	equal(t, "warnings", strings.Join(warnings(h, out.stderr), "\n"),
		"cortex's copy of alpha was different from its base version; removing it deleted those changes ("+cortex+")")
	nothingAt(t, "claude-code's link", claude)
	nothingAt(t, "cortex's copy", cortex)
	equal(t, "the import branch", refValue(t, h, "refs/heads/managed/alpha"), "")
	equal(t, "summary", h.one(out.stdout, "result")["summary"], "removed alpha, which the library no longer held: its import branch and 3 placements")
}

// TestSkillRemoveOfAnAbsentSkillWithNoLineageSaysEveryCopyWent: an import
// branch whose commit carries no lineage agentx can read names no base
// version to compare a recorded copy with, so the removal cannot tell a
// copy holding the user's changes from one that does not: a copy it
// deletes, even one holding the files it was placed with, goes with the
// warning, never silently.
func TestSkillRemoveOfAnAbsentSkillWithNoLineageSaysEveryCopyWent(t *testing.T) {
	t.Parallel()
	h, claude, cortex := absentHarness(t)
	h.storeGit("update-ref", "refs/heads/managed/alpha", h.storeGit("commit-tree", "refs/heads/managed/alpha^{tree}", "-m", "no lineage"))

	out := h.run("--json", "skill", "remove", "alpha")
	if out.exit != 0 {
		t.Fatalf("remove: exit %d\n%s", out.exit, out.stderr)
	}
	equal(t, "warnings", strings.Join(warnings(h, out.stderr), "\n"),
		"cortex's copy of alpha was different from its base version; removing it deleted those changes ("+cortex+")")
	nothingAt(t, "claude-code's link", claude)
	nothingAt(t, "cortex's copy", cortex)
	equal(t, "the import branch", refValue(t, h, "refs/heads/managed/alpha"), "")
	equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "")
	equal(t, "journals", journalCount(t, h), 0)
}

// TestSkillRemoveOfAnAbsentSkillRefusesWhatChangedUnderTheLock: what a
// removal of a skill the library no longer holds takes away is decided by
// what it read before the lock, and it reads both inputs again under it. A
// git wrapper changes one of them right after its read of the refs before
// the lock, the second read of the run, the first being the one that
// tells whether the name is a fork: the library comes to hold the skill
// again, or a fork of the name appears, which the second read of the refs
// refuses as it refuses the import branch moving. The removal then refuses
// before it writes a journal, and every placement, the copy mode and
// whatever the other writer wrote stay as they were.
func TestSkillRemoveOfAnAbsentSkillRefusesWhatChangedUnderTheLock(t *testing.T) {
	t.Parallel()
	real, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name, message string
		fork          string // the fork's ref the wrapper writes; empty when it writes the library
	}{
		{"the library comes to hold the skill", "the library came to hold alpha while it was being removed, so nothing was removed", ""},
		{"a fork appears", "the import branch refs/heads/managed/alpha moved while alpha was being removed, so nothing was removed", "refs/heads/skills/alpha"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			h, claude, cortex := absentHarness(t)
			tip := refValue(t, h, "refs/heads/managed/alpha")
			lib := filepath.Join(h.library, "alpha")
			change := real + " --git-dir=" + shellWord(gitx.StorePath(h.agentx)) + " update-ref " + c.fork + " " + tip + " || exit 1"
			if c.fork == "" {
				// A directory with no SKILL.md is not the skill, so the
				// removal still takes the path of one the library does
				// not hold, until the wrapper writes the SKILL.md.
				if err := os.MkdirAll(lib, 0o755); err != nil {
					t.Fatal(err)
				}
				change = "printf '%s' " + shellWord(skill("alpha", "Back again")) + " > " + shellWord(filepath.Join(lib, "SKILL.md"))
			}
			marks := t.TempDir()
			first, marker := filepath.Join(marks, "read"), filepath.Join(marks, "changed")
			stubGit(t, h, `#!/bin/sh
case " $* " in
*" for-each-ref "*)
	`+real+` "$@"
	status=$?
	if [ ! -e `+shellWord(first)+` ]; then
		: > `+shellWord(first)+`
	elif [ ! -e `+shellWord(marker)+` ]; then
		: > `+shellWord(marker)+`
		`+change+`
	fi
	exit $status
	;;
esac
exec `+real+` "$@"
`)
			out := h.run("--json", "skill", "remove", "alpha")
			equal(t, "exit", out.exit, 6)
			e := h.one(out.stdout, "error")
			equal(t, "message", e["message"], c.message)
			contains(t, "hint", e["hint"].(string), "agentx skill remove alpha")
			equal(t, "journals", journalCount(t, h), 0)
			if _, ok := isSymlink(t, claude); !ok {
				t.Errorf("claude-code's link is gone")
			}
			if info, err := os.Lstat(cortex); err != nil || !info.IsDir() {
				t.Errorf("cortex's copy is gone: %v", err)
			}
			equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "cortex")
			equal(t, "the import branch", refValue(t, h, "refs/heads/managed/alpha"), tip)
			if c.fork == "" {
				equal(t, "the SKILL.md written meanwhile", fileBody(t, filepath.Join(lib, "SKILL.md")), skill("alpha", "Back again"))
			} else {
				equal(t, "the fork written meanwhile", refValue(t, h, c.fork), tip)
			}
			for _, dir := range []string{h.library, filepath.Dir(claude), filepath.Dir(cortex)} {
				equal(t, "what is left beside "+dir, strings.Join(hiddenEntries(t, dir), " "), "")
			}
		})
	}
}

// TestSkillRemoveLeavesADirectoryThatLostItsSKILLmd: a library directory
// without its SKILL.md is not the skill, and may hold what the user moved
// there, so the removal deletes the branch and the links and leaves the
// directory byte for byte, saying so. The listing then warns no more.
func TestSkillRemoveLeavesADirectoryThatLostItsSKILLmd(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha")
	lib := filepath.Join(h.library, "alpha")
	remove(t, filepath.Join(lib, "SKILL.md"))
	left := libraryTree(t, lib)

	out := h.run("skill", "remove", "alpha")
	if out.exit != 0 {
		t.Fatalf("remove: exit %d\n%s", out.exit, out.stderr)
	}
	contains(t, "the text", out.stdout, "✓ removed alpha, which the library no longer held: 3 placements\n")
	contains(t, "the text", out.stdout, "\n  deleted refs/heads/managed/alpha\n")
	equal(t, "the warning", out.stderr, "warning: "+lib+" holds no skill and was kept; move it aside before installing alpha again\n")
	sameTree(t, "the directory left", libraryTree(t, lib), left)
	nothingAt(t, "claude-code's link", filepath.Join(h.home, ".claude", "skills", "alpha"))
	nothingAt(t, "cortex's link", filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha"))
	nothingAt(t, "Universal's link", filepath.Join(h.universal, "alpha"))
	equal(t, "the import branch", refValue(t, h, "refs/heads/managed/alpha"), "")
	equal(t, "the listing's warnings", strings.Join(warnings(h, h.mustRun("--json", "skill", "list").stderr), "\n"), "")
}

// removeChildEnv marks the process TestSkillRemoveOfAnAbsentSkillRecovers
// starts, which removes the skill it names against the parent's temporary
// home and is killed in the middle of it.
const removeChildEnv = "AGENTX_TEST_REMOVE_CHILD"

// TestRemoveChildProcess is not a test: it is the body of that process. It
// does nothing when the variable that marks it is not set.
func TestRemoveChildProcess(t *testing.T) {
	name := os.Getenv(removeChildEnv)
	if name == "" {
		t.Skip("not the remove child process")
	}
	os.Exit(Run(context.Background(), []string{"skill", "remove", name}, processEnv(), strings.NewReader(""), os.Stdout, os.Stderr))
}

// TestSkillRemoveOfAnAbsentSkillRecovers kills the removal with SIGKILL at
// its two durable boundaries: once its journal is on disk, at the first git
// it runs after writing it, which is the read of the import branch its
// deletion goes last with, so every placement is gone and the branch is
// not; and right after that deletion, before the journal was told. The
// next command recovers either one, and the removal is then whole.
func TestSkillRemoveOfAnAbsentSkillRecovers(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name, script string
		branch       bool // the branch is still there when the run is killed
	}{
		{"before the branch is deleted", `
for f in %MUTATIONS%/*.json; do
	if [ -e "$f" ]; then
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
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			h, claude, cortex := absentHarness(t)
			branch := refValue(t, h, "refs/heads/managed/alpha")

			out := killedChild(t, h, "TestRemoveChildProcess", removeChildEnv, "alpha", c.script)
			equal(t, "journals when the removal was killed", journalCount(t, h), 1)
			nothingAt(t, "claude-code's link", claude)
			nothingAt(t, "cortex's copy", cortex)
			if c.branch {
				equal(t, "the import branch when the removal was killed", refValue(t, h, "refs/heads/managed/alpha"), branch)
			} else {
				equal(t, "the import branch when the removal was killed", refValue(t, h, "refs/heads/managed/alpha"), "")
			}

			if got := h.run("config", "set", "label", "recovered"); got.exit != 0 {
				t.Fatalf("the command after the killed removal: exit %d\n%s\nthe killed run:\n%s", got.exit, got.stderr, out)
			}
			equal(t, "journals after recovery", journalCount(t, h), 0)
			equal(t, "the import branch", refValue(t, h, "refs/heads/managed/alpha"), "")
			equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "")
			for _, dir := range []string{h.library, filepath.Dir(claude), filepath.Dir(cortex)} {
				equal(t, "what is left beside "+dir, strings.Join(hiddenEntries(t, dir), " "), "")
			}
			equal(t, "the listing's warnings", strings.Join(warnings(h, h.mustRun("--json", "skill", "list").stderr), "\n"), "")
		})
	}
}
