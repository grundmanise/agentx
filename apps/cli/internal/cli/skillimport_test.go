package cli

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/testshim"
)

// TestImportCommitIsTheSameEverywhere installs one version of one skill in
// a second home that differs from the first in every way a commit id could
// depend on at once: its time zone, a user git configuration full of what
// most often changes a commit, and its machine id. The import branch must
// end up at the same commit, which is what lets two machines that accept
// the same upstream version share one object.
func TestImportCommitIsTheSameEverywhere(t *testing.T) {
	t.Parallel()
	first, s := installHarness(t)
	first.env["TZ"] = "UTC"
	equal(t, "exit", first.run("skill", "add", s.url, "--name", "alpha").exit, 0)
	want := first.storeGit("rev-parse", "refs/heads/managed/alpha")

	second := newHarness(t)
	second.build(t, fixture{dirs: []string{".claude"}})
	second.env["TZ"] = "Pacific/Chatham" // an offset of 12:45, and 13:45 in summer
	writeFile(t, filepath.Join(second.agentx, "machine.json"), `{"id": "00112233445566778899aabbccddeeff"}`+"\n")
	second.rewrite(s)
	spoilTheGitConfig(t, second)
	second.mustRun("source", "add", s.url)
	second.mustRun("skill", "add", s.url, "--name", "alpha")
	if got := second.storeGit("rev-parse", "refs/heads/managed/alpha"); got != want {
		t.Errorf("the import branch is at %s in the second home and %s in the first", got, want)
		t.Logf("first:\n%s", first.storeGit("cat-file", "commit", want))
		t.Logf("second:\n%s", second.storeGit("cat-file", "commit", got))
	}
}

// spoilTheGitConfig gives the home a user git configuration with what most
// often changes a commit: line endings, signing, hooks and an identity. The
// isolated environment must keep all of it out. It goes below what the
// configuration holds already, the URL mapping a fetch needs.
func spoilTheGitConfig(t *testing.T, h *harness) {
	t.Helper()
	hooks := filepath.Join(h.home, "hooks")
	if err := os.MkdirAll(hooks, 0o755); err != nil {
		t.Fatal(err)
	}
	testshim.Write(t, filepath.Join(hooks, "prepare-commit-msg"), "#!/bin/sh\necho spoiled >> \"$1\"\n")
	config := filepath.Join(h.home, ".gitconfig")
	writeFile(t, config, readText(t, config)+strings.Join([]string{
		"[core]", "\tautocrlf = true", "\thooksPath = " + hooks,
		"[commit]", "\tgpgsign = true",
		"[user]", "\tname = Someone Else", "\temail = else@example.com",
		"[gpg]", "\tprogram = /nonexistent/gpg",
		"",
	}, "\n"))
}

// TestImportLeavesOutWhatIsNotAFile installs a skill whose directory holds
// a symlink. The import tree has no room for one, so it is left out with a
// warning and the library holds the rest; the content hash and the
// directory then agree, which is what lets the listing call the skill
// current.
func TestImportLeavesOutWhatIsNotAFile(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("linked", true)
	s.skill("tools/linked", "linked", "Holds a symlink", map[string]string{"notes.md": "notes\n"})
	if err := os.Symlink("notes.md", filepath.Join(s.work, "tools", "linked", "alias.md")); err != nil {
		t.Fatal(err)
	}
	s.commit("a skill with a symlink")
	equal(t, "exit", h.run("source", "add", s.url).exit, 0)

	out := h.run("skill", "add", s.url, "--name", "linked")
	equal(t, "exit", out.exit, 0)
	contains(t, "stderr", out.stderr, "tools/linked/alias.md is not a regular file")
	if _, err := os.Lstat(filepath.Join(h.library, "linked", "alias.md")); err == nil {
		t.Error("the library holds the symlink the import left out")
	}
	for _, line := range strings.Split(h.storeGit("ls-tree", "-r", "refs/heads/managed/linked"), "\n") {
		if !strings.HasPrefix(line, "100644 ") && !strings.HasPrefix(line, "100755 ") {
			t.Errorf("the import tree holds %q, want only regular files", line)
		}
	}
	// The content hash the trailer records is the content hash of what was
	// laid down, so the skill is current rather than modified.
	list := h.run("--json", "skill", "list")
	equal(t, "state", h.one(list.stdout, "library_skill")["state"], "current")
}

func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

// TestLibraryNameAndImportDirectoryDiffer is the distinction between the two
// names a skill has: the library directory takes the frontmatter name, the
// import tree keeps the upstream's own directory name. Conflating them would
// make the commit id depend on frontmatter the content hash already covers.
func TestLibraryNameAndImportDirectoryDiffer(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("named", true)
	s.skill("tools/pdf-tools", "pdf", "Named by its frontmatter", nil)
	s.commit("a skill whose name is not its directory")
	equal(t, "exit", h.run("source", "add", s.url).exit, 0)
	equal(t, "exit", h.run("skill", "add", s.url, "--name", "pdf").exit, 0)

	// The library and the branch go by the frontmatter name.
	if _, err := os.Stat(filepath.Join(h.library, "pdf", "SKILL.md")); err != nil {
		t.Errorf("the library does not hold the skill under its frontmatter name: %v", err)
	}
	if _, err := os.Stat(filepath.Join(h.library, "pdf-tools")); err == nil {
		t.Error("the library holds the upstream directory name as well")
	}
	head := h.storeGit("rev-parse", "refs/heads/managed/pdf")
	// The import tree goes by the upstream's own directory name.
	equal(t, "the import tree", h.storeGit("ls-tree", head), "040000 tree "+s.tree("tools/pdf-tools")+"\tpdf-tools")

	// A skill at the root of a repository with no frontmatter name takes the
	// repository name for both, as the source listing calls it.
	root := h.newSourceRepo("rooted", true)
	root.skill(".", "", "A skill at the root", nil)
	root.commit("a skill at the root")
	h.rewrite(root, "https://github.com/example/rooted") // fetch the local repository under a canonical URL
	equal(t, "exit", h.run("source", "add", "example/rooted").exit, 0)
	equal(t, "exit", h.run("skill", "add", "example/rooted").exit, 0)
	if _, err := os.Stat(filepath.Join(h.library, "rooted", "SKILL.md")); err != nil {
		t.Errorf("a skill at the root is not in the library under the repository name: %v", err)
	}
	rootHead := h.storeGit("rev-parse", "refs/heads/managed/rooted")
	contains(t, "the import tree", h.storeGit("ls-tree", rootHead), "\trooted")
	contains(t, "the import commit", h.storeGit("cat-file", "commit", rootHead), "Agentx-Path: .")
}

