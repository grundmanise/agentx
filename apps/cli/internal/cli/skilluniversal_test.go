package cli

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// universalHarness is a machine with one source added and nothing installed
// yet, whose clients are the two kinds a client can be: Claude Code keeps a
// skills directory of its own and gets a placement there, while Codex and
// Gemini CLI read ~/.agents/skills, which makes Universal a configuration
// of the machine: what is placed there is what they see. extra adds
// configuration directories a test needs besides.
func universalHarness(t *testing.T, extra ...string) (*harness, *sourceRepo) {
	t.Helper()
	h := universalHome(t, extra...)
	s, _, _ := h.standardSource(true)
	if out := h.run("source", "add", s.url); out.exit != 0 {
		t.Fatalf("source add: exit %d\n%s", out.exit, out.stderr)
	}
	return h, s
}

// universalHome is the machine of universalHarness with no source added,
// for a test whose library skill is not installed from one.
func universalHome(t *testing.T, extra ...string) *harness {
	t.Helper()
	h := newHarness(t)
	h.build(t, fixture{dirs: append([]string{".claude", ".codex", ".gemini"}, extra...)})
	return h
}

// readerRefusal is what a command that names Codex where only a
// configuration with a placement of its own can be named is refused with.
const readerRefusal = "error: Codex sees the skills placed in Universal and has no placement of its own\n" +
	"hint: name universal instead\n"

// readersOf are the placements a skill event gives the clients that see
// what Universal places: Codex and Gemini CLI at Universal's placement.
const readersOf = "codex universal universal;gemini-cli universal universal"

// TestUniversalIsDetectedWithAClientThatReadsIt: Universal is a
// configuration only on a machine with a client that reads ~/.agents/skills.
// Without one, an install places nothing there and naming it is naming a
// configuration that is not detected.
func TestUniversalIsDetectedWithAClientThatReadsIt(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s, _, _ := h.standardSource(true)
	h.mustRun("source", "add", s.url)

	out := h.run("--json", "skill", "add", s.url, "--name", "alpha")
	equal(t, "exit", out.exit, 0)
	equal(t, "placements", strings.Join(placementsOf(t, h.one(out.stdout, "library_skill")), ";"), "claude-code symlink symlink")
	nothingAt(t, "Universal's placement", filepath.Join(h.universal, "alpha"))

	named := h.run("skill", "place", "alpha", "--to", "universal")
	equal(t, "exit of --to universal", named.exit, 5)
	contains(t, "stderr of --to universal", named.stderr, `configuration "universal" is not detected`)
}

// TestSkillAddPlacesIntoUniversal: Universal is a configuration like any
// other, enabled once detected, so an install places into it unless it is
// disabled or --to leaves it out, as a symlink or, with --copy, a copy that
// copy_mode records. The clients that read its skills directory see the
// skill exactly when it is placed there, whatever their own enabled state,
// and the event lists them at Universal's placement.
func TestSkillAddPlacesIntoUniversal(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		what       string
		disable    string
		args       []string
		placements string
		universal  string // what Universal's placement is: symlink, copy, or "" for none
		copyMode   string
	}{
		{what: "every enabled configuration",
			placements: "claude-code symlink symlink;" + readersOf + ";universal symlink symlink", universal: modeSymlink},
		{what: "a disabled reader", disable: "codex",
			placements: "claude-code symlink symlink;" + readersOf + ";universal symlink symlink", universal: modeSymlink},
		{what: "Universal disabled", disable: "universal", placements: "claude-code symlink symlink"},
		{what: "copies", args: []string{"--copy"},
			placements: "claude-code copy copy;" + readersOf + ";universal copy copy", universal: modeCopy, copyMode: "claude-code,universal"},
	} {
		t.Run(c.what, func(t *testing.T) {
			t.Parallel()
			h, s := universalHarness(t)
			if c.disable != "" {
				equal(t, "disable", h.run("config", "disable", c.disable).exit, 0)
			}
			out := h.run(append([]string{"--json", "skill", "add", s.url, "--name", "alpha"}, c.args...)...)
			equal(t, "exit", out.exit, 0)
			ev := h.one(out.stdout, "library_skill")
			equal(t, "placements", strings.Join(placementsOf(t, ev), ";"), c.placements)
			equal(t, "copy_mode", copyModeOf(t, h, "alpha"), c.copyMode)
			place := filepath.Join(h.universal, "alpha")
			switch c.universal {
			case modeSymlink:
				if target, ok := isSymlink(t, place); !ok || target != filepath.Join(h.library, "alpha") {
					t.Errorf("Universal's placement is %q (symlink %v), want a link to the library", target, ok)
				}
			case modeCopy:
				contains(t, "Universal's copy", fileBody(t, filepath.Join(place, "SKILL.md")), "name: alpha")
				equal(t, "skills in the inventory", len(h.inventory(t)["skills"].([]any)), 1)
			default:
				nothingAt(t, "Universal's placement", place)
			}
		})
	}
}

