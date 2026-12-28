package cli

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

// TestPublishANewSkillToASource publishes skills made on this machine: the
// first to an empty repository, whose first commit it becomes, with --to,
// the second on top of it with the Default. Each leaves its skill managed
// and current, listed by the source, in its set, and in its folder. An edit
// is then published to the source with no --to.
func TestPublishANewSkillToASource(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	if err := os.MkdirAll(filepath.Join(h.home, ".claude"), 0o755); err != nil {
		t.Fatal(err)
	}
	s := h.newSourceRepo("team", true)
	h.withIdentity("Ada Lovelace", "ada@example.com")
	h.mustRun("source", "add", s.url)
	h.mustRun("skill", "new", "alpha")
	h.mustRun("skill", "new", "beta")
	h.mustRun("set", "create", "Work", "alpha", "beta")

	out := h.mustRun("--json", "skill", "publish", "alpha", "--to", s.url)
	first := s.query("rev-parse", "main")
	ev := h.one(out.stdout, "publish")
	equal(t, "outcome", ev["outcome"], publishPushed)
	equal(t, "commit", ev["commit"], first)
	equal(t, "branch", ev["branch"], "main")
	equal(t, "its parents", s.query("log", "-1", "--format=%P", first), "")
	equal(t, "what it holds", s.query("ls-tree", "-r", "--name-only", first), "skills/alpha/SKILL.md")
	equal(t, "its author and message", s.query("log", "-1", "--format=%an <%ae>|%B", first), "Ada Lovelace <ada@example.com>|Add skills/alpha")
	lib := h.librarySkill(out.stdout, "alpha")
	equal(t, "kind", lib["kind"], "managed")
	equal(t, "state", lib["state"], stateCurrent)
	equal(t, "source", lib["source"], s.url)
	equal(t, "its branch", h.ref(lineage.ForkRef("alpha")), "")
	contains(t, "source skills", h.mustRun("source", "skills", s.url).stdout, "alpha")

	h.mustRun("source", "default", s.url)
	contains(t, "source list", h.mustRun("source", "list").stdout, s.url+" (default)")
	h.mustRun("skill", "publish", "beta", "-m", "Share beta")
	second := s.query("rev-parse", "main")
	equal(t, "its parent", s.query("rev-parse", second+"^"), first)
	equal(t, "what it changes", s.query("diff-tree", "-r", "--name-only", "--no-commit-id", first, second), "skills/beta/SKILL.md")
	equal(t, "its message", s.query("log", "-1", "--format=%B", second), "Share beta")

	ids := map[string]string{}
	for _, sk := range scanned(t, h).Skills {
		ids[sk.Name] = sk.LogicalID
	}
	equal(t, "alpha's id", ids["alpha"], scan.SourceSkillID(s.url, "alpha"))
	contains(t, "the set", setNow(t, h, "Work"), "alpha")
	contains(t, "the set", setNow(t, h, "Work"), "beta")

	writeFile(t, filepath.Join(h.library, "alpha", "notes.md"), "mine\n")
	h.mustRun("skill", "publish", "alpha")
	equal(t, "the edit", s.query("show", "main:skills/alpha/notes.md"), "mine")
	contains(t, "check", h.mustRun("skill", "check-updates").stdout, "no update available")
}

