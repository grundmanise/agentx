package cli

import (
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// placementHarness is a machine with six configurations, one source added
// and nothing installed yet. Claude Code, Cortex Code, Kiro CLI and GitHub
// Copilot keep their own skills directories, which gives a command four
// placement paths to put four different things at; Codex and Gemini CLI
// read the library itself, so their occurrence is the library entry.
func placementHarness(t *testing.T) (*harness, *sourceRepo) {
	t.Helper()
	h, s, _ := placementHome.copy(t)
	return h, s
}

// placementHome is the home placementHarness hands out.
var placementHome = &fixtureHome{
	source: "skills",
	dirs:   []string{".claude", ".snowflake/cortex", ".kiro", ".copilot", ".codex", ".gemini"},
	build: func(h *harness, s *sourceRepo) []string {
		buildExecutable(s)
		h.mustRun("source", "add", s.url)
		return nil
	},
}

// mutationVersion is the change counter of agentx home, so a test can say
// how many mutations a command made: one command is one journal and so one
// bump, however many paths it touched.
func mutationVersion(t *testing.T, h *harness) int {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(h.agentx, "version"))
	if err != nil {
		return 0
	}
	n, err := strconv.Atoi(strings.TrimSpace(string(b)))
	if err != nil {
		t.Fatalf("version file is not a number: %q", b)
	}
	return n
}

// copyModeOf is the configurations the settings record as holding a copy of
// the skill, joined with commas.
func copyModeOf(t *testing.T, h *harness, name string) string {
	t.Helper()
	if _, err := os.Stat(filepath.Join(h.agentx, "settings.json")); err != nil {
		return "" // no settings file at all records no copy
	}
	modes, ok := readSettingsFile(t, h)["copy_mode"].(map[string]any)
	if !ok {
		return ""
	}
	ids, ok := modes[name].([]any)
	if !ok {
		return ""
	}
	var got []string
	for _, id := range ids {
		got = append(got, id.(string))
	}
	return strings.Join(got, ",")
}

// isSymlink reports whether path is a symlink, and what it points at.
func isSymlink(t *testing.T, path string) (string, bool) {
	t.Helper()
	info, err := os.Lstat(path)
	if err != nil || info.Mode()&os.ModeSymlink == 0 {
		return "", false
	}
	target, err := os.Readlink(path)
	if err != nil {
		t.Fatal(err)
	}
	return target, true
}

// fileBody is the content of a regular file, failing the test when there is
// none: it is how these tests say the user's bytes are still on disk.
func fileBody(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("%s is gone: %v", path, err)
	}
	return string(b)
}

// nothingAt fails when anything is at path, a dangling symlink included:
// it is Lstat where the journal tests' gone is Stat, since a removal that
// left a broken link behind would still have left something.
func nothingAt(t *testing.T, what, path string) {
	t.Helper()
	if _, err := os.Lstat(path); err == nil {
		t.Errorf("%s is still there at %s", what, path)
	}
}

