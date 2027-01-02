package cli

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

// scanned is the inventory of a scan of h.
func scanned(t *testing.T, h *harness) scan.Inventory {
	t.Helper()
	var inventory scan.Inventory
	b, err := json.Marshal(h.inventory(t))
	if err == nil {
		err = json.Unmarshal(b, &inventory)
	}
	if err != nil {
		t.Fatal(err)
	}
	return inventory
}

// setNow is a set as the inventory of h has it: its color and the names of
// its skills on the machine, "gone" for one that is not.
func setNow(t *testing.T, h *harness, name string) string {
	t.Helper()
	inventory := scanned(t, h)
	for _, set := range inventory.Sets {
		if set.Name != name {
			continue
		}
		names := []string{set.Color}
		for _, id := range set.Skills {
			at := "gone"
			for _, sk := range inventory.Skills {
				if sk.LogicalID == id {
					at = sk.Name
				}
			}
			names = append(names, at)
		}
		return strings.Join(names, " ")
	}
	return "no set"
}

// eventNow is the one set event of a JSON run, as "<name> <color> <skill>...".
func eventNow(h *harness, args ...string) string {
	h.t.Helper()
	ev := h.one(h.mustRun(append([]string{"--json", "set"}, args...)...).stdout, "set")
	now := fmt.Sprintf("%s %s", ev["name"], ev["color"])
	for _, sk := range ev["skills"].([]any) {
		now += " " + sk.(map[string]any)["name"].(string)
	}
	return now
}

// TestSet runs every set command in one home. A set holds skills of any
// origin, a command that changes nothing leaves the version file as it was,
// and a skill that left the machine keeps its place until it is removed.
func TestSet(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	pluginHome(t, h)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--name", "beta")
	writeFile(t, mkdirs(t, filepath.Join(h.home, ".claude", "skills", "notes"), "SKILL.md"), skill("notes", "Take notes"))

	equal(t, "create", eventNow(h, "create", " Client work ", "alpha", "formatter:format", "notes"), "Client work red alpha format notes")
	equal(t, "create an empty one", eventNow(h, "create", "archive"), "archive orange")
	equal(t, "in the inventory", setNow(t, h, "Client work"), "red alpha format notes")

	equal(t, "add", eventNow(h, "add", "client WORK", "beta", "alpha"), "Client work red alpha format notes beta")
	before := readVersion(t, h)
	equal(t, "add what it holds", eventNow(h, "add", "Client work", "beta"), "Client work red alpha format notes beta")
	equal(t, "remove what it does not hold", eventNow(h, "remove", "archive", "beta"), "archive orange")
	equal(t, "edit to what it is", eventNow(h, "edit", "archive", "--color", "orange"), "archive orange")
	equal(t, "the version after changing nothing", readVersion(t, h), before)

	equal(t, "edit", eventNow(h, "edit", "client work", "--name", "Clients", "--color", "blue"), "Clients blue alpha format notes beta")
	equal(t, "the version after a change", readVersion(t, h), before+1)
	equal(t, "remove", eventNow(h, "remove", "Clients", "notes"), "Clients blue alpha format beta")

	h.mustRun("skill", "remove", "beta")
	equal(t, "a skill that left the machine", setNow(t, h, "Clients"), "blue alpha format gone")
	contains(t, "the list", h.mustRun("set", "list").stdout, "alpha, format\n")
	h.mustRun("skill", "add", s.url, "--name", "beta")
	equal(t, "a skill that is back", setNow(t, h, "Clients"), "blue alpha format beta")
	h.mustRun("skill", "remove", "beta")
	equal(t, "remove a skill that left the machine", eventNow(h, "remove", "Clients", "beta"), "Clients blue alpha format")

	var names []any
	for _, ev := range h.eventsOfType(h.mustRun("--json", "set", "list").stdout, "set") {
		names = append(names, ev["name"])
	}
	equal(t, "the list by name", fmt.Sprint(names), "[archive Clients]")
	equal(t, "delete", eventNow(h, "delete", "clients"), "Clients blue alpha format")
	equal(t, "the deleted set", setNow(t, h, "Clients"), "no set")
	equal(t, "its skill", h.listed("alpha")["kind"], lineage.KindManaged)
}