// TestStagingIsHiddenFromDiscovery is why the library directory is built in
// a hidden directory beside the one it becomes: no agent client, and no scan
// of agentx's own, ever sees a half-written skill.
func TestStagingIsHiddenFromDiscovery(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	staging := filepath.Join(h.library, ".agentx-staged-1234-1")
	if err := os.MkdirAll(staging, 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(staging, "SKILL.md"), "---\nname: half\ndescription: half written\n---\n")

	list := h.run("--json", "skill", "list")
	equal(t, "exit", list.exit, 0)
	for _, ev := range h.eventsOfType(list.stdout, "library_skill") {
		t.Errorf("a hidden staging directory was listed as %v", ev["name"])
	}
	scan := h.run("--json", "scan")
	equal(t, "exit", scan.exit, 0)
	if strings.Contains(scan.stdout, "half written") {
		t.Errorf("a scan found the hidden staging directory:\n%s", scan.stdout)
	}

	// And an install leaves none of its own behind.
	equal(t, "exit", h.run("skill", "add", s.url, "--name", "alpha").exit, 0)
	entries, err := os.ReadDir(h.library)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".agentx-staged-") && e.Name() != ".agentx-staged-1234-1" {
			t.Errorf("the install left %s in the library", e.Name())
		}
	}
	// The one left by a run that stopped before its journal existed is swept
	// by the install that follows it.
	if _, err := os.Stat(staging); err == nil {
		t.Error("the stale staging directory was not swept")
	}
}

// TestImportCommitIsNamedByItsContent pins what an import commit depends
// on: the source, the skill's directory and its content, and nothing of the
// source's history. Its three trailers, its subject and its fixed date are
// the same whichever commit of the source the version was read at, so a
// commit elsewhere in the source and a fetch of it leave an installed skill
// where it was, installing it into another configuration still works, and
// a home that fetched the source later writes the same import commit for
// the same version.
func TestImportCommitIsNamedByItsContent(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	out := h.run("--json", "skill", "add", s.url, "--name", "alpha", "--to", "claude-code")
	equal(t, "exit", out.exit, 0)
	hash, _ := h.librarySkill(out.stdout, "alpha")["source_hash"].(string)
	head := h.storeGit("rev-parse", "refs/heads/managed/alpha")
	body := h.storeGit("cat-file", "commit", head)
	contains(t, "the import subject", body, "\n\nimport "+s.url+"/skills/alpha content "+hash[:12]+"\n\n")
	contains(t, "the import trailers", body, "\n\nAgentx-Source: "+s.url+"\nAgentx-Path: skills/alpha\nAgentx-Content-Hash: "+hash)
	equal(t, "the Agentx- trailers", strings.Count(body, "\nAgentx-"), 3)
	for _, who := range []string{"author", "committer"} {
		contains(t, "the import commit", body, "\n"+who+" agentx <agentx@localhost> "+lineage.ImportDate+"\n")
	}

	// A commit that touches nothing of alpha, at a time of its own, so that
	// anything taken from the tip would show.
	s.write("README.md", "# skills, revised\n")
	tip := s.commitAt("an unrelated change", "1800000000 +0000")
	equal(t, "exit of source fetch", h.run("source", "fetch", s.url).exit, 0)
	equal(t, "the fetched tip", h.sourceGit(s.url, "rev-parse", "refs/agentx/sources/"+source.ID(s.url)), tip)

	out = h.run("skill", "add", s.url, "--name", "alpha", "--to", "cortex")
	equal(t, "exit of the second placement", out.exit, 0)
	equal(t, "the import branch", h.storeGit("rev-parse", "refs/heads/managed/alpha"), head)
	if _, err := os.Lstat(filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")); err != nil {
		t.Errorf("the second configuration has no placement: %v", err)
	}

	// A home that fetched the source at the new tip writes the same commit.
	second := newHarness(t)
	second.build(t, fixture{dirs: []string{".claude"}})
	second.rewrite(s)
	equal(t, "exit of source add in the second home", second.run("source", "add", s.url).exit, 0)
	equal(t, "exit of skill add in the second home", second.run("skill", "add", s.url, "--name", "alpha").exit, 0)
	got := second.storeGit("rev-parse", "refs/heads/managed/alpha")
	if got != head {
		t.Errorf("the import branch is at %s in a home that fetched %s, %s in one that fetched before it", got, short(tip), head)
		t.Logf("first:\n%s", body)
		t.Logf("second:\n%s", second.storeGit("cat-file", "commit", got))
	}
}