// TestASkillOfASourceInAFolderOfItsOwn publishes a skill made in the
// default skills folder, outside the library, and works on it as a skill of
// its source: each update, a clean one, a merge resolved by hand and one
// that drops the edits, goes into the folder, which keeps its .git and the
// files git ignores, and the library entry stays a symlink to it. A folder
// that moved is listed as missing until skill relink points at it, or lays
// the skill out in an empty one. A rename leaves the folder where it is,
// and a removal keeps its files.
func TestASkillOfASourceInAFolderOfItsOwn(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	if err := os.MkdirAll(filepath.Join(h.home, ".claude"), 0o755); err != nil {
		t.Fatal(err)
	}
	s := h.newSourceRepo("team", true)
	h.withIdentity("Ada Lovelace", "ada@example.com")
	h.mustRun("source", "add", s.url)
	h.mustRun("config", "skills-folder", "~/Code")
	h.mustRun("skill", "new", "alpha")
	folder := filepath.Join(h.home, "Code", "alpha")
	notes := filepath.Join(folder, "notes.md")
	lib := filepath.Join(h.library, "alpha")
	writeFile(t, notes, "one\n")
	writeFile(t, filepath.Join(folder, ".gitignore"), "*.log\n")
	writeFile(t, filepath.Join(folder, "run.log"), "ignored\n")
	writeFile(t, mkdirs(t, filepath.Join(folder, ".git"), "HEAD"), "ref: refs/heads/main\n")
	h.mustRun("skill", "publish", "alpha", "--to", s.url)

	kept := func(step, want string) {
		t.Helper()
		equal(t, step+": notes.md", fileBody(t, notes), want)
		equal(t, step+": the ignored file", fileBody(t, filepath.Join(folder, "run.log")), "ignored\n")
		equal(t, step+": the folder's own .git", fileBody(t, filepath.Join(folder, ".git", "HEAD")), "ref: refs/heads/main\n")
		target, err := os.Readlink(lib)
		if err != nil {
			t.Fatalf("%s: the library entry: %v", step, err)
		}
		equal(t, step+": the library entry", target, folder)
		row := h.listed("alpha")
		equal(t, step+": state", row["state"], stateCurrent)
		equal(t, step+": skill_folder", row["skill_folder"], folder)
	}
	theirs := func(body string) {
		t.Helper()
		s.run("reset", "--hard", "--quiet")
		s.write("skills/alpha/notes.md", body)
		s.commit("Edit alpha")
		h.mustRun("skill", "check-updates")
	}

	theirs("two\n")
	h.mustRun("skill", "update", "alpha")
	kept("an update", "two\n")

	writeFile(t, notes, "three\n")
	contains(t, "diff", h.mustRun("skill", "diff", "alpha").stdout, "+three")
	h.mustRun("skill", "publish", "alpha")
	equal(t, "the edit published", s.query("show", "main:skills/alpha/notes.md"), "three")
	kept("a publish", "three\n")

	for _, c := range []struct{ flag, theirs, want string }{
		{"--continue", "four\n", "both\n"},
		{"--theirs", "five\n", "five\n"},
	} {
		theirs(c.theirs)
		writeFile(t, notes, "mine\n")
		equal(t, "a conflict: exit", h.run("skill", "update", "alpha").exit, exitPendingMerge.exit)
		writeFile(t, filepath.Join(h.invocation().checkoutPath("alpha"), "alpha", "notes.md"), "both\n")
		h.mustRun("skill", "update", "alpha", c.flag)
		equal(t, c.flag+": notes.md", fileBody(t, notes), c.want)
		if c.flag == "--continue" {
			h.mustRun("skill", "publish", "alpha")
		}
		kept(c.flag, c.want)
	}

	moved := filepath.Join(h.home, "Moved", "alpha")
	if err := os.Rename(folder, mkdirs(t, filepath.Dir(moved), "alpha")); err != nil {
		t.Fatal(err)
	}
	row := h.listed("alpha")
	equal(t, "moved: folder_missing", row["folder_missing"], true)
	equal(t, "moved: skill_folder", row["skill_folder"], folder)
	out := h.run("skill", "update", "alpha")
	equal(t, "an update of a folder that is missing: exit", out.exit, exitRefused.exit)
	contains(t, "an update of a folder that is missing", out.stderr, "alpha's skill folder "+folder+" is missing")

	h.mustRun("skill", "relink", "alpha", moved)
	folder, notes = moved, filepath.Join(moved, "notes.md")
	kept("a relink", "five\n")
	if err := os.RemoveAll(folder); err != nil {
		t.Fatal(err)
	}
	h.mustRun("skill", "relink", "alpha", moved)
	equal(t, "restored: notes.md", fileBody(t, notes), "five\n")
	equal(t, "restored: state", h.listed("alpha")["state"], stateCurrent)

	// Renamed, it stays in its folder, and the new library entry leads there.
	h.mustRun("skill", "rename", "alpha", "omega")
	linksToLibrary(t, "renamed: the library entry", filepath.Join(h.library, "omega"), folder)
	nothingAt(t, "renamed: the old library entry", lib)
	contains(t, "renamed: SKILL.md", fileBody(t, filepath.Join(folder, "SKILL.md")), "name: omega")

	contains(t, "a removal", h.mustRun("skill", "remove", "omega").stdout, "kept the files in "+folder)
	nothingAt(t, "the library entry", filepath.Join(h.library, "omega"))
	equal(t, "the folder after the removal", fileBody(t, notes), "five\n")
}

// TestPublishANewSkillRefusals is every refusal a first publish has of its
// own, each of which leaves the skill as it was, and the publish of a skill
// the source holds already with the same files, as a run that stopped after
// its push leaves it.
func TestPublishANewSkillRefusals(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	if err := os.MkdirAll(filepath.Join(h.home, ".claude"), 0o755); err != nil {
		t.Fatal(err)
	}
	s := h.newSourceRepo("team", true)
	h.withIdentity("Ada Lovelace", "ada@example.com")
	s.skill("tools/alpha", "alpha", "Another skill", nil)
	s.write("skills/beta/README.md", "no skill\n")
	s.commit("first version")
	h.mustRun("source", "add", s.url)
	for _, name := range []string{"alpha", "beta", "gamma"} {
		h.mustRun("skill", "new", name)
	}

	for _, tt := range []struct {
		args []string
		exit int
		want string
	}{
		{[]string{"alpha", "--to", s.url}, exitRefused.exit, "already holds a skill called alpha"},
		{[]string{"beta", "--to", s.url}, exitRefused.exit, "already holds something else at"},
		{[]string{"gamma"}, exitRefused.exit, "no source to publish gamma to"},
		{[]string{"gamma", "beta", "--to", s.url}, exitUsage.exit, "one skill at a time"},
	} {
		out := h.run(append([]string{"skill", "publish"}, tt.args...)...)
		equal(t, "exit", out.exit, tt.exit)
		contains(t, "stderr", out.stderr, tt.want)
	}
	for _, name := range []string{"alpha", "beta", "gamma"} {
		if h.ref(lineage.ForkRef(name)) == "" {
			t.Errorf("a refused publish took %s's branch away", name)
		}
	}

	body, err := os.ReadFile(filepath.Join(h.library, "gamma", "SKILL.md"))
	if err != nil {
		t.Fatal(err)
	}
	s.write("skills/gamma/SKILL.md", string(body))
	tip := s.commit("Add gamma")
	contains(t, "stdout", h.mustRun("skill", "publish", "gamma", "--to", s.url).stdout, "gamma is up to date on "+s.url)
	equal(t, "main", s.query("rev-parse", "main"), tip)
	out := h.run("skill", "publish", "gamma", "--to", s.url)
	equal(t, "exit", out.exit, exitUsage.exit)
	contains(t, "stderr", out.stderr, "is published to "+s.url+" already")
}
