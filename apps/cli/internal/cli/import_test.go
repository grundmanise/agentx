package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"sort"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// readText reads a file the test compares byte for byte.
func readText(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// entriesOf names what a directory holds, sorted.
func entriesOf(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		names = append(names, e.Name())
	}
	sort.Strings(names)
	return names
}

// offline makes every git of the harness that reaches a remote, in the
// user's environment, refuse to, whatever the URL: a fetch, a probe or a
// push then fails at once, as on a machine that cannot reach the source,
// and nothing leaves the test machine.
func (h *harness) offline() {
	h.t.Helper()
	f, err := os.OpenFile(filepath.Join(h.home, ".gitconfig"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		h.t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString("[protocol]\n\tallow = never\n"); err != nil {
		h.t.Fatal(err)
	}
}

// exportedFrom builds a machine with settings worth restoring and exports
// it: a label, a disabled configuration, two sources one of which is
// pinned, two skills and a copy mode.
func exportedFrom(t *testing.T) (*harness, string) {
	t.Helper()
	h, s := installHarness(t)
	equal(t, "label", h.run("config", "set", "label", "first-laptop").exit, 0)
	equal(t, "disable", h.run("config", "disable", "gemini-cli").exit, 0)
	equal(t, "add", h.run("skill", "add", s.url, "--all", "--to", "cortex", "--copy").exit, 0)
	other := h.newSourceRepo("other", true)
	other.skill("tools/gamma", "gamma", "The third skill", nil)
	other.commit("one skill")
	equal(t, "source add", h.run("source", "add", other.url+"#main").exit, 0)

	file := h.exportSnapshot("export")
	return h, file
}

// plainExport is a snapshot a test can import without installing anything:
// a machine with settings of its own and no store, exported by the
// command itself, with one sound entry put into the snapshot afterwards, an
// unmanaged skill, which an import skips without reaching any source.
// Writing that entry rather than installing a skill for it keeps a test
// about reading a snapshot from paying for a fetch, and every test that a
// snapshot of real branches is what this reads is elsewhere.
func plainExport(t *testing.T) (*harness, string) {
	t.Helper()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	equal(t, "label", h.run("config", "set", "label", "first-laptop").exit, 0)
	file := h.exportSnapshot("export")

	doc := h.readExportFile(file)
	doc["skills"] = []any{map[string]any{"name": "alpha", "kind": "unmanaged", "placements": []any{"claude-code"}}}
	b, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	writeFile(t, file, string(b))
	return h, file
}

// TestImportRestoresTheSettingsByteForByte is the round trip: the settings
// file of the machine that exported and the settings file the import wrote
// into a fresh home are the same bytes.
func TestImportRestoresTheSettingsByteForByte(t *testing.T) {
	t.Parallel()
	from, file := exportedFrom(t)
	// Access is what this machine may do at a source, so an import resets it
	// and every other byte comes back.
	before := regexp.MustCompile(`(?m)^ *"access(_checked)?": .*\n`).ReplaceAllString(readText(t, home.SettingsPath(from.agentx)), "")
	if strings.Contains(before, `"access`) {
		t.Fatalf("the access fields are still in\n%s", before)
	}

	// Installing a skill fetches its source, which records when it did, and
	// so does adding a source of the settings, so the settings are compared
	// on a snapshot of the settings alone, imported where no source can be
	// reached: each add is taken back, and what is left is the settings write
	// itself.
	settingsOnly := editedExport(t, from, file, "settings.json", func(doc map[string]any) { doc["skills"] = []any{} })

	to := newHarness(t)
	to.build(t, fixture{dirs: []string{".claude"}})
	to.offline()
	out := to.run("snapshot", "apply", settingsOnly, "--yes")
	equal(t, "exit", out.exit, 0)
	if after := readText(t, home.SettingsPath(to.agentx)); after != before {
		t.Errorf("the settings were not restored byte for byte:\nexported:\n%s\nimported:\n%s", before, after)
	}
	contains(t, "stdout", out.stdout, "Snapshot applied")

	// The settings are now this machine's own, read by every command.
	equal(t, "label", strings.TrimSpace(to.run("config", "get", "label").stdout), "first-laptop")
	contains(t, "sources", to.run("source", "list").stdout, "2 sources")
}

// TestImportRestoresAMachine is the restore an import is for: export,
// remove every skill, import. Each skill comes back at the version it was
// at, placed where it was, an unmanaged one is skipped with the reason and
// the run goes on, and the snapshot of the restored machine is the one it
// was restored from. A second import of it changes nothing and fetches
// nothing. One whose library directory was deleted by hand is skipped with
// the way back.
func TestImportRestoresAMachine(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--all")
	h.mustRun("skill", "remove", "beta", "--from", "claude-code")
	byHand := filepath.Join(h.library, "mine")
	if err := os.MkdirAll(byHand, 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(byHand, "SKILL.md"), "---\nname: mine\ndescription: made here\n---\n\nmine\n")
	first := h.exportSnapshot("first")
	before := h.readExportFile(first)["skills"].([]any)

	h.mustRun("skill", "remove", "alpha")
	h.mustRun("skill", "remove", "beta")
	remove(t, byHand)
	out := h.mustRun("--json", "snapshot", "apply", first, "--yes")
	actions := map[string]jsonEvent{}
	for _, e := range h.eventsOfType(out.stdout, "import_skill") {
		actions[e["name"].(string)] = e
	}
	equal(t, "alpha", actions["alpha"]["action"], importInstalled)
	equal(t, "alpha's state before", actions["alpha"]["state"], restoreMissing)
	equal(t, "beta", actions["beta"]["action"], importInstalled)
	equal(t, "beta's placements", fmt.Sprint(actions["beta"]["placements"]), "[codex cortex gemini-cli]")
	equal(t, "mine", actions["mine"]["action"], importSkipped)
	contains(t, "mine's reason", actions["mine"]["reason"].(string), "mine was created by hand, so there is no source to install it from")
	equal(t, "summary", h.one(out.stdout, "result")["summary"], "snapshot applied: 2 skills added, 1 skill skipped")

	second := h.exportSnapshot("second")
	after := h.readExportFile(second)["skills"].([]any)
	equal(t, "the restored skills", fmt.Sprint(after), fmt.Sprint(before[:2]))

	again := h.mustRun("--json", "--verbose", "snapshot", "apply", first, "--yes")
	equal(t, "the second import", h.one(again.stdout, "result")["summary"],
		"snapshot applied: 1 skill skipped, 2 skills already up to date")
	equal(t, "fetches of the second import", fetches(again.stderr), 0)
	text := h.mustRun("snapshot", "apply", first, "--yes")
	contains(t, "stdout", text.stdout, "Skills skipped (1)\n  mine  was created by hand, so there is no source to install it from\n")
	contains(t, "stdout", text.stdout, "\n2 skills already up to date\n")

	// Placements changed: alpha out of Claude Code and kept in Cortex Code,
	// and beta out of every configuration but the clients that read the
	// library, which see it there whatever the snapshot says.
	moved := editedExport(t, h, first, "moved.json", func(doc map[string]any) {
		skills := doc["skills"].([]any)
		skills[0].(map[string]any)["placements"] = []any{"cortex"}
		skills[1].(map[string]any)["placements"] = []any{}
	})
	out = h.mustRun("--json", "snapshot", "apply", moved, "--yes")
	for _, e := range h.eventsOfType(out.stdout, "import_skill") {
		actions[e["name"].(string)] = e
	}
	equal(t, "alpha moved", fmt.Sprint(actions["alpha"]["action"], " ", actions["alpha"]["placements"]), "unplaced [codex cortex gemini-cli]")
	equal(t, "beta taken out", fmt.Sprint(actions["beta"]["action"], " ", actions["beta"]["placements"]), "unplaced [codex gemini-cli]")

	// A skill whose library directory was deleted by hand is not kept as
	// though it were there: it is skipped, with the way back.
	remove(t, filepath.Join(h.library, "alpha"))
	out = h.mustRun("--json", "snapshot", "apply", first, "--yes")
	for _, e := range h.eventsOfType(out.stdout, "import_skill") {
		actions[e["name"].(string)] = e
	}
	equal(t, "alpha deleted by hand", actions["alpha"]["action"], importSkipped)
	contains(t, "its reason", actions["alpha"]["reason"].(string), "alpha is managed in the store but the library holds no skill directory for it; run 'agentx skill add ")
}

// TestImportSkipsASkillTheLibraryLost: an entry whose branch the home
// repo holds and whose library directory is gone is skipped with the way
// back, skill place for a hub skill, which checks it out again; any
// other entry is applied.
func TestImportSkipsASkillTheLibraryLost(t *testing.T) {
	t.Parallel()
	r := &applyRun{
		inv: &invocation{dirs: home.Dirs{Library: t.TempDir()}},
		records: map[string]lineage.Record{
			"notes": {Name: "notes", Kind: lineage.KindFork},
			"alpha": {Name: "alpha", Kind: lineage.KindManaged},
		},
		held: map[string]librarySkillEvent{"alpha": {}},
	}
	for _, tc := range []struct {
		entry snapshotSkill
		why   string
	}{
		{snapshotSkill{Name: "notes", Kind: lineage.KindManaged}, "notes is a hub skill, and the library holds no skill directory for it; check it out again from its branch with 'agentx skill place notes'"},
		{snapshotSkill{Name: "alpha", Kind: lineage.KindManaged}, ""},
		{snapshotSkill{Name: "gamma", Kind: lineage.KindManaged}, ""},
		{snapshotSkill{Name: "notes", Kind: lineage.KindUnmanaged}, ""},
	} {
		why := ""
		if f := r.gone(tc.entry); f != nil {
			why = f.message
		}
		equal(t, tc.entry.Name+" "+tc.entry.Kind, why, tc.why)
	}
}

// TestImportAppliesTheVersionTheSourceHolds: a skill of a shared source is
// read at the commit of its source the import fetched. A skill the machine
// holds is kept when it is that version already, and moves to it when the
// entry follows; one that holds edits is left as it is and skipped with the
// reason. An exact entry the machine lacks is installed at the version it
// names, by its content hash: read at the source's tip when the tip holds
// it, and otherwise at the source commit the entry names, fetched by id.
func TestImportAppliesTheVersionTheSourceHolds(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--all")
	old := h.exportSnapshot("old")
	first := s.run("rev-parse", "HEAD")

	s.skill("skills/alpha", "alpha", "The first skill, once more", nil)
	s.skill("skills/beta", "beta", "The second skill, revised", nil)
	if err := os.Symlink("SKILL.md", filepath.Join(s.work, "skills", "alpha", "README.md")); err != nil {
		t.Fatal(err)
	}
	third := s.commit("third version")
	writeFile(t, filepath.Join(h.library, "beta", "draft.md"), "an edit\n")
	follow := h.exportPath("follow.json")
	writeFile(t, follow, `{"schema_version": 2, "settings": {"schema_version": 1}, "skills": [
		{"name": "alpha", "source": "`+s.url+`", "subpath": "skills/alpha", "placements": ["claude-code", "cortex"]},
		{"name": "beta", "source": "`+s.url+`", "subpath": "skills/beta", "placements": ["claude-code", "cortex"]}]}`)

	out := h.mustRun("--json", "snapshot", "apply", follow, "--yes")
	did := map[string]jsonEvent{}
	for _, e := range h.eventsOfType(out.stdout, "import_skill") {
		did[e["name"].(string)] = e
	}
	equal(t, "alpha", did["alpha"]["action"], importUpdated)
	contains(t, "alpha's version", readText(t, filepath.Join(h.library, "alpha", "SKILL.md")), "The first skill, once more")
	equal(t, "beta", did["beta"]["action"], importSkipped)
	contains(t, "beta's reason", did["beta"]["reason"].(string), "beta holds edits not yet published, which an import never merges")
	equal(t, "beta's edit", readText(t, filepath.Join(h.library, "beta", "draft.md")), "an edit\n")

	// alpha is at the version its source holds, and beta at the one the old
	// snapshot names.
	out = h.mustRun("--json", "snapshot", "apply", old, "--yes")
	equal(t, "the old snapshot", h.one(out.stdout, "result")["summary"], "snapshot applied: 2 skills already up to date")

	current := h.exportSnapshot("current")
	contains(t, "the commit alpha's update read", readText(t, current), `"source_commit": "`+third+`"`)
	contains(t, "the commit beta's install read", readText(t, current), `"source_commit": "`+first+`"`)
	currentAlpha := h.storeGit("rev-parse", "refs/heads/managed/alpha")
	h.mustRun("skill", "remove", "alpha")
	out = h.mustRun("--json", "snapshot", "apply", old, "--yes")
	equal(t, "the old snapshot without alpha", h.one(out.stdout, "result")["summary"], "snapshot applied: 1 skill added, 1 skill already up to date")
	contains(t, "alpha at the old snapshot's version", readText(t, filepath.Join(h.library, "alpha", "SKILL.md")), "The first skill")
	out = h.mustRun("--json", "snapshot", "apply", current, "--yes")
	equal(t, "the current snapshot", h.one(out.stdout, "result")["summary"], "snapshot applied: 1 skill updated, 1 skill already up to date")
	equal(t, "alpha's branch", h.storeGit("rev-parse", "refs/heads/managed/alpha"), currentAlpha)

	s.write(`skills/alpha/bad\name.txt`, "no file agentx imports\n")
	s.commit("a file no import takes")
	h.mustRun("source", "fetch", s.url)
	h.mustRun("skill", "remove", "alpha")
	out = h.mustRun("--json", "snapshot", "apply", current, "--yes")
	equal(t, "the current snapshot over a version agentx refuses", h.one(out.stdout, "result")["summary"], "snapshot applied: 1 skill added, 1 skill already up to date")
	equal(t, "alpha's branch from the commit the snapshot names", h.storeGit("rev-parse", "refs/heads/managed/alpha"), currentAlpha)
}

// importChildEnv marks the process TestImportIsFinishedAfterAKill starts
// and carries the snapshot it imports.
const importChildEnv = "AGENTX_TEST_IMPORT_CHILD"

// TestImportChildProcess is not a test: it is the body of that process,
// which imports against the parent's temporary home and is killed in the
// middle of it. It does nothing when the variable that marks it is not set.
func TestImportChildProcess(t *testing.T) {
	file := os.Getenv(importChildEnv)
	if file == "" {
		t.Skip("not the import child process")
	}
	env := processEnv()
	os.Exit(Run(context.Background(), []string{"snapshot", "apply", file, "--yes"}, env, strings.NewReader(""), os.Stdout, os.Stderr))
}

// TestImportIsFinishedAfterAKill kills an import once the first skill's
// install has written its import branch and before its library directory:
// each skill is installed by a journaled mutation of its own, so the
// machine is left with the journal of that one install, which the next
// command finishes, and a second import installs the rest. Recovery from
// every boundary of an install is TestSkillAddRecoversFromAKilledBatch's
// and internal/home's.
func TestImportIsFinishedAfterAKill(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--all")
	file := h.exportSnapshot("export")
	h.mustRun("skill", "remove", "alpha")
	h.mustRun("skill", "remove", "beta")

	// The wrapper kills its own parent, the agentx process, right after the
	// ref step of the first install, the one that creates an import branch:
	// every fetch writes refs through update-ref too.
	out := killedChild(t, h, "TestImportChildProcess", importChildEnv, file, `
case " $* " in
*" update-ref --stdin "*)
	input=$(cat)
	printf '%s\n' "$input" | %GIT% "$@"
	status=$?
	case "$input" in *refs/heads/managed/*) kill -9 $PPID ;; esac
	exit $status
	;;
esac
exec %GIT% "$@"
`)
	if _, err := os.Stat(filepath.Join(h.library, "alpha")); err == nil {
		t.Fatalf("the killed import got as far as the library of alpha:\n%s", out)
	}
	_, kinds := journalKinds(t, h)
	equal(t, "the journal of alpha's install", kinds, "ref, publish, link, link")

	h.mustRun("config", "set", "label", "recovered")
	equal(t, "journals after recovery", journalCount(t, h), 0)
	if _, err := os.Readlink(filepath.Join(h.home, ".claude", "skills", "alpha")); err != nil {
		t.Errorf("alpha's placement was not recovered: %v", err)
	}
	again := h.mustRun("--json", "snapshot", "apply", file, "--yes")
	equal(t, "the import after it", h.one(again.stdout, "result")["summary"], "snapshot applied: 1 skill added, 1 skill already up to date")
}

// TestPlaceInto: an import places a skill in each detected configuration
// the snapshot names, but in none whose client sees it already: one that
// reads the library, and one that reads the skills directory of another
// configuration it is placed in, as a client may read Claude Code's.
func TestPlaceInto(t *testing.T) {
	t.Parallel()
	claude, cursor := placeTarget{id: "claude-code", dir: "/h/.claude/skills"}, placeTarget{id: "cursor", dir: "/h/.cursor/skills"}
	codex := placeTarget{id: "codex", dir: "/h/.agents/skills", atLibrary: true}
	r := &applyRun{
		targets: []placeTarget{claude, codex, cursor},
		reads:   map[string][]string{"cursor": {cursor.dir, claude.dir}, "claude-code": {claude.dir}, "codex": {codex.dir}},
	}
	for _, tc := range []struct {
		want []string
		into string
	}{
		{[]string{"claude-code", "codex", "cursor"}, "claude-code"},
		{[]string{"codex", "cursor"}, "cursor"},
		{[]string{"claude-code", "gemini-cli"}, "claude-code"},
		{[]string{"codex"}, ""},
		{[]string{}, ""},
	} {
		equal(t, strings.Join(tc.want, ","), strings.Join(targetIDs(r.placeInto(tc.want)), ","), tc.into)
	}
}

// TestImportAsksBeforeItWrites: the settings are what only this machine
// decides, so replacing them is never the default answer. Where the
// command cannot ask it refuses, and --yes is how the desktop app and a
// script say yes.
func TestImportAsksBeforeItWrites(t *testing.T) {
	t.Parallel()
	_, file := plainExport(t)
	to := newHarness(t)
	to.build(t, fixture{dirs: []string{".claude"}})
	equal(t, "label", to.run("config", "set", "label", "keep-me").exit, 0)
	before := readText(t, home.SettingsPath(to.agentx))

	// Neither stream is a terminal here, which is every script and the
	// desktop app; the answer names the flag that says yes.
	out := to.run("snapshot", "apply", file)
	equal(t, "exit", out.exit, 6)
	contains(t, "stderr", out.stderr, "no terminal to confirm at")
	contains(t, "stderr", out.stderr, "--yes")
	equal(t, "the settings", readText(t, home.SettingsPath(to.agentx)), before)

	// In JSON mode the question could not be asked either way: stdout
	// carries events alone.
	js := to.run("--json", "snapshot", "apply", file)
	equal(t, "exit", js.exit, 6)
	equal(t, "code", to.events(js.stdout)[0]["code"], "refused")
	equal(t, "the settings", readText(t, home.SettingsPath(to.agentx)), before)

	equal(t, "with --yes", to.run("snapshot", "apply", file, "--yes").exit, 0)
	if readText(t, home.SettingsPath(to.agentx)) == before {
		t.Error("--yes changed nothing")
	}
}

// TestImportOfAPartialSnapshot: a writer other than export may write a
// snapshot of the settings, names, sources and placements alone. An import
// replaces the settings and installs the latest version of each skill it
// lists, in the configurations it names. It asks first, and refuses where
// it cannot ask.
func TestImportOfAPartialSnapshot(t *testing.T) {
	t.Parallel()
	to, s := installHarness(t)
	to.mustRun("config", "set", "label", "old-label")
	file := to.exportPath("partial.json")
	writeFile(t, file, `{"schema_version": 2, "settings": {"schema_version": 1, "label": "new-label"}, "skills": [{"name": "alpha",
		"source": "`+s.url+`", "subpath": "skills/alpha", "placements": ["claude-code"]}]}`)

	refused := to.run("snapshot", "apply", file)
	equal(t, "without --yes", refused.exit, 6)
	contains(t, "stderr", refused.stderr, "importing replaces the settings in "+home.SettingsPath(to.agentx)+
		" and installs, updates and places the skills of "+file+", and there is no terminal to confirm at")

	out := to.mustRun("snapshot", "apply", file, "--yes")
	contains(t, "stdout", out.stdout, "Skills added (1)\n  alpha  Claude Code, Codex, Gemini CLI\n")
	equal(t, "the label", strings.TrimSpace(to.mustRun("config", "get", "label").stdout), "new-label")
}

// soundSnapshot is a snapshot agentx would write, with one sound entry,
// which each case of the refusal tests below changes in one place.
const soundSnapshot = `{"schema_version": 2,
 "machine": {"id": "0123456789abcdef0123456789abcdef", "label": "first-laptop"},
 "settings": {"schema_version": 1, "label": "first-laptop", "accept_operations": false,
  "ignore_system_files": true, "disabled_configurations": [], "sources": [], "copy_mode": {}},
 "configurations": [{"id": "claude-code", "client": "claude-code", "name": "Claude Code", "enabled": true, "reads_library": false}],
 "skills": [{"name": "alpha", "kind": "managed", "commit": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "source": "https://github.com/example/skills", "subpath": "skills/alpha",
  "source_hash": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc", "placements": ["claude-code"]}],
 "mcp_servers": [], "plugins": []}
`

// importToken is a credential that would be unmistakable in a settings
// file, an event or an export if any of them ever carried one.
const importToken = "ghp_NotARealTokenJustForThisTest"

// editedSound is soundSnapshot with one thing changed.
func editedSound(t *testing.T, change func(doc map[string]any)) string {
	t.Helper()
	var doc map[string]any
	if err := json.Unmarshal([]byte(soundSnapshot), &doc); err != nil {
		t.Fatal(err)
	}
	change(doc)
	b, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// TestReadExportRefusesWhatAgentxWouldNotWrite: a snapshot is a file from
// somewhere else, so every shape of broken one is refused by readExport,
// before the lock and before any write, and the refusal repeats no
// credential the snapshot carried. A partial snapshot, with only settings,
// names, sources and placements, is not broken; one with no settings is.
// The export document of version 1 an earlier agentx wrote is refused as
// any other version is.
// TestValidSettingsCoversEveryFieldOfTheSettings holds every field of the
// settings to a check here.
func TestReadExportRefusesWhatAgentxWouldNotWrite(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	write := func(name, content string) string {
		path := filepath.Join(dir, strings.ReplaceAll(name, " ", "-")+".json")
		writeFile(t, path, content)
		return path
	}
	for name, content := range map[string]string{
		"sound": soundSnapshot,
		"partial": `{"schema_version": 2, "settings": {"schema_version": 1}, "skills": [
			{"name": "alpha", "source": "https://github.com/example/skills", "subpath": "skills/alpha", "placements": ["claude-code", "cursor"]},
			{"name": "notes", "placements": []},
			{"name": "mine", "kind": "unmanaged", "placements": ["claude-code"]}]}`,
	} {
		snap, err := readExport(write(name, content))
		if err != nil {
			t.Fatalf("the %s snapshot is refused: %v", name, err)
		}
		if name == "partial" && (!snap.Settings.IgnoreSystemFiles || snap.Skills[0].Kind != "managed" || len(snap.Skills[1].Placements) != 0) {
			t.Errorf("the partial snapshot reads as %+v", snap)
		}
	}
	edited := func(change func(map[string]any)) string { return editedSound(t, change) }
	// hubSkill turns the record into a hub skill, a fork of
	// alpha, with no hub set: no source, and the upstream fields
	// in place of the source's.
	hubSkill := func(record map[string]any) {
		delete(record, "source")
		delete(record, "subpath")
		record["upstream"] = "https://github.com/example/skills"
		record["upstream_subpath"] = "skills/alpha"
	}
	hubWith := func(key string, value any) string {
		return edited(func(doc map[string]any) {
			record := doc["skills"].([]any)[0].(map[string]any)
			hubSkill(record)
			if key != "" {
				record[key] = value
			}
		})
	}
	if _, err := readExport(write("sound fork", hubWith("", nil))); err != nil {
		t.Fatalf("the sound document of a forked skill is refused: %v", err)
	}
	settingsWith := func(key string, value any) string {
		return edited(func(doc map[string]any) { doc["settings"].(map[string]any)[key] = value })
	}
	recordWith := func(key string, value any) string {
		return edited(func(doc map[string]any) { doc["skills"].([]any)[0].(map[string]any)[key] = value })
	}
	credentialed := "https://user:" + importToken + "@github.com/example/skills"
	for _, tc := range []struct{ name, content, says string }{
		{"empty", "", "not an agentx snapshot"},
		{"not json", "{ not json", "not an agentx snapshot"},
		{"truncated", soundSnapshot[:len(soundSnapshot)/2], "not an agentx snapshot"},
		{"trailing rubbish", soundSnapshot + "}", "not an agentx snapshot"},
		{"no version", `{"settings":{},"skills":[]}`, "carries no schema_version"},
		{"settings of JSON null", edited(func(doc map[string]any) { doc["settings"] = nil }), "carries no settings"},
		{"a later version", edited(func(doc map[string]any) { doc["schema_version"] = 5 }), "schema version 5, and this agentx reads version 4"},
		{"the export document of version 1", edited(func(doc map[string]any) { doc["schema_version"] = 1 }), "schema version 1, and this agentx reads version 4"},
		{"a field agentx does not know", edited(func(doc map[string]any) { doc["inventory"] = map[string]any{} }), "not an agentx snapshot"},
		{"a server field agentx does not know", edited(func(doc map[string]any) {
			doc["mcp_servers"] = []any{map[string]any{"name": "s", "physical_id": "x"}}
		}), "not an agentx snapshot"},
		{"later settings", settingsWith("schema_version", 2), "schema_version is 2"},
		{"a settings field agentx does not know", settingsWith("secrets", "x"), "not an agentx snapshot"},
		{"a label of two lines", settingsWith("label", "one\ntwo"), "one non-empty line"},
		{"an entry of another kind", recordWith("kind", "fork"), "the kind of alpha is neither managed nor unmanaged"},
		{"an unmanaged entry with a source", recordWith("kind", "unmanaged"), "unmanaged, which has no source and no version"},
		{"an entry with no placements", edited(func(doc map[string]any) {
			delete(doc["skills"].([]any)[0].(map[string]any), "placements")
		}), "lists no placements"},
		{"placements out of order", recordWith("placements", []any{"cursor", "claude-code"}), "must be sorted"},
		{"a placement that is no configuration", recordWith("placements", []any{"\u001b[31mcursor"}), "not a configuration id"},
		{"an entry that follows with a base", edited(func(doc map[string]any) {
			delete(doc["skills"].([]any)[0].(map[string]any), "commit")
		}), "follows the latest version"},
		{"an entry that follows with no folder", edited(func(doc map[string]any) {
			e := doc["skills"].([]any)[0].(map[string]any)
			for _, key := range []string{"commit", "source_hash", "subpath"} {
				delete(e, key)
			}
		}), "not its folder in it"},
		{"an entry that follows from a URL that is no source", edited(func(doc map[string]any) {
			e := doc["skills"].([]any)[0].(map[string]any)
			for _, key := range []string{"commit", "source_hash"} {
				delete(e, key)
			}
			e["source"] = credentialed
		}), "canonical URL of a source"},
		{"a fork id on a shared source's entry", recordWith("fork_id", "0b3f6c9e-2d4a-4f1e-9a7b-1c2d3e4f5a6b"), "only hub skills have"},
		{"a fork id that is not one", hubWith("fork_id", "nonsense"), "not one"},
		{"a hub skill with a subpath", edited(func(doc map[string]any) {
			delete(doc["skills"].([]any)[0].(map[string]any), "source")
		}), "and hub skills have no subpath"},
		{"a record of a shared source with an upstream", recordWith("upstream", "https://github.com/example/other"), "only hub skills have"},
		{"a record with no commit", recordWith("commit", "HEAD"), "does not name the commit"},
		{"a record with a bad hash", recordWith("source_hash", "nonsense"), "one upstream version"},
		{"a hub skill with a bad hash", hubWith("source_hash", "nonsense"), "one upstream version"},
		{"a record that walks out", recordWith("name", "../evil"), "not a name the library and a branch can both hold"},
		{"a record named for a nested branch", recordWith("name", "nested/deeper"), "not a name the library and a branch can both hold"},
		{"a record given twice", edited(func(doc map[string]any) {
			skills := doc["skills"].([]any)
			doc["skills"] = []any{skills[0], skills[0]}
		}), "is listed twice"},

		// Every field of a source entry. url is the one a reader would
		// think of; alias is a second URL of the same source that nothing
		// else in the CLI writes, so an import is the only route a string
		// reaches it by; pin is a ref this machine hands to git, and
		// last_fetched is a date agentx wrote.
		{"a source carrying a token", settingsWith("sources", []any{map[string]any{"url": credentialed}}), "canonical URL"},
		{"a source with a subpath", settingsWith("sources", []any{map[string]any{"url": "https://github.com/example/skills/tools"}}), "canonical URL"},
		{"an alias carrying a token", settingsWith("sources", []any{map[string]any{
			"url": "https://github.com/example/skills", "alias": credentialed,
		}}), "canonical URL"},
		{"an alias with a subpath", settingsWith("sources", []any{map[string]any{
			"url": "https://github.com/example/skills", "alias": "https://github.com/example/skills-old/tools",
		}}), "canonical URL"},
		{"a source with no url", settingsWith("sources", []any{map[string]any{
			"alias": "https://github.com/example/skills",
		}}), "not a source URL"},
		{"an alias that is not a URL", settingsWith("sources", []any{map[string]any{
			"url": "https://github.com/example/skills", "alias": "not a url at all",
		}}), "not a source URL"},
		{"a pin git refuses", settingsWith("sources", []any{map[string]any{
			"url": "https://github.com/example/skills", "pin": "main:refs/heads/skills/EVIL",
		}}), "not a ref git accepts"},
		{"a pin with a newline", settingsWith("sources", []any{map[string]any{
			"url": "https://github.com/example/skills", "pin": "main\nINJECTED",
		}}), "not a ref git accepts"},
		{"a pin that reads as an option", settingsWith("sources", []any{map[string]any{
			"url": "https://github.com/example/skills", "pin": "--upload-pack=touch",
		}}), "not a ref git accepts"},
		{"a last_fetched that is not a date", settingsWith("sources", []any{map[string]any{
			"url": "https://github.com/example/skills", "last_fetched": "whenever",
		}}), "RFC 3339 in UTC"},
		{"a last_fetched that is not in UTC", settingsWith("sources", []any{map[string]any{
			"url": "https://github.com/example/skills", "last_fetched": "2026-09-18T12:00:00+02:00",
		}}), "RFC 3339 in UTC"},
		{"one source twice", settingsWith("sources", []any{
			map[string]any{"url": "https://github.com/example/skills"},
			map[string]any{"url": "https://github.com/example/skills", "pin": "v1"},
		}), "is listed twice"},
		{"sources out of order", settingsWith("sources", []any{
			map[string]any{"url": "https://github.com/example/skills"},
			map[string]any{"url": "https://github.com/example/alpha"},
		}), "sorted by url"},

		// disabled_configurations holds ids config disable wrote, which
		// are slugs of the client registry and nothing else.
		{"a disabled configuration carrying an escape", settingsWith("disabled_configurations",
			[]any{"\u001b[31mcursor"}), "not a configuration id"},
		{"a disabled configuration of ten thousand characters", settingsWith("disabled_configurations",
			[]any{strings.Repeat("a", 10000)}), "not a configuration id"},
		{"a configuration disabled twice", settingsWith("disabled_configurations",
			[]any{"cursor", "cursor"}), "disabled twice"},
		{"disabled configurations out of order", settingsWith("disabled_configurations",
			[]any{"cursor", "codex"}), "must be sorted"},
		// copy_configurations, which config placement writes, is held to the
		// same rule.
		{"a copy configuration carrying an escape", settingsWith("copy_configurations",
			[]any{"\u001b[31mcursor"}), "copy_configurations holds"},
		{"a configuration that places copies twice", settingsWith("copy_configurations",
			[]any{"cursor", "cursor"}), "places copies twice"},

		// copy_mode is kept as raw JSON so that a write never loses it,
		// which is also why a spelling agentx would not write is kept for
		// good once it is imported.
		{"a copy mode that is not one", settingsWith("copy_mode", []any{"alpha"}), "copy_mode"},
		{"a copy mode of JSON null", settingsWith("copy_mode", nil), "the way agentx writes it"},
		{"a copy mode with a key twice", edited(func(doc map[string]any) {
			doc["settings"].(map[string]any)["copy_mode"] = json.RawMessage(`{"alpha":["cursor"],"alpha":["codex"]}`)
		}), "the way agentx writes it"},
		{"a copy mode out of order", edited(func(doc map[string]any) {
			doc["settings"].(map[string]any)["copy_mode"] = json.RawMessage(`{"beta":["cursor"],"alpha":["codex"]}`)
		}), "the way agentx writes it"},
		{"a copy mode with no configuration", settingsWith("copy_mode",
			map[string]any{"alpha": []any{}}), "which agentx removes rather than writes"},
		{"a copy mode of a name the library cannot hold", settingsWith("copy_mode",
			map[string]any{"../evil": []any{"cursor"}}), "no name a skill of the library has"},
		{"a copy mode to something that is no configuration", settingsWith("copy_mode",
			map[string]any{"alpha": []any{"\u001b[31mcursor"}}), "not a configuration id"},

		// The label, which config set label cannot make this long because
		// its argument is bounded by ARG_MAX, and an import can.
		{"a label carrying an escape", settingsWith("label", "\u001b[31mred"), "no control character"},
		{"a label of a thousand characters", settingsWith("label", strings.Repeat("l", 1000)), "at most 256 bytes"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := readExport(write(tc.name, tc.content))
			var f *failure
			if !errors.As(err, &f) || f.status != exitRefused {
				t.Fatalf("readExport = %v, want a refusal", err)
			}
			contains(t, "the refusal", f.message, tc.says)
			// The refusal names the URL it parsed to, never what it was given.
			if said := f.message + f.hint; strings.Contains(said, importToken) || strings.Contains(said, "user:") {
				t.Errorf("the refusal repeated the credential: %q", said)
			}
		})
	}
}

// TestImportRefusesADocumentItCannotRead is readExport's refusal as the
// command answers it: exit 6, the reason on stderr, no credential of the
// document anywhere, and the settings on disk untouched whichever it was.
func TestImportRefusesADocumentItCannotRead(t *testing.T) {
	t.Parallel()
	to := newHarness(t)
	to.build(t, fixture{dirs: []string{".claude"}})
	equal(t, "label", to.run("config", "set", "label", "keep-me").exit, 0)
	before := readText(t, home.SettingsPath(to.agentx))

	for _, tc := range []struct {
		name, content string
		says          string
	}{
		{"not json", "{ not json", "not an agentx snapshot"},
		{"a snapshot with no settings", editedSound(t, func(doc map[string]any) { delete(doc, "settings") }), "is not an agentx snapshot: it carries no settings"},
		{"settings agentx would not write", editedSound(t, func(doc map[string]any) {
			doc["settings"].(map[string]any)["sources"] = []any{map[string]any{"url": "https://user:" + importToken + "@github.com/example/skills"}}
		}), "must be stored as the canonical URL of a source alone"},
		// An entry of any kind but managed and unmanaged is no entry agentx
		// writes, so it is refused.
		{"an entry agentx cannot read", editedSound(t, func(doc map[string]any) {
			doc["skills"].([]any)[0].(map[string]any)["kind"] = lineage.KindFork
		}), "the kind of alpha is neither managed nor unmanaged"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			file := to.exportPath(strings.ReplaceAll(tc.name, " ", "-") + ".json")
			writeFile(t, file, tc.content)
			out := to.run("snapshot", "apply", file, "--yes")
			equal(t, "exit", out.exit, 6)
			contains(t, "stderr", out.stderr, tc.says)
			if strings.Contains(out.stdout+out.stderr, importToken) {
				t.Errorf("the refusal repeated the credential:\n%s%s", out.stdout, out.stderr)
			}
			equal(t, "the settings", readText(t, home.SettingsPath(to.agentx)), before)
		})
	}

	t.Run("a file that is not there", func(t *testing.T) {
		out := to.run("snapshot", "apply", to.exportPath("nothing.json"), "--yes")
		equal(t, "exit", out.exit, 5)
		contains(t, "stderr", out.stderr, "does not exist")
		equal(t, "the settings", readText(t, home.SettingsPath(to.agentx)), before)
	})

	// The sound document still imports after all of that, so the refusals
	// were about the documents and not about the machine.
	good := to.exportPath("sound.json")
	writeFile(t, good, soundSnapshot)
	snap, err := readExport(good)
	if err != nil {
		t.Fatalf("the sound snapshot is refused: %v", err)
	}
	equal(t, "its placements", fmt.Sprint(snap.Skills[0].Placements), "[claude-code]")
}

// TestImportListsWhatTheStoreHas: each import_skill event says what
// this machine's store held of the skill before the run, which it
// holds, is missing, or holds at another version, beside what the import
// did about it.
func TestImportListsWhatTheStoreHas(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	other := h.newSourceRepo("third", true)
	other.skill("tools/gamma", "gamma", "The third skill", nil)
	other.commit("one skill")
	equal(t, "source add", h.run("source", "add", other.url).exit, 0)
	equal(t, "add", h.run("skill", "add", s.url, "--all").exit, 0)
	equal(t, "add gamma", h.run("skill", "add", other.url).exit, 0)

	file := h.exportSnapshot("export")

	// beta's branch moves to another commit, and gamma leaves the machine.
	alpha := h.storeGit("rev-parse", "refs/heads/managed/alpha")
	h.storeGit("update-ref", "refs/heads/managed/beta", alpha)
	equal(t, "remove", h.run("skill", "remove", "gamma").exit, 0)

	out := h.run("--json", "snapshot", "apply", file, "--yes")
	equal(t, "exit", out.exit, 0)
	types := h.types(h.events(out.stdout))
	want := "settings,import_skill,import_skill,import_skill,result"
	if strings.Join(types, ",") != want {
		t.Errorf("events = %v, want %v\n%s", types, want, out.stdout)
	}
	states := map[string]jsonEvent{}
	for _, e := range h.eventsOfType(out.stdout, "import_skill") {
		states[e["name"].(string)] = e
	}
	equal(t, "alpha", states["alpha"]["state"], "present")
	equal(t, "beta", states["beta"]["state"], "different")
	equal(t, "gamma", states["gamma"]["state"], "missing")
	equal(t, "beta's local commit", states["beta"]["local_commit"], alpha)
	equal(t, "alpha's action", states["alpha"]["action"], importKept)
	equal(t, "gamma's action", states["gamma"]["action"], importInstalled)
	// beta's branch names alpha's version, which is no version of beta.
	equal(t, "beta's action", states["beta"]["action"], importSkipped)
	contains(t, "beta's reason", states["beta"]["reason"].(string), "beta on this machine comes from another source or folder than the one the snapshot names")
	equal(t, "summary", h.one(out.stdout, "result")["summary"],
		"snapshot applied: 1 skill added, 1 skill skipped, 1 skill already up to date")
}

// TestRestoreStates: a record is looked up in the namespace it belongs in,
// hub skills, with the hub or no source at all, under
// skills/, and a shared source's under managed/. A branch of the name
// decides the state whatever the hub holds, and the remote's
// branch stands in only for a hub skill the store holds
// no branch of, never for a shared source's.
func TestRestoreStates(t *testing.T) {
	t.Parallel()
	const hub, shared = "https://github.com/me/skills", "https://github.com/example/skills"
	fork := func(commit string) lineage.Record { return lineage.Record{Kind: lineage.KindFork, Commit: commit} }
	managed := func(commit string) lineage.Record { return lineage.Record{Kind: lineage.KindManaged, Commit: commit} }
	cases := []struct {
		name    string
		kind    string
		commit  string
		source  string
		hub     string
		records map[string]lineage.Record
		remote  map[string]string
		want    string
		local   string
	}{
		{"own, local branch only", "", "c1", hub, hub, map[string]lineage.Record{"notes": fork("c1")}, nil, restorePresent, "c1"},
		{"own with no source", "", "c1", "", "", map[string]lineage.Record{"notes": fork("c1")}, nil, restorePresent, "c1"},
		{"own, remote branch at its commit", "", "c1", hub, hub, nil, map[string]string{"notes": "c1"}, restorePresent, "c1"},
		{"own, remote branch at another commit", "", "c1", hub, hub, nil, map[string]string{"notes": "c2"}, restoreDifferent, "c2"},
		{"own, the local branch decides", "", "c1", hub, hub, map[string]lineage.Record{"notes": fork("c2")}, map[string]string{"notes": "c1"}, restoreDifferent, "c2"},
		{"own, held as a shared source's", "", "c1", hub, hub, map[string]lineage.Record{"notes": managed("c1")}, nil, restoreDifferent, "c1"},
		{"own that follows, at any commit", "", "", hub, hub, map[string]lineage.Record{"notes": fork("c2")}, nil, restorePresent, "c2"},
		{"shared, its import branch", "", "c1", shared, hub, map[string]lineage.Record{"notes": managed("c1")}, nil, restorePresent, "c1"},
		{"shared, held as a hub skill", "", "c1", shared, hub, map[string]lineage.Record{"notes": fork("c1")}, nil, restoreDifferent, "c1"},
		{"shared, not matched against the remote", "", "c1", shared, hub, nil, map[string]string{"notes": "c1"}, restoreMissing, ""},
		{"shared that follows, held as a hub skill", "", "", shared, hub, map[string]lineage.Record{"notes": fork("c2")}, nil, restoreDifferent, "c2"},
		{"the hub's URL with no hub set", "", "c1", hub, "", nil, map[string]string{"notes": "c1"}, restoreMissing, ""},
		{"neither", "", "c1", hub, hub, nil, nil, restoreMissing, ""},
		{"unmanaged, not matched against the remote", lineage.KindUnmanaged, "", "", hub, nil, map[string]string{"notes": "c1"}, restoreMissing, ""},
		{"unmanaged, a branch of its name", lineage.KindUnmanaged, "", "", hub, map[string]lineage.Record{"notes": fork("c1")}, nil, restoreDifferent, "c1"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			got := restoreStates([]snapshotSkill{{Name: "notes", Kind: c.kind, Commit: c.commit, Source: c.source}}, c.records, c.remote, c.hub)
			equal(t, "state", got[0].State, c.want)
			equal(t, "local commit", got[0].LocalCommit, c.local)
		})
	}
}

