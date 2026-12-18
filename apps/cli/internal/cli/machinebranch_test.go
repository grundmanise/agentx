package cli

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/testshim"
)

// machineSnapshot is what the branch of the machine id on the bare
// repository remote holds: its tip and its one file, read with plain git,
// failing the test when its tree holds anything else.
func machineSnapshot(t *testing.T, h *harness, remote, id string) (tip string, doc map[string]any, raw string) {
	t.Helper()
	ref := "refs/heads/" + gitx.MachineBranch(id)
	tip = remoteGit(t, h, remote, "rev-parse", ref)
	equal(t, "the files of "+ref, remoteGit(t, h, remote, "ls-tree", "--name-only", tip), gitx.SnapshotFile)
	raw = remoteGit(t, h, remote, "cat-file", "blob", tip+":"+gitx.SnapshotFile) + "\n"
	if err := json.Unmarshal([]byte(raw), &doc); err != nil {
		t.Fatalf("%s holds no JSON: %v\n%s", ref, err, raw)
	}
	return tip, doc, raw
}

// machineOperation is the operation the commit tip on the bare repository
// remote records in its trailers, read back with the reader agentx writes
// them against. Its id, a ULID, and its machine, h's, are checked and left
// out, so that a test compares the rest.
func machineOperation(t *testing.T, h *harness, remote, tip string) lineage.OperationTrailers {
	t.Helper()
	op, err := lineage.ParseOperation(remoteGit(t, h, remote, "log", "-1", "--format=%B", tip))
	if err != nil {
		t.Fatalf("the trailers of %s: %v", short(tip), err)
	}
	if !lineage.IsOperationID(op.ID) {
		t.Errorf("the operation id of %s is %q, not a ULID", short(tip), op.ID)
	}
	if machine, _, err := home.MachineID(t.Context(), h.agentx, h.env, nil); err != nil || op.Machine != machine {
		t.Errorf("the machine of %s is %q, want %q (%v)", short(tip), op.Machine, machine, err)
	}
	op.ID, op.Machine = "", ""
	return op
}