// TestSetRefusals: a refused command writes nothing, not even the skills it
// was given that are there, and a sets file agentx cannot read is left as it
// is and costs a scan its sets alone.
func TestSetRefusals(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	pluginHome(t, h)
	h.mustRun("skill", "add", s.url, "--name", "alpha")
	h.mustRun("set", "create", "Writing")
	h.mustRun("set", "create", "Archive")
	h.mustRun("set", "create", "Plugins", "formatter:format")
	path := filepath.Join(h.agentx, "sets.json")
	before := fileBody(t, path)
	for _, c := range []struct {
		name    string
		args    []string
		exit    int
		message string
	}{
		{"a skill that is not here", []string{"add", "Writing", "alpha", "zzz"}, 5, `this machine has no skill called "zzz"`},
		{"a skill to remove that is not here", []string{"remove", "Writing", "zzz"}, 5, `this machine has no skill called "zzz"`},
		{"a name two skills have", []string{"add", "Writing", "alpha", "format"}, 6, `"format" names 2 skills: formatter:format, linter:format`},
		{"a name two skills have, to remove", []string{"remove", "Writing", "format"}, 6, `"format" names 2 skills: formatter:format, linter:format`},
		{"a set that is not there", []string{"add", "Zzz", "alpha"}, 5, `there is no set called "Zzz"`},
		{"a name that is taken", []string{"create", "WRITING"}, 6, `there is a set called "Writing" already`},
		{"a rename to a name that is taken", []string{"edit", "Archive", "--name", "writing"}, 6, `there is a set called "Writing" already`},
		{"a set with no library skill, to disable", []string{"disable", "Plugins"}, 6, "Plugins holds no skill of the library, so there is nothing to disable"},
		{"an unknown color", []string{"create", "New", "--color", "mauve"}, 1, `unknown color "mauve"`},
		{"an edit of nothing", []string{"edit", "Writing"}, 1, "give the set a new --name, a new --color or both"},
	} {
		out := h.run(append([]string{"--json", "set"}, c.args...)...)
		equal(t, c.name+": exit", out.exit, c.exit)
		contains(t, c.name+": message", h.one(out.stdout, "error")["message"].(string), c.message)
		equal(t, c.name+": the sets file", fileBody(t, path), before)
	}

	writeFile(t, path, "not json")
	equal(t, "an unreadable file: exit", h.run("set", "create", "New").exit, 10)
	equal(t, "an unreadable file: left as it was", fileBody(t, path), "not json")
	inventory := scanned(t, h)
	equal(t, "an unreadable file: warnings", fmt.Sprint(inventory.Warnings), "[parse "+path+": not a sets file, ignored]")
	equal(t, "an unreadable file: sets", len(inventory.Sets), 0)
}

func TestValidSetName(t *testing.T) {
	t.Parallel()
	for name, want := range map[string]string{
		"  Client work ":        "Client work",
		strings.Repeat("é", 60): strings.Repeat("é", 60),
		strings.Repeat("é", 61): "",
		"  ":                    "",
		"two\nlines":            "",
		"an escape \x1b[31m":    "",
		"not utf-8 \xff":        "",
	} {
		got, err := validSetName(name)
		if got != want || (err != nil) != (want == "") {
			t.Errorf("validSetName(%q) = %q, %v, want %q", name, got, err, want)
		}
	}
}

func TestNextSetColor(t *testing.T) {
	t.Parallel()
	equal(t, "the first color no set has", nextSetColor([]home.Set{{Color: "red"}, {Color: "amber"}}), "orange")
	var sets []home.Set
	for _, color := range home.SetColors {
		sets = append(sets, home.Set{Color: color})
	}
	equal(t, "every color taken", nextSetColor(sets), "red")
	equal(t, "every color taken, the next set", nextSetColor(append(sets, home.Set{Color: "red"})), "orange")
}

