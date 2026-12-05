package cli

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
)

// everywhereHarness is installHarness with alpha installed everywhere: a
// symlink from Claude Code's skills directory and from Cortex Code's, and the
// library entry itself for Codex and Gemini CLI.
func everywhereHarness(t *testing.T) (h *harness, lib, claude, cortex string) {
	t.Helper()
	h, _, _ = everywhereHome.copy(t)
	return h, filepath.Join(h.library, "alpha"), filepath.Join(h.home, ".claude", "skills", "alpha"), filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")
}

// everywhereHome is the home everywhereHarness hands out.
var everywhereHome = &fixtureHome{
	source: installHome.source,
	dirs:   installHome.dirs,
	build: func(h *harness, s *sourceRepo) []string {
		installHome.build(h, s)
		h.mustRun("skill", "add", s.url, "--name", "alpha")
		return nil
	},
}

// displace replaces the placement at place with a real directory holding a
// copy of the library directory lib, which is what an installer that
// copies over links leaves, and with edited it edits that copy too.
func displace(t *testing.T, lib, place string, edited bool) {
	t.Helper()
	remove(t, place)
	copyTree(t, lib, place)
	if edited {
		writeFile(t, filepath.Join(place, "notes.md"), "alpha notes, edited in the displaced directory\n")
		writeFile(t, filepath.Join(place, "mine.md"), "a file of my own\n")
	}
}

// linksToLibrary fails unless the placement at place is a symlink naming the
// library directory lib.
func linksToLibrary(t *testing.T, what, place, lib string) {
	t.Helper()
	target, ok := isSymlink(t, place)
	if !ok {
		t.Fatalf("%s: %s is not a symlink", what, place)
	}
	equal(t, what, target, lib)
}

// everyRow is the text skill place prints for alpha in everywhereHarness
// once every placement is the library's symlink, below its first line:
// one row per configuration and the universal clients.
func everyRow(lib, claude, cortex string) string {
	return "  claude-code  symlink  " + claude + " -> " + lib + "\n" +
		"  codex        library  " + lib + "\n" +
		"  cortex       symlink  " + cortex + " -> " + lib + "\n" +
		"  gemini-cli   library  " + lib + "\n"
}

// universalLine is the line that ends the text of skill place in
// everywhereHarness and placementHarness, naming the universal clients.
const universalLine = "  always available to universal clients: codex, gemini-cli\n"

// cleanAfterPlace holds a run of skill place to what it leaves behind: no
// journal and nothing staged or retained beside any of dirs.
func cleanAfterPlace(t *testing.T, h *harness, dirs ...string) {
	t.Helper()
	equal(t, "journals", journalCount(t, h), 0)
	for _, dir := range dirs {
		equal(t, "what is left beside "+dir, strings.Join(hiddenEntries(t, dir), " "), "")
	}
}

// placesNothing runs skill place with args and holds it to changing no
// file: the home directory, the library and the settings hold what they
// held, byte for byte and link for link, and no journal is left. It
// returns the text.
func placesNothing(t *testing.T, h *harness, args ...string) string {
	t.Helper()
	home, library := onDisk(t, h.home), onDisk(t, h.library)
	settings := fileBody(t, filepath.Join(h.agentx, "settings.json"))
	out := h.mustRun(append([]string{"skill", "place"}, args...)...)
	run := "skill place " + strings.Join(args, " ")
	equal(t, "the home directory after "+run, onDisk(t, h.home), home)
	equal(t, "the library after "+run, onDisk(t, h.library), library)
	equal(t, "the settings after "+run, fileBody(t, filepath.Join(h.agentx, "settings.json")), settings)
	equal(t, "journals after "+run, journalCount(t, h), 0)
	return out.stdout
}

// TestSkillPlacePutsBackMissingPlacements deletes two placements by hand:
// Claude Code's symlink and the copy copy_mode records for Copilot. skill
// place without --to makes both again as they were, a symlink and a copy of
// the library, leaves the settings as they are and every other placement
// alone, and reports on every enabled configuration. Placing again then
// changes nothing.
func TestSkillPlacePutsBackMissingPlacements(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "claude-code", "--to", "cortex", "--to", "kiro-cli")
	h.mustRun("skill", "place", "alpha", "--to", "github-copilot", "--copy")
	lib := filepath.Join(h.library, "alpha")
	claude := filepath.Join(h.home, ".claude", "skills", "alpha")
	cortex := filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")
	copilot := filepath.Join(h.home, ".copilot", "skills", "alpha")
	settings := fileBody(t, filepath.Join(h.agentx, "settings.json"))
	before, err := os.Lstat(cortex)
	if err != nil {
		t.Fatal(err)
	}
	remove(t, claude)
	remove(t, copilot)
	version := mutationVersion(t, h)

	out := h.mustRun("--json", "skill", "place", "alpha")
	linksToLibrary(t, "claude's placement", claude, lib)
	if _, ok := isSymlink(t, copilot); ok {
		t.Fatalf("copilot's placement is a symlink, want the copy copy_mode records")
	}
	sameTree(t, "copilot's copy", libraryTree(t, copilot), libraryTree(t, lib))
	if !executable(t, filepath.Join(copilot, "scripts", "run.sh")) {
		t.Error("scripts/run.sh of the copy is not executable")
	}
	after, err := os.Lstat(cortex)
	if err != nil || !os.SameFile(before, after) {
		t.Errorf("cortex's placement was touched although nothing was wrong with it: %v", err)
	}
	equal(t, "the settings", fileBody(t, filepath.Join(h.agentx, "settings.json")), settings)
	ev := h.one(out.stdout, "library_skill")
	equal(t, "drift", drift(ev), "")
	equal(t, "state", ev["state"], stateCurrent)
	equal(t, "placements", strings.Join(placementsOf(t, ev), ";"),
		"claude-code symlink symlink;codex library library;cortex symlink symlink;gemini-cli library library;github-copilot copy copy;kiro-cli symlink symlink")
	contains(t, "summary", h.one(out.stdout, "result")["summary"].(string), "placed alpha in 6 configurations, 1 placement as copy;")
	equal(t, "warnings", strings.Join(warnings(h, out.stderr), "\n"), "")
	equal(t, "one mutation", mutationVersion(t, h), version+1)
	cleanAfterPlace(t, h, h.library, filepath.Dir(claude), filepath.Dir(copilot))

	equal(t, "drift after skill place", drift(h.listed("alpha")), "")
	contains(t, "placing again", placesNothing(t, h, "alpha"), "✓ placed alpha in 6 configurations\n")
}

// TestSkillPlaceAdoptsADirectoryHoldingTheLibrarysContent: a directory
// that replaced a symlink and holds exactly what the library holds loses
// nothing to the symlink, so no flag is needed: it is adopted, as an
// install adopts it, and Cortex Code's missing symlink is placed beside it. It
// is the test of the whole text skill place prints: a row per
// configuration, what it adopted, and the universal clients.
func TestSkillPlaceAdoptsADirectoryHoldingTheLibrarysContent(t *testing.T) {
	t.Parallel()
	h, lib, claude, cortex := everywhereHarness(t)
	displace(t, lib, claude, false)
	remove(t, cortex)

	out := h.mustRun("skill", "place", "alpha")
	equal(t, "the text", out.stdout, "✓ placed alpha in 4 configurations\n"+everyRow(lib, claude, cortex)+
		"  adopted "+claude+"\n"+universalLine)
	equal(t, "stderr", out.stderr, "")
	linksToLibrary(t, "claude's placement", claude, lib)
	linksToLibrary(t, "cortex's placement", cortex, lib)
	ev := h.listed("alpha")
	equal(t, "drift after skill place", drift(ev), "")
	equal(t, "state after skill place", ev["state"], stateCurrent)
	cleanAfterPlace(t, h, h.library, filepath.Dir(claude), filepath.Dir(cortex))
}

// TestSkillPlaceWithCopyAdoptsADirectoryHoldingTheLibrarysContent: with
// --copy, a displaced directory holding exactly what the library holds is
// adopted as the copy without a byte written, and only copy_mode changes.
// Its removal deletes it from then on, so the run reports the adoption as
// a run without --copy does.
func TestSkillPlaceWithCopyAdoptsADirectoryHoldingTheLibrarysContent(t *testing.T) {
	t.Parallel()
	h, lib, claude, _ := everywhereHarness(t)
	displace(t, lib, claude, false)

	out := h.mustRun("--json", "skill", "place", "alpha", "--to", "claude-code", "--copy")
	if _, ok := isSymlink(t, claude); ok {
		t.Fatal("claude's placement is a symlink, want the adopted directory")
	}
	equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "claude-code")
	contains(t, "summary", h.one(out.stdout, "result")["summary"].(string), "1 placement adopted")
	cleanAfterPlace(t, h, h.library, filepath.Dir(claude))
}

// TestSkillPlaceRefusesADirectoryThatDiffers: a displaced directory whose
// content is not the library's would be discarded by replacing it, so
// without --force skill place refuses, names --force and what it deletes
// and how to keep the directory instead, and changes nothing at all, the
// missing placement it could have made included: no path, no setting and
// no mutation. What else differs, a mode or a repository, and two such
// directories are judged in TestPlacePlanRefusals.
func TestSkillPlaceRefusesADirectoryThatDiffers(t *testing.T) {
	t.Parallel()
	h, lib, claude, cortex := everywhereHarness(t)
	displace(t, lib, claude, true)
	remove(t, cortex)
	held := libraryTree(t, claude)
	settings := fileBody(t, filepath.Join(h.agentx, "settings.json"))
	version := mutationVersion(t, h)

	out := h.run("--json", "skill", "place", "alpha")
	equal(t, "exit", out.exit, 6)
	e := h.one(out.stdout, "error")
	equal(t, "message", e["message"], claude+" is a directory whose content differs from the library's alpha, so nothing was placed")
	equal(t, "hint", e["hint"], "to replace it with the library's version and delete what it holds, run 'agentx skill place alpha --force';"+
		" to keep it, move it elsewhere first")
	if _, ok := isSymlink(t, claude); ok {
		t.Fatal("claude's directory was replaced")
	}
	sameTree(t, "claude's directory", libraryTree(t, claude), held)
	nothingAt(t, "cortex's placement", cortex)
	equal(t, "the settings", fileBody(t, filepath.Join(h.agentx, "settings.json")), settings)
	equal(t, "no mutation", mutationVersion(t, h), version)
	cleanAfterPlace(t, h, h.library, filepath.Dir(claude))
}

