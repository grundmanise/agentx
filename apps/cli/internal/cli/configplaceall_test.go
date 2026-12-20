package cli

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestConfigEnablePlaceAllPlacesEveryLibrarySkill puts the whole library
// into a configuration that was disabled when the skills were installed,
// as one mutation: the settings change and the placements it implies are
// one thing the user asked for.
func TestConfigEnablePlaceAllPlacesEveryLibrarySkill(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	equal(t, "disable", h.run("config", "disable", "cortex").exit, 0)
	equal(t, "add", h.run("skill", "add", s.url, "--all").exit, 0)
	before := mutationVersion(t, h)

	out := h.run("--json", "config", "enable", "cortex", "--place-all")
	equal(t, "exit", out.exit, 0)
	for _, name := range []string{"alpha", "beta"} {
		target, ok := isSymlink(t, filepath.Join(h.home, ".snowflake/cortex", "skills", name))
		if !ok || target != filepath.Join(h.library, name) {
			t.Errorf("%s is %q (symlink %v), want a link to the library", name, target, ok)
		}
	}
	equal(t, "mutations", mutationVersion(t, h), before+1)
	equal(t, "journals left behind", journalCount(t, h), 0)
	equal(t, "disabled_configurations", len(readSettingsFile(t, h)["disabled_configurations"].([]any)), 0)

	types := h.types(h.events(out.stdout))
	want := []string{"settings", "progress", "progress", "progress", "library_skill", "library_skill", "result"}
	if strings.Join(types, ",") != strings.Join(want, ",") {
		t.Errorf("events = %v, want %v\n%s", types, want, out.stdout)
	}
	contains(t, "the result", out.stdout, "cortex is now enabled, 2 skills placed")
}

// TestConfigEnablePlaceAllPlacesCopiesWhereTheConfigurationDoes: in a
// configuration that places copies, the run turns every symlink there into
// a copy and records each one in copy_mode, so that the rescan counts it as
// agentx's own placement and a later skill place does not take it for the
// user's directory.
func TestConfigEnablePlaceAllPlacesCopiesWhereTheConfigurationDoes(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	h.mustRun("skill", "add", s.url, "--all", "--to", "cortex")
	h.mustRun("config", "placement", "cortex", "copy")

	out := h.run("--json", "config", "enable", "cortex", "--place-all")
	equal(t, "exit", out.exit, 0)
	for _, name := range []string{"alpha", "beta"} {
		info, err := os.Lstat(filepath.Join(h.home, ".snowflake/cortex", "skills", name))
		if err != nil || !info.IsDir() {
			t.Errorf("%s in cortex is not a copy: %v", name, err)
		}
		equal(t, "copy_mode of "+name, copyModeOf(t, h, name), "cortex")
	}
	contains(t, "the result", out.stdout, "cortex is now enabled, 2 skills placed")
}

// TestConfigEnableWithoutPlaceAllChangesOnlyTheDefault: enabling on its own
// decides where future installs go and places nothing, which is what the
// flag exists to change.
func TestConfigEnableWithoutPlaceAllChangesOnlyTheDefault(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	equal(t, "disable", h.run("config", "disable", "cortex").exit, 0)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha").exit, 0)

	out := h.run("--json", "config", "enable", "cortex")
	equal(t, "exit", out.exit, 0)
	equal(t, "events", strings.Join(h.types(h.events(out.stdout)), ","), "settings,result")

	// A skill installed after it, though, goes there like anywhere else.
	equal(t, "add", h.run("skill", "add", s.url, "--name", "beta").exit, 0)
	if _, ok := isSymlink(t, filepath.Join(h.home, ".snowflake/cortex", "skills", "beta")); !ok {
		t.Error("an install after the configuration was enabled did not place into it")
	}
}