// TestSkillRemoveFromOneConfiguration takes one placement away and leaves
// every other trace of the skill: the other placements, the library
// directory and the import branch.
func TestSkillRemoveFromOneConfiguration(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha").exit, 0)
	head := h.storeGit("rev-parse", "refs/heads/managed/alpha")
	before := mutationVersion(t, h)

	out := h.run("--json", "skill", "remove", "alpha", "--from", "cortex")
	equal(t, "exit", out.exit, 0)
	nothingAt(t, "the cortex placement", filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha"))
	if _, ok := isSymlink(t, filepath.Join(h.home, ".claude", "skills", "alpha")); !ok {
		t.Error("a placement the command did not name was removed")
	}
	if _, err := os.Stat(filepath.Join(h.library, "alpha", "SKILL.md")); err != nil {
		t.Errorf("the library directory was removed by a --from removal: %v", err)
	}
	equal(t, "the import branch", h.storeGit("rev-parse", "refs/heads/managed/alpha"), head)
	equal(t, "mutations", mutationVersion(t, h), before+1)
	equal(t, "journals left behind", journalCount(t, h), 0)

	// The targeted rescan reports on the configuration the command covered,
	// as it found it: Cortex Code no longer sees the skill.
	ev := h.one(out.stdout, "library_skill")
	equal(t, "kind", ev["kind"], "managed")
	equal(t, "placements", strings.Join(placementsOf(t, ev), ";"), "")
	contains(t, "the result", out.stdout, "removed alpha from cortex: 1 placement")
}

// TestSkillRemoveFromASharedPlace: AdaL and Augment share one skills
// directory, Augment's a symlink to AdaL's, so removing the skill from one takes it from the other, and
// the run warns.
func TestSkillRemoveFromASharedPlace(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude", ".adal/skills"}, links: map[string]string{".augment/skills": ".adal/skills"}})
	s, _, _ := h.standardSource(true)
	h.mustRun("source", "add", s.url)
	h.mustRun("skill", "add", s.url, "--name", "alpha")
	place := filepath.Join(h.home, ".adal", "skills", "alpha")

	out := h.run("--json", "skill", "remove", "alpha", "--from", "augment")
	equal(t, "exit", out.exit, 0)
	nothingAt(t, "the shared placement", place)
	warning := h.one(out.stderr, "log")
	equal(t, "the warning level", warning["level"], "warn")
	contains(t, "the warning", warning["message"].(string), "adal shares "+filepath.Join(h.home, ".augment", "skills")+
		" with augment, so removing alpha from augment took it from adal too")
}

// TestSkillRemoveKeepsTheLibrarysOwnFolder: a folder the settings record
// as Cortex Code's copy that has become the library's own, through a skills
// directory that is a link to the library or a library entry that is a link
// to the folder, is no copy. A removal from Cortex Code keeps it, edits
// included, and a removal off the machine deletes only the library entry.
func TestSkillRemoveKeepsTheLibrarysOwnFolder(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		what  string
		join  func(t *testing.T, lib, place string) // makes the two one folder
		stays bool                                  // the folder outlives the library entry
	}{
		{"a skills directory linked to the library", func(t *testing.T, lib, place string) {
			remove(t, filepath.Dir(place))
			link(t, filepath.Dir(lib), filepath.Dir(place))
		}, false},
		{"a library entry linked to the folder", func(t *testing.T, lib, place string) {
			remove(t, lib)
			link(t, place, lib)
		}, true},
	} {
		t.Run(c.what, func(t *testing.T) {
			t.Parallel()
			h, s := placementHarness(t)
			h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "cortex", "--copy")
			lib := filepath.Join(h.library, "alpha")
			place := filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")
			c.join(t, lib, place)
			writeFile(t, filepath.Join(place, "notes.md"), "not published\n")
			kept := "warning: " + place + " is the library's own folder of alpha and was kept; cortex still sees it\n"

			out := h.mustRun("skill", "remove", "alpha", "--from", "cortex")
			equal(t, "the edit", fileBody(t, filepath.Join(lib, "notes.md")), "not published\n")
			equal(t, "the warning", out.stderr, kept)
			contains(t, "the text", out.stdout, "removed alpha from cortex: 0 placements, 1 placement left in place")

			out = h.mustRun("skill", "remove", "alpha")
			nothingAt(t, "the library entry", lib)
			if !c.stays {
				equal(t, "the warning", out.stderr, "")
				return
			}
			equal(t, "the edit", fileBody(t, filepath.Join(place, "notes.md")), "not published\n")
			equal(t, "the warning", out.stderr, kept)
		})
	}
}

// TestSkillRemoveTakesTheSkillOffTheMachine removes every placement, the
// library directory, the import branch, the candidate ref and the copy-mode
// entries, in one mutation.
func TestSkillRemoveTakesTheSkillOffTheMachine(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha", "--copy").exit, 0)
	equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "claude-code,cortex,github-copilot,kiro-cli,universal")
	// A candidate ref, which a later spec writes and this command deletes.
	head := h.storeGit("rev-parse", "refs/heads/managed/alpha")
	h.storeGit("update-ref", "refs/agentx/candidate/alpha", strings.TrimSpace(head))
	before := mutationVersion(t, h)

	out := h.run("--json", "skill", "remove", "alpha")
	equal(t, "exit", out.exit, 0)
	for _, rel := range []string{".claude/skills/alpha", ".snowflake/cortex/skills/alpha", ".kiro/skills/alpha", ".copilot/skills/alpha", ".agents/skills/alpha"} {
		nothingAt(t, "the placement", filepath.Join(h.home, filepath.FromSlash(rel)))
	}
	nothingAt(t, "the library directory", filepath.Join(h.library, "alpha"))
	if _, err := h.storeGitErr("rev-parse", "--verify", "refs/heads/managed/alpha"); err == nil {
		t.Error("the import branch is still there")
	}
	equal(t, "refs under refs/agentx", h.agentxRefs(), "")
	equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "")
	equal(t, "mutations", mutationVersion(t, h), before+1)
	equal(t, "journals left behind", journalCount(t, h), 0)
	equal(t, "library_skill events", len(h.eventsOfType(out.stdout, "library_skill")), 0)
	contains(t, "the result", out.stdout, "removed alpha from the library, 5 placements and its import branch")
}