// TestSkillAddPlacesEveryBatchSkillIntoUniversal: each skill of a bulk
// install placed into Universal is seen by the clients that read it, and
// each skill's event says so.
func TestSkillAddPlacesEveryBatchSkillIntoUniversal(t *testing.T) {
	t.Parallel()
	h, s := universalHarness(t)
	out := h.run("--json", "skill", "add", s.url, "--all", "--to", "universal")
	equal(t, "exit", out.exit, 0)
	events := h.eventsOfType(out.stdout, "library_skill")
	equal(t, "library_skill events", len(events), 2)
	for _, ev := range events {
		name := ev["name"].(string)
		equal(t, "placements of "+name, strings.Join(placementsOf(t, ev), ";"), readersOf+";universal symlink symlink")
		if _, err := os.Stat(filepath.Join(h.universal, name, "SKILL.md")); err != nil {
			t.Errorf("Universal's placement of %s: %v", name, err)
		}
	}
}

// TestSkillPlaceIntoUniversal: placing a skill in Universal later makes the
// link there, and the clients that read it see the skill from then on: the
// event and the text list them beside Universal's own placement.
func TestSkillPlaceIntoUniversal(t *testing.T) {
	t.Parallel()
	h, s := universalHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha", "--to", "claude-code").exit, 0)
	equal(t, "placements before", strings.Join(placementsOf(t, h.listed("alpha")), ";"), "claude-code symlink symlink")

	out := h.run("--json", "skill", "place", "alpha", "--to", "universal")
	equal(t, "exit", out.exit, 0)
	place := filepath.Join(h.universal, "alpha")
	if target, ok := isSymlink(t, place); !ok || target != filepath.Join(h.library, "alpha") {
		t.Errorf("the placement is %q (symlink %v), want a link to the library", target, ok)
	}
	ev := h.one(out.stdout, "library_skill")
	equal(t, "placements", strings.Join(placementsOf(t, ev), ";"), readersOf+";universal symlink symlink")
	equal(t, "summary", h.one(out.stdout, "result")["summary"], "placed alpha in 1 configuration")

	// The placement is already right by now, which changes nothing about
	// who sees the skill: it is kept, reported and not skipped.
	text := h.run("skill", "place", "alpha", "--to", "universal")
	equal(t, "exit", text.exit, 0)
	equal(t, "stdout", text.stdout, "✓ placed alpha in 1 configuration\n"+
		"  codex       universal  "+place+"\n"+
		"  gemini-cli  universal  "+place+"\n"+
		"  universal   symlink    "+place+" -> "+filepath.Join(h.library, "alpha")+"\n")
	equal(t, "stderr", text.stderr, "")
	equal(t, "placements after", strings.Join(placementsOf(t, h.listed("alpha")), ";"),
		"claude-code symlink symlink;"+readersOf+";universal symlink symlink")
}