// TestSkillPlaceComparesWhatGitCannotRecordByteForByte: a library skill
// holding a repository of its own and a displaced directory copied from it
// hold the same content, though no tree records the repository. The two
// are compared byte for byte instead, so the directory is adopted without
// a flag, as any directory holding the library's content is, and the
// library's repository is kept. A directory whose repository differs is a
// directory that differs, see TestPlacePlanRefusals.
func TestSkillPlaceComparesWhatGitCannotRecordByteForByte(t *testing.T) {
	t.Parallel()
	h, lib, claude, _ := everywhereHarness(t)
	writeFile(t, mkdirs(t, filepath.Join(lib, "sub", ".git"), "HEAD"), "ref: refs/heads/main\n")
	displace(t, lib, claude, false)

	out := h.mustRun("--json", "skill", "place", "alpha")
	linksToLibrary(t, "claude's placement", claude, lib)
	contains(t, "summary", h.one(out.stdout, "result")["summary"].(string), ", 1 placement adopted")
	equal(t, "the library's repository", fileBody(t, filepath.Join(lib, "sub", ".git", "HEAD")), "ref: refs/heads/main\n")
	cleanAfterPlace(t, h, h.library, filepath.Dir(claude))
}

// TestSkillPlaceForceDiscardsTheDirectory: --force is the explicit choice
// to discard a displaced directory that differs. The symlink replaces it,
// the library is untouched, the skill stays current, and the run names
// what it discarded.
func TestSkillPlaceForceDiscardsTheDirectory(t *testing.T) {
	t.Parallel()
	h, lib, claude, cortex := everywhereHarness(t)
	base := libraryTree(t, lib)
	displace(t, lib, claude, true)

	out := h.mustRun("--json", "skill", "place", "alpha", "--force")
	linksToLibrary(t, "claude's placement", claude, lib)
	sameTree(t, "the library directory", libraryTree(t, lib), base)
	linksToLibrary(t, "cortex's placement", cortex, lib)
	ev := h.one(out.stdout, "library_skill")
	equal(t, "drift", drift(ev), "")
	equal(t, "state", ev["state"], stateCurrent)
	contains(t, "summary", h.one(out.stdout, "result")["summary"].(string), "; discarded what "+claude+" held;")
	cleanAfterPlace(t, h, h.library, filepath.Dir(claude))
}

// TestSkillPlaceWithoutToCoversEveryEnabledConfiguration: with no --to,
// skill place covers every enabled configuration and no other. Claude
// Code's missing placement is made, and Cortex Code, disabled, is left as it
// is, a directory there that differs from the library included, which
// stops nothing.
func TestSkillPlaceWithoutToCoversEveryEnabledConfiguration(t *testing.T) {
	t.Parallel()
	h, lib, claude, cortex := everywhereHarness(t)
	equal(t, "disable", h.run("config", "disable", "cortex").exit, 0)
	remove(t, claude)
	displace(t, lib, cortex, true)
	held := libraryTree(t, cortex)

	out := h.mustRun("--json", "skill", "place", "alpha")
	linksToLibrary(t, "claude's placement", claude, lib)
	sameTree(t, "cortex's directory", libraryTree(t, cortex), held)
	contains(t, "summary", h.one(out.stdout, "result")["summary"].(string), "placed alpha in 3 configurations;")
	cleanAfterPlace(t, h, h.library, filepath.Dir(claude), filepath.Dir(cortex))
}

// TestSkillPlaceForceCombinesWithTo: --to narrows skill place to the
// configurations it names, --force included. A directory that differs in
// a configuration not named is not judged, the refusal and its hint name
// the --to given, and --force then discards only the named configuration's
// directory.
func TestSkillPlaceForceCombinesWithTo(t *testing.T) {
	t.Parallel()
	h, lib, claude, cortex := everywhereHarness(t)
	displace(t, lib, claude, true)
	displace(t, lib, cortex, true)
	held := libraryTree(t, claude)

	out := h.run("--json", "skill", "place", "alpha", "--to", "cortex")
	equal(t, "exit", out.exit, 6)
	e := h.one(out.stdout, "error")
	equal(t, "message", e["message"], cortex+" is a directory whose content differs from the library's alpha, so nothing was placed")
	equal(t, "hint", e["hint"], "to replace it with the library's version and delete what it holds, run 'agentx skill place alpha --to cortex --force';"+
		" to keep it, move it elsewhere first")

	out = h.mustRun("--json", "skill", "place", "alpha", "--to", "cortex", "--force")
	linksToLibrary(t, "cortex's placement", cortex, lib)
	sameTree(t, "claude's directory", libraryTree(t, claude), held)
	contains(t, "summary", h.one(out.stdout, "result")["summary"].(string), "placed alpha in 1 configuration; discarded what "+cortex+" held")
	cleanAfterPlace(t, h, h.library, filepath.Dir(claude), filepath.Dir(cortex))
}

// TestSkillPlaceForceWithCopyWritesACopy: with --copy, a displaced
// directory that differs is replaced by a copy of the library's content,
// which copy_mode records.
func TestSkillPlaceForceWithCopyWritesACopy(t *testing.T) {
	t.Parallel()
	h, lib, claude, _ := everywhereHarness(t)
	want := libraryTree(t, lib)
	displace(t, lib, claude, true)

	out := h.mustRun("--json", "skill", "place", "alpha", "--to", "claude-code", "--copy", "--force")
	if _, ok := isSymlink(t, claude); ok {
		t.Fatal("claude's placement is a symlink, want a copy")
	}
	sameTree(t, "the library directory", libraryTree(t, lib), want)
	sameTree(t, "claude's copy", libraryTree(t, claude), want)
	equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "claude-code")
	contains(t, "summary", h.one(out.stdout, "result")["summary"].(string), "placed alpha in 1 configuration, 1 placement as copy; discarded what "+claude+" held")
	cleanAfterPlace(t, h, h.library, filepath.Dir(claude))
}

// TestSkillPlaceReplacesTheLibrarysLinkWithACopy: the library's own
// symlink where copy_mode records a copy is displaced. The link holds
// nothing, so skill place replaces it with a copy of the library without a
// flag, and copy_mode is left as it is.
func TestSkillPlaceReplacesTheLibrarysLinkWithACopy(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--copy")
	lib := filepath.Join(h.library, "alpha")
	cortex := filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")
	remove(t, cortex)
	link(t, lib, cortex)

	out := h.mustRun("skill", "place", "alpha")
	contains(t, "the text", out.stdout, "\n  cortex       copy     "+cortex+"\n")
	if _, ok := isSymlink(t, cortex); ok {
		t.Fatal("cortex's placement is still a symlink")
	}
	sameTree(t, "cortex's copy", libraryTree(t, cortex), libraryTree(t, lib))
	equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "claude-code,cortex")
	cleanAfterPlace(t, h, h.library, filepath.Dir(cortex))
}

// TestSkillPlaceLeavesWhatIsNotDrift: a symlink of the user's to a
// directory of their own, a copy edited where it is and a disabled
// configuration's empty place are no drift, and skill place never touches
// them, whatever flag it is given: the link and the copy are named in a
// warning and counted as skipped, as an install skips them, and a disabled
// configuration is not placed into without --to. Where a missing placement
// is put back beside them, they are still left alone.
func TestSkillPlaceLeavesWhatIsNotDrift(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "claude-code", "--to", "kiro-cli", "--to", "github-copilot")
	h.mustRun("skill", "place", "alpha", "--to", "cortex", "--copy")
	claude := filepath.Join(h.home, ".claude", "skills", "alpha")
	cortex := filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")
	kiro := filepath.Join(h.home, ".kiro", "skills", "alpha")
	copilot := filepath.Join(h.home, ".copilot", "skills", "alpha")
	mine := filepath.Join(h.home, "my-alpha")
	copyTree(t, filepath.Join(h.library, "alpha"), mine)
	remove(t, claude)
	link(t, mine, claude)
	editCopy(t, cortex)
	edited := libraryTree(t, cortex)
	remove(t, copilot)
	h.mustRun("config", "disable", "github-copilot")
	equal(t, "drift", drift(h.listed("alpha")), "")

	for _, flag := range []string{"", "--force"} {
		args := []string{"alpha"}
		if flag != "" {
			args = append(args, flag)
		}
		contains(t, "skill place "+flag, placesNothing(t, h, args...), "✓ placed alpha in 3 configurations, 2 placements skipped\n")
	}
	linksToLibrary(t, "claude's own link", claude, mine)
	sameTree(t, "cortex's edited copy", libraryTree(t, cortex), edited)
	nothingAt(t, "copilot's place", copilot)

	remove(t, kiro)
	out := h.mustRun("--json", "skill", "place", "alpha")
	contains(t, "summary", h.one(out.stdout, "result")["summary"].(string), "placed alpha in 3 configurations, 2 placements skipped;")
	linksToLibrary(t, "kiro-cli's placement", kiro, filepath.Join(h.library, "alpha"))
	linksToLibrary(t, "claude's own link", claude, mine)
	sameTree(t, "cortex's edited copy", libraryTree(t, cortex), edited)
	nothingAt(t, "copilot's place", copilot)
	equal(t, "warnings", strings.Join(warnings(h, out.stderr), "\n"),
		claude+" is a link of your own and was left as it is; no placement was made for claude-code\n"+
			keptCopyWarning(cortex, "alpha", "agentx skill remove alpha --from cortex", "agentx skill place alpha --to cortex --copy"))
}

