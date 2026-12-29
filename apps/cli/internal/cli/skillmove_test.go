package cli

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/testshim"
)

// moveHarness is a home with two sources, one that holds alpha, in a folder
// of another name, and beta, both installed, and an empty one.
func moveHarness(t *testing.T) (h *harness, from, to *sourceRepo) {
	t.Helper()
	h = newHarness(t)
	if err := os.MkdirAll(filepath.Join(h.home, ".claude"), 0o755); err != nil {
		t.Fatal(err)
	}
	from, to = h.newSourceRepo("mine", true), h.newSourceRepo("team", true)
	h.withIdentity("Ada Lovelace", "ada@example.com")
	from.skill("tools/alpha-dir", "alpha", "The first skill", map[string]string{"notes.md": "alpha notes\n"})
	from.skill("tools/beta", "beta", "The second skill", nil)
	from.commit("first version")
	h.mustRun("source", "add", from.url)
	h.mustRun("source", "add", to.url)
	h.mustRun("skill", "add", from.url, "--all")
	return h, from, to
}

// TestMoveASkillToAnotherSource moves alpha from one source to another: one
// commit adds it to skills/alpha there, then one deletes its folder, and
// nothing else, from the source it leaves. The skill is current, in its set
// and placed as before, now of the other source, and neither source has an
// update for it.
func TestMoveASkillToAnotherSource(t *testing.T) {
	t.Parallel()
	h, from, to := moveHarness(t)
	h.mustRun("set", "create", "Work", "alpha", "beta")
	first := from.query("rev-parse", "main")

	out := h.mustRun("--json", "skill", "move", "alpha", "--to", to.url)
	added, removed := to.query("rev-parse", "main"), from.query("rev-parse", "main")
	equal(t, "what the target holds", to.query("ls-tree", "-r", "--name-only", added), "skills/alpha/SKILL.md\nskills/alpha/notes.md")
	equal(t, "its commit", to.query("log", "--format=%an <%ae>|%s", added), "Ada Lovelace <ada@example.com>|Add skills/alpha")
	equal(t, "the deletion's parent", from.query("rev-parse", removed+"^"), first)
	equal(t, "what it deletes", from.query("diff-tree", "-r", "--name-status", "--no-commit-id", removed), "D\ttools/alpha-dir/SKILL.md\nD\ttools/alpha-dir/notes.md")
	equal(t, "its message", from.query("log", "-1", "--format=%an <%ae>|%s", removed), "Ada Lovelace <ada@example.com>|Remove tools/alpha-dir")

	published := h.eventsOfType(out.stdout, "publish")
	equal(t, "publish events", len(published), 2)
	for i, want := range []struct{ source, commit string }{{to.url, added}, {from.url, removed}} {
		equal(t, "source", published[i]["source"], want.source)
		equal(t, "commit", published[i]["commit"], want.commit)
		equal(t, "outcome", published[i]["outcome"], publishPushed)
	}
	equal(t, "the result", h.one(out.stdout, "result")["summary"], "moved alpha to "+to.url)
	lib := h.librarySkill(out.stdout, "alpha")
	equal(t, "source", lib["source"], to.url)
	equal(t, "state", lib["state"], stateCurrent)
	equal(t, "drift", lib["drift"], nil)

	for _, sk := range scanned(t, h).Skills {
		if sk.Name == "alpha" {
			equal(t, "alpha's id", sk.LogicalID, scan.SourceSkillID(to.url, "alpha"))
		}
	}
	contains(t, "the set", setNow(t, h, "Work"), "alpha")
	contains(t, "the placement", fileBody(t, filepath.Join(h.home, ".claude", "skills", "alpha", "notes.md")), "alpha notes")
	contains(t, "check", h.mustRun("skill", "check-updates").stdout, "no update available")
	equal(t, "the history's installed commit", h.one(h.mustRun("--json", "skill", "history", "alpha").stdout, "history")["installed"], true)
}