// TestReadersOfUniversalAreNoPlacementTargets: a client that reads
// ~/.agents/skills has no placement of its own, so naming it where a
// placement is made, removed or given a mode is refused, with the hint to
// name Universal, whose placement it sees: --to of skill add and skill
// place, --from of skill remove, alone, beside another configuration,
// beside universal and while it is disabled, and config placement, which
// is a usage error.
//
// The refusal is decided before the lock, the journal and any placement:
// it is given while another command holds the lock, and afterwards the
// library, the refs, the placements and the settings are as they were.
func TestReadersOfUniversalAreNoPlacementTargets(t *testing.T) {
	t.Parallel()
	h, s := universalHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha", "--copy").exit, 0)
	head := strings.TrimSpace(h.storeGit("rev-parse", "refs/heads/managed/alpha"))
	claude := filepath.Join(h.home, ".claude", "skills", "alpha")
	universal := filepath.Join(h.universal, "alpha")

	settings := fileBody(t, filepath.Join(h.agentx, "settings.json"))
	before := mutationVersion(t, h)
	check := func(what string, args ...string) {
		t.Helper()
		release := holdLock(t, h)
		out := h.run(args...)
		js := h.run(append([]string{"--json"}, args...)...)
		release()
		equal(t, what+": exit", out.exit, 6)
		equal(t, what+": stderr", out.stderr, readerRefusal)
		equal(t, what+": exit of --json", js.exit, 6)
		equal(t, what+": code", h.one(js.stdout, "error")["code"], "refused")

		contains(t, what+": the library directory", fileBody(t, filepath.Join(h.library, "alpha", "SKILL.md")), "name: alpha")
		contains(t, what+": the claude-code copy", fileBody(t, filepath.Join(claude, "SKILL.md")), "name: alpha")
		contains(t, what+": Universal's copy", fileBody(t, filepath.Join(universal, "SKILL.md")), "name: alpha")
		equal(t, what+": the settings", fileBody(t, filepath.Join(h.agentx, "settings.json")), settings)
		equal(t, what+": mutations", mutationVersion(t, h), before)
		equal(t, what+": journals", journalCount(t, h), 0)
	}
	check("skill add --to codex", "skill", "add", s.url, "--name", "alpha", "--to", "codex")
	check("skill place --to codex", "skill", "place", "alpha", "--to", "codex")
	check("skill remove --from codex", "skill", "remove", "alpha", "--from", "codex")
	check("skill remove --from codex beside claude-code", "skill", "remove", "alpha", "--from", "claude-code", "--from", "codex")
	check("skill remove --from codex beside universal", "skill", "remove", "alpha", "--from", "universal", "--from", "codex")

	equal(t, "disable", h.run("config", "disable", "codex").exit, 0)
	settings = fileBody(t, filepath.Join(h.agentx, "settings.json"))
	before = mutationVersion(t, h)
	check("skill remove --from codex while it is disabled", "skill", "remove", "alpha", "--from", "codex")

	mode := h.run("config", "placement", "codex", "copy")
	equal(t, "exit of config placement", mode.exit, 1)
	equal(t, "stderr of config placement", mode.stderr,
		"error: Codex sees the skills placed in Universal, so it has no placement mode of its own\n"+
			"hint: choose symlink or copy for universal\n")
	equal(t, "the settings after config placement", fileBody(t, filepath.Join(h.agentx, "settings.json")), settings)

	equal(t, "the import branch", strings.TrimSpace(h.storeGit("rev-parse", "refs/heads/managed/alpha")), head)
}

// TestAClientLinkedToUniversalIsAReader: a client whose own skills
// directory is a symlink to ~/.agents/skills sees what Universal places
// there as a client that reads it does: it makes Universal detected on its
// own, the event lists it at Universal's placement, and naming it is
// refused the same way.
func TestAClientLinkedToUniversalIsAReader(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{
		dirs:  []string{".agents/skills", ".snowflake/cortex"},
		links: map[string]string{".snowflake/cortex/skills": ".agents/skills"},
	})
	s, _, _ := h.standardSource(true)
	h.mustRun("source", "add", s.url)

	out := h.run("--json", "skill", "add", s.url, "--name", "alpha")
	equal(t, "exit", out.exit, 0)
	equal(t, "placements", strings.Join(placementsOf(t, h.one(out.stdout, "library_skill")), ";"),
		"cortex universal universal;universal symlink symlink")

	refused := h.run("skill", "remove", "alpha", "--from", "cortex")
	equal(t, "exit of --from cortex", refused.exit, 6)
	equal(t, "stderr of --from cortex", refused.stderr,
		"error: Cortex Code sees the skills placed in Universal and has no placement of its own\nhint: name universal instead\n")
	if _, ok := isSymlink(t, filepath.Join(h.universal, "alpha")); !ok {
		t.Error("the refused removal took Universal's placement")
	}
}

