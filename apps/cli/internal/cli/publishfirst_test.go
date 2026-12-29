package cli

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/testshim"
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
	equal(t, "its author and message", s.query("log", "-1", "--format=%an <%ae>|%B", first), "Ada Lovelace <ada@example.com>|Add alpha")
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
	s.skill("tools/alpha", "alpha", "Another skill", nil)
	s.skill("skills/delta-tools", "delta", "Another skill", nil)
	s.write("skills/beta/README.md", "no skill\n")
	s.commit("first version")
	h.mustRun("source", "add", s.url)
	for _, name := range []string{"alpha", "beta", "gamma", "delta"} {
		h.mustRun("skill", "new", name)
	}
	nobody := h.run("skill", "publish", "gamma", "--to", s.url)
	equal(t, "exit", nobody.exit, exitRefused.exit)
	contains(t, "stderr", nobody.stderr, "then run 'agentx skill publish gamma --to "+s.url+"' again")
	h.withIdentity("Ada Lovelace", "ada@example.com")

	for _, tt := range []struct {
		args []string
		exit int
		want string
	}{
		{[]string{"alpha", "--to", s.url}, exitRefused.exit, "already holds a skill called alpha"},
		{[]string{"delta", "--to", s.url}, exitRefused.exit, "already holds a skill called delta"},
		{[]string{"beta", "--to", s.url}, exitRefused.exit, "already holds something else at"},
		{[]string{"gamma"}, exitRefused.exit, "no source to publish gamma to"},
		{[]string{"absent", "--to", s.url}, exitNotFound.exit, "the library holds no skill called \"absent\""},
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

// publishedForkHarness is forkUpdateHarness with alpha forked, edited and
// published to team, a second source, which was empty.
func publishedForkHarness(t *testing.T) (h *harness, upstream, team *sourceRepo) {
	t.Helper()
	h, upstream, _ = forkUpdateHarness(t)
	h.withIdentity("Ada Lovelace", "ada@example.com")
	team = h.newSourceRepo("team", true)
	h.mustRun("source", "add", team.url)
	h.mustRun("skill", "fork", "alpha")
	writeFile(t, filepath.Join(h.library, "alpha", "notes.md"), forkNotes("two", "two, mine"))
	h.mustRun("skill", "publish", "alpha", "--to", team.url)
	return h, upstream, team
}

// originOf is what the file that names the upstream of the skill called name
// holds in the library.
func originOf(t *testing.T, h *harness, name string) lineage.Upstream {
	t.Helper()
	up, ok := lineage.ParseUpstream([]byte(fileBody(t, filepath.Join(h.library, name, lineage.UpstreamFile))))
	if !ok {
		t.Fatalf("%s names no upstream", name)
	}
	return up
}

// deniedShim is a receive-pack that lets nobody write.
func deniedShim(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "denied")
	testshim.Write(t, path, "#!/bin/sh\necho 'ERROR: Permission to acme/skills.git denied to someone.' >&2\nexit 128\n")
	return path
}