// TestExportToAMachineAndImportFromIt is a snapshot's round trip through
// the hub: an export to a file pushes nothing; an export naming the cloud
// machine writes the one file of a commit on machines/cloud, its event
// naming the machine and the commit and no path, and that file holds the
// skills with their placements and of the settings the hub alone: not the
// machine, its label, its other sources or its MCP servers, which the file
// holds. A second one pushes nothing. A fresh second home whose hub takes
// no push, as a read-only credential, imports it with --yes: the import
// names the branch, writes the settings and installs and places every
// skill the branch lists, in the configurations detected there.
//
// The first home reaches the hub by an SSH URL and the second, as the cloud
// machine does, by an HTTPS URL of the same repository, and can reach no
// other: alpha, a hub skill on the first, is a hub skill on the second too,
// installed from the hub, and the second keeps its own URL of the hub.
func TestExportToAMachineAndImportFromIt(t *testing.T) {
	t.Parallel()
	const overSSH, overHTTPS = "git@example.com:me/agentx-hub.git", "https://example.com/me/agentx-hub"
	a, s := installHarness(t)
	const token = "ghp-token-in-an-argument-5d1c"
	a.mustRun("config", "set", "label", "first-laptop")
	testshim.Write(t, filepath.Join(a.home, ".claude.json"), `{"mcpServers": {"github": {"command": "npx", "args": ["--token", "`+token+`"]}}}`)
	a.mustRun("skill", "add", s.url, "--all", "--to", "claude-code")
	a.mustRun("skill", "fork", "alpha")
	remote := newHubRemote(t, a)
	a.reachAs(remote, "ssh://git@example.com/me/agentx-hub")
	a.setHub(overSSH)
	a.mustRun("skill", "publish", "alpha")

	file := a.exportSnapshot("export")
	equal(t, "the remote's machine branches after an export to a file", remoteGit(t, a, remote, "for-each-ref", "refs/heads/machines/"), "")
	contains(t, "the file", readText(t, file), token)

	out := a.run("--json", "snapshot", "save", "--machine", "cloud")
	equal(t, "export --machine: exit", out.exit, 0)
	ev := a.one(out.stdout, "export")
	tip, doc, raw := machineSnapshot(t, a, remote, "cloud")
	equal(t, "export.machine", ev["machine"], "cloud")
	equal(t, "export.commit", ev["commit"], tip)
	equal(t, "export.skills", ev["skills"], float64(2))
	if _, ok := ev["path"]; ok {
		t.Errorf("an export to a machine names a path: %v", ev)
	}
	for _, leaked := range []string{token, "first-laptop", `"machine"`} {
		if strings.Contains(raw, leaked) {
			t.Errorf("the cloud snapshot carries %s:\n%s", leaked, raw)
		}
	}
	cloud := doc["settings"].(map[string]any)
	equal(t, "the cloud snapshot's sources", fmt.Sprint(cloud["sources"]), "[map[hub:true url:ssh://git@example.com/me/agentx-hub]]")
	equal(t, "its MCP servers and plugins", fmt.Sprint(doc["mcp_servers"], doc["plugins"]), "[] []")
	equal(t, "the commit's subject", remoteGit(t, a, remote, "log", "-1", "--format=%s", tip), "Save cloud snapshot")
	equal(t, "the commit's trailers", fmt.Sprintf("%+v", machineOperation(t, a, remote, tip)), fmt.Sprintf("%+v", lineage.OperationTrailers{Operation: "export"}))
	equal(t, "alpha's placements", fmt.Sprint(doc["skills"].([]any)[0].(map[string]any)["placements"]), "[claude-code codex gemini-cli]")

	again := a.run("snapshot", "save", "--machine", "cloud")
	equal(t, "export --machine again: exit", again.exit, 0)
	contains(t, "export --machine again", again.stdout, "machines/cloud on the hub holds this snapshot already, at "+short(tip)+", so nothing was pushed")
	equal(t, "the tip after the second export", remoteGit(t, a, remote, "rev-parse", "refs/heads/machines/cloud"), tip)

	b := newHarness(t)
	b.build(t, fixture{dirs: []string{".claude"}})
	b.rewrite(s)
	b.reachAs(remote, overHTTPS)
	b.setHub(overHTTPS)
	testshim.Write(t, filepath.Join(remote, "hooks", "pre-receive"), "#!/bin/sh\necho 'read only' >&2\nexit 1\n")
	out = b.run("--json", "snapshot", "apply", "--machine", "cloud", "--yes")
	equal(t, "import --machine: exit", out.exit, 0)
	var applied []string
	for _, e := range b.eventsOfType(out.stdout, "import_skill") {
		applied = append(applied, fmt.Sprint(e["name"], " ", e["action"], " ", e["placements"]))
	}
	equal(t, "the skills imported", strings.Join(applied, ", "), "alpha installed [claude-code], beta installed [claude-code]")
	equal(t, "import's summary", b.one(out.stdout, "result")["summary"], "snapshot applied: 2 skills added")
	settings, err := home.LoadSettings(b.agentx)
	if err != nil {
		t.Fatal(err)
	}
	hub, _ := hubEntry(settings)
	equal(t, "the second home's hub", hub.URL, overHTTPS)
	if _, err := b.storeGitErr("rev-parse", "--verify", "--quiet", lineage.ForkRef("alpha")); err != nil {
		t.Errorf("alpha is not a hub skill on the second home: %v", err)
	}
	for _, name := range []string{"alpha", "beta"} {
		if !lexists(filepath.Join(b.home, ".claude", "skills", name)) {
			t.Errorf("%s is not placed in claude-code on the second home", name)
		}
	}
	equal(t, "the tip after the import", remoteGit(t, a, remote, "rev-parse", "refs/heads/machines/cloud"), tip)
}