// TestSkillRemoveFromUniversalKeepsTheSkill: --from universal takes away
// Universal's placement and nothing else, as --from does for any
// configuration: the clients that read it lose the skill, while the other
// placements, the library directory, the import branch, its candidate ref
// and the copy modes of the other configurations stay, and the skill is
// still listed. A link to the library in Codex's own skills directory is
// no placement, so the listing has no row for Codex once Universal's
// placement is gone. --from universal given twice is one request.
func TestSkillRemoveFromUniversalKeepsTheSkill(t *testing.T) {
	t.Parallel()
	h, s := universalHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha", "--copy").exit, 0)
	equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "claude-code,universal")
	head := strings.TrimSpace(h.storeGit("rev-parse", "refs/heads/managed/alpha"))
	h.storeGit("update-ref", "refs/agentx/candidate/alpha", head)
	if err := os.Symlink(filepath.Join(h.library, "alpha"), mkdirs(t, filepath.Join(h.home, ".codex", "skills"), "alpha")); err != nil {
		t.Fatal(err)
	}
	before := mutationVersion(t, h)

	out := h.run("--json", "skill", "remove", "alpha", "--from", "universal", "--from", "universal")
	equal(t, "exit", out.exit, 0)
	nothingAt(t, "Universal's copy", filepath.Join(h.universal, "alpha"))
	contains(t, "the claude-code copy", fileBody(t, filepath.Join(h.home, ".claude", "skills", "alpha", "SKILL.md")), "name: alpha")
	contains(t, "the library directory", fileBody(t, filepath.Join(h.library, "alpha", "SKILL.md")), "name: alpha")
	equal(t, "the import branch", strings.TrimSpace(h.storeGit("rev-parse", "refs/heads/managed/alpha")), head)
	equal(t, "the candidate ref", strings.TrimSpace(h.storeGit("rev-parse", "refs/agentx/candidate/alpha")), head)
	equal(t, "copy_mode", copyModeOf(t, h, "alpha"), "claude-code")
	equal(t, "mutations", mutationVersion(t, h), before+1)
	equal(t, "journals left behind", journalCount(t, h), 0)
	equal(t, "placements left in universal", len(placementsOf(t, h.one(out.stdout, "library_skill"))), 0)
	equal(t, "summary", h.one(out.stdout, "result")["summary"], "removed alpha from universal: 1 placement")

	equal(t, "placements listed", strings.Join(placementsOf(t, h.listed("alpha")), ";"), "claude-code copy copy")
}

// TestSkillRemoveFromUniversalBesideAnotherConfiguration: --from universal
// beside another configuration takes both placements and keeps the skill
// in the library, as two configurations named together do.
func TestSkillRemoveFromUniversalBesideAnotherConfiguration(t *testing.T) {
	t.Parallel()
	h, s := universalHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha").exit, 0)

	out := h.run("--json", "skill", "remove", "alpha", "--from", "universal", "--from", "claude-code")
	equal(t, "exit", out.exit, 0)
	nothingAt(t, "Universal's placement", filepath.Join(h.universal, "alpha"))
	nothingAt(t, "the claude-code placement", filepath.Join(h.home, ".claude", "skills", "alpha"))
	contains(t, "the library directory", fileBody(t, filepath.Join(h.library, "alpha", "SKILL.md")), "name: alpha")
	equal(t, "summary", h.one(out.stdout, "result")["summary"], "removed alpha from claude-code, universal: 2 placements")
	equal(t, "placements listed", strings.Join(placementsOf(t, h.listed("alpha")), ";"), "")
}