// TestSkillPlaceLeavesTheLibraryAClientReadsThroughALink: a client whose
// skills directory is a symlink to the library, or the library a symlink
// to it, still reads its own directory and is no universal client, but the
// skill's directory there is the library directory itself, not a directory
// displacing a placement. Drift names nothing there, the listing and a
// placement in Claude Code report the skill there as the library entry,
// and skill place, whatever flag it is given, leaves the library directory
// as it is, an edit of it included: replacing that directory with the
// symlink would replace the library with a link to itself. Removing the
// skill from Claude Code alone is refused, since it would delete the
// library entry. A placement that went missing elsewhere is still put back.
func TestSkillPlaceLeavesTheLibraryAClientReadsThroughALink(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name    string
		reverse bool // the library is the link, to Claude Code's skills directory
	}{
		{"a skills directory linked to the library", false},
		{"a library linked to a skills directory", true},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			h, s := placementHarness(t)
			h.mustRun("skill", "add", s.url, "--name", "alpha")
			lib := filepath.Join(h.library, "alpha")
			skills := filepath.Join(h.home, ".claude", "skills")
			cortex := filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")
			kiro := filepath.Join(h.home, ".kiro", "skills", "alpha")
			remove(t, skills)
			if c.reverse {
				if err := os.Rename(h.library, skills); err != nil {
					t.Fatal(err)
				}
				link(t, skills, h.library)
			} else {
				link(t, h.library, skills)
			}
			writeFile(t, filepath.Join(lib, "notes.md"), "alpha notes, edited in the library\n")
			held := libraryTree(t, lib)
			ev := h.listed("alpha")
			equal(t, "drift", drift(ev), "")
			equal(t, "universal clients", fmt.Sprint(ev["universal"]), "[codex gemini-cli]")
			equal(t, "placements", strings.Join(placementsOf(t, ev), ";"),
				"claude-code library library;codex library library;cortex symlink symlink;"+
					"gemini-cli library library;github-copilot symlink symlink;kiro-cli symlink symlink")

			for _, flag := range []string{"", "--force"} {
				args := []string{"alpha"}
				if flag != "" {
					args = append(args, flag)
				}
				contains(t, "skill place "+flag, placesNothing(t, h, args...), "✓ placed alpha in 6 configurations\n")
			}
			info, err := os.Lstat(lib)
			if err != nil || !info.IsDir() {
				t.Fatalf("the library directory is no longer a directory: %v", err)
			}
			sameTree(t, "the library directory", libraryTree(t, lib), held)
			linksToLibrary(t, "cortex's link", cortex, lib)
			cleanAfterPlace(t, h, h.library, skills)

			// Placing the skill in Claude Code names the library entry too.
			equal(t, "the text of a placement", h.mustRun("skill", "place", "alpha", "--to", "claude-code").stdout,
				"✓ placed alpha in 1 configuration\n"+
					"  claude-code  library  "+filepath.Join(skills, "alpha")+"\n"+
					"  always available to universal clients: codex, gemini-cli\n")
			sameTree(t, "the library directory after a placement", libraryTree(t, lib), held)
			cleanAfterPlace(t, h, h.library, skills)

			removal := h.run("--json", "skill", "remove", "alpha", "--from", "claude-code")
			equal(t, "exit of a removal from claude-code", removal.exit, 6)
			equal(t, "the refusal", h.one(removal.stdout, "error")["message"], "claude-code's skills directory links to the library, so alpha cannot be removed from it alone")
			removal = h.run("--json", "skill", "remove", "alpha", "--from", "claude-code", "--from", "codex")
			equal(t, "the refusal of two", h.one(removal.stdout, "error")["message"],
				"codex reads the library directly and claude-code's skills directory links to the library, so alpha cannot be removed from them alone")
			sameTree(t, "the library directory after a refused removal", libraryTree(t, lib), held)

			refused := h.run("--json", "config", "placement", "claude-code", "copy")
			equal(t, "exit of config placement", refused.exit, 1)
			equal(t, "the placement refusal", h.one(refused.stdout, "error")["message"],
				"claude-code's skills directory links to the library, so its placement is the library entry")
			for _, c := range h.inventory(t)["configurations"].([]any) {
				if conf := c.(map[string]any); conf["id"] == "claude-code" {
					equal(t, "claude-code reads the library", conf["reads_library"], any(false))
					equal(t, "claude-code's placement", conf["placement"], any("library"))
				}
			}

			remove(t, kiro)
			text := h.mustRun("skill", "place", "alpha").stdout
			contains(t, "the text", text, "✓ placed alpha in 6 configurations\n")
			contains(t, "the text", text, "\n  kiro-cli        symlink  "+kiro+" -> "+lib+"\n")
			linksToLibrary(t, "kiro-cli's placement", kiro, lib)
			sameTree(t, "the library directory after putting it back", libraryTree(t, lib), held)
			cleanAfterPlace(t, h, h.library, skills, filepath.Dir(kiro))
		})
	}
}

// TestSkillPlaceLeavesALibraryEntryThatLinksIntoAClient: a library entry
// made a symlink to a client's skill directory, here Claude Code's, makes
// that directory the library's own. It is no directory displacing a
// placement: drift names nothing there, the listing reports it as the
// library entry, and skill place, whatever flag it is given, leaves it and
// the link as they are, and so does placing the skill in Claude Code alone,
// as a symlink or as a copy. Replacing the directory with the library's symlink
// would leave a link to a link to itself and the skill's content gone.
func TestSkillPlaceLeavesALibraryEntryThatLinksIntoAClient(t *testing.T) {
	t.Parallel()
	h, lib, claude, cortex := everywhereHarness(t)
	remove(t, claude)
	if err := os.Rename(lib, claude); err != nil {
		t.Fatal(err)
	}
	link(t, claude, lib)
	held := libraryTree(t, claude)
	ev := h.listed("alpha")
	equal(t, "drift", drift(ev), "")
	equal(t, "state", ev["state"], stateCurrent)
	equal(t, "placements", strings.Join(placementsOf(t, ev), ";"),
		"claude-code library library;codex library library;cortex symlink symlink;gemini-cli library library")
	untouched := func(what string) {
		t.Helper()
		linksToLibrary(t, what+": the library entry", lib, claude)
		if _, ok := isSymlink(t, claude); ok {
			t.Fatalf("%s: claude's directory, the library's own, was replaced", what)
		}
		sameTree(t, what+": claude's directory", libraryTree(t, claude), held)
		linksToLibrary(t, what+": cortex's link", cortex, lib)
		cleanAfterPlace(t, h, h.library, filepath.Dir(claude))
	}

	for _, flag := range []string{"", "--force"} {
		args := []string{"alpha"}
		if flag != "" {
			args = append(args, flag)
		}
		contains(t, "skill place "+flag, placesNothing(t, h, args...), "✓ placed alpha in 4 configurations\n")
	}
	untouched("after placing everywhere")

	equal(t, "the text of a placement", h.mustRun("skill", "place", "alpha", "--to", "claude-code").stdout,
		"✓ placed alpha in 1 configuration\n"+
			"  claude-code  library  "+claude+"\n"+
			"  always available to universal clients: codex, gemini-cli\n")
	h.mustRun("skill", "place", "alpha", "--to", "claude-code", "--copy")
	equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "")
	untouched("after the placements")
}