// TestSaveKeepsTheSourceCommitOfAVersion: a machine that holds a skill's
// version from another commit of its source than the one the cloud
// snapshot names saves no change, and names the new commit once the
// version changes.
func TestSaveKeepsTheSourceCommitOfAVersion(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha")
	remote := newHubRemote(t, h)
	h.setHub("file://" + remote)
	first := s.run("rev-parse", "HEAD")
	h.mustRun("snapshot", "save", "--machine", "cloud")
	tip, _, raw := machineSnapshot(t, h, remote, "cloud")
	contains(t, "the first save", raw, `"source_commit": "`+first+`"`)

	s.write("README.md", "unrelated\n")
	second := s.commit("unrelated change")
	h.mustRun("source", "fetch", s.url)
	h.mustRun("skill", "remove", "alpha")
	h.mustRun("skill", "add", s.url, "--name", "alpha")
	installs := readText(t, filepath.Join(h.agentx, "installs.json"))
	contains(t, "the commit the second install read", installs, second)
	again := h.mustRun("snapshot", "save", "--machine", "cloud")
	contains(t, "a save of the same version", again.stdout, "so nothing was pushed")
	equal(t, "the tip", remoteGit(t, h, remote, "rev-parse", "refs/heads/machines/cloud"), tip)

	s.skill("skills/alpha", "alpha", "The first skill, once more", nil)
	third := s.commit("third version")
	h.mustRun("skill", "check-updates")
	h.mustRun("skill", "update", "alpha")
	h.mustRun("snapshot", "save", "--machine", "cloud")
	_, _, raw = machineSnapshot(t, h, remote, "cloud")
	contains(t, "a save of a new version", raw, `"source_commit": "`+third+`"`)
	if strings.Contains(raw, second) {
		t.Errorf("the snapshot names the commit of no version it holds:\n%s", raw)
	}
}

// reachAs makes h's git reach the bare repository remote at url, as
// url.<base>.insteadOf does, beside every mapping h's git configuration
// holds already: a machine that reaches the hub by that URL and
// by no other.
func (h *harness) reachAs(remote, url string) {
	h.t.Helper()
	f, err := os.OpenFile(filepath.Join(h.home, ".gitconfig"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		h.t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString("[url \"file://" + remote + "\"]\n\tinsteadOf = " + url + "\n"); err != nil {
		h.t.Fatal(err)
	}
}

// TestABranchWithNoSettingsIsRefused: a machine's branch whose snapshot
// holds no settings is refused, exit code 6, by import and by place, with
// a hint that names writing the branch again rather than a file's path.
func TestABranchWithNoSettingsIsRefused(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "claude-code")
	remote := newHubRemote(t, h)
	h.setHub(remote)
	h.mustRun("skill", "place", "alpha", "--machine", "cloud")
	tip, doc, _ := machineSnapshot(t, h, remote, "cloud")
	delete(doc, "settings")
	data, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), gitx.SnapshotFile)
	if err := os.WriteFile(file, data, 0o600); err != nil {
		t.Fatal(err)
	}
	blob := remoteGit(t, h, remote, "hash-object", "-w", file)
	mktree := exec.Command("git", "-C", remote, "mktree")
	mktree.Stdin = strings.NewReader("100644 blob " + blob + "\t" + gitx.SnapshotFile + "\n")
	tree, err := mktree.Output()
	if err != nil {
		t.Fatal(err)
	}
	commit := remoteGit(t, h, remote, "-c", "user.name=t", "-c", "user.email=t@example.com",
		"commit-tree", strings.TrimSpace(string(tree)), "-p", tip, "-m", "drop the settings")
	remoteGit(t, h, remote, "update-ref", "refs/heads/"+gitx.MachineBranch("cloud"), commit)

	for _, args := range [][]string{
		{"snapshot", "apply", "--machine", "cloud", "--yes"},
		{"skill", "place", "alpha", "--machine", "cloud", "--to", "cortex"},
	} {
		out := h.run(args...)
		equal(t, strings.Join(args, " ")+": exit", out.exit, 6)
		contains(t, strings.Join(args, " ")+": its error", out.stderr, "carries no settings")
		contains(t, strings.Join(args, " ")+": its hint", out.stderr, "agentx snapshot save --machine cloud")
	}
}

