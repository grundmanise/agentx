package cli

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

// TestSkillRemoveOfAFork takes a fork off machine a, which published it,
// while machine b, which installed it, keeps it. A merge pending refuses
// the removal, exit 4, and --remote beside --from is a usage error, both
// changing nothing. Then the removal takes the placements, the skill
// folder, which is the library entry, with its unpublished edit and
// ignored file, the branch and the copy mode, leaving nothing hidden; the
// hub keeps its branch. --remote then on beta removes it here, but for its
// skill folder outside the library, which the library entry links to and
// which stays, and a push git cannot make leaves its branch there, exit 3,
// and run again it deletes that branch alone, as it does alpha's; asked
// again, neither holds it, exit 5. b still has both forks after an update
// of every skill, which reads them not published, and a bare publish
// leaves them out, naming each; after a removal of one, a publish of the
// other by name puts it back. --remote of a skill of a shared source, or
// of one with no source, is refused, exit 6, before the hub is fetched.
func TestSkillRemoveOfAFork(t *testing.T) {
	t.Parallel()
	a, b, s, remote := twoHomes(t)
	lib := filepath.Join(a.library, "alpha")
	claude := filepath.Join(a.home, ".claude", "skills", "alpha")
	a.mustRun("skill", "place", "alpha", "--copy")
	equal(t, "copy_mode", copyModeOf(t, a, "alpha"), "claude-code")
	tip := a.ref(lineage.ForkRef("alpha"))

	pending := filepath.Join(a.agentx, "merges", "alpha")
	a.storeGit("worktree", "add", "--quiet", "--detach", "--lock", "--reason", pendingReason, pending, tip)
	out := a.run("skill", "remove", "alpha")
	equal(t, "a merge pending: exit", out.exit, 4)
	contains(t, "a merge pending: stderr", out.stderr, "alpha has a merge pending, so it cannot be removed until the merge is resolved or given up")
	a.storeGit("worktree", "remove", "-f", "-f", pending)
	out = a.run("skill", "remove", "alpha", "--remote", "--from", "claude-code")
	equal(t, "--remote with --from: exit", out.exit, 1)
	contains(t, "--remote with --from: stderr", out.stderr, "--remote and --from claude-code cannot both be given")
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
	equal(t, "the remote's alpha", remoteGit(t, a, remote, "rev-parse", "refs/heads/skills/alpha"), tip)

	// A push git cannot make leaves the hub's branch, and the
	// same command, run again, deletes it alone.
	real, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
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
	path := a.env["PATH"]
	stubGit(t, a, "#!/bin/sh\ncase \" $* \" in *\" push \"*) echo 'fatal: unable to access the remote' >&2; exit 128 ;; esac\nexec "+real+" \"$@\"\n")
	out = a.run("--json", "skill", "remove", "beta", "--remote")
	a.env["PATH"] = path
	equal(t, "an unreachable remote: exit", out.exit, 3)
	e := a.one(out.stdout, "error")
	equal(t, "its message", e["message"], "beta was removed from this machine, but the hub still holds skills/beta: git push: fatal: unable to access the remote")
	contains(t, "its hint", e["hint"].(string), "then run 'agentx skill remove beta --remote' again")
	nothingAt(t, "beta's library entry", betaLib)
	if _, err := os.Stat(filepath.Join(betaFolder, "precious.md")); err != nil {
		t.Errorf("beta's skill folder outside the library: %v", err)
	}
	equal(t, "beta's branch", a.ref(lineage.ForkRef("beta")), "")
	for _, name := range []string{"alpha", "beta"} {
		out = a.run("--json", "skill", "remove", name, "--remote")
		equal(t, name+" --remote with no fork here: exit", out.exit, 0)
		equal(t, "its summary", a.one(out.stdout, "result")["summary"], "removed skills/"+name+" from the hub; this machine has no skill called "+name)
	}
	equal(t, "the remote's branches", remoteGit(t, a, remote, "for-each-ref", "--format=%(refname)"), "")
	equal(t, "a's remote-tracking branches", a.storeGit("for-each-ref", "--format=%(refname)", "refs/remotes/"), "")
	out = a.run("skill", "remove", "beta", "--remote")
	equal(t, "neither holds beta: exit", out.exit, 5)
	contains(t, "neither holds beta: stderr", out.stderr, "neither this machine nor the hub holds a skill called beta")

	bTips := map[string]string{"alpha": b.ref(lineage.ForkRef("alpha")), "beta": b.ref(lineage.ForkRef("beta"))}
	b.mustRun("skill", "update", "--all")
	for name, want := range bTips {
		equal(t, "b's "+name, b.ref(lineage.ForkRef(name)), want)
		if _, err := os.Stat(filepath.Join(b.forkDir(name), "SKILL.md")); err != nil {
			t.Errorf("b's %s: %v", name, err)
		}
	}
	// That update's fetch found both branches gone from the hub,
	// and nothing records it: b's skills read not published, and a publish
	// of every skill names them rather than put them back.
	for _, ev := range b.eventsOfType(b.mustRun("--json", "skill", "list").stdout, "library_skill") {
		equal(t, "b's "+ev["name"].(string)+": drift", fmt.Sprint(ev["drift"]), "["+driftNotPublished+"]")
	}
	out = b.mustRun("--json", "skill", "publish")
	equal(t, "b's publish: summary", b.one(out.stdout, "result")["summary"], "published no skill; 2 skills are not published")
	var warned []string
	for _, ev := range b.eventsOfType(out.stderr, "log") {
		if ev["level"] == "warn" {
			warned = append(warned, ev["message"].(string))
		}
	}
	equal(t, "b's publish: warnings", strings.Join(warned, "\n"),
		"alpha is not published: run 'agentx skill publish alpha' to publish it\n"+
			"beta is not published: run 'agentx skill publish beta' to publish it")
	equal(t, "the remote's branches after b's publish", remoteGit(t, a, remote, "for-each-ref", "--format=%(refname)"), "")
	b.mustRun("skill", "remove", "alpha")
	// Published by name, beta is back on the hub.
	b.mustRun("skill", "publish", "beta")
	equal(t, "the remote's beta, published again", remoteGit(t, a, remote, "rev-parse", "refs/heads/skills/beta"), bTips["beta"])

	// --remote deletes only from the hub: a skill of a shared
	// source and one with no source are refused before it is fetched.
	b.mustRun("skill", "add", s.url, "--name", "alpha")
	writeFile(t, mkdirs(t, filepath.Join(b.library, "mine"), "SKILL.md"), skill("mine", "My own"))
	refused := func(name string) string {
		out := b.run("--json", "skill", "remove", name, "--remote")
		equal(t, name+" --remote: exit", out.exit, 6)
		equal(t, name+" --remote: progress", len(b.eventsOfType(out.stdout, "progress")), 0)
		message, _ := b.one(out.stdout, "error")["message"].(string)
		return message
	}
	equal(t, "alpha --remote: message", refused("alpha"), "alpha comes from "+s.url+", and agentx deletes skills only from the hub")
	contains(t, "mine --remote: message", refused("mine"), "mine has no source")
	equal(t, "b's alpha, kept", b.ref(lineage.ManagedRef("alpha")) != "", true)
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

// TestRemoteDeleteRefusal is what a deletion the hub rejected
// says, and what it says to do next: a default branch, which running again
// would only be refused again, needs another default first; a branch moved
// since the fetch is fetched again by running again; anything else is run
// again.
func TestRemoteDeleteRefusal(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, done string
		status     gitx.PushStatus
		message    string
		hint       string
	}{
		{"default branch", "pdf was removed from this machine",
			gitx.PushStatus{Flag: '!', Summary: "[remote rejected]", Reason: "refusing to delete the current branch: refs/heads/skills/pdf"},
			"pdf was removed from this machine, but the hub still holds skills/pdf: the hub rejected its deletion: refusing to delete the current branch: refs/heads/skills/pdf",
			"make another branch the hub's default branch on its hosting service, then run 'agentx skill remove pdf --remote' again"},
		{"moved since the fetch", "",
			gitx.PushStatus{Flag: '!', Summary: "[rejected]", Reason: "stale info"},
			"the hub still holds skills/pdf: the hub rejected its deletion: stale info",
			"another machine moved it since the fetch; run 'agentx skill remove pdf --remote' again to delete what it holds now"},
		{"a hook", "",
			gitx.PushStatus{Flag: '!', Summary: "[remote rejected]", Reason: "pre-receive hook declined"},
			"the hub still holds skills/pdf: the hub rejected its deletion: pre-receive hook declined",
			"run 'agentx skill remove pdf --remote' again"},
		{"no reason", "",
			gitx.PushStatus{Flag: '!', Summary: "[rejected]"},
			"the hub still holds skills/pdf: the hub rejected its deletion: [rejected]",
			"run 'agentx skill remove pdf --remote' again"},
	} {
		f := remoteDeleteRefusal("pdf", tc.done, tc.status)
		equal(t, tc.name+": status", f.status, exitSource)
		equal(t, tc.name+": message", f.message, tc.message)
		equal(t, tc.name+": hint", f.hint, tc.hint)
	}
}

// TestUniversalLibraryNamesWhatAForkLoses: the removal the refusal of a
// universal client offers takes a fork's branch too, and its skill folder
// when that is the library entry, which its hint says.
func TestUniversalLibraryNamesWhatAForkLoses(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name  string
		loses string
		hint  string
	}{
		{"not a fork", "", "take pdf off the machine with 'agentx skill remove pdf --from universal', which removes it from claude-code, codex"},
		{"a fork", "its skill folder, with any unpublished edits, and its branch", "take pdf off the machine with 'agentx skill remove pdf --from universal', which removes it from claude-code, codex and deletes its skill folder, with any unpublished edits, and its branch"},
	} {
		var f *failure
		if !errors.As(universalLibrary(universalRefusal([]string{"codex"}, "pdf"), "pdf", []string{"claude-code", "codex"}, tc.loses), &f) {
			t.Fatalf("%s: not a failure", tc.name)
		}
		equal(t, tc.name+": hint", f.hint, tc.hint)
	}
}