// TestPublishAForkToASource publishes a fork, placed as a copy, to an empty
// source, which leaves it unedited there and in the copy, and follows its
// upstream from then on: a check offers the upstream's change, an update
// merges it as an edit, after the change its own source got meanwhile, and a
// publish takes it to the source. A machine that can only read the source
// gets the skill with no upstream.
func TestPublishAForkToASource(t *testing.T) {
	t.Parallel()
	h, s, first := forkUpdateHarness(t)
	h.withIdentity("Ada Lovelace", "ada@example.com")
	team := h.newSourceRepo("team", true)
	h.mustRun("source", "add", team.url)
	h.mustRun("skill", "fork", "alpha")
	notes := filepath.Join(h.library, "alpha", "notes.md")
	copied := filepath.Join(h.home, ".claude", "skills", "alpha")
	writeFile(t, notes, forkNotes("two", "two, mine"))
	h.mustRun("skill", "place", "alpha", "--copy")

	published := h.librarySkill(h.mustRun("--json", "skill", "publish", "alpha", "--to", team.url).stdout, "alpha")
	equal(t, "kind", published["kind"], lineage.KindManaged)
	equal(t, "state", published["state"], stateCurrent)
	equal(t, "source", published["source"], team.url)
	equal(t, "upstream", published["upstream"], s.url)
	equal(t, "upstream_subpath", published["upstream_subpath"], "skills/alpha")
	equal(t, "what the source holds", team.query("ls-tree", "-r", "--name-only", "main"), "skills/alpha/.agentx-origin.json\nskills/alpha/SKILL.md\nskills/alpha/notes.md")
	was := originOf(t, h, "alpha")
	equal(t, "the upstream's commit", was.Commit, first)
	equal(t, "the copy", fileBody(t, filepath.Join(copied, lineage.UpstreamFile)), string(was.File()))

	s.write("skills/alpha/notes.md", forkNotes("seven", "seven, upstream"))
	second := s.commit("second version")
	ev := h.updateOf(h.mustRun("--json", "skill", "check-updates").stdout, "alpha")
	equal(t, "the update's kind", ev["kind"], lineage.KindManaged)
	equal(t, "the update's source", ev["source"], team.url)
	equal(t, "the update's upstream", ev["upstream"], s.url)
	equal(t, "the update's source_hash", ev["source_hash"], was.Hash)
	equal(t, "the update's files", files(ev), "modified notes.md")
	equal(t, "the candidate listed", h.listed("alpha")["candidate"].(map[string]any)["content_hash"], ev["candidate_hash"])
	contains(t, "the diff", h.mustRun("skill", "diff", "alpha", "--update").stdout, "+seven, upstream")

	team.run("checkout", "--force", "main", "--", ".")
	team.write("skills/alpha/extra.md", "from another machine\n")
	team.commit("Add extra")
	h.mustRun("skill", "check-updates")
	h.mustRun("skill", "update", "--all")
	equal(t, "the merged notes", fileBody(t, notes), forkNotes("two", "two, mine", "seven", "seven, upstream"))
	equal(t, "the source's own change", fileBody(t, filepath.Join(h.library, "alpha", "extra.md")), "from another machine\n")
	equal(t, "the copy's notes", fileBody(t, filepath.Join(copied, "notes.md")), fileBody(t, notes))
	now := originOf(t, h, "alpha")
	equal(t, "the upstream's commit after the update", now.Commit, second)
	equal(t, "the upstream's hash after the update", now.Hash, ev["candidate_hash"])
	updated := h.listed("alpha")
	equal(t, "the state after the update", updated["state"], stateModified)
	equal(t, "the candidate after the update", updated["candidate"], nil)
	equal(t, "the ref of the update", h.ref(lineage.UpstreamRef("alpha")), "")

	h.mustRun("skill", "publish", "alpha")
	equal(t, "the state after the publish", h.listed("alpha")["state"], stateCurrent)
	contains(t, "check", h.mustRun("skill", "check-updates").stdout, "no update available")

	reader := newHarness(t)
	reader.build(t, fixture{dirs: []string{".claude"}})
	reader.rewrite(s)
	reader.env["GIT_CONFIG_COUNT"] = "1"
	reader.env["GIT_CONFIG_KEY_0"] = "remote." + gitx.CheckRemote + ".receivepack"
	reader.env["GIT_CONFIG_VALUE_0"] = deniedShim(t)
	reader.mustRun("source", "add", s.url)
	reader.mustRun("skill", "add", team.url, "--all")
	equal(t, "the reader's notes", fileBody(t, filepath.Join(reader.library, "alpha", "notes.md")), fileBody(t, notes))
	s.write("skills/alpha/notes.md", forkNotes("eight", "eight, upstream"))
	s.commit("third version")
	contains(t, "the reader's check", reader.mustRun("skill", "check-updates").stdout, "no update available")
	read := reader.listed("alpha")
	equal(t, "the reader's state", read["state"], stateCurrent)
	equal(t, "the reader's upstream", read["upstream"], nil)
}

// TestAPublishedForkConflictsWithItsUpstream leaves the merge with the
// upstream pending, gives it up, and applies it each way there is. The skill
// keeps its files and stays on its version of its own source all along.
func TestAPublishedForkConflictsWithItsUpstream(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name  string
		args  []string
		notes string
	}{
		{"continue", []string{"--continue"}, forkNotes("two", "two, both")},
		{"theirs", []string{"--theirs"}, forkNotes("two", "two, upstream")},
		{"keep local", []string{"--keep-local", "notes.md"}, forkNotes("two", "two, mine")},
		{"keep remote", []string{"--keep-remote", "notes.md"}, forkNotes("two", "two, upstream")},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h, s, _ := publishedForkHarness(t)
			notes := filepath.Join(h.library, "alpha", "notes.md")
			branch, was := h.ref(lineage.ManagedRef("alpha")), originOf(t, h, "alpha")
			s.write("skills/alpha/notes.md", forkNotes("two", "two, upstream"))
			second := s.commit("second version")
			h.mustRun("skill", "check-updates")

			out := h.run("--json", "skill", "update", "alpha")
			equal(t, "exit", out.exit, exitPendingMerge.exit)
			equal(t, "the files that conflict", conflictPaths(h.one(out.stdout, "conflict")), "notes.md")
			equal(t, "pending_merge", h.listed("alpha")["pending_merge"], true)
			h.mustRun("skill", "update", "alpha", "--abort")
			equal(t, "the notes once given up", fileBody(t, notes), forkNotes("two", "two, mine"))
			equal(t, "the upstream once given up", originOf(t, h, "alpha"), was)

			equal(t, "exit of the update run again", h.run("skill", "update", "alpha").exit, exitPendingMerge.exit)
			writeFile(t, filepath.Join(pendingCheckout(h, "alpha"), "alpha", "notes.md"), forkNotes("two", "two, both"))
			h.mustRun(append([]string{"skill", "update", "alpha"}, tt.args...)...)
			equal(t, "the notes", fileBody(t, notes), tt.notes)
			equal(t, "the upstream's commit", originOf(t, h, "alpha").Commit, second)
			equal(t, "the import branch", h.ref(lineage.ManagedRef("alpha")), branch)
			equal(t, "the ref of the update", h.ref(lineage.UpstreamRef("alpha")), "")
			noCheckout(t, h, "alpha")
		})
	}
}