// onDisk is what the directory at root holds, entry by entry, without
// following a symlink: a link is its target, not what it leads to. A test
// that has to prove a refused run changed nothing, links included, or that
// a run kept a link as the link it was, compares two of them.
func onDisk(t *testing.T, root string) string {
	t.Helper()
	var b strings.Builder
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		switch {
		case d.Type()&os.ModeSymlink != 0:
			target, err := os.Readlink(path)
			if err != nil {
				return err
			}
			fmt.Fprintf(&b, "%s -> %s\n", rel, target)
		case d.IsDir():
			fmt.Fprintf(&b, "%s/\n", rel)
		default:
			content, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			fmt.Fprintf(&b, "%s: %q\n", rel, content)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return b.String()
}

// refusesUntouched runs skill place of alpha once with each of flags, ""
// for none, and holds every run to exit code 6 with message and hint and
// to changing nothing at all: the home directory and the library hold what
// they held, byte for byte and link for link, and so do the settings, no
// mutation was made and no journal is left.
func refusesUntouched(t *testing.T, h *harness, flags []string, message, hint string) {
	t.Helper()
	home, library := onDisk(t, h.home), onDisk(t, h.library)
	settings := fileBody(t, filepath.Join(h.agentx, "settings.json"))
	version := mutationVersion(t, h)
	for _, flag := range flags {
		args := []string{"--json", "skill", "place", "alpha"}
		if flag != "" {
			args = append(args, flag)
		}
		out := h.run(args...)
		equal(t, "exit "+flag, out.exit, 6)
		e := h.one(out.stdout, "error")
		equal(t, "message "+flag, e["message"], message)
		equal(t, "hint "+flag, e["hint"], hint)
		equal(t, "the home directory "+flag, onDisk(t, h.home), home)
		equal(t, "the library "+flag, onDisk(t, h.library), library)
	}
	equal(t, "the settings", fileBody(t, filepath.Join(h.agentx, "settings.json")), settings)
	equal(t, "no mutation", mutationVersion(t, h), version)
	equal(t, "journals", journalCount(t, h), 0)
}

// everyFlag is every way skill place can be asked to put a placement back.
var everyFlag = []string{"", "--force"}

// overlapHint is the hint of skill place refusing because two paths
// overlap.
const overlapHint = "replace the symlink that joins them with the files it leads to, or move one of them elsewhere, then run 'agentx skill place alpha' again"

// libraryOverlap is the message of skill place refusing because the path
// at place stands to the library as rel says, "lies inside", "holds" or
// "is".
func libraryOverlap(place, rel, library string) string {
	return place + " " + rel + " the library " + library + ", and placing it would change what the library holds, so nothing was placed"
}

// entryOverlap is the message of skill place refusing because the path at
// place stands to real, where the library entry leads, as rel says.
func entryOverlap(place, rel, real, entry string) string {
	if rel == "is" {
		return "the library entry " + entry + " leads to " + place + ", and placing it would change what the library holds, so nothing was placed"
	}
	return place + " " + rel + " " + real + ", where the library entry " + entry + " leads, and placing it would change what the library holds, so nothing was placed"
}

// nestedOverlap is the message of skill place refusing because the path
// at inner lies inside the one at outer, one of the two being a path it
// changes.
func nestedOverlap(inner, outer string) string {
	return inner + " lies inside " + outer + ", and placing one would change the other, so nothing was placed"
}

// TestSkillPlaceRefusesALibraryEntryThatIsASymlink: agentx installs a
// managed skill as a real directory, so a library entry that is a symlink
// is a hand edit, and replacing anything beside it could drop the link or
// reach through it. skill place refuses wherever a displaced directory is
// to be replaced, whatever the flags, names the link and changes nothing.
// A missing placement alone removes nothing, and is put back as a symlink
// to the entry. Where else the entry may lead is judged in
// TestPlacePlanRefusals.
func TestSkillPlaceRefusesALibraryEntryThatIsASymlink(t *testing.T) {
	t.Parallel()
	t.Run("an entry linked to a directory of the user's, beside a directory that differs", func(t *testing.T) {
		t.Parallel()
		h, lib, claude, cortex := everywhereHarness(t)
		dev := filepath.Join(h.home, "dev-alpha")
		if err := os.Rename(lib, dev); err != nil {
			t.Fatal(err)
		}
		link(t, dev, lib)
		displace(t, dev, claude, true)
		refusesUntouched(t, h, everyFlag, lib+" is a symlink to "+dev+", not the directory agentx installed, so nothing was placed",
			"replace the link with the directory it leads to, then run 'agentx skill place alpha' again")
		linksToLibrary(t, "the library entry", lib, dev)
		cleanAfterPlace(t, h, filepath.Dir(claude), filepath.Dir(cortex))
	})

	t.Run("an entry linked to a directory of the user's, with a placement missing", func(t *testing.T) {
		t.Parallel()
		h, lib, claude, cortex := everywhereHarness(t)
		dev := filepath.Join(h.home, "dev-alpha")
		if err := os.Rename(lib, dev); err != nil {
			t.Fatal(err)
		}
		link(t, dev, lib)
		remove(t, cortex)
		held := onDisk(t, dev)

		contains(t, "skill place", h.mustRun("skill", "place", "alpha").stdout, "✓ placed alpha in 4 configurations\n")
		linksToLibrary(t, "cortex's placement", cortex, lib)
		linksToLibrary(t, "claude's placement", claude, lib)
		linksToLibrary(t, "the library entry", lib, dev)
		equal(t, "what the entry leads to", onDisk(t, dev), held)
		cleanAfterPlace(t, h, h.library, filepath.Dir(cortex))
		equal(t, "drift after skill place", drift(h.listed("alpha")), "")
	})
}

// TestSkillPlaceRefusesAPathThatOverlapsTheLibrary: skill place removes and
// writes whole directories, so a path it changes that is, lies inside or
// holds the library, or the directory a library entry of another skill
// leads to, would change what the library holds, whatever the path holds
// and even where a displaced directory holds exactly the library's content.
// Every such run refuses, whatever the flags, names the two paths and
// changes nothing, here once for each form of the message: another skill's
// entry leading into a displaced directory, one leading to the directory
// itself, and a missing place a client's skills directory linked into the
// library puts there. --force changes neither the library directory nor a
// copy nothing is wrong with, so another skill's entry leading into the
// library directory, or a copy lying in what an entry leads to, stops
// nothing: the skill is placed, and the other skill and the copy are kept
// as they were. Every other way a path can overlap is judged in
// TestPlacePlanRefusals.
func TestSkillPlaceRefusesAPathThatOverlapsTheLibrary(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name string
		// arrange sets the machine up and returns the message of the
		// refusal and a file of the library it must keep.
		arrange func(t *testing.T, h *harness, lib, claude, cortex string) (message, kept string)
	}{
		{"another skill's entry linked into a directory that differs", func(t *testing.T, h *harness, lib, claude, _ string) (string, string) {
			displace(t, lib, claude, true)
			kept := mkdirs(t, filepath.Join(claude, "beta"), "SKILL.md")
			writeFile(t, kept, skill("beta", "A skill of my own"))
			beta := filepath.Join(h.library, "beta")
			link(t, filepath.Join(claude, "beta"), beta)
			return entryOverlap(claude, "holds", filepath.Join(claude, "beta"), beta), kept
		}},
		{"another skill's entry linked to the directory itself", func(t *testing.T, h *harness, lib, claude, _ string) (string, string) {
			displace(t, lib, claude, true)
			beta := filepath.Join(h.library, "beta")
			link(t, claude, beta)
			return entryOverlap(claude, "is", claude, beta), filepath.Join(claude, "mine.md")
		}},
		{"a missing place inside the library", func(t *testing.T, h *harness, _, _, cortex string) (string, string) {
			beta := filepath.Join(h.library, "beta")
			kept := mkdirs(t, beta, "SKILL.md")
			writeFile(t, kept, skill("beta", "A skill of my own"))
			skills := filepath.Dir(cortex)
			remove(t, skills)
			link(t, beta, skills)
			return libraryOverlap(cortex, "lies inside", h.library), kept
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			h, lib, claude, cortex := everywhereHarness(t)
			message, kept := c.arrange(t, h, lib, claude, cortex)
			content := fileBody(t, kept)
			refusesUntouched(t, h, everyFlag, message, overlapHint)
			equal(t, "what the library keeps", fileBody(t, kept), content)
		})
	}

	t.Run("another skill's entry linked into the library directory", func(t *testing.T) {
		t.Parallel()
		h, lib, claude, _ := everywhereHarness(t)
		displace(t, lib, claude, true)
		vendored := filepath.Join(lib, "vendored", "beta")
		writeFile(t, mkdirs(t, vendored, "SKILL.md"), skill("beta", "A skill of my own"))
		beta := filepath.Join(h.library, "beta")
		link(t, vendored, beta)

		h.mustRun("skill", "place", "alpha", "--force")
		linksToLibrary(t, "claude's placement", claude, lib)
		equal(t, "what beta leads to", fileBody(t, filepath.Join(beta, "SKILL.md")), skill("beta", "A skill of my own"))
		cleanAfterPlace(t, h, h.library, filepath.Dir(claude))
	})

	t.Run("a copy inside what a library entry leads to", func(t *testing.T) {
		t.Parallel()
		h, lib, claude, cortex := everywhereHarness(t)
		remove(t, cortex)
		h.mustRun("skill", "place", "alpha", "--to", "cortex", "--copy")
		dir := filepath.Join(h.home, "dev", "beta")
		link(t, dir, filepath.Join(h.library, "beta"))
		writeFile(t, mkdirs(t, dir, "SKILL.md"), skill("beta", "A skill of my own"))
		copyTree(t, lib, filepath.Join(dir, "alpha"))
		skills := filepath.Dir(cortex)
		remove(t, skills)
		link(t, dir, skills)
		displace(t, lib, claude, true)
		beta := onDisk(t, dir)

		h.mustRun("skill", "place", "alpha", "--force")
		linksToLibrary(t, "claude's placement", claude, lib)
		equal(t, "what beta holds", onDisk(t, dir), beta)
		cleanAfterPlace(t, h, h.library, filepath.Dir(claude), dir)
	})
}

// TestSkillPlaceRefusesAPlaceInsideAnother: a client's skills directory
// made a symlink into another client's skill directory puts its place
// inside that one. The journal applies each step to a path as it resolves
// then, so once the outer directory is replaced by the library's symlink
// the inner place resolves into the library, and placing it would change
// the library; placed first, it would change what the outer directory was
// judged to hold. A place the run does not write goes with the outer
// directory all the same, whatever it holds, a disabled client's skills
// directory included, which skill place without --to never places into
// but still must not delete. skill place refuses each whatever it is told,
// names both paths and changes nothing. What else can lie inside the
// directory is judged in TestPlacePlanRefusals.
func TestSkillPlaceRefusesAPlaceInsideAnother(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name string
		// arrange sets the machine up and returns a file skill place must
		// keep.
		arrange func(t *testing.T, h *harness, lib, claude, cortex string) string
	}{
		{"a client's place inside another client's displaced directory", func(t *testing.T, _ *harness, lib, claude, cortex string) string {
			// Cortex Code's place is the library's sub/alpha, as Claude Code's
			// displaced copy of it holds it.
			writeFile(t, mkdirs(t, filepath.Join(lib, "sub", "alpha"), "x.md"), "a file of the library's own\n")
			displace(t, lib, claude, false)
			skills := filepath.Dir(cortex)
			remove(t, skills)
			link(t, filepath.Join(claude, "sub"), skills)
			return filepath.Join(lib, "sub", "alpha", "x.md")
		}},
		{"a disabled client's skills directory inside the directory", func(t *testing.T, h *harness, lib, claude, cortex string) string {
			// Cortex Code is disabled, so skill place never places into it, but its
			// skills directory, beta's edited copy in it, is still inside
			// Claude Code's displaced directory.
			writeFile(t, mkdirs(t, filepath.Join(h.library, "beta"), "SKILL.md"), skill("beta", "A skill of my own"))
			h.mustRun("skill", "place", "beta", "--to", "cortex", "--copy")
			skills := filepath.Dir(cortex)
			writeFile(t, filepath.Join(skills, "beta", "mine.md"), "a file of my own, in Cortex Code's copy of beta\n")
			displace(t, lib, claude, true)
			vendor := filepath.Join(claude, "vendor")
			if err := os.Rename(skills, vendor); err != nil {
				t.Fatal(err)
			}
			link(t, vendor, skills)
			h.mustRun("config", "disable", "cortex")
			return filepath.Join(vendor, "beta", "mine.md")
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			h, lib, claude, cortex := everywhereHarness(t)
			kept := c.arrange(t, h, lib, claude, cortex)
			content := fileBody(t, kept)
			refusesUntouched(t, h, everyFlag, nestedOverlap(cortex, claude), overlapHint)
			equal(t, "what skill place keeps", fileBody(t, kept), content)
		})
	}
}

