package cli

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/skillshare"
)

// A link of the user's that resolves into the library is the one placement
// no command may touch. It reads as the library's content and hashes as the
// library's version, so every cheap test for "is this ours" says yes; only
// what the link names says no. The contract says it twice – a removal
// leaves "a symlink of theirs pointing somewhere else however it resolves"
// alone, and a placement skips "a symlink somewhere other than the library
// included however its target reads" – and the help center sells it as the
// central safety promise of the command.
//
// These tests are the guard on that. Each one puts the user's own link at
// the placement path, pointing at a directory of theirs which in turn
// points into the library, and asserts the link is still theirs afterwards.

// userLink puts a link of the user's at <dir>/skills/<name>, where a
// client's placement goes: that path holds a symlink to ~/mylinks/<name>,
// which is itself a symlink to the library directory. Following it twice reaches the library; reading it
// once does not. It returns the placement path and what the link must still
// read afterwards.
func userLink(t *testing.T, h *harness, dir, name string) (place, target string) {
	t.Helper()
	mine := filepath.Join(h.home, "mylinks")
	if err := os.MkdirAll(mine, 0o755); err != nil {
		t.Fatal(err)
	}
	target = filepath.Join(mine, name)
	if err := os.Symlink(filepath.Join(h.library, name), target); err != nil {
		t.Fatal(err)
	}
	place = filepath.Join(h.home, dir, "skills", name)
	if err := os.MkdirAll(filepath.Dir(place), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(place); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, place); err != nil {
		t.Fatal(err)
	}
	return place, target
}

// stillTheirs fails unless path is still the same symlink, naming target.
func stillTheirs(t *testing.T, what, path, target string) {
	t.Helper()
	got, ok := isSymlink(t, path)
	if !ok {
		t.Fatalf("%s: %s is no longer a symlink of the user's", what, path)
	}
	if got != target {
		t.Errorf("%s: %s links to %q, want %q", what, path, got, target)
	}
}

// TestSkillRemoveLeavesALinkThatOnlyResolvesIntoTheLibrary is the data-loss
// guard. The placement path holds a link of the user's that reaches the
// library only by way of a link of their own. Deleting it would take a path
// agentx never wrote, and take it silently: the run would report it as a
// placement removed.
func TestSkillRemoveLeavesALinkThatOnlyResolvesIntoTheLibrary(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha").exit, 0)
	place, target := userLink(t, h, ".claude", "alpha")

	out := h.run("--json", "skill", "remove", "alpha", "--from", "claude-code")
	equal(t, "exit", out.exit, 0)
	stillTheirs(t, "after a removal", place, target)
	contains(t, "the warning", out.stderr, place)
	contains(t, "the warning", out.stderr, "points at "+target+", not at ")
	// The library keeps the skill, so the link still leads to it.
	contains(t, "the warning", out.stderr, "and was kept; claude-code still sees it")
	contains(t, "the result", out.stdout, "removed alpha from claude-code: 0 placements, 1 placement left in place")
}

// TestSkillRemoveSaysALinkThroughARemovedPlacementLeadsNowhere: a link of
// the user's is left however it resolves, but what the removal says of it
// follows where it leads. Here it leads through Cortex Code's placement, which
// the same removal deletes, so the link stays and no longer leads to the
// skill, and the warning says that.
func TestSkillRemoveSaysALinkThroughARemovedPlacementLeadsNowhere(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha", "--to", "cortex").exit, 0)
	through := filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")
	place := filepath.Join(h.home, ".claude", "skills", "alpha")
	if err := os.MkdirAll(filepath.Dir(place), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(through, place); err != nil {
		t.Fatal(err)
	}

	out := h.run("skill", "remove", "alpha", "--from", "claude-code", "--from", "cortex")
	equal(t, "exit", out.exit, 0)
	nothingAt(t, "the cortex placement", through)
	stillTheirs(t, "after a removal", place, through)
	contains(t, "the warning", out.stderr, place+" points at "+through+", not at ")
	contains(t, "the warning", out.stderr, "and was kept; it no longer leads to alpha\n")
}

// TestSkillPlaceLeavesALinkThatOnlyResolvesIntoTheLibrary is the other side
// of the same predicate: a placement over that link must not claim to have
// made a link it did not make, and --copy must not delete it to publish a
// copy over it.
func TestSkillPlaceLeavesALinkThatOnlyResolvesIntoTheLibrary(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		what string
		args []string
	}{
		{"a symlink placement", nil},
		{"a copy placement", []string{"--copy"}},
	} {
		t.Run(c.what, func(t *testing.T) {
			t.Parallel()
			h, s := placementHarness(t)
			equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha", "--to", "universal").exit, 0)
			place, target := userLink(t, h, ".snowflake/cortex", "alpha")

			out := h.run(append([]string{"skill", "place", "alpha", "--to", "cortex"}, c.args...)...)
			equal(t, "exit", out.exit, 0)
			stillTheirs(t, "after a placement", place, target)
			contains(t, "the warning", out.stderr, place)
			contains(t, "the warning", out.stderr, "is a link agentx did not make")
			contains(t, "the result", out.stdout, "placed alpha in 0 configurations, 1 placement skipped")
			equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "")
		})
	}
}