// TestPublishAForkOfAPublishedFork forks a published fork under another name
// and publishes it to the source both live in: it follows the skill it was
// forked from, not that skill's own upstream.
func TestPublishAForkOfAPublishedFork(t *testing.T) {
	t.Parallel()
	h, _, team := publishedForkHarness(t)
	h.mustRun("skill", "fork", "alpha", "--name", "gamma")
	equal(t, "the fork's upstream", h.listed("gamma")["upstream"], team.url)
	h.mustRun("skill", "publish", "gamma", "--to", team.url)
	up := originOf(t, h, "gamma")
	equal(t, "gamma's source", up.Source, team.url)
	equal(t, "gamma's path", up.Path, "skills/alpha")

	writeFile(t, filepath.Join(h.library, "alpha", "notes.md"), forkNotes("two", "two, mine", "seven", "seven, mine"))
	h.mustRun("skill", "publish", "alpha")
	equal(t, "gamma's update", files(h.updateOf(h.mustRun("--json", "skill", "check-updates").stdout, "gamma")), "modified notes.md")
	contains(t, "stdout", h.mustRun("skill", "update", "gamma").stdout, " of "+team.url)
	equal(t, "gamma's notes", fileBody(t, filepath.Join(h.library, "gamma", "notes.md")), forkNotes("two", "two, mine", "seven", "seven, mine"))
	equal(t, "gamma's source after the update", originOf(t, h, "gamma").Source, team.url)
}

// TestPublishAForkBehindItsUpstream refuses the first publish of a fork
// whose version no commit this machine knows of holds, until an update. From
// then on it can be published, its upstream moved again or not. Its skill
// folder is linked from the library, and gets the file there.
func TestPublishAForkBehindItsUpstream(t *testing.T) {
	t.Parallel()
	h, s, _ := forkUpdateHarness(t)
	h.withIdentity("Ada Lovelace", "ada@example.com")
	team := h.newSourceRepo("team", true)
	h.mustRun("source", "add", team.url)
	folder := t.TempDir()
	h.mustRun("config", "skills-folder", folder)
	h.mustRun("skill", "fork", "alpha", "--name", "gamma")
	s.write("skills/alpha/notes.md", forkNotes("seven", "seven, upstream"))
	s.commit("second version")
	h.mustRun("skill", "check-updates")
	if err := os.Remove(filepath.Join(h.agentx, "installs.json")); err != nil && !os.IsNotExist(err) {
		t.Fatal(err)
	}
	out := h.run("skill", "publish", "gamma", "--to", team.url)
	equal(t, "exit", out.exit, exitRefused.exit)
	contains(t, "stderr", out.stderr, "gamma is behind "+s.url)
	h.mustRun("skill", "update", "gamma")
	taken := s.query("rev-parse", "main")
	s.write("skills/alpha/notes.md", forkNotes("seven", "seven, upstream", "eight", "eight, upstream"))
	s.commit("third version")
	h.mustRun("skill", "check-updates")
	h.mustRun("skill", "publish", "gamma", "--to", team.url)
	equal(t, "the upstream's commit", originOf(t, h, "gamma").Commit, taken)
	equal(t, "the state", h.listed("gamma")["state"], stateCurrent)
	equal(t, "the files left in the folder", strings.Join(hiddenEntries(t, folder), " "), "")
	if _, err := os.Stat(filepath.Join(folder, "gamma", lineage.UpstreamFile)); err != nil {
		t.Error(err)
	}
}