// TestSkillPlaceRefusesALibraryDirectoryHoldingASymlink: an import never
// holds a symlink, so one in the skill's library directory is a hand edit,
// and it may lead into, through or above what skill place removes. Rather
// than follow it, every run that removes a displaced directory refuses
// while the library directory holds a symlink at any depth, with or
// without --force, names the link, points at diff and at adding the skill
// again, and changes nothing. A run that only writes placements, a missing
// one or a copy where the library's symlink stands, removes no directory
// and goes ahead.
// Where else the link may be and lead is judged in TestPlacePlanRefusals.
func TestSkillPlaceRefusesALibraryDirectoryHoldingASymlink(t *testing.T) {
	t.Parallel()
	t.Run("a directory of the library linked into the displaced directory", func(t *testing.T) {
		t.Parallel()
		h, lib, claude, _ := everywhereHarness(t)
		displace(t, lib, claude, true)
		scripts := filepath.Join(lib, "scripts")
		swapForLink(t, scripts, filepath.Join(claude, "scripts"))
		refusesUntouched(t, h, everyFlag,
			"the library directory "+lib+" holds the symlink "+scripts+", which no version agentx installs holds, so nothing was placed",
			"replace the link with the files it leads to, or see what changed with 'agentx skill diff alpha' and get the original back by removing the skill and adding it again, then run 'agentx skill place alpha' again")
		cleanAfterPlace(t, h, h.library, filepath.Dir(claude))
	})

	t.Run("the library's symlink where a copy belongs, alone", func(t *testing.T) {
		t.Parallel()
		h, lib, _, cortex := everywhereHarness(t)
		remove(t, cortex)
		h.mustRun("skill", "place", "alpha", "--to", "cortex", "--copy")
		remove(t, cortex)
		link(t, lib, cortex)
		outside := filepath.Join(h.home, "shared-notes.md")
		writeFile(t, outside, "notes kept outside the skill\n")
		at := filepath.Join(lib, "shared.md")
		link(t, outside, at)
		h.mustRun("skill", "place", "alpha")
		if _, ok := isSymlink(t, cortex); ok {
			t.Fatal("cortex's placement is still a symlink, want the copy copy_mode records")
		}
		sameTree(t, "cortex's copy", libraryTree(t, cortex), libraryTree(t, lib))
		linksToLibrary(t, "the library's own link", at, outside)
		cleanAfterPlace(t, h, h.library, filepath.Dir(cortex))
	})

	t.Run("a missing placement alone", func(t *testing.T) {
		t.Parallel()
		h, lib, _, cortex := everywhereHarness(t)
		outside := filepath.Join(h.home, "shared-notes.md")
		writeFile(t, outside, "notes kept outside the skill\n")
		link(t, outside, filepath.Join(lib, "shared.md"))
		remove(t, cortex)
		h.mustRun("skill", "place", "alpha")
		linksToLibrary(t, "cortex's placement", cortex, lib)
		linksToLibrary(t, "the library's own link", filepath.Join(lib, "shared.md"), outside)
		cleanAfterPlace(t, h, h.library, filepath.Dir(cortex))
	})
}

// TestSkillPlaceFollowsASkillsDirectoryLinkedElsewhere: a client's skills
// directory that is a symlink to a directory of the user's outside the
// library is simply followed there: nothing overlaps, and every run lands,
// the displaced directory there replaced and a missing placement made.
func TestSkillPlaceFollowsASkillsDirectoryLinkedElsewhere(t *testing.T) {
	t.Parallel()
	h, lib, claude, cortex := everywhereHarness(t)
	displace(t, lib, claude, true)
	want := libraryTree(t, lib)
	elsewhere := filepath.Join(h.home, "dotfiles", "claude-skills")
	if err := os.MkdirAll(filepath.Dir(elsewhere), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(filepath.Dir(claude), elsewhere); err != nil {
		t.Fatal(err)
	}
	link(t, elsewhere, filepath.Dir(claude))
	remove(t, cortex)

	h.mustRun("skill", "place", "alpha", "--force")
	linksToLibrary(t, "claude's placement", filepath.Join(elsewhere, "alpha"), lib)
	linksToLibrary(t, "cortex's placement", cortex, lib)
	sameTree(t, "the library directory", libraryTree(t, lib), want)
	equal(t, "drift after skill place", drift(h.listed("alpha")), "")
	cleanAfterPlace(t, h, h.library, elsewhere, filepath.Dir(cortex))
}

// TestSkillPlaceKeepsLinksIntoADirectoryResolving: skill place does not
// search the disk for links into what it replaces, and does not have to
// for a displaced directory holding the library's content: it is replaced
// by a symlink to that same content, so a link deep in another skill's
// directory that leads into it still resolves to what it did.
func TestSkillPlaceKeepsLinksIntoADirectoryResolving(t *testing.T) {
	t.Parallel()
	h, lib, claude, _ := everywhereHarness(t)
	writeFile(t, mkdirs(t, filepath.Join(lib, "shared"), "data.md"), "data alpha and beta share\n")
	displace(t, lib, claude, false)
	beta := filepath.Join(h.library, "beta")
	writeFile(t, mkdirs(t, beta, "SKILL.md"), skill("beta", "A skill of my own"))
	shared := filepath.Join(beta, "shared")
	link(t, filepath.Join(claude, "shared"), shared)

	h.mustRun("skill", "place", "alpha")
	linksToLibrary(t, "claude's placement", claude, lib)
	equal(t, "what beta's link leads to", fileBody(t, filepath.Join(shared, "data.md")), "data alpha and beta share\n")
	cleanAfterPlace(t, h, h.library, filepath.Dir(claude))
}

// TestSkillPlaceJudgesALinkedSkillsDirectoryOnce: Cortex Code's skills
// directory made a symlink to Claude Code's makes their places one
// directory spelled two ways. A displaced directory there is judged and
// replaced once, adopted or discarded, and reported for both
// configurations, each at the path it names the place by: replaced twice,
// the second removal would find the first one's link there and stop the
// mutation part way.
func TestSkillPlaceJudgesALinkedSkillsDirectoryOnce(t *testing.T) {
	t.Parallel()
	h, lib, claude, cortex := everywhereHarness(t)
	remove(t, filepath.Dir(cortex))
	link(t, filepath.Dir(claude), filepath.Dir(cortex))
	want := libraryTree(t, lib)
	for i, c := range []struct {
		flag   string
		edited bool
		last   string // the line under the rows, naming what was adopted or discarded
	}{
		{"", false, "adopted %s"},
		{"--force", true, "discarded what %s held"},
	} {
		displace(t, lib, claude, c.edited)
		if i == 0 {
			equal(t, "drift before skill place", drift(h.listed("alpha")), "displaced")
		}

		args := []string{"skill", "place", "alpha"}
		if c.flag != "" {
			args = append(args, c.flag)
		}
		equal(t, "the text "+c.flag, h.mustRun(args...).stdout, "✓ placed alpha in 4 configurations\n"+
			everyRow(lib, claude, cortex)+
			"  "+fmt.Sprintf(c.last, claude)+"\n"+
			universalLine)
		linksToLibrary(t, "the placement both read", claude, lib)
		sameTree(t, "the library directory", libraryTree(t, lib), want)
		cleanAfterPlace(t, h, h.library, filepath.Dir(claude))
	}
	ev := h.listed("alpha")
	equal(t, "state", ev["state"], stateCurrent)
	equal(t, "drift after skill place", drift(ev), "")
}

// ignoresCase skips the test unless the disk its temporary directories are
// on ignores case, as a Mac's does by default: a file made as a is found as
// A.
func ignoresCase(t *testing.T) {
	t.Helper()
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "a"), "")
	if _, err := os.Lstat(filepath.Join(dir, "A")); err != nil {
		t.Skip("the disk tells case apart")
	}
}

// inAnotherCase is path with its last element in upper case, which a disk
// that ignores case finds as path itself.
func inAnotherCase(path string) string {
	return filepath.Join(filepath.Dir(path), strings.ToUpper(filepath.Base(path)))
}

// TestSkillPlaceJudgesAPlaceSpelledInAnotherCaseOnce: on a disk that
// ignores case, Cortex Code's skills directory made a symlink to
// ~/.CLAUDE/skills is Claude Code's ~/.claude/skills, though the link
// spells it in another case and the two resolve to two spellings. The two
// places are one: drift judges it once, and skill place puts one symlink
// there and reports it for both configurations, whether Claude Code's
// directory displaced the placement with the library's content, which it
// adopts, or the placement is missing.
func TestSkillPlaceJudgesAPlaceSpelledInAnotherCaseOnce(t *testing.T) {
	t.Parallel()
	ignoresCase(t)
	for _, c := range []struct {
		drift   string
		adopted bool
		arrange func(t *testing.T, lib, claude string)
	}{
		{"displaced", true, func(t *testing.T, lib, claude string) { displace(t, lib, claude, false) }},
		{"missing", false, func(t *testing.T, _, claude string) { remove(t, claude) }},
	} {
		t.Run(c.drift, func(t *testing.T) {
			t.Parallel()
			h, lib, claude, cortex := everywhereHarness(t)
			remove(t, filepath.Dir(cortex))
			link(t, filepath.Join(inAnotherCase(filepath.Join(h.home, ".claude")), "skills"), filepath.Dir(cortex))
			c.arrange(t, lib, claude)
			targets := []placeTarget{{id: "claude-code", dir: filepath.Dir(claude)}, {id: "cortex", dir: filepath.Dir(cortex)}}
			equal(t, "places", len(ownPlaces(targets, h.library, "alpha", nil, nil)), 1)
			equal(t, "drift before skill place", drift(h.listed("alpha")), c.drift)

			adopted := ""
			if c.adopted {
				adopted = "  adopted " + claude + "\n"
			}
			equal(t, "the text", h.mustRun("skill", "place", "alpha").stdout, "✓ placed alpha in 4 configurations\n"+
				everyRow(lib, claude, cortex)+adopted+universalLine)
			linksToLibrary(t, "the placement both read", claude, lib)
			equal(t, "drift after skill place", drift(h.listed("alpha")), "")
			cleanAfterPlace(t, h, h.library, filepath.Dir(claude))
		})
	}
}