// TestSkillRemoveDeletesOnlyWhatAgentxMade is the rule of the whole
// command, put under pressure: four placement paths holding four different
// things, only two of which agentx made. The two it made go; the two it did
// not stay, with their bytes where the user left them.
func TestSkillRemoveDeletesOnlyWhatAgentxMade(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	// Claude Code gets the symlink an install makes; Cortex Code gets a copy
	// agentx records; Kiro CLI and GitHub Copilot get placements of the
	// user's own that agentx must not touch.
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha", "--to", "claude-code").exit, 0)
	equal(t, "place", h.run("skill", "place", "alpha", "--to", "cortex", "--copy").exit, 0)

	// A real directory holding exactly the library's version, which nothing
	// recorded as a copy: it looks like agentx's work and is not.
	unrecorded := filepath.Join(h.home, ".kiro", "skills", "alpha")
	copyTree(t, filepath.Join(h.library, "alpha"), unrecorded)
	writeFile(t, filepath.Join(unrecorded, "mine.md"), "the user's own file\n")
	// A symlink of the user's own, to a directory of theirs.
	mine := filepath.Join(h.home, "my-skills", "alpha")
	copyTree(t, filepath.Join(h.library, "alpha"), mine)
	foreign := filepath.Join(h.home, ".copilot", "skills", "alpha")
	if err := os.MkdirAll(filepath.Dir(foreign), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(mine, foreign); err != nil {
		t.Fatal(err)
	}

	out := h.run("--json", "skill", "remove", "alpha")
	equal(t, "exit", out.exit, 0)

	// What agentx made is gone.
	nothingAt(t, "the symlink placement", filepath.Join(h.home, ".claude", "skills", "alpha"))
	nothingAt(t, "the recorded copy", filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha"))
	nothingAt(t, "the library directory", filepath.Join(h.library, "alpha"))

	// What the user made is where they left it, bytes and all.
	equal(t, "the unrecorded directory", fileBody(t, filepath.Join(unrecorded, "mine.md")), "the user's own file\n")
	contains(t, "the unrecorded directory", fileBody(t, filepath.Join(unrecorded, "SKILL.md")), "name: alpha")
	target, ok := isSymlink(t, foreign)
	if !ok || target != mine {
		t.Errorf("the user's symlink is %q (symlink %v), want %q", target, ok, mine)
	}
	contains(t, "what the user's symlink points at", fileBody(t, filepath.Join(mine, "SKILL.md")), "name: alpha")

	// And both were named, on stderr and in the summary.
	contains(t, "stderr", out.stderr, unrecorded)
	contains(t, "stderr", out.stderr, foreign)
	contains(t, "stderr", out.stderr, "was kept")
	contains(t, "the result", out.stdout, "2 placements left in place")
}

// TestSkillRemoveLeavesAFileAndAHandMadeDirectory covers the two kinds of
// thing an install would also refuse: a regular file at a placement path
// and a directory of the user's own content.
func TestSkillRemoveLeavesAFileAndAHandMadeDirectory(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	// Install into Universal alone, so no placement is made in the four
	// directories of the clients that keep their own.
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha", "--to", "universal").exit, 0)

	aFile := filepath.Join(h.home, ".claude", "skills", "alpha")
	if err := os.MkdirAll(filepath.Dir(aFile), 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(t, aFile, "not a skill at all\n")
	handMade := filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")
	if err := os.MkdirAll(handMade, 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(handMade, "SKILL.md"), "---\nname: alpha\ndescription: mine\n---\n\nmine\n")

	out := h.run("--json", "skill", "remove", "alpha")
	equal(t, "exit", out.exit, 0)
	nothingAt(t, "the library directory", filepath.Join(h.library, "alpha"))
	equal(t, "the file", fileBody(t, aFile), "not a skill at all\n")
	contains(t, "the hand-made directory", fileBody(t, filepath.Join(handMade, "SKILL.md")), "description: mine")
	contains(t, "stderr", out.stderr, aFile+" is not a placement agentx made")
	contains(t, "stderr", out.stderr, handMade+" is a directory agentx did not place there")
	contains(t, "the result", out.stdout, "2 placements left in place")
	// Cortex Code still sees the skill in the directory left, and the warning
	// that left it said so: the one that names what a client still sees
	// after a whole removal does not name it a second time.
	if n := strings.Count(out.stderr, handMade); n != 1 {
		t.Errorf("%s is named %d times on stderr, want once:\n%s", handMade, n, out.stderr)
	}
}

// TestWholeRemovalSaysWhoStillSeesTheSkill covers what a removal without
// --from claims. It takes the skill from every client that sees what
// Universal places, Codex among them, by deleting Universal's placement, and
// it deletes only what agentx placed: it never looks at a directory of
// Codex's own, since Codex has no placement there. So a leftover directory
// under the same name leaves Codex seeing the skill a second after the run
// took it from Universal, and a whole removal emits no skill event for
// anything to correct the claim with. The run has to say it itself.
func TestWholeRemovalSaysWhoStillSeesTheSkill(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha").exit, 0)

	leftover := filepath.Join(h.home, ".codex", "skills", "alpha")
	writeFile(t, mkdirs(t, leftover, "SKILL.md"), skill("alpha", "A leftover of mine"))

	out := h.run("skill", "remove", "alpha")
	equal(t, "exit", out.exit, 0)
	nothingAt(t, "Universal's placement", filepath.Join(h.universal, "alpha"))
	contains(t, "the warning", out.stderr, "codex still sees alpha at "+leftover)

	// What a scan says a moment later is what the run said, not the
	// opposite of it.
	sc := h.run("scan")
	equal(t, "scan", sc.exit, 0)
	contains(t, "the scan", sc.stdout, leftover)
}

// TestSkillRemoveDropsTheCopyModeOfWhatItRemoved leaves the copy modes of
// the configurations it did not touch where they are.
func TestSkillRemoveDropsTheCopyModeOfWhatItRemoved(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha", "--copy").exit, 0)
	equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "claude-code,cortex,github-copilot,kiro-cli,universal")

	out := h.run("skill", "remove", "alpha", "--from", "cortex")
	equal(t, "exit", out.exit, 0)
	equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "claude-code,github-copilot,kiro-cli,universal")
	nothingAt(t, "the copy", filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha"))
	if _, err := os.Stat(filepath.Join(h.home, ".claude", "skills", "alpha", "SKILL.md")); err != nil {
		t.Errorf("another configuration's copy was removed: %v", err)
	}
}

// TestSkillRemoveSaysACopyWasNotTheLibraryVersion: a copy agentx recorded
// is removed as asked whatever it holds, and the run says what went rather
// than letting it go quietly, worded like the warning for a copy a placement
// leaves unchanged. It says so whichever removal deletes the copy: from
// that configuration, Universal's included, or off the machine.
//
// What it says is only what agentx can see. Nothing records how the
// directory came to differ from the library's version: the user may have
// edited the copy, replaced it with something of another project, or had a
// directory of their own adopted there that was never a copy agentx wrote.
// So the warning says only that the copy was different from the library,
// for an edited copy and a replaced one alike.
func TestSkillRemoveSaysACopyWasNotTheLibraryVersion(t *testing.T) {
	t.Parallel()
	edit := func(t *testing.T, place string) {
		writeFile(t, filepath.Join(place, "notes.md"), "edited by hand\n")
	}
	replace := func(t *testing.T, place string) {
		remove(t, place)
		writeFile(t, mkdirs(t, place, "README.md"), "# another project\n")
	}
	// Text and JSON say it from one list of warnings, and the two kinds of
	// difference take one path, so each removal is run once.
	for _, c := range []struct {
		what  string
		to    string // the configuration that holds the copy
		build func(t *testing.T, place string)
		args  []string // after skill remove alpha
	}{
		{"a copy the user edited, from cortex", "cortex", edit, []string{"--from", "cortex"}},
		{"a copy the user replaced, from universal with --json", "universal", replace, []string{"--from", "universal", "--json"}},
		{"a copy the user replaced, off the machine", "cortex", replace, nil},
	} {
		t.Run(c.what, func(t *testing.T) {
			t.Parallel()
			h, s := placementHarness(t)
			equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha", "--to", c.to, "--copy").exit, 0)
			place := filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")
			if c.to == "universal" {
				place = filepath.Join(h.universal, "alpha")
			}
			c.build(t, place)

			out := h.run(append([]string{"skill", "remove", "alpha"}, c.args...)...)
			equal(t, "exit", out.exit, 0)
			nothingAt(t, "the copy", place)
			warning := removedCopyWarning(c.to, place, "alpha")
			if slices.Contains(c.args, "--json") {
				equal(t, "warnings", strings.Join(warnings(h, out.stderr), "\n"), warning)
			} else {
				equal(t, "stderr", out.stderr, "warning: "+warning+"\n")
			}
		})
	}
}

// removedCopyWarning is the warning a removal gives for the copy of name the
// configuration id held at place when that copy did not hold the library's
// version: the message of its log event, and the text line after
// "warning: ".
func removedCopyWarning(id, place, name string) string {
	return id + "'s copy of " + name + " was different from the library; removing it deleted those changes (" + place + ")"
}

// TestSkillRemoveRefusesWhatItCannotFind answers for a skill the library
// does not hold and for a configuration that is not detected.
func TestSkillRemoveRefusesWhatItCannotFind(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha").exit, 0)

	none := h.run("skill", "remove", "gamma")
	equal(t, "exit", none.exit, 5)
	contains(t, "stderr", none.stderr, "the library holds no skill called \"gamma\"")

	nowhere := h.run("skill", "remove", "alpha", "--from", "nowhere")
	equal(t, "exit", nowhere.exit, 5)
	contains(t, "stderr", nowhere.stderr, "detected configurations:")

	// A directory in the library that is not a skill is not one of its
	// skills either, and is left where it is.
	notASkill := filepath.Join(h.library, "notes")
	if err := os.MkdirAll(notASkill, 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(notASkill, "README.md"), "no skill here\n")
	out := h.run("skill", "remove", "notes")
	equal(t, "exit", out.exit, 5)
	equal(t, "the directory", fileBody(t, filepath.Join(notASkill, "README.md")), "no skill here\n")
}

// TestSkillRemoveHandlesAPlacementThatIsNotThere: a configuration with
// nothing at the placement path is not an error, and the run says it
// removed nothing there.
func TestSkillRemoveHandlesAPlacementThatIsNotThere(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha", "--to", "claude-code").exit, 0)

	out := h.run("--json", "skill", "remove", "alpha", "--from", "cortex")
	equal(t, "exit", out.exit, 0)
	contains(t, "the result", out.stdout, "removed alpha from cortex: 0 placements")
	if _, ok := isSymlink(t, filepath.Join(h.home, ".claude", "skills", "alpha")); !ok {
		t.Error("a removal from another configuration took this one's placement")
	}
	equal(t, "journals left behind", journalCount(t, h), 0)
}

// TestSkillRemoveDeletesTheCopiesItCanTrace takes an unmanaged library
// skill off the machine with the folders of it the clients' own skills
// directories hold with the same files, and leaves one that holds other
// files, saying so.
func TestSkillRemoveDeletesTheCopiesItCanTrace(t *testing.T) {
	t.Parallel()
	h, _ := placementHarness(t)
	body := skill("notes", "Take notes")
	writeFile(t, mkdirs(t, filepath.Join(h.library, "notes"), "SKILL.md"), body)
	claude := filepath.Join(h.home, ".claude", "skills", "notes")
	kiro := filepath.Join(h.home, ".kiro", "skills", "notes")
	edited := filepath.Join(h.home, ".snowflake/cortex", "skills", "notes")
	writeFile(t, mkdirs(t, claude, "SKILL.md"), body)
	writeFile(t, mkdirs(t, kiro, "SKILL.md"), body)
	writeFile(t, mkdirs(t, edited, "SKILL.md"), skill("notes", "My own notes"))

	out := h.run("skill", "remove", "notes")
	equal(t, "exit", out.exit, 0)
	nothingAt(t, "the library directory", filepath.Join(h.library, "notes"))
	nothingAt(t, "Claude Code's copy", claude)
	nothingAt(t, "Kiro CLI's copy", kiro)
	contains(t, "the folder with other files", fileBody(t, filepath.Join(edited, "SKILL.md")), "My own notes")
	contains(t, "stderr", out.stderr, edited+" is a directory agentx did not place there")
}

// TestSkillRemoveOfFoldersAlone takes off the machine a skill only the
// clients' own skills directories hold, every folder of it at once, the
// one in the own skills directory of Codex, which reads Universal's,
// included, and refuses when the folders hold different files, removing
// nothing.
func TestSkillRemoveOfFoldersAlone(t *testing.T) {
	t.Parallel()
	h, _ := placementHarness(t)
	body := skill("notes", "Take notes")
	claude := filepath.Join(h.home, ".claude", "skills", "notes")
	kiro := filepath.Join(h.home, ".kiro", "skills", "notes")
	codex := filepath.Join(h.home, ".codex", "skills", "notes")
	writeFile(t, mkdirs(t, claude, "SKILL.md"), body)
	writeFile(t, mkdirs(t, kiro, "SKILL.md"), body)
	writeFile(t, mkdirs(t, codex, "SKILL.md"), body)

	out := h.run("skill", "remove", "notes")
	equal(t, "exit", out.exit, 0)
	nothingAt(t, "Claude Code's folder", claude)
	nothingAt(t, "Kiro CLI's folder", kiro)
	nothingAt(t, "Codex's folder", codex)
	contains(t, "the result", out.stdout, "removed notes from the clients' skills directories: 3 placements")

	writeFile(t, mkdirs(t, claude, "SKILL.md"), body)
	writeFile(t, mkdirs(t, kiro, "SKILL.md"), skill("notes", "Other notes"))
	differ := h.run("skill", "remove", "notes")
	equal(t, "exit", differ.exit, exitRefused.exit)
	contains(t, "stderr", differ.stderr, "the folders of notes hold different files, so nothing was removed")
	contains(t, "Claude Code's folder", fileBody(t, filepath.Join(claude, "SKILL.md")), "Take notes")
}

// TestSkillRemoveOfFoldersAloneTakesTheLinks takes a skill the library does
// not hold off the machine with the links to it in Universal's folder and
// the clients' own, so that no client still sees it, and keeps the folder
// the links lead to.
func TestSkillRemoveOfFoldersAloneTakesTheLinks(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name    string
		folder  func(h *harness) string // a real directory of the skill, "" for links alone
		summary string
	}{
		{"beside a client's folder", func(h *harness) string { return filepath.Join(h.home, ".claude", "skills", "notes") },
			"removed notes from the clients' skills directories: 3 placements"},
		{"links alone", func(*harness) string { return "" },
			"removed notes from the clients' skills directories: 2 placements"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			h, _ := placementHarness(t)
			origin := filepath.Join(h.home, "elsewhere", "notes")
			writeFile(t, mkdirs(t, origin, "SKILL.md"), skill("notes", "Take notes, edited"))
			folder := c.folder(h)
			if folder != "" {
				writeFile(t, mkdirs(t, folder, "SKILL.md"), skill("notes", "Take notes"))
			}
			links := []string{filepath.Join(h.universal, "notes"), filepath.Join(h.home, ".kiro", "skills", "notes")}
			for _, link := range links {
				if err := os.MkdirAll(filepath.Dir(link), 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.Symlink(origin, link); err != nil {
					t.Fatal(err)
				}
			}

			out := h.run("skill", "remove", "notes")
			equal(t, "exit", out.exit, 0)
			equal(t, "stderr", out.stderr, "")
			contains(t, "the result", out.stdout, c.summary)
			contains(t, "the result", out.stdout, "kept the files in "+origin)
			for _, link := range links {
				nothingAt(t, "the link", link)
			}
			if folder != "" {
				nothingAt(t, "the folder", folder)
			}
			contains(t, "the folder the links lead to", fileBody(t, filepath.Join(origin, "SKILL.md")), "Take notes, edited")
		})
	}
}