// TestSkillPlaceAndRemoveOnTheCloudMachine turns a skill on and off on the
// cloud machine: an apply before the branch exists is exit code 5; place
// without --to commits its entry, which follows, in every configuration
// this machine enables, to machines/cloud, which it creates with the
// settings of a fresh home and this machine's hub by its URL alone; remove
// --from takes one out, and remove without --from deletes the entry; each
// event names the commit pushed, and nothing on this machine's disk
// changes. --from naming a universal client is refused, and so are a
// computer's id, --force, a --to no client of the registry has, --remote
// beside --machine, a file or --force beside export's, and a push over a
// branch another writer moved since it was read, with a hint to run it
// again.
func TestSkillPlaceAndRemoveOnTheCloudMachine(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "claude-code")
	remote := newHubRemote(t, h)
	h.setHub(remote)
	disk := func() []string {
		return slices.DeleteFunc(diskState(t, h), func(e string) bool {
			return strings.HasPrefix(e, gitx.StorePath(h.agentx))
		})
	}
	before := disk()

	out := h.run("snapshot", "apply", "--machine", "cloud", "--yes")
	equal(t, "apply before the branch exists: exit", out.exit, 5)
	contains(t, "its error", out.stderr, "the hub holds no machines/cloud")

	out = h.run("--json", "skill", "place", "alpha", "--machine", "cloud")
	equal(t, "place --machine: exit", out.exit, 0)
	ev := h.one(out.stdout, "machine_skill")
	tip, doc, _ := machineSnapshot(t, h, remote, "cloud")
	equal(t, "machine_skill.commit", ev["commit"], tip)
	equal(t, "machine_skill.placements", fmt.Sprint(ev["placements"]), "[claude-code codex cortex gemini-cli]")
	skills := doc["skills"].([]any)
	equal(t, "the snapshot's skills", len(skills), 1)
	entry := skills[0].(map[string]any)
	equal(t, "the entry's fields", keysOf(entry), "kind,name,placements,source,subpath")
	equal(t, "the entry's source", entry["source"], s.url)
	equal(t, "the commit's subject", remoteGit(t, h, remote, "log", "-1", "--format=%s", tip), "Place alpha in claude-code, codex, cortex, gemini-cli")
	equal(t, "the commit's trailers", fmt.Sprintf("%+v", machineOperation(t, h, remote, tip)),
		fmt.Sprintf("%+v", lineage.OperationTrailers{Operation: "place", Skill: "alpha", Configurations: []string{"claude-code", "codex", "cortex", "gemini-cli"}}))
	here, err := home.LoadSettings(h.agentx)
	if err != nil {
		t.Fatal(err)
	}
	hub, _ := hubEntry(here)
	born := doc["settings"].(map[string]any)
	equal(t, "the settings the branch is born with", fmt.Sprint(born["schema_version"], born["ignore_system_files"], born["copy_mode"]), "1 true map[]")
	sources := born["sources"].([]any)
	equal(t, "the sources it is born with", len(sources), 1)
	equal(t, "the hub entry's fields", keysOf(sources[0].(map[string]any)), "hub,url")
	equal(t, "the hub entry's URL", sources[0].(map[string]any)["url"], hub.URL)

	text := h.run("skill", "remove", "alpha", "--machine", "cloud", "--from", "cortex")
	equal(t, "remove --from: exit", text.exit, 0)
	tip, doc, _ = machineSnapshot(t, h, remote, "cloud")
	contains(t, "remove --from", text.stdout, "removed alpha from cortex on the cloud machine: pushed "+short(tip)+" to machines/cloud")
	equal(t, "the placements left", fmt.Sprint(doc["skills"].([]any)[0].(map[string]any)["placements"]), "[claude-code codex gemini-cli]")
	equal(t, "the remove's trailers", fmt.Sprintf("%+v", machineOperation(t, h, remote, tip)),
		fmt.Sprintf("%+v", lineage.OperationTrailers{Operation: "remove", Skill: "alpha", Configurations: []string{"cortex"}}))

	refused := h.run("skill", "remove", "alpha", "--machine", "cloud", "--from", "codex")
	equal(t, "remove --from a universal client: exit", refused.exit, 6)
	contains(t, "its error", refused.stderr, "codex reads the library directly, so alpha cannot be removed from it alone")
	contains(t, "its hint", refused.stderr, "agentx skill remove alpha --machine cloud")

	for _, tc := range []struct {
		args []string
		exit int
	}{
		{[]string{"skill", "place", "alpha", "--machine", strings.Repeat("a", 32)}, 1},
		{[]string{"snapshot", "save", "--machine", strings.Repeat("a", 32)}, 1},
		{[]string{"skill", "place", "alpha", "--machine", "cloud", "--force"}, 1},
		{[]string{"skill", "place", "alpha", "--machine", "cloud", "--to", "universal"}, 5},
		{[]string{"skill", "remove", "alpha", "--machine", "cloud", "--remote"}, 1},
		{[]string{"snapshot", "save", "cloud", "--machine", "cloud"}, 1},
		{[]string{"snapshot", "save", "--machine", "cloud", "--force"}, 1},
	} {
		equal(t, strings.Join(tc.args, " ")+": exit", h.run(tc.args...).exit, tc.exit)
	}

	out = h.run("--json", "skill", "remove", "alpha", "--machine", "cloud")
	equal(t, "remove --machine: exit", out.exit, 0)
	ev = h.one(out.stdout, "machine_skill")
	tip, doc, _ = machineSnapshot(t, h, remote, "cloud")
	equal(t, "machine_skill.removed", ev["removed"], true)
	equal(t, "machine_skill.commit", ev["commit"], tip)
	equal(t, "the snapshot's skills after the removal", len(doc["skills"].([]any)), 0)
	equal(t, "this machine's disk", strings.Join(disk(), "\n"), strings.Join(before, "\n"))

	// Another writer moves the branch between the read and the push.
	other := remoteGit(t, h, remote, "commit-tree", tip+"^{tree}", "-p", tip, "-m", "another writer")
	real, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git not on PATH")
	}
	bin := t.TempDir()
	testshim.Write(t, filepath.Join(bin, "git"), "#!/bin/sh\ncase \" $* \" in *\" push \"*machines/cloud*) "+
		real+" --git-dir="+remote+" update-ref refs/heads/machines/cloud "+other+" ;; esac\nexec "+real+" \"$@\"\n")
	h.env["PATH"] = bin + string(os.PathListSeparator) + os.Getenv("PATH")
	moved := h.run("skill", "place", "alpha", "--machine", "cloud", "--to", "claude-code")
	equal(t, "a place over a moved branch: exit", moved.exit, 6)
	contains(t, "its error", moved.stderr, "machines/cloud on the hub changed since it was read, so nothing was pushed")
	contains(t, "its hint", moved.stderr, "run 'agentx skill place alpha --to claude-code --machine cloud' again")
	equal(t, "the other writer's tip", remoteGit(t, h, remote, "rev-parse", "refs/heads/machines/cloud"), other)
}