// TestSkillPlaceRefusesAnOverlapSpelledInAnotherCase: on a disk that
// ignores case, a link can spell the library, or a client's directory, in
// another case than skill place names it, and the spellings alone would
// hide that the two overlap. The paths are compared as files as well, so
// every run refuses as it does where the spellings agree, names the paths
// as skill place names them and changes nothing.
func TestSkillPlaceRefusesAnOverlapSpelledInAnotherCase(t *testing.T) {
	t.Parallel()
	ignoresCase(t)
	for _, c := range []struct {
		name string
		// arrange sets the machine up and returns the message of the
		// refusal and a file skill place must keep.
		arrange func(t *testing.T, h *harness, lib, claude, cortex string) (message, kept string)
	}{
		{"a missing place inside the library", func(t *testing.T, h *harness, _, _, cortex string) (string, string) {
			kept := mkdirs(t, filepath.Join(h.library, "beta"), "SKILL.md")
			writeFile(t, kept, skill("beta", "A skill of my own"))
			skills := filepath.Dir(cortex)
			remove(t, skills)
			link(t, filepath.Join(inAnotherCase(h.library), "beta"), skills)
			return libraryOverlap(cortex, "lies inside", h.library), kept
		}},
		{"another skill's entry linked to the displaced directory", func(t *testing.T, h *harness, lib, claude, _ string) (string, string) {
			displace(t, lib, claude, true)
			beta := filepath.Join(h.library, "beta")
			link(t, filepath.Join(inAnotherCase(filepath.Join(h.home, ".claude")), "skills", "alpha"), beta)
			return entryOverlap(claude, "is", claude, beta), filepath.Join(claude, "mine.md")
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			h, lib, claude, cortex := everywhereHarness(t)
			message, kept := c.arrange(t, h, lib, claude, cortex)
			content := fileBody(t, kept)
			refusesUntouched(t, h, everyFlag, message, overlapHint)
			equal(t, "what skill place keeps", fileBody(t, kept), content)
		})
	}
}

// TestSkillPlaceJudgesASharedPlaceOnce: AdaL and Augment read one skills
// directory, Augment's a symlink to AdaL's, and copy_mode records a copy
// for Augment alone. The place both read is put back once, as a copy,
// since a copy placed for Augment is the one AdaL reads, and counted for both configurations,
// whether skill place names the two or covers every enabled configuration;
// copy_mode is left as it is.
func TestSkillPlaceJudgesASharedPlaceOnce(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude", ".adal/skills"}, links: map[string]string{".augment/skills": ".adal/skills"}})
	s, _, _ := h.standardSource(true)
	h.mustRun("source", "add", s.url)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "augment", "--copy")
	lib := filepath.Join(h.library, "alpha")
	claude := filepath.Join(h.home, ".claude", "skills", "alpha")
	shared := filepath.Join(h.home, ".adal", "skills", "alpha")
	for _, c := range []struct {
		to      []string
		summary string
		drift   string // afterwards: a skill placed with --to is missing from the rest
	}{
		{[]string{"--to", "adal", "--to", "augment"}, "placed alpha in 2 configurations, 1 placement as copy", "missing"},
		{nil, "placed alpha in 3 configurations, 1 placement as copy", ""},
	} {
		remove(t, shared)
		out := h.mustRun(append([]string{"--json", "skill", "place", "alpha"}, c.to...)...)
		contains(t, "the summary", h.one(out.stdout, "result")["summary"].(string), c.summary)
		dirs := []string{h.library, filepath.Dir(shared)}
		if c.to == nil {
			linksToLibrary(t, "claude's placement", claude, lib)
			dirs = append(dirs, filepath.Dir(claude))
		} else {
			nothingAt(t, "claude's place", claude)
		}
		sameTree(t, "the shared copy", libraryTree(t, shared), libraryTree(t, lib))
		equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "augment")
		equal(t, "drift after skill place", drift(h.listed("alpha")), c.drift)
		cleanAfterPlace(t, h, dirs...)
	}
}

// TestSkillPlaceSkipsAPlaceItCannotRead: a displaced directory this machine
// cannot read whole can be judged neither the library's content nor
// anything else, so it is left as it is, counted as skipped and named with
// the cause, and the rest of the run still lands. A run that can put back
// none of the places it covers still succeeds, since each place it could
// not reach is named in a warning: it records no step, so it leaves no
// journal and nothing beside the place, and says it placed the skill in no
// configuration.
func TestSkillPlaceSkipsAPlaceItCannotRead(t *testing.T) {
	t.Parallel()
	if os.Geteuid() == 0 {
		t.Skip("root reads a directory whatever its mode")
	}
	h, lib, claude, cortex := everywhereHarness(t)
	displace(t, lib, claude, false)
	remove(t, cortex)
	scripts := filepath.Join(claude, "scripts")
	chmod(t, scripts, 0)
	t.Cleanup(func() { _ = os.Chmod(scripts, 0o755) }) // so the temporary home can be removed

	out := h.run("--json", "skill", "place", "alpha", "--force")
	alone := h.run("skill", "place", "alpha", "--to", "claude-code")
	chmod(t, scripts, 0o755)
	for _, o := range []outcome{out, alone} {
		if o.exit != 0 {
			t.Fatalf("skill place: exit %d\n%s", o.exit, o.stderr)
		}
	}
	warned := warnings(h, out.stderr)
	if len(warned) != 1 || !strings.HasPrefix(warned[0], "cannot place "+claude+": ") || !strings.HasSuffix(warned[0], "; no placement was made for claude-code") {
		t.Errorf("the warnings = %q, want one naming %s", warned, claude)
	}
	if _, ok := isSymlink(t, claude); ok {
		t.Fatal("the directory that could not be read was replaced")
	}
	sameTree(t, "claude's directory", libraryTree(t, claude), libraryTree(t, lib))
	linksToLibrary(t, "cortex's placement", cortex, lib)
	contains(t, "summary", h.one(out.stdout, "result")["summary"].(string), "placed alpha in 3 configurations, 1 placement skipped;")
	contains(t, "the text of a run that placed nothing", alone.stdout, "✓ placed alpha in 0 configurations, 1 placement skipped\n")
	contains(t, "its warning", alone.stderr, "cannot place "+claude+": ")
	cleanAfterPlace(t, h, h.library, filepath.Dir(claude), filepath.Dir(cortex))
}

// TestSkillPlaceSkipsAPlaceItCannotWrite: a displaced directory in a
// skills directory this machine cannot write cannot be replaced by the
// symlink. That is found out before a step of it is recorded, so it is
// left as it is, counted as skipped and named with the cause, as a
// placement that cannot be made is, and the rest of the run still lands
// with no journal left behind.
func TestSkillPlaceSkipsAPlaceItCannotWrite(t *testing.T) {
	t.Parallel()
	if os.Geteuid() == 0 {
		t.Skip("root writes a read-only directory anyway")
	}
	h, lib, claude, cortex := everywhereHarness(t)
	displace(t, lib, claude, false)
	remove(t, cortex)
	skills := filepath.Dir(claude)
	chmod(t, skills, 0o555)
	t.Cleanup(func() { _ = os.Chmod(skills, 0o755) }) // so the temporary home can be removed

	out := h.run("--json", "skill", "place", "alpha")
	chmod(t, skills, 0o755)
	if out.exit != 0 {
		t.Fatalf("skill place: exit %d\n%s", out.exit, out.stderr)
	}
	warned := warnings(h, out.stderr)
	if len(warned) != 1 || !strings.HasPrefix(warned[0], "cannot place "+claude+": ") || !strings.HasSuffix(warned[0], "; no placement was made for claude-code") {
		t.Errorf("the warnings = %q, want one naming %s", warned, claude)
	}
	if _, ok := isSymlink(t, claude); ok {
		t.Fatal("the directory that could not be replaced was replaced")
	}
	sameTree(t, "claude's directory", libraryTree(t, claude), libraryTree(t, lib))
	linksToLibrary(t, "cortex's placement", cortex, lib)
	contains(t, "summary", h.one(out.stdout, "result")["summary"].(string), "placed alpha in 3 configurations, 1 placement skipped;")
	cleanAfterPlace(t, h, h.library, skills, filepath.Dir(cortex))
}