// TestHubRepository is when a source names the repository of the
// hub: by its repository, over HTTPS and over SSH alike, and
// never through a host alias, since a snapshot is read with no SSH
// configuration. An entry of hub skills is one whose source does, so
// a snapshot written where the hub is an SSH URL reads the same
// on the cloud machine, which reaches it over HTTPS.
func TestHubRepository(t *testing.T) {
	t.Parallel()
	const hub = "https://github.com/me/agentx-hub"
	for _, c := range []struct {
		url, hub string
		want     bool
	}{
		{hub, hub, true},
		{"ssh://git@github.com/me/agentx-hub", hub, true},
		{"git@github.com:me/agentx-hub.git", hub, true},
		{hub, "ssh://git@github.com:22/me/agentx-hub", true},
		{"ssh://git@ssh.github.com:443/me/agentx-hub", hub, true},
		{"ssh://git@github-work/me/agentx-hub", hub, false},
		{"https://gitlab.com/me/agentx-hub", hub, false},
		{"https://github.com/me/agentx-skills", hub, false},
		{"file:///srv/me/agentx-hub", "ssh://git@host/srv/me/agentx-hub", false},
		{hub, "", false},
		{"", "", false},
	} {
		equal(t, c.url+" names the repository of "+c.hub, hubRepository(c.url, c.hub), c.want)
		e := snapshotSkill{Name: "notes", Kind: lineage.KindManaged, Source: c.url}
		equal(t, c.url+" is a hub skill against "+c.hub, hubRecord(e, c.hub), c.want || c.url == "")
	}
}

