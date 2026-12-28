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