// TestSkillsMatching: what names a skill, and that a skill of the library is
// meant before one outside it, and an exact id before both.
func TestSkillsMatching(t *testing.T) {
	t.Parallel()
	list := []skillHere{
		{SetSkill: home.SetSkill{ID: "id-library", Name: "pdf"}, library: []string{"pdf", "pdf-two"}},
		{SetSkill: home.SetSkill{ID: "id-outside", Name: "pdf"}},
		{SetSkill: home.SetSkill{ID: "id-acme", Name: "format"}, plugin: "acme"},
		{SetSkill: home.SetSkill{ID: "id-acme-two", Name: "format"}, plugin: "acme"},
		{SetSkill: home.SetSkill{ID: "id-notes", Name: "notes"}},
	}
	for arg, want := range map[string][]string{
		"pdf":         {"id-library"},
		"pdf-two":     {"id-library"},
		"id-outside":  {"id-outside"},
		"acme:format": {"id-acme", "id-acme-two"},
		"format":      {"id-acme", "id-acme-two"},
		"notes":       {"id-notes"},
		"zzz":         nil,
	} {
		var got []string
		for _, sk := range skillsMatching(list, arg) {
			got = append(got, sk.ID)
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("skillsMatching(%q) = %v, want %v", arg, got, want)
		}
	}
	contains(t, "two plugins of one name", ambiguousSkill("format", list[2:4]).Error(), `"format" names 2 skills: id-acme, id-acme-two`)
}

// TestSetsFollowASkill: a skill that takes another logical id and stays the
// skill the user knows keeps its sets, in the command that gives it the id,
// and a fork beside its source starts in none.
func TestSetsFollowASkill(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.withIdentity("Ada Lovelace", "ada@example.com")
	h.mustRun("skill", "add", s.url, "--name", "alpha")
	writeFile(t, mkdirs(t, filepath.Join(h.library, "notes"), "SKILL.md"), skill("notes", "Take notes"))
	h.mustRun("set", "create", "Writing", "alpha", "notes")

	h.mustRun("skill", "fork", "alpha", "--name", "beside")
	equal(t, "a fork beside its source", setNow(t, h, "Writing"), "red alpha notes")
	h.mustRun("skill", "fork", "alpha")
	equal(t, "a fork in its place", setNow(t, h, "Writing"), "red alpha notes")
	h.mustRun("skill", "rename", "alpha", "omega")
	equal(t, "a rename", setNow(t, h, "Writing"), "red omega notes")
	h.mustRun("skill", "import", "notes")
	equal(t, "an import", setNow(t, h, "Writing"), "red omega notes")

	sets, err := home.LoadSets(h.agentx)
	if err != nil {
		t.Fatal(err)
	}
	equal(t, "what the set keeps", fmt.Sprint(sets[0].Skills), fmt.Sprint([]home.SetSkill{ownSetSkill("omega"), ownSetSkill("notes")}))
}

// TestSetsFollowASkillToItsSource: a skill no tool recorded that an install
// or an import takes over from its source keeps its sets, under the name its
// SKILL.md gives it too, and so do the machine's own skills when the machine
// takes a new id.
func TestSetsFollowASkillToItsSource(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("skills", true)
	s.skill("skills/writer", "writer", "Writes", nil)
	s.skill("skills/alpha", "alpha", "The first letter", nil)
	s.commit("two skills")
	vercelInstall(t, h, s, "skills/writer", "old-writer")
	h.writeLock(h.lockPath(), map[string]lockEntry{"old-writer": {
		Source: "owner/repo", SourceType: "github", SourceURL: s.url, SkillPath: "skills/writer/SKILL.md",
	}})
	writeFile(t, mkdirs(t, filepath.Join(h.home, ".claude", "skills", "notes"), "SKILL.md"), skill("notes", "Take notes"))
	alpha := filepath.Join(h.home, ".claude", "skills", "alpha")
	if err := copyTreeTo(filepath.Join(s.work, "skills", "alpha"), alpha); err != nil {
		t.Fatal(err)
	}
	h.mustRun("set", "create", "Writing", "old-writer", "alpha", "notes")

	h.mustRun("machine", "reset-id")
	equal(t, "a new machine id", setNow(t, h, "Writing"), "red old-writer alpha notes")
	h.mustRun("skill", "import", "old-writer")
	h.mustRun("skill", "add", s.url, "--name", "alpha")
	equal(t, "taken over from their source", setNow(t, h, "Writing"), "red writer alpha notes")
	for _, sk := range scanned(t, h).Skills {
		if sk.Name == "alpha" || sk.Name == "writer" {
			equal(t, sk.Name+": origin", sk.Origin.Kind, scan.OriginSource)
		}
	}
}