// TestKeepHubRemote: settings an import writes keep this machine's
// hub, its URL and what it found it can do there, when theirs
// names the same repository, and keep their own otherwise.
func TestKeepHubRemote(t *testing.T) {
	t.Parallel()
	const shared = "https://github.com/acme/skills"
	cloud := home.Source{URL: "https://github.com/me/agentx-hub", Hub: true, Access: home.AccessReadOnly, AccessChecked: "2026-10-02T10:00:00Z"}
	here := home.Settings{Sources: []home.Source{cloud}}
	for _, c := range []struct {
		name, theirs, want string
	}{
		{"its SSH URL", "ssh://git@github.com/me/agentx-hub", cloud.URL},
		{"its own URL", cloud.URL, cloud.URL},
		{"another repository", "ssh://git@github.com/me/other-hub", "ssh://git@github.com/me/other-hub"},
		{"a host alias", "ssh://git@github-work/me/agentx-hub", "ssh://git@github-work/me/agentx-hub"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			s := home.Settings{Sources: []home.Source{{URL: shared}, {URL: c.theirs, Hub: true}}}
			sort.Slice(s.Sources, func(i, j int) bool { return s.Sources[i].URL < s.Sources[j].URL })
			keepHubRemote(&s, here)
			entry, _ := hubEntry(s)
			equal(t, "the hub", entry.URL, c.want)
			if c.want == cloud.URL {
				equal(t, "its access", entry.Access, cloud.Access)
			} else {
				equal(t, "its access", entry.Access, "")
			}
			if !slices.IsSortedFunc(s.Sources, func(a, b home.Source) int { return strings.Compare(a.URL, b.URL) }) {
				t.Errorf("the sources are not sorted: %v", s.Sources)
			}
			if why := sourcesRefusal(s.Sources, nil); why != "" {
				t.Errorf("the settings would be refused: %s", why)
			}
		})
	}
}

