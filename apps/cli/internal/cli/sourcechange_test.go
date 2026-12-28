package cli

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/testshim"
)

// TestRenameASkillOfASource renames alpha, a skill of a source, there and
// here: one commit on the source's main, on top of one another clone pushed
// between the fetch and the push, that moves its folder beside its
// siblings, the symlink an install leaves out included, and writes the name
// into its SKILL.md; here its library directory, with the file git ignores,
// its placement, its import branch, its set and its install record follow.
// beta, placed as a copy, stays a copy.
func TestRenameASkillOfASource(t *testing.T) {
	t.Parallel()
	h, s, first := sharedPublishHarness(t)
	h.withIdentity("Ada Lovelace", "ada@example.com")
	h.mustRun("set", "create", "Work", "alpha")
	writeFile(t, filepath.Join(h.library, "alpha", ".DS_Store"), "ignored\n")

	s.write("README.md", "# shared, edited\n")
	next := s.commit("Edit the README")
	s.run("update-ref", "refs/heads/main", first)
	real, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	path := h.env["PATH"]
	stubGit(t, h, `#!/bin/sh
case " $* " in
*" push "*)
	`+real+` --git-dir=`+shellWord(s.gitDir)+` update-ref refs/heads/main `+next+` `+first+` 2>/dev/null ;;
esac
exec `+real+` "$@"
`)
	out := h.mustRun("--json", "skill", "rename", "alpha", "gamma")
	h.env["PATH"] = path

	tip := s.query("rev-parse", "main")
	equal(t, "the commit and its one parent", s.query("rev-list", "--parents", "-n", "1", tip), tip+" "+next)
	equal(t, "its author and message", s.query("log", "-1", "--format=%an <%ae>|%B", tip),
		"Ada Lovelace <ada@example.com>|Rename skills/alpha to skills/gamma")
	equal(t, "what it changes", s.query("diff-tree", "-r", "--name-status", "--no-renames", "--no-commit-id", next, tip),
		"D\tskills/alpha/SKILL.md\nD\tskills/alpha/link\nD\tskills/alpha/notes.md\nA\tskills/gamma/SKILL.md\nA\tskills/gamma/link\nA\tskills/gamma/notes.md")
	contains(t, "its SKILL.md", s.query("show", tip+":skills/gamma/SKILL.md"), "name: gamma")

	row := h.librarySkill(out.stdout, "gamma")
	equal(t, "state", row["state"], stateCurrent)
	equal(t, "source", row["source"], s.url)
	equal(t, "subpath", row["subpath"], "skills/gamma")
	contains(t, "the result", h.one(out.stdout, "result")["summary"].(string), "renamed alpha to gamma on main of "+s.url)
	lib := filepath.Join(h.library, "gamma")
	contains(t, "SKILL.md here", fileBody(t, filepath.Join(lib, "SKILL.md")), "name: gamma")
	equal(t, "the ignored file", fileBody(t, filepath.Join(lib, ".DS_Store")), "ignored\n")
	linksToLibrary(t, "the placement", filepath.Join(h.home, ".claude", "skills", "gamma"), lib)
	nothingAt(t, "the old library entry", filepath.Join(h.library, "alpha"))
	nothingAt(t, "the old placement", filepath.Join(h.home, ".claude", "skills", "alpha"))
	equal(t, "the old import branch", h.ref(lineage.ManagedRef("alpha")), "")
	contains(t, "the set", setNow(t, h, "Work"), "gamma")
	for _, sk := range scanned(t, h).Skills {
		if sk.Name == "gamma" {
			equal(t, "the id", sk.LogicalID, scan.SourceSkillID(s.url, "gamma"))
		}
	}
	if storedInstall(t, h, home.SourceInstall("gamma", s.url, "gamma")).Added == "" || storedInstall(t, h, home.SourceInstall("alpha", s.url, "alpha")).Removed == "" {
		t.Error("installs.json holds no add of gamma or no removal of alpha")
	}
	contains(t, "check", h.mustRun("skill", "check-updates").stdout, "no update available")
	equal(t, "journals", journalCount(t, h), 0)

	h.mustRun("skill", "place", "beta", "--copy")
	contains(t, "the line", h.mustRun("skill", "rename", "beta", "delta").stdout, "renamed beta to delta on main of "+s.url)
	equal(t, "copy_mode of the renamed skill", copyModeOf(t, h, "delta"), "claude-code")
	equal(t, "copy_mode of the old one", copyModeOf(t, h, "beta"), "")
	copied := filepath.Join(h.home, ".claude", "skills", "delta")
	if _, link := isSymlink(t, copied); link {
		t.Error("the copy became a symlink")
	}
	contains(t, "the copy", fileBody(t, filepath.Join(copied, "SKILL.md")), "name: delta")
	nothingAt(t, "the old copy", filepath.Join(h.home, ".claude", "skills", "beta"))
}