// placedNow is where each skill of names is placed, as "<name>: <mode>
// <configuration>...", a skill placed nowhere as "<name>:".
func placedNow(t *testing.T, h *harness, names ...string) string {
	t.Helper()
	var now []string
	for _, name := range names {
		line := name + ":"
		for _, p := range h.listed(name)["placements"].([]any) {
			p := p.(map[string]any)
			if p["mode"] != modeUniversal || p["configuration"] == "universal" {
				line += fmt.Sprintf(" %s %s", p["kind"], p["configuration"])
			}
		}
		now = append(now, line)
	}
	return strings.Join(now, ", ")
}

// TestSetDisableAndEnable: disabling a set takes its library skills out of
// every configuration, and enabling it puts each back where it was, as the
// copy or the symlink it was, but for a configuration that left the machine
// meanwhile. A skill two disabled sets hold is back once either is enabled,
// one placed nowhere stays so, and a copy with edits is kept.
func TestSetDisableAndEnable(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	pluginHome(t, h)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--name", "beta")
	h.mustRun("skill", "remove", "beta", "--from", "universal", "--from", "cortex")
	h.mustRun("skill", "place", "beta", "--to", "cortex", "--copy")
	h.mustRun("skill", "new", "gamma", "--description", "Third")
	for _, id := range []string{"claude-code", "cortex", "universal"} {
		h.mustRun("skill", "remove", "gamma", "--from", id)
	}
	h.mustRun("set", "create", "Writing", "alpha", "beta", "gamma", "formatter:format")
	h.mustRun("set", "create", "Other", "beta")
	placed := placedNow(t, h, "alpha", "beta", "gamma")
	equal(t, "before", placed, "alpha: symlink claude-code symlink cortex symlink universal, beta: symlink claude-code copy cortex, gamma:")

	out := h.mustRun("--json", "set", "disable", "writing")
	equal(t, "the set event", h.one(out.stdout, "set")["disabled"], any(true))
	contains(t, "the plugin's skill", out.stderr, "format stays enabled: only skills in the library can be disabled")
	equal(t, "disabled", placedNow(t, h, "alpha", "beta", "gamma"), "alpha:, beta:, gamma:")
	equal(t, "the inventory", scanned(t, h).Sets[1].Disabled, true)
	contains(t, "the list", h.mustRun("set", "list").stdout, "4 skills, disabled")

	contains(t, "disable the other", h.mustRun("set", "disable", "Other").stdout, "disabled Other: 0 skills")
	contains(t, "enable the other", h.mustRun("set", "enable", "Other").stdout, "enabled Other: 1 skill")
	contains(t, "enable", h.mustRun("set", "enable", "Writing").stdout, "enabled Writing: 1 skill")
	equal(t, "enabled", placedNow(t, h, "alpha", "beta", "gamma"), placed)
	equal(t, "the inventory", scanned(t, h).Sets[1].Disabled, false)

	edited := filepath.Join(h.home, ".snowflake", "cortex", "skills", "beta")
	writeFile(t, filepath.Join(edited, "notes.md"), "mine")
	contains(t, "a copy with edits", h.mustRun("set", "disable", "Writing").stderr, "cortex's copy of beta is different from the library, so it was kept")
	equal(t, "a copy with edits stays", fileBody(t, filepath.Join(edited, "notes.md")), "mine")

	if err := os.RemoveAll(filepath.Join(h.home, ".snowflake")); err != nil {
		t.Fatal(err)
	}
	h.mustRun("set", "enable", "Writing")
	equal(t, "without cortex", placedNow(t, h, "alpha", "beta"), "alpha: symlink claude-code symlink universal, beta: symlink claude-code")
	if _, err := os.Stat(filepath.Join(h.home, ".snowflake")); !os.IsNotExist(err) {
		t.Errorf("the directory of a configuration that left was made again: %v", err)
	}
}