// TestImportOntoAMachineWithNoStore: everything the export lists is
// missing, and the repo is not created to find that out, also when the
// machine's settings name a hub, as an earlier import leaves
// them, since no fetch of it has happened there yet.
func TestImportOntoAMachineWithNoStore(t *testing.T) {
	t.Parallel()
	_, file := plainExport(t)
	to := newHarness(t)
	to.build(t, fixture{dirs: []string{".claude"}})
	for _, settings := range []string{"no hub", "a hub"} {
		if settings == "a hub" {
			s, err := home.LoadSettings(to.agentx)
			if err != nil {
				t.Fatal(err)
			}
			s.Sources = append(s.Sources, home.Source{URL: "https://github.com/example/forks", Hub: true})
			if err := home.SaveSettings(to.agentx, s); err != nil {
				t.Fatal(err)
			}
		}
		out := to.run("--json", "snapshot", "apply", file, "--yes")
		equal(t, settings+": exit", out.exit, 0)
		skills := to.eventsOfType(out.stdout, "import_skill")
		equal(t, settings+": skills", len(skills), 1)
		for _, e := range skills {
			equal(t, settings+": "+e["name"].(string)+" state", e["state"], "missing")
		}
		if _, err := os.Stat(filepath.Join(to.agentx, "store.git")); err == nil {
			t.Errorf("%s: the import created a store", settings)
		}
	}
}