// TestMoveThatCannotDeleteTheSkill: when the source a skill leaves declines
// the commit that deletes it, the skill is the other source's all the same,
// and the refusal says that both hold it. The same move run again, once the
// source takes the commit, deletes it there.
func TestMoveThatCannotDeleteTheSkill(t *testing.T) {
	t.Parallel()
	h, from, to := moveHarness(t)
	testshim.Write(t, mkdirs(t, filepath.Join(from.gitDir, "hooks"), "pre-receive"), "#!/bin/sh\necho 'no pushes on Fridays' >&2\nexit 1\n")
	first := from.query("rev-parse", "main")

	out := h.run("--json", "skill", "move", "alpha", "--to", to.url)
	equal(t, "exit", out.exit, exitRefused.exit)
	message := h.one(out.stdout, "error")["message"].(string)
	contains(t, "message", message, "alpha is a skill of "+to.url+" now, but "+from.url+" still holds it too: ")
	contains(t, "message", message, "no pushes on Fridays")
	published := h.eventsOfType(out.stdout, "publish")
	equal(t, "publish events", len(published), 2)
	equal(t, "the outcome of the second", published[1]["outcome"], publishRefused)
	lib := h.librarySkill(out.stdout, "alpha")
	equal(t, "source", lib["source"], to.url)
	equal(t, "state", lib["state"], stateCurrent)
	equal(t, "the source it leaves", from.query("rev-parse", "main"), first)

	remove(t, filepath.Join(from.gitDir, "hooks", "pre-receive"))
	h.mustRun("skill", "move", "alpha", "--to", to.url)
	equal(t, "what the second run deletes", from.query("diff-tree", "-r", "--name-status", "--no-commit-id", "main"), "D\ttools/alpha-dir/SKILL.md\nD\ttools/alpha-dir/notes.md")
	contains(t, "a third run", h.run("skill", "move", "alpha", "--to", to.url).stderr, "alpha is a skill of "+to.url+" already")
}

// TestMoveRefusals is every refusal a move has of its own, each of which
// leaves both sources and the skill as they were.
func TestMoveRefusals(t *testing.T) {
	t.Parallel()
	h, from, to := moveHarness(t)
	h.mustRun("skill", "new", "own")
	writeFile(t, filepath.Join(h.library, "beta", "SKILL.md"), skill("beta", "edited"))
	branch := h.ref(lineage.ManagedRef("alpha"))
	refused := func(name, target string, exit int, want string) {
		t.Helper()
		out := h.run("skill", "move", name, "--to", target)
		equal(t, name+": exit", out.exit, exit)
		contains(t, name+": stderr", out.stderr, want)
	}

	refused("own", to.url, exitUsage.exit, "own is this machine's own, so it is published to a source, not moved")
	refused("alpha", from.url, exitUsage.exit, "alpha is a skill of "+from.url+" already")
	refused("beta", to.url, exitRefused.exit, "beta has edits that are not published")

	denied := filepath.Join(t.TempDir(), "denied")
	testshim.Write(t, denied, "#!/bin/sh\necho 'ERROR: Permission to acme/skills.git denied to someone.' >&2\nexit 128\n")
	receivePack := func(remote string) {
		h.env["GIT_CONFIG_COUNT"] = "1"
		h.env["GIT_CONFIG_KEY_0"] = "remote." + remote + ".receivepack"
		h.env["GIT_CONFIG_VALUE_0"] = denied
	}
	receivePack(gitx.CheckRemote)
	refused("alpha", to.url, exitSource.exit, from.url+" is read-only for this machine")
	receivePack(source.RemoteName(source.ID(to.url)))
	refused("alpha", to.url, exitSource.exit, to.url+" did not let this machine push main")
	delete(h.env, "GIT_CONFIG_COUNT")

	from.write("tools/alpha-dir/notes.md", "theirs\n")
	from.commit("Edit alpha")
	refused("alpha", to.url, exitRefused.exit, from.url+" changed alpha since it was installed, so it was not moved: update it first")
	from.run("rm", "-r", "--quiet", "tools/alpha-dir")
	tip := from.commit("Drop alpha")
	refused("alpha", to.url, exitRefused.exit, from.url+" no longer holds alpha")
	h.withIdentity("", "")
	refused("alpha", to.url, exitRefused.exit, "git has no user.name and user.email")
	h.mustRun("source", "remove", from.url)
	refused("alpha", to.url, exitNotFound.exit, "alpha was installed from "+from.url+", which was removed from this machine")

	equal(t, "the source it is in", from.query("rev-parse", "main"), tip)
	equal(t, "the other source's branches", to.query("for-each-ref"), "")
	equal(t, "alpha's branch", h.ref(lineage.ManagedRef("alpha")), branch)
}