// TestConfigEnablePlaceAllSkipsWhatIsInTheWay follows the rule every
// placement follows: a path holding something agentx did not make is left
// as it is and named, the other skills still land, and the run succeeds.
func TestConfigEnablePlaceAllSkipsWhatIsInTheWay(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	equal(t, "disable", h.run("config", "disable", "cortex").exit, 0)
	equal(t, "add", h.run("skill", "add", s.url, "--all").exit, 0)
	handMade := filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")
	if err := os.MkdirAll(handMade, 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(handMade, "SKILL.md"), "---\nname: alpha\ndescription: mine\n---\n\nmine\n")

	out := h.run("--json", "config", "enable", "cortex", "--place-all")
	equal(t, "exit", out.exit, 0)
	contains(t, "the hand-made directory", fileBody(t, filepath.Join(handMade, "SKILL.md")), "description: mine")
	if _, ok := isSymlink(t, filepath.Join(h.home, ".snowflake/cortex", "skills", "beta")); !ok {
		t.Error("a skill that had nothing in its way was not placed")
	}
	contains(t, "stderr", out.stderr, handMade)
	contains(t, "the result", out.stdout, "1 placement skipped")
	equal(t, "disabled_configurations", len(readSettingsFile(t, h)["disabled_configurations"].([]any)), 0)
}

// TestConfigEnablePlaceAllIntoAClientThatReadsUniversal: such a client has
// no placement of its own, so --place-all refuses it, changing nothing,
// and points at Universal, whose placements are the ones it sees. Enabled
// with --place-all, Universal gets every library skill, and the clients
// that read it see each one there.
func TestConfigEnablePlaceAllIntoAClientThatReadsUniversal(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	equal(t, "disable codex", h.run("config", "disable", "codex").exit, 0)
	equal(t, "disable universal", h.run("config", "disable", "universal").exit, 0)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha").exit, 0)
	if _, err := os.Lstat(filepath.Join(h.universal, "alpha")); err == nil {
		t.Fatal("a disabled Universal got a placement")
	}
	before := mutationVersion(t, h)

	out := h.run("--json", "config", "enable", "codex", "--place-all")
	equal(t, "exit", out.exit, exitRefused.exit)
	failed := h.one(out.stdout, "error")
	equal(t, "message", failed["message"], "Codex sees the skills placed in Universal and has no placement of its own")
	equal(t, "hint", failed["hint"], "name universal instead")
	equal(t, "mutations", mutationVersion(t, h), before)
	equal(t, "disabled_configurations", len(readSettingsFile(t, h)["disabled_configurations"].([]any)), 2)

	out = h.run("config", "enable", "universal", "--place-all")
	equal(t, "exit", out.exit, 0)
	place := filepath.Join(h.universal, "alpha")
	if target, ok := isSymlink(t, place); !ok || target != filepath.Join(h.library, "alpha") {
		t.Errorf("alpha in Universal is %q (symlink %v), want a link to the library", target, ok)
	}
	equal(t, "stdout", out.stdout, "✓ universal is now enabled\n✓ placed 1 skill in universal\n"+
		"  alpha  symlink  "+place+" -> "+filepath.Join(h.library, "alpha")+"\n")
	placements := strings.Join(placementsOf(t, h.listed("alpha")), ";")
	for _, reader := range []string{"codex", "gemini-cli"} {
		contains(t, "placements", placements, reader+" universal universal")
	}
}

// TestConfigEnablePlaceAllOnAnEmptyLibrary places nothing and still enables
// the configuration.
func TestConfigEnablePlaceAllOnAnEmptyLibrary(t *testing.T) {
	t.Parallel()
	h := placeHome(t)
	equal(t, "disable", h.run("config", "disable", "cortex").exit, 0)

	out := h.run("--json", "config", "enable", "cortex", "--place-all")
	equal(t, "exit", out.exit, 0)
	equal(t, "disabled_configurations", len(readSettingsFile(t, h)["disabled_configurations"].([]any)), 0)
	contains(t, "the result", out.stdout, "cortex is now enabled, 0 skills placed")
}