// TestImportReadsTheAnswer is the question itself: yes in the forms a
// person types it, and everything else, an empty line and a stream that
// ends included, left as a refusal that changes nothing.
func TestImportReadsTheAnswer(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		answer string
		yes    bool
	}{
		{"y\n", true}, {"Y\n", true}, {"yes\n", true}, {"  YES  \n", true}, {"y", true},
		{"\n", false}, {"", false}, {"n\n", false}, {"no\n", false}, {"why not\n", false},
	} {
		var stdout, stderr bytes.Buffer
		inv := &invocation{
			env:  map[string]string{},
			out:  &writer{stdout: &stdout, stderr: &stderr, env: map[string]string{}},
			dirs: home.Dirs{Home: filepath.Join("tmp", "agentx")},
		}
		doc := snapshot{Machine: &exportMachine{Label: "first-laptop"}, Settings: home.Settings{}, Skills: make([]snapshotSkill, 2)}
		err := inv.askToImport("export.json", doc, strings.NewReader(tc.answer))
		if (err == nil) != tc.yes {
			t.Errorf("the answer %q gave %v, want yes = %v", tc.answer, err, tc.yes)
		}
		contains(t, "the question", stdout.String(),
			"Replace the settings in "+filepath.Join("tmp", "agentx", "settings.json")+
				" with those of first-laptop from export.json, and install, update and place its 2 skills? [y/N] ")
		if err != nil {
			var f *failure
			if !errors.As(err, &f) || f.status != exitRefused {
				t.Errorf("a declined import gave %v, want a refusal", err)
			}
		}
	}
}