// TestSkillPlaceForceOnWhatItCannotJudge: a fork whose library entry is a
// directory of its own, as a fork's branch written by hand over an
// installed skill leaves it, is an adopt candidate: skill place refuses it
// and changes nothing, naming --force, which moves the directory into the
// fork's worktree, its edit kept as an uncommitted edit of the fork, and
// places the fork as it always was, a directory that differs left in place
// and counted as skipped. Once nothing is in the way, --force has nothing
// to adopt and stops with exit 6. A skill agentx does not manage is judged
// like a managed one: a directory that differs stops the run until --force
// discards it. A managed skill whose library directory is gone has nothing
// to place, and one whose import branch records no version agentx can read
// is placed all the same, since --force judges nothing against the base. A
// name the library does not hold is not found, --force or not, see
// TestSkillPlaceRefusesWhatItCannotFind.
func TestSkillPlaceForceOnWhatItCannotJudge(t *testing.T) {
	t.Parallel()
	t.Run("a fork", func(t *testing.T) {
		t.Parallel()
		h, lib, claude, cortex := everywhereHarness(t)
		commit := h.storeGit("rev-parse", "refs/heads/managed/alpha")
		h.storeGit("update-ref", "refs/heads/skills/alpha", commit)
		h.storeGit("update-ref", "-d", "refs/heads/managed/alpha")
		remove(t, cortex)
		displace(t, lib, claude, true)
		writeFile(t, filepath.Join(lib, "notes.md"), "alpha notes, edited in the library\n")
		kept := libraryTree(t, claude)
		version := mutationVersion(t, h)
		out := h.run("--json", "skill", "place", "alpha")
		equal(t, "exit", out.exit, 6)
		e := h.one(out.stdout, "error")
		equal(t, "message", e["message"], lib+" is in the way of alpha's library symlink, so nothing was placed")
		contains(t, "hint", e["hint"].(string), "'agentx skill place alpha --force' to adopt it")
		nothingAt(t, "cortex's placement", cortex)
		equal(t, "no mutation", mutationVersion(t, h), version)

		out = h.mustRun("--json", "skill", "place", "alpha", "--force")
		root := filepath.Join(h.agentx, "worktrees", "alpha")
		real, err := filepath.EvalSymlinks(lib)
		if err != nil || real != filepath.Join(root, "alpha") {
			t.Errorf("the library entry leads to %q, %v, not into the worktree", real, err)
		}
		equal(t, "git status in the worktree", gitIn(t, h, root, "status", "--porcelain"), " M alpha/notes.md\n")
		sameTree(t, "claude's directory", libraryTree(t, claude), kept)
		linksToLibrary(t, "cortex's placement", cortex, lib)
		summary := h.one(out.stdout, "result")["summary"].(string)
		contains(t, "summary", summary, ", 1 placement skipped")
		contains(t, "summary", summary, "; moved "+lib+" into alpha's worktree; its content is the skill's unpublished edits")
		equal(t, "the fork", h.storeGit("rev-parse", "refs/heads/skills/alpha"), commit)
		cleanAfterPlace(t, h, h.library, filepath.Dir(claude), filepath.Dir(cortex), filepath.Dir(root))

		out = h.run("--json", "skill", "place", "alpha", "--force")
		equal(t, "exit", out.exit, 6)
		e = h.one(out.stdout, "error")
		equal(t, "message", e["message"], "alpha has nothing in the way of its worktree or its library symlink, so --force has nothing to adopt")
		equal(t, "hint", e["hint"], "place it without --force with 'agentx skill place alpha'")
	})

	t.Run("an unmanaged skill", func(t *testing.T) {
		t.Parallel()
		h := newHarness(t)
		h.build(t, fixture{dirs: []string{".claude", ".snowflake/cortex", ".codex", ".gemini"}})
		lib := filepath.Join(h.library, "notes")
		claude := filepath.Join(h.home, ".claude", "skills", "notes")
		writeFile(t, mkdirs(t, lib, "SKILL.md"), skill("notes", "My own notes"))
		h.mustRun("skill", "place", "notes")
		linksToLibrary(t, "claude's placement", claude, lib)
		want := libraryTree(t, lib)
		remove(t, claude)
		copyTree(t, lib, claude)
		writeFile(t, filepath.Join(claude, "mine.md"), "a file of my own\n")

		out := h.run("--json", "skill", "place", "notes")
		equal(t, "exit", out.exit, 6)
		e := h.one(out.stdout, "error")
		equal(t, "message", e["message"], claude+" is a directory whose content differs from the library's notes, so nothing was placed")
		equal(t, "hint", e["hint"], "to replace it with the library's version and delete what it holds, run 'agentx skill place notes --force';"+
			" to keep it, move it elsewhere first")

		out = h.mustRun("--json", "skill", "place", "notes", "--force")
		sameTree(t, "the library directory", libraryTree(t, lib), want)
		linksToLibrary(t, "claude's placement", claude, lib)
		equal(t, "kind", h.one(out.stdout, "library_skill")["kind"], "unmanaged")
		cleanAfterPlace(t, h, h.library, filepath.Dir(claude))
	})

	t.Run("a managed skill whose library directory is gone", func(t *testing.T) {
		t.Parallel()
		h, s := installHarness(t)
		h.mustRun("skill", "add", s.url, "--name", "alpha")
		remove(t, filepath.Join(h.library, "alpha"))
		out := h.run("--json", "skill", "place", "alpha")
		equal(t, "exit", out.exit, 6)
		e := h.one(out.stdout, "error")
		equal(t, "message", e["message"], "alpha is managed in the store but the library holds no skill directory for it, so there is no skill to place")
		equal(t, "hint", e["hint"], "run 'agentx skill add "+shellWord(s.url)+" --name alpha' to install it again, or 'agentx skill remove alpha' to stop managing it")
		equal(t, "journals", journalCount(t, h), 0)
	})

	t.Run("a managed skill whose import branch carries no lineage", func(t *testing.T) {
		t.Parallel()
		h, lib, claude, cortex := everywhereHarness(t)
		tree := h.storeGit("rev-parse", "refs/heads/managed/alpha^{tree}")
		plain := h.storeGit("commit-tree", tree, "-m", "plain")
		h.storeGit("update-ref", "refs/heads/managed/alpha", plain)
		displace(t, lib, claude, true)
		h.mustRun("skill", "place", "alpha", "--force")
		linksToLibrary(t, "claude's placement", claude, lib)
		cleanAfterPlace(t, h, h.library, filepath.Dir(claude), filepath.Dir(cortex))
	})
}

// TestSkillPlaceRefusesWhenItsInputsChange: what skill place discards is
// what the paths held when it judged them, against the version the import
// branch named and the settings as they were. A git wrapper changes one of
// them once the run holds the lock, at its read of the import branch: the
// branch moves, a fork of the name appears, the library directory or the
// displaced directory is edited, the library entry becomes a symlink to
// the same content, which every run that replaces a directory refuses,
// another skill's library entry comes to lead into the displaced
// directory, which the overlap read again under the lock refuses by name,
// or the settings disable the configuration. The run then refuses before
// it writes a journal and changes nothing, and the change is there
// afterwards.
func TestSkillPlaceRefusesWhenItsInputsChange(t *testing.T) {
	t.Parallel()
	moved := "the import branch refs/heads/managed/alpha moved while alpha was being placed, so nothing was changed"
	changed := "alpha or its placements changed while it was being placed, so nothing was changed"
	for _, c := range []struct {
		name, flag string
		message    string // "" for the refusal of beta's entry leading into the displaced directory
		hint       string // "" for the hint to run skill place again
		edits      string // the directory the change edits, whose tree is not held to what it was
		// change is what the wrapper runs, git being the real one, and a
		// check of what it left once the run refused.
		change func(t *testing.T, h *harness, git, lib, claude string) (script string, check func(t *testing.T))
	}{
		{"the import branch moves", "--force", moved, "", "", func(t *testing.T, h *harness, git, _, _ string) (string, func(*testing.T)) {
			before := h.storeGit("rev-parse", "refs/heads/managed/alpha")
			written := h.storeGit("commit-tree", before+"^{tree}", "-p", before, "-m", "moved")
			return storeCommand(h, git, "update-ref", "refs/heads/managed/alpha", written), func(t *testing.T) {
				equal(t, "the import branch", h.storeGit("rev-parse", "refs/heads/managed/alpha"), written)
			}
		}},
		{"a fork appears", "--force", moved, "", "", func(t *testing.T, h *harness, git, _, _ string) (string, func(*testing.T)) {
			before := h.storeGit("rev-parse", "refs/heads/managed/alpha")
			return storeCommand(h, git, "update-ref", "refs/heads/skills/alpha", before), func(t *testing.T) {
				equal(t, "the import branch", h.storeGit("rev-parse", "refs/heads/managed/alpha"), before)
				equal(t, "the fork", h.storeGit("rev-parse", "refs/heads/skills/alpha"), before)
			}
		}},
		{"the library is edited", "--force", changed, "", "library", func(t *testing.T, _ *harness, _, lib, _ string) (string, func(*testing.T)) {
			file := filepath.Join(lib, "notes.md")
			return "printf 'an edit made meanwhile\\n' > " + shellWord(file), func(t *testing.T) {
				equal(t, "the library's notes.md", fileBody(t, file), "an edit made meanwhile\n")
			}
		}},
		{"the library entry becomes a symlink", "--force", changed, "", "library", func(t *testing.T, _ *harness, _, lib, _ string) (string, func(*testing.T)) {
			// The same content, moved behind a link: no tree changes, and
			// only the library entry, read again, tells the two apart.
			dev := filepath.Join(t.TempDir(), "dev-alpha")
			mv, err := exec.LookPath("mv")
			if err != nil {
				t.Fatal(err)
			}
			ln, err := exec.LookPath("ln")
			if err != nil {
				t.Fatal(err)
			}
			return mv + " " + shellWord(lib) + " " + shellWord(dev) + " && " + ln + " -s " + shellWord(dev) + " " + shellWord(lib), func(t *testing.T) {
				target, ok := isSymlink(t, lib)
				if !ok || target != dev {
					t.Fatalf("library entry: link %v to %q, want a link to %q", ok, target, dev)
				}
			}
		}},
		{"the displaced directory is edited", "--force", changed, "", "place", func(t *testing.T, _ *harness, _, _, claude string) (string, func(*testing.T)) {
			file := filepath.Join(claude, "notes.md")
			return "printf 'an edit made meanwhile\\n' > " + shellWord(file), func(t *testing.T) {
				equal(t, "the directory's notes.md", fileBody(t, file), "an edit made meanwhile\n")
			}
		}},
		{"a library entry comes to lead into the displaced directory", "--force", "", overlapHint, "place", func(t *testing.T, h *harness, _, _, claude string) (string, func(*testing.T)) {
			// The directory is there from the first read; only the link
			// that makes it another skill's content comes later.
			inside := filepath.Join(claude, "beta")
			writeFile(t, mkdirs(t, inside, "SKILL.md"), skill("beta", "A skill of my own"))
			beta := filepath.Join(h.library, "beta")
			ln, err := exec.LookPath("ln")
			if err != nil {
				t.Fatal(err)
			}
			return ln + " -s " + shellWord(inside) + " " + shellWord(beta), func(t *testing.T) {
				linksToLibrary(t, "beta's library entry", beta, inside)
				equal(t, "beta's SKILL.md", fileBody(t, filepath.Join(inside, "SKILL.md")), skill("beta", "A skill of my own"))
			}
		}},
		{"the settings change", "--force", changed, "", "", func(t *testing.T, h *harness, _, _, _ string) (string, func(*testing.T)) {
			settings := filepath.Join(h.agentx, "settings.json")
			edited := readSettingsFile(t, h)
			edited["disabled_configurations"] = []any{"claude-code"}
			b, err := json.Marshal(edited)
			if err != nil {
				t.Fatal(err)
			}
			next := filepath.Join(t.TempDir(), "settings.json")
			writeFile(t, next, string(b))
			cat, err := exec.LookPath("cat")
			if err != nil {
				t.Fatal(err)
			}
			return cat + " " + shellWord(next) + " > " + shellWord(settings), func(t *testing.T) {
				equal(t, "the settings", fileBody(t, settings), string(b))
			}
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			h, lib, claude, _ := everywhereHarness(t)
			displace(t, lib, claude, true)
			library, place := libraryTree(t, lib), libraryTree(t, claude)
			version := mutationVersion(t, h)
			real, err := exec.LookPath("git")
			if err != nil {
				t.Fatal(err)
			}
			script, check := c.change(t, h, real, lib, claude)
			// The ref read under the lock asks for the refs by name, with a
			// format that ends in the object name; the listing of every branch
			// asks for trees and trailers too.
			stubGit(t, h, `#!/bin/sh
case " $* " in
*"%(objectname) refs/heads/managed/alpha "*) `+script+` || exit 1 ;;
esac
exec `+real+` "$@"
`)
			message, hint := c.message, c.hint
			if message == "" {
				message = entryOverlap(claude, "holds", filepath.Join(claude, "beta"), filepath.Join(h.library, "beta"))
			}
			if hint == "" {
				hint = "run 'agentx skill place alpha' again"
			}
			out := h.run("--json", "skill", "place", "alpha", c.flag)
			equal(t, "exit", out.exit, 6)
			e := h.one(out.stdout, "error")
			equal(t, "message", e["message"], message)
			equal(t, "hint", e["hint"], hint)
			check(t)
			if _, ok := isSymlink(t, claude); ok {
				t.Fatal("the displaced directory was replaced")
			}
			if c.edits != "place" {
				sameTree(t, "the displaced directory", libraryTree(t, claude), place)
			}
			if c.edits != "library" {
				sameTree(t, "the library directory", libraryTree(t, lib), library)
			}
			equal(t, "no mutation", mutationVersion(t, h), version)
			cleanAfterPlace(t, h, h.library, filepath.Dir(claude))
		})
	}
}