// TestSkillRemoveFromUniversalOfAFork: the clients that read Universal lose
// a fork as they lose any skill, so each way of asking is answered as it is
// for a managed skill.
//
//   - --from naming one of them is refused, beside universal too, changing
//     nothing.
//   - --from universal takes Universal's placement alone, and the fork's
//     branch and its library directory stay.
//   - The removal without --from removes the fork, here one the store
//     holds both an import branch and a fork branch of, as a fork of a
//     managed skill stopped part way leaves before a recovery: the library
//     directory and both branches go.
func TestSkillRemoveFromUniversalOfAFork(t *testing.T) {
	t.Parallel()
	h, s := universalHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha").exit, 0)
	head := strings.TrimSpace(h.storeGit("rev-parse", "refs/heads/managed/alpha"))
	h.storeGit("update-ref", "refs/heads/skills/alpha", head)
	before := mutationVersion(t, h)

	refused := h.run("skill", "remove", "alpha", "--from", "universal", "--from", "codex")
	equal(t, "exit of --from codex", refused.exit, 6)
	contains(t, "stderr of --from codex", refused.stderr, "error: Codex sees the skills placed in Universal")
	equal(t, "mutations", mutationVersion(t, h), before)

	one := h.run("skill", "remove", "alpha", "--from", "universal")
	equal(t, "exit of --from universal", one.exit, 0)
	nothingAt(t, "Universal's placement", filepath.Join(h.universal, "alpha"))
	if _, ok := isSymlink(t, filepath.Join(h.home, ".claude", "skills", "alpha")); !ok {
		t.Error("--from universal took the claude-code placement")
	}
	contains(t, "the library directory", fileBody(t, filepath.Join(h.library, "alpha", "SKILL.md")), "name: alpha")
	equal(t, "the fork branch", strings.TrimSpace(h.storeGit("rev-parse", "refs/heads/skills/alpha")), head)

	whole := h.run("skill", "remove", "alpha")
	equal(t, "exit of the whole removal", whole.exit, 0)
	contains(t, "the text", whole.stdout, "  deleted "+filepath.Join(h.library, "alpha")+", refs/heads/skills/alpha and refs/heads/managed/alpha\n")
	nothingAt(t, "the library directory", filepath.Join(h.library, "alpha"))
	equal(t, "the branches", h.storeGit("for-each-ref", "--format=%(refname)", "refs/heads/"), "")
}

// TestSkillRemoveFromASymlinkedClient: --from naming a client with a
// placement of its own takes that placement and nothing else. Universal
// keeps its placement, so the clients that read it keep the skill.
func TestSkillRemoveFromASymlinkedClient(t *testing.T) {
	t.Parallel()
	h, s := universalHarness(t)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha").exit, 0)
	head := h.storeGit("rev-parse", "refs/heads/managed/alpha")

	out := h.run("--json", "skill", "remove", "alpha", "--from", "claude-code")
	equal(t, "exit", out.exit, 0)
	nothingAt(t, "the claude-code placement", filepath.Join(h.home, ".claude", "skills", "alpha"))
	if _, err := os.Stat(filepath.Join(h.library, "alpha", "SKILL.md")); err != nil {
		t.Errorf("the library directory was removed by a --from removal: %v", err)
	}
	if _, ok := isSymlink(t, filepath.Join(h.universal, "alpha")); !ok {
		t.Error("a removal from claude-code took Universal's placement")
	}
	equal(t, "the import branch", h.storeGit("rev-parse", "refs/heads/managed/alpha"), head)
	equal(t, "placements left in claude-code", len(placementsOf(t, h.one(out.stdout, "library_skill"))), 0)
	equal(t, "summary", h.one(out.stdout, "result")["summary"], "removed alpha from claude-code: 1 placement")
	equal(t, "placements listed", strings.Join(placementsOf(t, h.listed("alpha")), ";"), readersOf+";universal symlink symlink")
}