// TestImportFillsInWhatADocumentLeavesOut: a document is not a settings
// file, and one that leaves out what agentx always writes is written as
// agentx writes settings rather than through, so the file on disk is one
// every command reads the same way.
func TestImportFillsInWhatADocumentLeavesOut(t *testing.T) {
	t.Parallel()
	to := newHarness(t)
	to.build(t, fixture{dirs: []string{".claude"}})
	file := to.exportPath("minimal.json")
	writeFile(t, file, `{"schema_version":2,"machine":{"id":"0123456789abcdef0123456789abcdef","label":"other"},`+
		`"settings":{"schema_version":1},"skills":[]}`)

	out := to.run("snapshot", "apply", file, "--yes")
	equal(t, "exit", out.exit, 0)
	contains(t, "stdout", out.stdout, "✓ Snapshot applied\n\nAgents enabled\n")
	equal(t, "the settings", readText(t, home.SettingsPath(to.agentx)), `{
  "schema_version": 1,
  "accept_operations": false,
  "ignore_system_files": true,
  "disabled_configurations": [],
  "copy_configurations": [],
  "sources": [],
  "copy_mode": {}
}
`)
	equal(t, "config list", to.run("config", "list").exit, 0)
	js := to.run("--json", "snapshot", "apply", file, "--yes")
	equal(t, "summary", to.one(js.stdout, "result")["summary"],
		"snapshot applied")
}

// TestImportSaysWhyWithoutEchoingTheDocument: the reason a document was
// refused quotes it – a field name, a character – and a document comes from
// another machine, so what it holds is sanitised before it is printed and
// no escape sequence of its reaches the terminal.
func TestImportSaysWhyWithoutEchoingTheDocument(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	file := h.exportPath("evil.json")
	writeFile(t, file, "{\"schema_version\": 2, \"\\u001b[31mred\\r\": 1}")

	out := h.run("snapshot", "apply", file, "--yes")
	equal(t, "exit", out.exit, 6)
	contains(t, "stderr", out.stderr, "not an agentx snapshot")
	if strings.ContainsAny(out.stderr, "\x1b\r") {
		t.Errorf("the refusal carried a control character from the document: %q", out.stderr)
	}
}

// TestValidSettingsCoversEveryFieldOfTheSettings is the guard on the audit
// rather than on one bug: an import is the only route by which a string
// somebody else chose reaches the settings file, so a field added to the
// settings later must either be checked by validSettings or be one whose
// JSON type is the whole of its domain. The field names are read by
// reflection, so adding one and leaving it unchecked fails here rather
// than shipping a second alias.
func TestValidSettingsCoversEveryFieldOfTheSettings(t *testing.T) {
	t.Parallel()
	// Every field of the settings and of one source entry, with what holds
	// it to what agentx would write. A bool is its own whole domain: the
	// decoder refuses anything else, so there is nothing left to check.
	covered := map[string]string{
		"Settings.SchemaVersion":          "badSchemaVersion",
		"Settings.Label":                  "badLabel (validLabel, as config set label is)",
		"Settings.AcceptOperations":       "a bool: the JSON type is the whole domain",
		"Settings.IgnoreSystemFiles":      "a bool: the JSON type is the whole domain",
		"Settings.Telemetry":              "never imported: snapshot apply keeps this machine's own value",
		"Settings.DisabledConfigurations": "badDisabledConfigurations",
		"Settings.CopyConfigurations":     "badCopyConfigurations",
		"Settings.Sources":                "badSources",
		"Settings.CopyMode":               "badCopyMode",
		"Source.URL":                      "sourceRefusal, through badSourceURL",
		"Source.Alias":                    "sourceRefusal, through badSourceURL",
		"Source.Hub":                      "sourcesRefusal: on one entry at most, no shared source of its repository",
		"Source.Pin":                      "sourceRefusal, through source.ValidRef",
		"Source.Access":                   "sourceRefusal: writable, read-only or absent; an import then forgets it",
		"Source.AccessChecked":            "sourceRefusal, through fetchTime; an import then forgets it",
		"Source.DefaultBranch":            "sourceRefusal, through source.ValidRef",
		"Source.LastFetched":              "sourceRefusal, through fetchTime",
		"Source.Added":                    "sourceRefusal, through addedTime",
	}
	for _, spec := range []struct {
		kind string
		of   reflect.Type
	}{
		{"Settings", reflect.TypeOf(home.Settings{})},
		{"Source", reflect.TypeOf(home.Source{})},
	} {
		for i := range spec.of.NumField() {
			name := spec.kind + "." + spec.of.Field(i).Name
			if _, ok := covered[name]; !ok {
				t.Errorf("%s is written by an import and nothing in validSettings checks it; "+
					"check it there and name the check here", name)
			}
			delete(covered, name)
		}
	}
	for name := range covered {
		t.Errorf("%s is named as covered but is no longer a field of the settings", name)
	}
}

// TestImportRefusesADocumentNoMachineWrote bounds the file rather than
// guessing a bound for each field in it. config set label cannot write a
// hundred-megabyte label because its argument is bounded by ARG_MAX; a
// document's label is not, and the settings file it would write is read
// and written whole by every command after it, and exported again at twice
// the size.
func TestImportRefusesADocumentNoMachineWrote(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	equal(t, "label", h.run("config", "set", "label", "keep-me").exit, 0)
	before := readText(t, home.SettingsPath(h.agentx))

	file := h.exportPath("enormous.json")
	head := `{"schema_version":2,"machine":{"id":"0123456789abcdef0123456789abcdef","label":"a"},` +
		`"settings":{"schema_version":1,"label":"`
	writeFile(t, file, head+strings.Repeat("L", documentLimit)+`"},"skills":[]}`)

	out := h.run("snapshot", "apply", file, "--yes")
	equal(t, "exit", out.exit, 6)
	contains(t, "stderr", out.stderr, "is larger than")
	equal(t, "the settings", readText(t, home.SettingsPath(h.agentx)), before)

	// Under the bound the label rule is what answers, so nothing of this
	// size reaches the settings either way.
	small := h.exportPath("large-label.json")
	writeFile(t, small, head+strings.Repeat("L", 100_000)+`"},"skills":[]}`)
	out = h.run("snapshot", "apply", small, "--yes")
	equal(t, "exit", out.exit, 6)
	contains(t, "stderr", out.stderr, "at most 256 bytes")
	equal(t, "the settings", readText(t, home.SettingsPath(h.agentx)), before)
}