// storeCommand is the shell command that runs the real git, at git,
// with args against the store of h, as a wrapper runs it.
func storeCommand(h *harness, git string, args ...string) string {
	return git + " --git-dir=" + shellWord(gitx.StorePath(h.agentx)) + " " + strings.Join(args, " ")
}

// placeChildEnv marks the process TestSkillPlaceRecoversWhenKilled
// starts, which runs the skill place its value holds, the name and then
// the flags, against the parent's temporary home and is killed in the
// middle of it.
const placeChildEnv = "AGENTX_TEST_PLACE_CHILD"

// TestPlaceChildProcess is not a test: it is the body of that process. It
// does nothing when the variable that marks it is not set.
func TestPlaceChildProcess(t *testing.T) {
	args := strings.Fields(os.Getenv(placeChildEnv))
	if len(args) == 0 {
		t.Skip("not the skill place child process")
	}
	os.Exit(Run(context.Background(), append([]string{"skill", "place"}, args...), processEnv(), strings.NewReader(""), os.Stdout, os.Stderr))
}

// killedPlace runs one skill place in a child process that a git wrapper
// kills the moment its journal is on disk: the first git the run starts
// after writing it is the read of the import branch its ref step holds it
// to, before any path changed.
func killedPlace(t *testing.T, h *harness, args ...string) string {
	t.Helper()
	real, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	path := h.env["PATH"]
	defer func() { h.env["PATH"] = path }()
	stubGit(t, h, `#!/bin/sh
for f in `+shellWord(filepath.Join(h.agentx, "mutations"))+`/*.json; do
	if [ -e "$f" ]; then
		kill -9 $PPID
		exit 1
	fi
done
exec `+real+` "$@"
`)
	child := exec.Command(os.Args[0], "-test.run=^TestPlaceChildProcess$", "-test.v")
	child.Env = append(os.Environ(), placeChildEnv+"="+strings.Join(args, " "))
	for k, v := range h.env {
		child.Env = append(child.Env, k+"="+v)
	}
	out, err := child.CombinedOutput()
	if err == nil {
		t.Fatalf("skill place was not killed:\n%s", out)
	}
	return string(out)
}

// TestSkillPlaceRecoversWhenKilled kills skill place with SIGKILL once its
// journal is on disk, holds the journal to the steps skill place takes, in
// order, and then leaves the machine as a process killed after some of
// them would, for each way a displaced directory is put back beside a
// missing placement: adopted without a flag when it holds the library's
// content, killed before its first live write, and discarded with --force
// when it differs, killed after its last one, with only the ref step left.
// A journal is recovered from every boundary in internal/home. The next
// command recovers each one, and the run is then whole: the library holds
// what it held, both placements are the library's symlink, the import
// branch is where it was, and nothing staged or retained is left behind.
func TestSkillPlaceRecoversWhenKilled(t *testing.T) {
	t.Parallel()
	const kinds = "remove, link, link, ref" // the journal's steps, as recorded
	for _, c := range []struct {
		flag string
		stop int // the steps applied before the kill
	}{
		{"", 0},
		{"--force", strings.Count(kinds, ",")},
	} {
		flag, stop := c.flag, c.stop
		t.Run(fmt.Sprintf("%s after %d steps", cmp.Or(flag, "adopted"), stop), func(t *testing.T) {
			t.Parallel()
			h, lib, claude, cortex := everywhereHarness(t)
			base := libraryTree(t, lib)
			branch := h.storeGit("rev-parse", "refs/heads/managed/alpha")
			displace(t, lib, claude, flag != "")
			kept := libraryTree(t, claude)
			remove(t, cortex)

			out := killedPlace(t, h, "alpha", flag)
			steps := readJournal(t, h)
			var got []string
			for _, s := range steps {
				got = append(got, s.Kind)
			}
			equal(t, "the journal's steps", strings.Join(got, ", "), kinds)
			sameTree(t, "claude's directory when skill place was killed", libraryTree(t, claude), kept)
			applySteps(t, steps, stop)

			if got := h.run("config", "set", "label", "recovered"); got.exit != 0 {
				t.Fatalf("the command after the killed run: exit %d\n%s\nthe killed run:\n%s", got.exit, got.stderr, out)
			}
			sameTree(t, "the library directory", libraryTree(t, lib), base)
			linksToLibrary(t, "claude's placement", claude, lib)
			linksToLibrary(t, "cortex's placement", cortex, lib)
			if !executable(t, filepath.Join(lib, "scripts", "run.sh")) {
				t.Error("scripts/run.sh is not executable after recovery")
			}
			equal(t, "the import branch", h.storeGit("rev-parse", "refs/heads/managed/alpha"), branch)
			cleanAfterPlace(t, h, h.library, filepath.Dir(claude), filepath.Dir(cortex))
			ev := h.listed("alpha")
			equal(t, "state", ev["state"], stateCurrent)
			equal(t, "drift", drift(ev), "")
		})
	}
}

// TestSkillPlaceRecoversACopyWhenKilled kills skill place as
// TestSkillPlaceRecoversWhenKilled does, for the steps it takes at a copy
// placement: with --force the library's symlink where copy_mode records a
// copy is replaced by a copy, beside the displaced directory it discards.
// It is killed at the two boundaries a copy has of its own: the link
// removed and the copy not yet published, and the copy published with only
// the ref step left. The next command recovers each one, and the copy then
// holds what the library holds.
func TestSkillPlaceRecoversACopyWhenKilled(t *testing.T) {
	t.Parallel()
	const kinds = "remove, link, remove, publish, ref" // the journal's steps, as recorded
	for _, stop := range []int{3, 4} {
		t.Run(fmt.Sprintf("after %d steps", stop), func(t *testing.T) {
			t.Parallel()
			h, s := placementHarness(t)
			h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "claude-code", "--to", "cortex")
			h.mustRun("skill", "place", "alpha", "--to", "kiro-cli", "--to", "github-copilot", "--copy")
			lib := filepath.Join(h.library, "alpha")
			claude := filepath.Join(h.home, ".claude", "skills", "alpha")
			kiro := filepath.Join(h.home, ".kiro", "skills", "alpha")
			copilot := filepath.Join(h.home, ".copilot", "skills", "alpha")
			want := libraryTree(t, lib)
			displace(t, lib, claude, true)
			remove(t, kiro)
			link(t, lib, kiro)

			out := killedPlace(t, h, "alpha", "--force")
			steps := readJournal(t, h)
			var got []string
			for _, s := range steps {
				got = append(got, s.Kind)
			}
			equal(t, "the journal's steps", strings.Join(got, ", "), kinds)
			applySteps(t, steps, stop)

			if got := h.run("config", "set", "label", "recovered"); got.exit != 0 {
				t.Fatalf("the command after the killed run: exit %d\n%s\nthe killed run:\n%s", got.exit, got.stderr, out)
			}
			sameTree(t, "the library directory", libraryTree(t, lib), want)
			linksToLibrary(t, "claude's placement", claude, lib)
			for _, place := range []string{kiro, copilot} {
				if _, ok := isSymlink(t, place); ok {
					t.Errorf("%s is a symlink, want the copy copy_mode records", place)
				}
				sameTree(t, "the copy at "+place, libraryTree(t, place), want)
			}
			cleanAfterPlace(t, h, h.library, filepath.Dir(claude), filepath.Dir(kiro), filepath.Dir(copilot))
			equal(t, "drift", drift(h.listed("alpha")), "")
		})
	}
}

// TestSkillPlaceSweepsStagingAKilledPlaceLeft stands in for a skill place
// killed after it staged and before its journal was written: what it
// staged, beside a copy placement or beside a place it was putting back,
// is in directories nothing names. The next run sweeps them before it
// stages anything and leaves nothing behind, whether it puts back a
// missing placement or discards a displaced directory.
func TestSkillPlaceSweepsStagingAKilledPlaceLeft(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "claude-code")
	h.mustRun("skill", "place", "alpha", "--to", "cortex", "--copy")
	lib := filepath.Join(h.library, "alpha")
	claude := filepath.Join(h.home, ".claude", "skills", "alpha")
	cortex := filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")
	stage := func(dir string, n int) {
		writeFile(t, mkdirs(t, filepath.Join(dir, fmt.Sprintf(".agentx-staged-deadbeef-%d", n)), "SKILL.md"), skill("alpha", "staged content nothing names"))
	}
	for _, c := range []struct {
		name string
		args []string
	}{
		{"a missing placement", nil},
		{"a displaced directory discarded", []string{"--force"}},
	} {
		dirs := []string{filepath.Dir(claude)}
		if c.args == nil {
			remove(t, claude)
		} else {
			displace(t, lib, claude, true)
			stage(filepath.Dir(cortex), 3)
			dirs = append(dirs, filepath.Dir(cortex))
		}
		stage(filepath.Dir(claude), 2)

		out := h.run(append([]string{"skill", "place", "alpha"}, c.args...)...)
		if out.exit != 0 {
			t.Fatalf("%s: skill place: exit %d\n%s", c.name, out.exit, out.stderr)
		}
		linksToLibrary(t, c.name+": claude's placement", claude, lib)
		cleanAfterPlace(t, h, dirs...)
	}
}