// TestWholeRemovalSaysWhereALinkThroughTheLibraryLeads: a link of the
// user's that leads into the library entry, straight or by way of another
// link, stays when the skill is taken off the machine, since agentx did not
// make it, and the removal says what it leads to now. Claude Code sees
// alpha here only through a chain of the user's links.
//
// A link that reaches the skill's files without going through the library
// entry still works once the entry is gone: when the entry is itself a link
// to a directory of the user's, a link straight to that directory keeps
// leading to it. A chain of the user's links that passes through such an
// entry breaks all the same, since the chain stops at the entry the removal
// deletes and not at the directory beyond it.
func TestWholeRemovalSaysWhereALinkThroughTheLibraryLeads(t *testing.T) {
	t.Parallel()

	t.Run("a chain of links in a client's own directory", func(t *testing.T) {
		t.Parallel()
		h, s := universalHarness(t)
		equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha", "--to", "universal").exit, 0)
		place, target := userLink(t, h, ".claude", "alpha")

		removed := h.run("skill", "remove", "alpha")
		equal(t, "exit", removed.exit, 0)
		nothingAt(t, "Universal's placement", filepath.Join(h.universal, "alpha"))
		stillTheirs(t, "the user's link", place, target)
		if _, err := os.Stat(place); err == nil {
			t.Errorf("%s still leads to a skill once the library entry is gone", place)
		}
		contains(t, "the warning", removed.stderr, place+" points at "+target+", not at ")
		contains(t, "the warning", removed.stderr, "and was kept; it no longer leads to alpha\n")
	})

	t.Run("a link beside a library entry that is a link", func(t *testing.T) {
		t.Parallel()
		h := universalHome(t)
		dev := filepath.Join(h.home, "dev", "alpha")
		if err := os.MkdirAll(dev, 0o755); err != nil {
			t.Fatal(err)
		}
		writeFile(t, filepath.Join(dev, "SKILL.md"), "---\nname: alpha\ndescription: mine\n---\n\nmine\n")
		for _, link := range []string{filepath.Join(h.library, "alpha"), filepath.Join(h.home, ".claude", "skills", "alpha")} {
			if err := os.MkdirAll(filepath.Dir(link), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(dev, link); err != nil {
				t.Fatal(err)
			}
		}

		removed := h.run("skill", "remove", "alpha")
		equal(t, "exit", removed.exit, 0)
		contains(t, "the user's directory through their link",
			fileBody(t, filepath.Join(h.home, ".claude", "skills", "alpha", "SKILL.md")), "description: mine")
		contains(t, "the warning", removed.stderr, "and was kept; claude-code still sees it\n")
	})

	t.Run("a chain of links through a library entry that is a link", func(t *testing.T) {
		t.Parallel()
		h := universalHome(t)
		dev := filepath.Join(h.home, "dev", "alpha")
		if err := os.MkdirAll(dev, 0o755); err != nil {
			t.Fatal(err)
		}
		writeFile(t, filepath.Join(dev, "SKILL.md"), "---\nname: alpha\ndescription: mine\n---\n\nmine\n")
		if err := os.Symlink(dev, filepath.Join(h.library, "alpha")); err != nil {
			t.Fatal(err)
		}
		place, target := userLink(t, h, ".claude", "alpha")

		removed := h.run("skill", "remove", "alpha")
		equal(t, "exit", removed.exit, 0)
		stillTheirs(t, "the user's link", place, target)
		if _, err := os.Stat(place); err == nil {
			t.Errorf("%s still leads to a skill once the library entry is gone", place)
		}
		contains(t, "the user's directory", fileBody(t, filepath.Join(dev, "SKILL.md")), "description: mine")
		contains(t, "the warning", removed.stderr, "and was kept; it no longer leads to alpha\n")
	})
}

// TestSkillListAndPlaceAllShowTheReadersOfUniversal: every library_skill
// event lists the clients that read Universal at its placement, whichever
// command emits it, the listing included, and a disabled reader with the
// others. The placements of --place-all stay those of the configuration it
// enabled.
func TestSkillListAndPlaceAllShowTheReadersOfUniversal(t *testing.T) {
	t.Parallel()
	h, s := universalHarness(t)
	equal(t, "disable codex", h.run("config", "disable", "codex").exit, 0)
	equal(t, "disable claude-code", h.run("config", "disable", "claude-code").exit, 0)
	equal(t, "add", h.run("skill", "add", s.url, "--name", "alpha").exit, 0)

	list := h.run("--json", "skill", "list")
	equal(t, "exit of skill list", list.exit, 0)
	ev := h.one(list.stdout, "library_skill")
	equal(t, "placements of skill list", strings.Join(placementsOf(t, ev), ";"), readersOf+";universal symlink symlink")
	for _, p := range ev["placements"].([]any) {
		equal(t, "path of "+p.(map[string]any)["configuration"].(string), p.(map[string]any)["path"], filepath.Join(h.universal, "alpha"))
	}

	out := h.run("--json", "config", "enable", "claude-code", "--place-all")
	equal(t, "exit of --place-all", out.exit, 0)
	ev = h.one(out.stdout, "library_skill")
	equal(t, "placements of --place-all", strings.Join(placementsOf(t, ev), ";"), "claude-code symlink symlink")
}

// TestEveryClientReadingUniversalSeesItsPlacement: Codex and Gemini CLI are
// not the only clients that read ~/.agents/skills. Every registered client
// whose skills directory is that directory is one, Warp among them: an
// install lists it with the others at Universal's placement, and --from
// naming it is refused as it is for Codex.
func TestEveryClientReadingUniversalSeesItsPlacement(t *testing.T) {
	t.Parallel()
	h, s := universalHarness(t, ".warp")
	out := h.run("--json", "skill", "add", s.url, "--name", "alpha")
	equal(t, "exit", out.exit, 0)
	equal(t, "placements", strings.Join(placementsOf(t, h.one(out.stdout, "library_skill")), ";"),
		"claude-code symlink symlink;"+readersOf+";universal symlink symlink;warp universal universal")

	refused := h.run("skill", "remove", "alpha", "--from", "warp")
	equal(t, "exit of --from warp", refused.exit, 6)
	equal(t, "stderr", refused.stderr, "error: Warp sees the skills placed in Universal and has no placement of its own\nhint: name universal instead\n")
	if _, ok := isSymlink(t, filepath.Join(h.universal, "alpha")); !ok {
		t.Error("the refused removal took Universal's placement")
	}
}

// TestReadersOfASkillWhoseSourceWasRemoved: removing a source changes
// nothing of who sees the skills installed from it. The clients that read
// Universal still see its placement there, so placing the skill elsewhere
// lists them beside its source removed, and the inventory entry says what
// the listing says. Removing the skill from one of them is still refused,
// and the removal without --from takes the import branch too, which was the
// last record of the removed source's URL, so the source's id is from then
// on refused as any other id is, with the hint to list the sources rather
// than the command that adds the source again.
func TestReadersOfASkillWhoseSourceWasRemoved(t *testing.T) {
	t.Parallel()
	h, s := universalHarness(t, ".snowflake/cortex")
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "claude-code", "--to", "universal")
	h.mustRun("source", "remove", s.url)

	placed := h.mustRun("--json", "skill", "place", "alpha", "--to", "cortex")
	ev := h.one(placed.stdout, "library_skill")
	equal(t, "drift of skill place", drift(ev), "source removed")
	equal(t, "placements of skill place", strings.Join(placementsOf(t, ev), ";"), "cortex symlink symlink")
	equal(t, "summary of skill place", h.one(placed.stdout, "result")["summary"], "placed alpha in 1 configuration")
	const all = "claude-code symlink symlink;codex universal universal;cortex symlink symlink;gemini-cli universal universal;universal symlink symlink"
	listed := h.librarySkill(h.mustRun("--json", "skill", "list").stdout, "alpha")
	equal(t, "placements of skill list", strings.Join(placementsOf(t, listed), ";"), all)
	entry := h.inventoryLibrary("alpha")
	equal(t, "drift of the inventory", drift(entry), "source removed")
	equal(t, "placements of the inventory", strings.Join(placementsOf(t, entry), ";"), all)

	branch := h.storeGit("rev-parse", "refs/heads/managed/alpha")
	refused := h.run("skill", "remove", "alpha", "--from", "codex")
	equal(t, "exit of --from codex", refused.exit, 6)
	equal(t, "stderr of --from codex", refused.stderr, readerRefusal)
	contains(t, "the library directory", fileBody(t, filepath.Join(h.library, "alpha", "SKILL.md")), "name: alpha")
	equal(t, "the import branch", h.storeGit("rev-parse", "refs/heads/managed/alpha"), branch)

	// While alpha records the source, its id is refused with the command
	// that adds the source again.
	id := source.ID(s.url)
	recorded := h.run("--json", "skill", "add", id, "--name", "alpha")
	equal(t, "exit while alpha records the source", recorded.exit, 5)
	equal(t, "hint while alpha records the source", h.one(recorded.stdout, "error")["hint"], removedHint(s.url))

	out := h.run("--json", "skill", "remove", "alpha")
	equal(t, "exit of the whole removal", out.exit, 0)
	equal(t, "summary of the whole removal", h.one(out.stdout, "result")["summary"],
		"removed alpha from the library, 3 placements and its import branch")
	nothingAt(t, "the library directory", filepath.Join(h.library, "alpha"))
	nothingAt(t, "Universal's placement", filepath.Join(h.universal, "alpha"))
	if _, err := h.storeGitErr("rev-parse", "--verify", "refs/heads/managed/alpha"); err == nil {
		t.Error("the import branch is still there")
	}

	gone := h.run("--json", "skill", "add", id, "--name", "alpha")
	equal(t, "exit once nothing records the source", gone.exit, 5)
	e := h.one(gone.stdout, "error")
	equal(t, "message once nothing records the source", e["message"], "no source with id "+id)
	equal(t, "hint once nothing records the source", e["hint"], "run 'agentx source list' to see the sources")
}