// TestSkillAddLeavesALinkThatOnlyResolvesIntoTheLibrary is the install's
// half of it: the same path, reached through skill add rather than through
// skill place, since the two share the code that decides.
func TestSkillAddLeavesALinkThatOnlyResolvesIntoTheLibrary(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha", "--to", "universal").exit, 0)
	place, target := userLink(t, h, ".snowflake/cortex", "alpha")

	out := h.run("skill", "add", s.url, "--name", "alpha", "--to", "cortex")
	equal(t, "exit", out.exit, 0)
	stillTheirs(t, "after an install", place, target)
	contains(t, "the warning", out.stderr, "is a link agentx did not make")
	contains(t, "the result", out.stdout, "1 placement skipped")
}

// TestAPlacementReplacesALinkThatLeadsNowhere: a new skill and a later
// placement both take the place of a link whose target does not exist.
func TestAPlacementReplacesALinkThatLeadsNowhere(t *testing.T) {
	t.Parallel()
	h, _ := placementHarness(t)
	claude := filepath.Join(h.home, ".claude", "skills", "notes")
	universal := filepath.Join(h.universal, "notes")
	for _, place := range []string{claude, universal} {
		if err := os.MkdirAll(filepath.Dir(place), 0o755); err != nil {
			t.Fatal(err)
		}
		link(t, filepath.Join(h.home, "old", "notes"), place)
	}

	created := h.run("skill", "new", "notes")
	equal(t, "exit of skill new", created.exit, 0)
	equal(t, "stderr of skill new", created.stderr, "")
	linksToLibrary(t, "claude-code's placement", claude, filepath.Join(h.library, "notes"))
	linksToLibrary(t, "Universal's placement", universal, filepath.Join(h.library, "notes"))

	remove(t, claude)
	link(t, filepath.Join(h.home, "old", "notes"), claude)
	placed := h.run("skill", "place", "notes")
	equal(t, "exit of skill place", placed.exit, 0)
	equal(t, "stderr of skill place", placed.stderr, "")
	linksToLibrary(t, "claude-code's placement", claude, filepath.Join(h.library, "notes"))
}

// TestAPlacementReplacesALinkSkillshareMade: a link into the folder
// Skillshare keeps skills in is Skillshare's and not the user's, so an
// install and a later placement put agentx's in its place, and leave
// Skillshare's folder as it is.
func TestAPlacementReplacesALinkSkillshareMade(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	theirs := filepath.Join(h.skillshareSkills(), "alpha")
	writeFile(t, mkdirs(t, theirs, "SKILL.md"), skill("alpha", "An older alpha"))
	claude := filepath.Join(h.home, ".claude", "skills", "alpha")
	for _, dir := range []string{h.universal, filepath.Dir(claude)} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	link(t, theirs, filepath.Join(h.universal, "alpha"))
	link(t, theirs, claude)

	add := h.run("skill", "add", s.url, "--name", "alpha", "--to", "universal")
	equal(t, "exit of skill add", add.exit, 0)
	equal(t, "stderr of skill add", add.stderr, "")
	linksToLibrary(t, "Universal's placement", filepath.Join(h.universal, "alpha"), filepath.Join(h.library, "alpha"))

	place := h.run("skill", "place", "alpha", "--to", "claude-code")
	equal(t, "exit of skill place", place.exit, 0)
	equal(t, "stderr of skill place", place.stderr, "")
	linksToLibrary(t, "claude-code's placement", claude, filepath.Join(h.library, "alpha"))
	contains(t, "Skillshare's folder", fileBody(t, filepath.Join(theirs, "SKILL.md")), "An older alpha")
}

