package cli

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestConfigDisableTakesSkillsOutAndEnablePutsThemBack: turning a
// configuration off takes out every placement agentx made there, a symlink
// and a copy alike, sets an edited copy aside in agentx home and leaves a
// directory of the user's; turning it on puts back exactly those skills,
// the edited copy as it was.
func TestConfigDisableTakesSkillsOutAndEnablePutsThemBack(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	h.mustRun("skill", "add", s.url, "--all")
	skills := filepath.Join(h.home, ".snowflake/cortex", "skills")
	h.mustRun("skill", "place", "beta", "--to", "cortex", "--copy")
	editCopy(t, filepath.Join(skills, "beta"))
	edited := libraryTree(t, filepath.Join(skills, "beta"))
	mine := filepath.Join(skills, "gamma")
	writeFile(t, mkdirs(t, mine, "SKILL.md"), skill("gamma", "A skill of my own"))

	out := h.run("--json", "config", "disable", "cortex")
	equal(t, "exit", out.exit, 0)
	nothingAt(t, "alpha's placement", filepath.Join(skills, "alpha"))
	nothingAt(t, "beta's copy", filepath.Join(skills, "beta"))
	aside := filepath.Join(h.agentx, "set-aside", "cortex", "beta")
	sameTree(t, "the copy set aside", libraryTree(t, aside), edited)
	contains(t, "the directory of the user's", fileBody(t, filepath.Join(mine, "SKILL.md")), "A skill of my own")
	if _, ok := isSymlink(t, filepath.Join(h.home, ".claude", "skills", "alpha")); !ok {
		t.Error("another configuration lost its placement")
	}
	taken := readSettingsFile(t, h)["disabled_placements"].(map[string]any)["cortex"].([]any)
	equal(t, "disabled_placements", len(taken), 2)
	equal(t, "copy_mode", copyModeOf(t, h, "beta"), "")
	equal(t, "summary", h.one(out.stdout, "result")["summary"].(string),
		"cortex is now disabled, 2 skills taken out, 1 edited copy set aside")

	out = h.run("config", "enable", "cortex")
	equal(t, "exit", out.exit, 0)
	if target, ok := isSymlink(t, filepath.Join(skills, "alpha")); !ok || target != filepath.Join(h.library, "alpha") {
		t.Errorf("alpha is %q (symlink %v), want a link to the library", target, ok)
	}
	sameTree(t, "beta's copy", libraryTree(t, filepath.Join(skills, "beta")), edited)
	equal(t, "copy_mode", copyModeOf(t, h, "beta"), "cortex")
	nothingAt(t, "the copy set aside", aside)
	if _, ok := readSettingsFile(t, h)["disabled_placements"]; ok {
		t.Error("disabled_placements still records what was put back")
	}
	equal(t, "stdout", out.stdout, "✓ cortex is now enabled\n✓ put 2 skills back in cortex\n"+
		"  alpha  symlink       "+filepath.Join(skills, "alpha")+"\n"+
		"  beta   copy, edited  "+filepath.Join(skills, "beta")+"\n")
}

// TestConfigEnableKeepsACopySetAsideWhenItsPlaceIsTaken: a place that holds
// something by the time the configuration is turned on keeps it, and the
// copy set aside for it stays where it is, which a warning says.
func TestConfigEnableKeepsACopySetAsideWhenItsPlaceIsTaken(t *testing.T) {
	t.Parallel()
	h, s := placementHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "cortex", "--copy")
	place := filepath.Join(h.home, ".snowflake/cortex", "skills", "alpha")
	editCopy(t, place)
	h.mustRun("config", "disable", "cortex")
	writeFile(t, mkdirs(t, place, "SKILL.md"), skill("alpha", "Made while it was off"))

	out := h.run("config", "enable", "cortex")
	equal(t, "exit", out.exit, 0)
	aside := filepath.Join(h.agentx, "set-aside", "cortex", "alpha")
	contains(t, "stderr", out.stderr, place+" holds something else, so cortex's copy of alpha stays in "+aside)
	contains(t, "the copy set aside", fileBody(t, filepath.Join(aside, "mine.md")), "a file of my own")
	if strings.Contains(fileBody(t, filepath.Join(place, "SKILL.md")), "alpha notes") {
		t.Error("the directory made while the configuration was off was replaced")
	}
	if _, err := os.Stat(filepath.Join(place, "mine.md")); err == nil {
		t.Error("the copy set aside was moved over what is there now")
	}
}