// TestRemoveASkillOfASourceThere deletes alpha from its source, one commit
// that takes its folder away, and from this machine.
func TestRemoveASkillOfASourceThere(t *testing.T) {
	t.Parallel()
	h, s, first := sharedPublishHarness(t)
	h.withIdentity("Ada Lovelace", "ada@example.com")
	out := h.mustRun("--json", "skill", "remove", "alpha", "--remote")
	tip := s.query("rev-parse", "main")
	equal(t, "the commit and its one parent", s.query("rev-list", "--parents", "-n", "1", tip), tip+" "+first)
	equal(t, "its message", s.query("log", "-1", "--format=%B", tip), "Remove skills/alpha")
	equal(t, "what the source holds", s.query("ls-tree", "-r", "--name-only", tip), "README.md\nskills/beta/SKILL.md\nskills/beta/notes.md")
	contains(t, "the result", h.one(out.stdout, "result")["summary"].(string), "deleted skills/alpha from "+s.url)
	nothingAt(t, "the library entry", filepath.Join(h.library, "alpha"))
	nothingAt(t, "the placement", filepath.Join(h.home, ".claude", "skills", "alpha"))
	equal(t, "the import branch", h.ref(lineage.ManagedRef("alpha")), "")
	if strings.Contains(h.mustRun("source", "skills", s.url).stdout, "alpha") {
		t.Error("the source still lists alpha")
	}
}

// TestASourceChangeRefusals is every refusal a rename and a remove --remote
// of a skill of a source have, each of which leaves the source and this
// machine as they were.
func TestASourceChangeRefusals(t *testing.T) {
	t.Parallel()
	h, s, _ := sharedPublishHarness(t)
	renamed, removed := []string{"rename", "alpha", "gamma"}, []string{"remove", "alpha", "--remote"}
	notes := filepath.Join(h.library, "alpha", "notes.md")
	hook := filepath.Join(s.gitDir, "hooks", "pre-receive")

	s.skill("tools/other", "other", "Not installed here", nil)
	s.write("skills/plain/README.md", "no skill\n")
	s.commit("Add another skill")
	writeFile(t, mkdirs(t, filepath.Join(h.library, "mine"), "SKILL.md"), skill("mine", "My own"))

	for _, tt := range []struct {
		name  string
		setup func()
		runs  [][]string
		exit  status
		says  string
	}{
		{"no identity", func() {}, [][]string{renamed, removed}, exitRefused, "git has no user.name and user.email"},
		{"edits not published", func() {
			h.withIdentity("Ada Lovelace", "ada@example.com")
			writeFile(t, notes, "mine\n")
		}, [][]string{renamed, removed}, exitRefused, "alpha has edits that are not published"},
		{"a name outside the grammar", func() { writeFile(t, notes, "alpha notes\n") }, [][]string{{"rename", "alpha", "Gamma"}}, exitRefused, "is not a valid skill name"},
		{"a name another managed skill has", func() {}, [][]string{{"rename", "alpha", "beta"}}, exitRefused, "already holds beta"},
		{"a name the library holds", func() {}, [][]string{{"rename", "alpha", "mine"}}, exitRefused, "the library already holds"},
		{"a name the source holds", func() {}, [][]string{{"rename", "alpha", "other"}}, exitRefused, "already holds a skill called other"},
		{"a folder the source holds", func() {}, [][]string{{"rename", "alpha", "plain"}}, exitRefused, "already holds something else at skills/plain"},
		{"a source that declines the push", func() {
			testshim.Write(t, mkdirs(t, filepath.Dir(hook), "pre-receive"), "#!/bin/sh\necho 'read only' >&2\nexit 1\n")
		}, [][]string{renamed, removed}, exitRefused, "declined main"},
		{"the source changed the skill", func() {
			if err := os.Remove(hook); err != nil {
				t.Fatal(err)
			}
			s.write("skills/alpha/notes.md", "theirs\n")
			s.commit("Edit alpha")
		}, [][]string{renamed, removed}, exitRefused, "changed alpha since it was installed"},
	} {
		tt.setup()
		tip, managed := s.query("rev-parse", "main"), h.ref(lineage.ManagedRef("alpha"))
		for _, args := range tt.runs {
			out := h.run(append([]string{"skill"}, args...)...)
			what := tt.name + ", " + args[0]
			equal(t, what+": exit", out.exit, tt.exit.exit)
			contains(t, what+": stderr", out.stderr, tt.says)
			equal(t, what+": the source", s.query("rev-parse", "main"), tip)
			equal(t, what+": the import branch", h.ref(lineage.ManagedRef("alpha")), managed)
			if !lexists(notes) {
				t.Errorf("%s: alpha left the library", what)
			}
		}
	}
}