// TestImportAddsTheSourcesOfTheSettings: an import restores the settings
// entry of every source, and then adds each one this machine has not
// added, whether a skill of the snapshot comes from it or not, so that the
// user never adds one again by hand: here the source the skills come from,
// a pinned source no skill comes from and the hub. Each is
// added at the pin the settings hold, reported by the source event its
// add emits and a progress event of phase fetch, and a skill of each can
// be installed at once. A second import of the same snapshot finds every
// source there and fetched, and reaches no remote.
func TestImportAddsTheSourcesOfTheSettings(t *testing.T) {
	t.Parallel()
	from, _ := exportedFrom(t)
	remote := newHubRemote(t, from)
	from.setHub(remote)
	file := from.exportSnapshot("with-hub")
	exported, err := home.LoadSettings(from.agentx)
	if err != nil {
		t.Fatal(err)
	}
	i := slices.IndexFunc(exported.Sources, func(src home.Source) bool { return src.Pin != "" })
	if i < 0 || len(exported.Sources) != 3 {
		t.Fatalf("the exporting machine should have a pinned source among three: %+v", exported.Sources)
	}
	pinned := exported.Sources[i]
	pins := func(s home.Settings) map[string]string {
		m := map[string]string{}
		for _, src := range s.Sources {
			m[src.URL] = src.Pin
		}
		return m
	}

	to := newHarness(t)
	to.build(t, fixture{dirs: []string{".claude"}})
	// The importing machine reaches the sources the way the exporting one does.
	writeFile(t, filepath.Join(to.home, ".gitconfig"), readText(t, filepath.Join(from.home, ".gitconfig")))
	out := to.mustRun("--json", "snapshot", "apply", file, "--yes")
	events := to.events(out.stdout)
	equal(t, "the events", strings.Join(to.types(events), " "),
		"settings source progress source progress source progress import_skill import_skill result")
	added := map[string]jsonEvent{}
	for n, e := range to.eventsOfType(out.stdout, "progress") {
		equal(t, "progress phase", e["phase"], phaseFetch)
		equal(t, "progress current", e["current"], float64(n+1))
		equal(t, "progress total", e["total"], float64(3))
	}
	for _, e := range to.eventsOfType(out.stdout, "source") {
		added[e["url"].(string)] = e
	}
	equal(t, "the pinned source's event", added[pinned.URL]["pin"], pinned.Pin)
	equal(t, "its skills", added[pinned.URL]["skills"], float64(1))
	equal(t, "the hub's event", added["file://"+remote]["hub"], true)
	if len(added) != 3 {
		t.Errorf("the sources added are %v, want the three of the settings", added)
	}
	restored, err := home.LoadSettings(to.agentx)
	if err != nil {
		t.Fatal(err)
	}
	if got, want := pins(restored), pins(exported); !reflect.DeepEqual(got, want) {
		t.Errorf("pins after the import = %v, want %v", got, want)
	}
	if list := to.mustRun("source", "list").stdout; strings.Contains(list, "not fetched") {
		t.Errorf("a source of the settings is not fetched after the import:\n%s", list)
	}
	to.mustRun("skill", "add", pinned.URL, "--all")

	again := to.mustRun("--json", "--verbose", "snapshot", "apply", file, "--yes")
	equal(t, "fetches of the second import", fetches(again.stderr), 0)
	equal(t, "the second import's events", strings.Join(to.types(to.events(again.stdout)), " "),
		"settings import_skill import_skill result")
}

// TestImportGoesOnWhenASourceCannotBeAdded: a source of the settings that
// cannot be added is a warning with git's reason, and costs no other
// source and no skill: the import adds the others, installs the skills and
// exits 0. The add of each is taken back as source add takes it back: the
// hub leaves no remote, and a shared source, which the settings
// name, keeps the remote they want and nothing fetched. The text ends with
// the source add of each one that could not be added, with its pin, and a
// second import tries them again, with a warning and a progress event each.
// This is the one test of the whole text of an import's report.
func TestImportGoesOnWhenASourceCannotBeAdded(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "claude-code")
	other := h.newSourceRepo("other", true)
	other.skill("tools/gamma", "gamma", "The third skill", nil)
	other.commit("one skill")
	gone := t.TempDir()
	shared, hub := "file://"+filepath.Join(gone, "gone.git"), "file://"+filepath.Join(gone, "gone-hub.git")
	file := editedExport(t, h, h.exportSnapshot("export"), "unreachable.json", func(doc map[string]any) {
		settings := doc["settings"].(map[string]any)
		sources := append(settings["sources"].([]any),
			map[string]any{"url": other.url, "pin": "main"},
			map[string]any{"url": shared, "pin": "v1"},
			map[string]any{"url": hub, "hub": true})
		slices.SortFunc(sources, func(a, b any) int {
			return strings.Compare(a.(map[string]any)["url"].(string), b.(map[string]any)["url"].(string))
		})
		settings["sources"] = sources
	})

	to := newHarness(t)
	to.build(t, fixture{dirs: []string{".claude"}})
	writeFile(t, filepath.Join(to.home, ".gitconfig"), readText(t, filepath.Join(h.home, ".gitconfig")))
	out := to.run("snapshot", "apply", file, "--yes")
	equal(t, "exit", out.exit, 0)
	equal(t, "stdout", out.stdout, "✓ Snapshot applied\n\n"+
		"Skills added (1)\n  alpha  Claude Code\n\n"+
		"Sources added (2)\n  "+other.url+"\n  "+s.url+"\n\n"+
		"Sources not added (2)\n"+
		"  agentx source add "+hub+" --hub\n"+
		"  agentx source add "+shared+"#v1\n\n"+
		"Agents enabled\n  Claude Code\n")
	contains(t, "stderr", out.stderr, "warning: could not add a source of the imported settings: "+shared+": git ")
	contains(t, "stderr", out.stderr, "warning: could not add a source of the imported settings: cannot reach the hub "+hub+": ")
	if !lexists(filepath.Join(to.home, ".claude", "skills", "alpha")) {
		t.Error("alpha is not placed in claude-code")
	}

	remotes := source.Remotes(context.Background(), gitx.New(to.env, false, func(string, ...any) {}), gitx.StorePath(to.agentx))
	if r, ok := remotes[source.ID(hub)]; ok {
		t.Errorf("the hub that could not be added left a remote: %+v", r)
	}
	held := source.Remotes(context.Background(), gitx.New(to.env, false, func(string, ...any) {}), source.RepoDir(to.agentx, source.ID(shared)))
	equal(t, "the remote of the shared source not added", held[source.ID(shared)], source.RemoteOf(home.Source{URL: shared, Pin: "v1"}))
	if refs := to.agentxRefs() + to.sourceRefs(); strings.Contains(refs, source.Ref(source.ID(shared))) {
		t.Errorf("the shared source not added left refs:\n%s", refs)
	}
	restored, err := home.LoadSettings(to.agentx)
	if err != nil {
		t.Fatal(err)
	}
	for _, src := range restored.Sources {
		if (src.URL == shared || src.URL == hub) && (src.LastFetched != "" || src.Access != "") {
			t.Errorf("the settings record a fetch of %s, which could not be added: %+v", src.URL, src)
		}
	}

	again := to.run("--json", "snapshot", "apply", file, "--yes")
	equal(t, "the second import: exit", again.exit, 0)
	var warned []string
	for _, line := range strings.Split(strings.TrimSpace(again.stderr), "\n") {
		var e struct{ Type, Level, Message string }
		if json.Unmarshal([]byte(line), &e) == nil && e.Type == "log" && e.Level == levelWarn {
			warned = append(warned, e.Message)
		}
	}
	if len(warned) != 2 || !strings.HasPrefix(warned[0], "could not add a source of the imported settings: ") {
		t.Errorf("the second import warned %q, want one warning per source not added", warned)
	}
	// Each add that ended is a progress event, whether or not it added the
	// source, so the last one counts up to the total.
	equal(t, "the second import's events", strings.Join(to.types(to.events(again.stdout)), " "), "settings progress progress import_skill result")
	last := to.eventsOfType(again.stdout, "progress")[1]
	equal(t, "the last progress", fmt.Sprint(last["current"], " of ", last["total"]), "2 of 2")
}