// TestSetEnableWithNoAgentLeft: a skill whose configurations have all left
// the machine stays disabled, and is back once one of them is.
func TestSetEnableWithNoAgentLeft(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "cortex")
	h.mustRun("set", "create", "Writing", "alpha")
	h.mustRun("set", "disable", "Writing")
	cortex, away := filepath.Join(h.home, ".snowflake"), filepath.Join(h.home, "away")
	if err := os.Rename(cortex, away); err != nil {
		t.Fatal(err)
	}
	contains(t, "no agent left", h.mustRun("set", "enable", "Writing").stderr, "alpha stays disabled: no agent it was in is on this machine")
	if err := os.Rename(away, cortex); err != nil {
		t.Fatal(err)
	}
	h.mustRun("set", "enable", "Writing")
	equal(t, "once it is back", placedNow(t, h, "alpha"), "alpha: symlink cortex")
}

// TestSetDisableKeepsTheLibrary: a configuration whose skills directory has
// become a link to the library holds the skill itself, whatever copy the
// settings record there, so disabling a set takes nothing out of it.
func TestSetDisableKeepsTheLibrary(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "cortex", "--copy")
	h.mustRun("set", "create", "Writing", "alpha")
	skills := filepath.Join(h.home, ".snowflake", "cortex", "skills")
	if err := os.RemoveAll(skills); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(h.library, skills); err != nil {
		t.Fatal(err)
	}
	edited := filepath.Join(h.library, "alpha", "notes.md")
	writeFile(t, edited, "mine")
	contains(t, "disable", h.mustRun("set", "disable", "Writing").stderr, "is the library's own folder of alpha and was kept; cortex still sees it")
	equal(t, "the edit", fileBody(t, edited), "mine")
}

// TestSetEnableInPart: a configuration that could not take a skill back is
// tried again by a later run, and disabling the set meanwhile forgets none
// of the others.
func TestSetEnableInPart(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "claude-code", "--to", "cortex")
	h.mustRun("set", "create", "Writing", "alpha")
	placed := placedNow(t, h, "alpha")
	h.mustRun("set", "disable", "Writing")
	blocked := filepath.Join(h.home, ".claude", "skills", "alpha")
	if err := os.Mkdir(blocked, 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(blocked, "SKILL.md"), "another skill")
	h.mustRun("set", "enable", "Writing")
	if err := os.RemoveAll(blocked); err != nil {
		t.Fatal(err)
	}
	equal(t, "in part", placedNow(t, h, "alpha"), "alpha: symlink cortex")

	h.mustRun("set", "disable", "Writing")
	h.mustRun("set", "enable", "Writing")
	equal(t, "disabled and enabled", placedNow(t, h, "alpha"), placed)
}

// TestSetEnableInASharedDirectory: configurations that share a skills
// directory share one copy, and each keeps it as its own.
func TestSetEnableInASharedDirectory(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	claude := filepath.Join(h.home, ".claude", "skills")
	cortex := filepath.Join(h.home, ".snowflake", "cortex", "skills")
	if err := os.MkdirAll(claude, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(cortex); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(claude, cortex); err != nil {
		t.Fatal(err)
	}
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "claude-code", "--to", "cortex", "--copy")
	h.mustRun("set", "create", "Writing", "alpha")
	settings := filepath.Join(h.agentx, "settings.json")
	before := fileBody(t, settings)
	h.mustRun("set", "disable", "Writing")
	h.mustRun("set", "enable", "Writing")
	equal(t, "the settings", fileBody(t, settings), before)
}

// TestSetCreateDisabled: a set made disabled takes nothing out, and enabling
// it puts back what an earlier one of its skills took out.
func TestSetCreateDisabled(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--name", "beta", "--to", "cortex")
	h.mustRun("set", "create", "Writing", "alpha")
	h.mustRun("set", "disable", "Writing")
	h.mustRun("set", "delete", "Writing")
	out := h.mustRun("--json", "set", "create", "Writing", "alpha", "beta", "--disabled")
	equal(t, "the set event", h.one(out.stdout, "set")["disabled"], any(true))
	equal(t, "made", placedNow(t, h, "alpha", "beta"), "alpha:, beta: symlink cortex")
	h.mustRun("set", "enable", "Writing")
	equal(t, "enabled", placedNow(t, h, "alpha", "beta"), "alpha: symlink cortex, beta: symlink cortex")
}