// TestPlaceACopyOnTheCloudMachineAndImportIt: skill place --machine cloud
// --copy records the configurations it places the skill in in the
// snapshot's copy_mode, as skill place --copy records them on a computer,
// and skill remove --from takes them out again. A second home whose hub is
// the same repository by another URL imports the branch: it keeps its own
// URL of the hub, and the skill is placed in cortex as a copy, a real
// directory.
func TestPlaceACopyOnTheCloudMachineAndImportIt(t *testing.T) {
	t.Parallel()
	const overSSH, overHTTPS = "git@example.com:me/agentx-hub.git", "https://example.com/me/agentx-hub"
	a, s := installHarness(t)
	a.mustRun("skill", "add", s.url, "--name", "alpha", "--to", "claude-code")
	remote := newHubRemote(t, a)
	a.reachAs(remote, "ssh://git@example.com/me/agentx-hub")
	a.setHub(overSSH)
	a.mustRun("skill", "place", "alpha", "--machine", "cloud", "--to", "cortex", "--copy")
	_, doc, _ := machineSnapshot(t, a, remote, "cloud")
	equal(t, "copy_mode after place --copy", fmt.Sprint(doc["settings"].(map[string]any)["copy_mode"]), "map[alpha:[cortex]]")

	b := newHarness(t)
	b.build(t, fixture{dirs: []string{".snowflake/cortex"}})
	b.rewrite(s)
	b.reachAs(remote, overHTTPS)
	b.setHub(overHTTPS)
	out := b.run("snapshot", "apply", "--machine", "cloud", "--yes")
	equal(t, "import --machine: exit", out.exit, 0)
	settings, err := home.LoadSettings(b.agentx)
	if err != nil {
		t.Fatal(err)
	}
	hub, _ := hubEntry(settings)
	equal(t, "the second home's hub", hub.URL, overHTTPS)
	info, err := os.Lstat(filepath.Join(b.home, ".snowflake/cortex", "skills", "alpha"))
	if err != nil || !info.IsDir() {
		t.Errorf("alpha is not placed in cortex as a copy: %v %v", info, err)
	}

	a.mustRun("skill", "remove", "alpha", "--machine", "cloud", "--from", "cortex")
	_, doc, _ = machineSnapshot(t, a, remote, "cloud")
	equal(t, "copy_mode after remove --from", fmt.Sprint(doc["settings"].(map[string]any)["copy_mode"]), "map[]")
}