// TestAPlacementReplacesACopySkillshareMade: a copy its manifest records as
// Skillshare left it gives way to an install and to a later placement, as a
// link into its folder does. One the user edited, and one no manifest
// names, are kept.
func TestAPlacementReplacesACopySkillshareMade(t *testing.T) {
	t.Parallel()
	// The checksum Skillshare records for a copy that holds this one file.
	body := skill("alpha", "An older alpha")
	sum := sha256.Sum256([]byte("SKILL.md\x00" + body + "\x00"))
	recorded := hex.EncodeToString(sum[:])
	for _, c := range []struct {
		name     string
		manifest string
		added    string // a file added to the copy, "" for none
		replaced bool
	}{
		{"as Skillshare left it", `{"managed":{"alpha":"` + recorded + `"}}`, "", true},
		{"edited", `{"managed":{"alpha":"` + recorded + `"}}`, "mine.md", false},
		{"made a repository", `{"managed":{"alpha":"` + recorded + `"}}`, ".git/HEAD", false},
		{"not in the manifest", `{"managed":{"beta":"` + recorded + `"}}`, "", false},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			h, s := placementHarness(t)
			claude := filepath.Join(h.home, ".claude", "skills", "alpha")
			theirs := func() {
				remove(t, claude)
				writeFile(t, mkdirs(t, claude, "SKILL.md"), body)
				writeFile(t, filepath.Join(filepath.Dir(claude), skillshare.ManifestName), c.manifest)
				if c.added != "" {
					added := filepath.Join(claude, c.added)
					writeFile(t, mkdirs(t, filepath.Dir(added), filepath.Base(added)), "a file of my own\n")
				}
			}

			theirs()
			add := h.run("skill", "add", s.url, "--name", "alpha", "--to", "claude-code")
			equal(t, "exit of skill add", add.exit, 0)
			if c.replaced {
				equal(t, "stderr of skill add", add.stderr, "")
				contains(t, "skill add", add.stdout, "replaced the copy at "+claude)
				linksToLibrary(t, "the placement", claude, filepath.Join(h.library, "alpha"))
			} else {
				contains(t, "stderr of skill add", add.stderr, claude+" is not this skill and was kept")
				equal(t, "the kept copy", fileBody(t, filepath.Join(claude, "SKILL.md")), body)
			}

			theirs()
			place := h.run("skill", "place", "alpha", "--to", "claude-code")
			if c.replaced {
				equal(t, "exit of skill place", place.exit, 0)
				equal(t, "stderr of skill place", place.stderr, "")
				contains(t, "skill place", place.stdout, "replaced the copy at "+claude)
				linksToLibrary(t, "the placement", claude, filepath.Join(h.library, "alpha"))
			} else {
				equal(t, "exit of skill place", place.exit, 6)
				equal(t, "the kept copy", fileBody(t, filepath.Join(claude, "SKILL.md")), body)
			}
		})
	}
}

// TestAnInstallReplacesWhatTheVercelCLIInstalled: that tool keeps the
// skill in Universal's folder and links clients to it. An install of the
// same skill from the same source takes both places, as an import does,
// and a skill of that name from another source is kept.
func TestAnInstallReplacesWhatTheVercelCLIInstalled(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name     string
		source   func(url string) string
		replaced bool
	}{
		{"from the same source", func(url string) string { return url }, true},
		{"from another source", func(string) string { return "https://github.com/somebody/else" }, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			h, s := placementHarness(t)
			theirs := filepath.Join(h.universal, "alpha")
			writeFile(t, mkdirs(t, theirs, "SKILL.md"), skill("alpha", "An older alpha"))
			claude := filepath.Join(h.home, ".claude", "skills", "alpha")
			if err := os.MkdirAll(filepath.Dir(claude), 0o755); err != nil {
				t.Fatal(err)
			}
			link(t, theirs, claude)
			lock := h.writeLock(h.lockPath(), map[string]lockEntry{"alpha": {SourceType: "git", SourceURL: c.source(s.url)}})

			add := h.run("skill", "add", s.url, "--name", "alpha")
			equal(t, "exit", add.exit, 0)
			h.lockUnchanged(h.lockPath(), lock)
			if !c.replaced {
				contains(t, "stderr", add.stderr, theirs+" is not this skill and was kept")
				contains(t, "stderr", add.stderr, claude+" is a link agentx did not make, so it was kept")
				contains(t, "Vercel's folder", fileBody(t, filepath.Join(theirs, "SKILL.md")), "An older alpha")
				return
			}
			equal(t, "stderr", add.stderr, "")
			contains(t, "the result", add.stdout, "replaced the copy at "+theirs)
			linksToLibrary(t, "Universal's placement", theirs, filepath.Join(h.library, "alpha"))
			linksToLibrary(t, "claude-code's placement", claude, filepath.Join(h.library, "alpha"))
		})
	}
}