// TestCommandsNameThePinOfASourceNeverFetched: settings can name a source
// this machine never fetched, as an import stopped before it added it
// leaves them, with no store yet. skill add and source skills of it answer
// that it was never fetched, with a source add to run
// that names the pin the settings hold: source add writes the pin its
// argument names, so a bare URL would unpin the very source the settings
// hold. This is the one test of that hint's text. Running it keeps the pin,
// and skill add then installs.
func TestCommandsNameThePinOfASourceNeverFetched(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	other := h.newSourceRepo("other", true)
	other.skill("tools/gamma", "gamma", "The third skill", nil)
	other.commit("one skill")
	editSettings(t, h, func(s *home.Settings) { s.Sources = []home.Source{{URL: other.url, Pin: "main"}} })
	pinnedArg := other.url + "#main"

	for _, args := range [][]string{
		{"skill", "add", other.url, "--all"},
		{"source", "skills", other.url},
	} {
		out := h.run(append([]string{"--json"}, args...)...)
		equal(t, args[0]+" "+args[1]+" exit", out.exit, 5)
		hint, _ := lastError(t, h.events(out.stdout))["hint"].(string)
		word, prefixed := strings.CutPrefix(hint, "run 'agentx source add ")
		word, suffixed := strings.CutSuffix(word, "' to fetch it")
		if !prefixed || !suffixed {
			t.Errorf("%s %s hint = %q, want a source add to fetch it", args[0], args[1], hint)
			continue
		}
		if got, want := shellRead(t, word, t.TempDir()), []string{pinnedArg}; !reflect.DeepEqual(got, want) {
			t.Errorf("%s %s hint names %q, want %q", args[0], args[1], got, want)
		}
	}

	h.mustRun("source", "add", pinnedArg)
	restored, err := home.LoadSettings(h.agentx)
	if err != nil {
		t.Fatal(err)
	}
	equal(t, "the pin after the hinted source add", restored.Sources[0].Pin, "main")
	h.mustRun("skill", "add", other.url, "--all")
}

// printedSourceAdds is the argument of every source add line an import
// printed, as a POSIX shell reads it back: each line's argument is run
// through sh in dir, so the test finds there whatever a line did besides
// handing its argument over.
func printedSourceAdds(t *testing.T, stdout, dir string) []string {
	t.Helper()
	var args []string
	for _, line := range strings.Split(stdout, "\n") {
		if word, ok := strings.CutPrefix(line, "  agentx source add "); ok {
			args = append(args, shellRead(t, word, dir)...)
		}
	}
	return args
}

// shellRead is what a POSIX shell reads text back as, one argument per
// element, run in dir.
func shellRead(t *testing.T, text, dir string) []string {
	t.Helper()
	cmd := exec.Command("sh", "-c", `printf '%s\n' `+text)
	cmd.Dir = dir
	b, err := cmd.Output()
	if err != nil {
		t.Errorf("sh on %q: %v", text, err)
		return nil
	}
	return strings.Split(strings.TrimSuffix(string(b), "\n"), "\n")
}

// editedExport writes a copy of the export at file with change made to it,
// next to it under name, and returns the copy's path.
func editedExport(t *testing.T, h *harness, file, name string, change func(doc map[string]any)) string {
	t.Helper()
	doc := h.readExportFile(file)
	change(doc)
	b, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	edited := h.exportPath(name)
	writeFile(t, edited, string(b))
	return edited
}

// TestImportQuotesTheSourceAddItPrints: the URL and the pin on a source add
// line, printed for a source the import could not add, come from the
// export, and a URL and a pin agentx accepts may still hold what a shell
// acts on: & ends a command, $( ) runs one and a quote opens a string.
// Pasted as printed, such a line ran a command the export chose and handed
// source add another pin. The argument is quoted for a POSIX shell, which
// reads back exactly the URL and the pin.
func TestImportQuotesTheSourceAddItPrints(t *testing.T) {
	t.Parallel()
	h, good := plainExport(t)
	file := editedExport(t, h, good, "hostile.json", func(doc map[string]any) {
		doc["settings"].(map[string]any)["sources"] = []any{
			map[string]any{"url": "https://example.com/o/a&id"},
			map[string]any{"url": "https://example.com/o/q", "pin": "it's"},
			map[string]any{"url": "https://example.com/o/r", "pin": "x$(touch${IFS}pwned)"},
		}
	})

	to := newHarness(t)
	to.build(t, fixture{dirs: []string{".claude"}})
	to.offline()
	out := to.run("snapshot", "apply", file, "--yes")
	equal(t, "exit", out.exit, 0)
	contains(t, "stdout", out.stdout, "  agentx source add 'https://example.com/o/r#x$(touch${IFS}pwned)'\n")

	dir := t.TempDir()
	want := []string{
		"https://example.com/o/a&id",
		"https://example.com/o/q#it's",
		"https://example.com/o/r#x$(touch${IFS}pwned)",
	}
	if got := printedSourceAdds(t, out.stdout, dir); !reflect.DeepEqual(got, want) {
		t.Errorf("the printed arguments read back as %q, want %q\n%s", got, want, out.stdout)
	}
	if left := entriesOf(t, dir); len(left) != 0 {
		t.Errorf("the printed lines ran a command, which left %v behind", left)
	}
}

// TestImportWithNoSkillsStillAddsTheSources: a machine that added sources
// and installed nothing exports no skill, and an import of it still adds
// its sources. Where one cannot be added its source add is listed under
// the sources not added, and its settings entry stays as the
// snapshot holds it but for what the exporting machine found it could do
// there, which this machine finds out for itself.
func TestImportWithNoSkillsStillAddsTheSources(t *testing.T) {
	t.Parallel()
	h, good := plainExport(t)
	kept := h.newSourceRepo("kept", true)
	kept.skill("tools/gamma", "gamma", "The third skill", nil)
	kept.commit("one skill")
	gone := t.TempDir()
	shared, hub := "file://"+filepath.Join(gone, "skills.git"), "file://"+filepath.Join(gone, "forks.git")
	file := editedExport(t, h, good, "sources-only.json", func(doc map[string]any) {
		doc["skills"] = []any{}
		sources := []any{
			map[string]any{"url": kept.url, "pin": "main"},
			map[string]any{"url": shared, "pin": "release",
				"access": "writable", "access_checked": "2026-10-02T10:00:00Z", "default_branch": "main"},
			map[string]any{"url": hub, "hub": true,
				"access": "read-only", "access_checked": "2026-10-02T10:00:00Z"},
		}
		slices.SortFunc(sources, func(a, b any) int {
			return strings.Compare(a.(map[string]any)["url"].(string), b.(map[string]any)["url"].(string))
		})
		doc["settings"].(map[string]any)["sources"] = sources
	})

	to := newHarness(t)
	to.build(t, fixture{dirs: []string{".claude"}})
	out := to.run("snapshot", "apply", file, "--yes")
	equal(t, "exit", out.exit, 0)
	contains(t, "stdout", out.stdout, "Sources added (1)\n  "+kept.url+"\n")
	contains(t, "stdout", out.stdout, "Sources not added (2)\n"+
		"  agentx source add "+hub+" --hub\n"+
		"  agentx source add "+shared+"#release\n")

	restored, err := home.LoadSettings(to.agentx)
	if err != nil {
		t.Fatal(err)
	}
	var notAdded []home.Source
	for _, src := range restored.Sources {
		if src.URL != kept.url {
			notAdded = append(notAdded, src)
		}
	}
	want := []home.Source{
		{URL: hub, Hub: true},
		{URL: shared, Pin: "release", DefaultBranch: "main"},
	}
	if !reflect.DeepEqual(notAdded, want) {
		t.Errorf("the imported sources not added are\n %+v\nwant\n %+v", notAdded, want)
	}
}

// A version 3 snapshot holds one signature and its tools on a server; a
// reader moves them into the server's one version, which each of its
// declarations answered with, and one never handshaken has no version.
func TestDecodeSnapshotMovesAServerSignatureIntoItsVersion(t *testing.T) {
	t.Parallel()
	doc := `{"schema_version": 3, "settings": {"schema_version": 1}, "mcp_servers": [
  {"logical_id": "server:a", "name": "github", "signature": "` + strings.Repeat("a", 64) + `",
   "tools": [{"id": "tool:x", "kind": "tool", "name": "search", "description": "Search", "hash": "1", "schema_hash": "2"}],
   "occurrences": [{"configuration": "claude-code", "command": "npx", "args": [], "env_keys": [], "url": "", "header_keys": [], "transport": "stdio"}]},
  {"name": "never", "signature": "none", "occurrences": [{"configuration": "cursor", "command": "x", "args": [], "env_keys": [], "url": "", "header_keys": [], "transport": "stdio"}]}]}`
	snap, err := decodeSnapshot("snapshot.json", []byte(doc))
	if err != nil {
		t.Fatal(err)
	}
	github, never := snap.MCPServers[0], snap.MCPServers[1]
	equal(t, "versions", len(github.Versions), 1)
	equal(t, "signature", github.Versions[0].Signature, strings.Repeat("a", 64))
	equal(t, "tools", fmt.Sprint(github.Versions[0].Tools), "[{tool:x tool search  Search 1 2}]")
	equal(t, "occurrence signature", github.Occurrences[0].Signature, strings.Repeat("a", 64))
	equal(t, "legacy cleared", github.LegacySignature+fmt.Sprint(github.LegacyTools), "[]")
	equal(t, "never versions", len(never.Versions), 0)
	equal(t, "never occurrence signature", never.Occurrences[0].Signature, "none")
	b, err := json.Marshal(snap.MCPServers)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), `"tools":[{"id":"tool:x"`) && !strings.Contains(string(b), `"versions":[{"signature"`) {
		t.Errorf("written again with its tools outside a version: %s", b)
	}
}