// TestCloudUniversal: a client is universal on the cloud machine when it
// reads the library on a fresh home, as codex does and claude-code does
// not, whatever links this machine's disk holds: a skills directory linked
// to the library here makes no client universal there.
func TestCloudUniversal(t *testing.T) {
	t.Parallel()
	user := t.TempDir()
	fresh := home.Dirs{User: user, Library: filepath.Join(user, ".agents", "skills")}
	for _, id := range scan.Slugs() {
		c, _ := scan.Lookup(id)
		equal(t, id, cloudUniversal(id), scan.ReadsLibrary(c, fresh))
	}
	equal(t, "codex", cloudUniversal("codex"), true)
	equal(t, "claude-code", cloudUniversal("claude-code"), false)
	equal(t, "an id the registry does not know", cloudUniversal("nope"), false)

	linked := t.TempDir()
	here := home.Dirs{User: linked, Library: filepath.Join(linked, ".agents", "skills")}
	if err := os.MkdirAll(here.Library, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(linked, ".claude"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(here.Library, filepath.Join(linked, ".claude", "skills")); err != nil {
		t.Fatal(err)
	}
	c, _ := scan.Lookup("claude-code")
	equal(t, "claude-code linked to the library here", scan.LinksToLibrary(c, here), true)
	equal(t, "claude-code on the cloud machine", cloudUniversal("claude-code"), false)
}

// TestCloudRemoval: --from naming a universal client is refused whatever
// else it names, and --from universal beside a configuration is a usage
// error; anything else is a removal.
func TestCloudRemoval(t *testing.T) {
	t.Parallel()
	universal := func(id string) bool { return id == "codex" || id == "gemini-cli" }
	for _, tc := range []struct {
		from []string
		exit int // 0 for a removal
	}{
		{nil, 0},
		{[]string{"universal"}, 0},
		{[]string{"claude-code", "cursor"}, 0},
		{[]string{"claude-code", "codex"}, 6},
		{[]string{"universal", "gemini-cli"}, 6},
		{[]string{"universal", "claude-code"}, 1},
	} {
		err := cloudRemoval("pdf", tc.from, universal)
		got := 0
		var f *failure
		if errors.As(err, &f) {
			got = f.status.exit
		}
		equal(t, fmt.Sprint(tc.from), got, tc.exit)
	}
}

// TestPlaceAndRemoveInASnapshot: a place adds its configurations to those
// the entry holds, each once, sorted, writes the entry as one that follows
// and keeps the skills sorted; a removal takes configurations out or
// deletes the entry, and names a skill the snapshot does not list.
func TestPlaceAndRemoveInASnapshot(t *testing.T) {
	t.Parallel()
	exact := snapshotSkill{Name: "pdf", Kind: "managed", Commit: strings.Repeat("a", 40), Source: "https://github.com/example/skills",
		Subpath: ptr("skills/pdf"), SourceHash: strings.Repeat("c", 64), Placements: []string{"codex"}}
	snap := snapshot{Settings: home.DefaultSettings(), Skills: []snapshotSkill{exact}}

	placeInSnapshot(&snap, snapshotSkill{Name: "alpha", Kind: "managed", Source: exact.Source, Subpath: ptr("skills/alpha")}, []string{"cursor"})
	placeInSnapshot(&snap, exact, []string{"cursor", "codex"})
	b, err := json.Marshal(snap.Skills)
	if err != nil {
		t.Fatal(err)
	}
	equal(t, "the skills", string(b), `[`+
		`{"name":"alpha","kind":"managed","source":"https://github.com/example/skills","subpath":"skills/alpha","placements":["cursor"]},`+
		`{"name":"pdf","kind":"managed","source":"https://github.com/example/skills","subpath":"skills/pdf","placements":["codex","cursor"]}]`)

	whole, ok := removeFromSnapshot(&snap, "pdf", []string{"codex", "claude-code"})
	equal(t, "a removal from configurations", fmt.Sprint(whole, ok, snapshotEntry(snap, "pdf").Placements), "false true [cursor]")
	whole, ok = removeFromSnapshot(&snap, "alpha", nil)
	equal(t, "a removal of the entry", fmt.Sprint(whole, ok, len(snap.Skills)), "true true 1")
	_, ok = removeFromSnapshot(&snap, "alpha", nil)
	equal(t, "a removal of a skill not listed", ok, false)
}

// TestCloudSnapshot: the cloud form of a whole snapshot keeps its skills,
// and of its settings the hub by its URL, copy_configurations and
// copy_mode; everything else is a fresh home's or empty.
func TestCloudSnapshot(t *testing.T) {
	t.Parallel()
	settings := home.DefaultSettings()
	settings.Label, settings.Telemetry, settings.AcceptOperations = "work-laptop", "on", true
	settings.DisabledConfigurations = []string{"cursor"}
	settings.CopyConfigurations = []string{"claude-code"}
	settings.CopyMode = json.RawMessage(`{"pdf":["codex"]}`)
	settings.SetSource(home.Source{URL: "https://github.com/example/skills", Pin: "v1", Access: home.AccessReadOnly})
	settings.SetSource(home.Source{URL: "https://github.com/example/unused", Pin: "v2"})
	settings.SetSource(home.Source{URL: "https://github.com/me/agentx-hub", Hub: true, Access: home.AccessWritable,
		AccessChecked: "2026-11-01T00:00:00Z", LastFetched: "2026-11-01T00:00:00Z", Added: "2026-10-01T00:00:00Z", DefaultBranch: "main"})
	snap := snapshot{
		SchemaVersion:  snapshotSchemaVersion,
		Machine:        &exportMachine{ID: strings.Repeat("a", 32), Label: "work-laptop"},
		Settings:       settings,
		Configurations: []snapshotConfiguration{{ID: "claude-code", Client: "claude-code", Name: "Claude Code", Enabled: true}},
		Skills:         []snapshotSkill{{Name: "pdf", Kind: "managed", Source: "https://github.com/example/skills", Subpath: ptr("pdf"), Placements: []string{"codex"}}},
		MCPServers:     []snapshotServer{{Name: "github", Occurrences: []snapshotServerOccurrence{{Configuration: "claude-code", Command: "npx", Args: []string{"secret"}}}}},
		Plugins:        []snapshotPlugin{{Name: "tool", Marketplace: "market", Configuration: "claude-code"}},
	}
	b, err := json.Marshal(cloudSnapshot(snap))
	if err != nil {
		t.Fatal(err)
	}
	equal(t, "the cloud snapshot", string(b), `{"schema_version":4,`+
		`"settings":{"schema_version":1,"accept_operations":false,"ignore_system_files":true,"disabled_configurations":[],"copy_configurations":["claude-code"],`+
		`"sources":[{"url":"https://github.com/example/skills","pin":"v1"},{"url":"https://github.com/me/agentx-hub","hub":true}],"copy_mode":{"pdf":["codex"]}},`+
		`"configurations":[],"skills":[{"name":"pdf","kind":"managed","source":"https://github.com/example/skills","subpath":"pdf","placements":["codex"]}],`+
		`"mcp_servers":[],"plugins":[]}`)
}
