package cli

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"sort"
	"strings"
	"syscall"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// serveHarness is a harness with a Codex configuration, which reads the
// library directly, so that a library change shows up in the inventory.
func serveHarness(t *testing.T) *harness {
	t.Helper()
	h := newHarness(t)
	if err := os.MkdirAll(filepath.Join(h.home, ".codex"), 0o755); err != nil {
		t.Fatal(err)
	}
	return h
}

// addSkill builds a skill outside dir and moves it in whole, so the watcher
// sees one complete skill rather than a directory being filled.
func (h *harness) addSkill(t *testing.T, dir, name string) {
	t.Helper()
	stage := filepath.Join(t.TempDir(), name)
	if err := os.MkdirAll(stage, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(stage, "SKILL.md"), []byte(skill(name, "A "+name+" skill")), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(stage, filepath.Join(dir, name)); err != nil {
		t.Fatal(err)
	}
}

// editSkill replaces the SKILL.md of a skill in dir in one rename, so the
// watcher sees one complete file rather than a truncation and a write.
func (h *harness) editSkill(t *testing.T, dir, name, description string) {
	t.Helper()
	stage := filepath.Join(t.TempDir(), "SKILL.md")
	if err := os.WriteFile(stage, []byte(skill(name, description)), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(stage, filepath.Join(dir, name, "SKILL.md")); err != nil {
		t.Fatal(err)
	}
}

func (h *harness) addLibrarySkill(t *testing.T, name string) {
	t.Helper()
	h.addSkill(t, h.library, name)
}

func (h *harness) editLibrarySkill(t *testing.T, name, description string) {
	t.Helper()
	h.editSkill(t, h.library, name, description)
}

func skillDescriptions(e jsonEvent) []string {
	var descriptions []string
	for _, s := range e["skills"].([]any) {
		for _, v := range s.(map[string]any)["versions"].([]any) {
			descriptions = append(descriptions, v.(map[string]any)["description"].(string))
		}
	}
	return descriptions
}

func skillNames(e jsonEvent) []string {
	var names []string
	for _, s := range e["skills"].([]any) {
		names = append(names, s.(map[string]any)["name"].(string))
	}
	return names
}

// Two serves of one home both serve: each opens a door of its own and
// sends its own first inventory, under an instance id of its own, and a
// change a command makes while both run reaches every client of both
// doors.
func TestTwoServesShareOneHome(t *testing.T) {
	t.Parallel()
	h := serveHarness(t)
	serves := []*serveProc{h.serve(t, "--json"), h.serve(t, "--json")}
	doors := make([]*doorClient, len(serves))
	var instances []string
	for i, p := range serves {
		listening := p.listening()
		contains(t, "listening.url", listening["url"].(string), "ws://127.0.0.1:")
		inventory := p.next("inventory")
		equal(t, "scan_counter", inventory["scan_counter"], float64(1))
		instances = append(instances, inventory["instance_id"].(string))
		doors[i] = dialDoor(t, listening, "")
	}
	if instances[0] == instances[1] || len(instances[0]) != 32 {
		t.Errorf("instance ids %v: want two distinct 32-character ids", instances)
	}

	h.mustRun("skill", "new", "notes")
	for i, p := range serves {
		p.nextMatching("inventory with notes", func(e jsonEvent) bool {
			return e["type"] == "inventory" && slices.Contains(libraryNames(e), "notes")
		})
		doors[i].send(1, "refresh", nil)
		result, _, _, own := doors[i].answer(1)
		equal(t, "refresh.instance_id", result["instance_id"], instances[i])
		alike(t, "skills the door was sent last", libraryNames(own[len(own)-1]), []string{"notes"})
	}
	for _, p := range serves {
		equal(t, "exit", p.close(), 0)
	}
}

// The door answers JSON-RPC: a refresh with the counter of the inventory
// after its scan, a search from the index, and a message that is no JSON
// with the error JSON-RPC gives it, after which serve goes on. A message
// sent as soon as serve listens is answered while serve starts.
func TestServeAnswersRequests(t *testing.T) {
	t.Parallel()
	h := serveHarness(t)
	p := h.serve(t, "--json")
	p.send(`not json`)
	p.passInventories = true // the first inventory may come before or after the answer
	_, rpcError := p.response(nil)
	equal(t, "error.code", rpcError["code"], float64(-32700))
	p.request("q", "search", nil)
	_, rpcError = p.response("q")
	equal(t, "error.code", rpcError["code"], float64(-32602))

	e := p.refreshed("r1")
	equal(t, "refresh.scan_counter", e["scan_counter"], float64(1))
	equal(t, "refresh.instance_id", len(e["instance_id"].(string)), 32)

	equal(t, "exit", p.close(), 0)
}

// Serve's stdin carries nothing: serve reads past what is written to it
// and ends when it closes. That its stdout carries the listening event
// alone the harness checks of every serve.
func TestServeEndsWhenItsStdinCloses(t *testing.T) {
	t.Parallel()
	h := serveHarness(t)
	p := h.serve(t, "--json")
	p.next("inventory")
	if _, err := p.stdin.Write([]byte(`{"jsonrpc":"2.0","id":1,"method":"refresh"}` + "\n")); err != nil {
		t.Fatal(err)
	}
	equal(t, "refresh", p.refreshed("r1")["scan_counter"], float64(1))
	equal(t, "exit", p.close(), 0)
}

func TestServeWaitsForTheMutationLockAndCoalescesRefreshes(t *testing.T) {
	t.Parallel()
	h := serveHarness(t)
	p := h.serve(t, "--json")
	p.next("inventory")
	p.startedUp()

	// A mutation in progress: the rescan the requests ask for cannot begin
	// until the exclusive lock is released, so both requests share it.
	f, err := os.OpenFile(filepath.Join(h.agentx, "lock"), os.O_CREATE|os.O_RDWR, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX); err != nil {
		t.Fatal(err)
	}
	p.refresh("r1")
	p.refresh("r2")
	h.addLibrarySkill(t, "review")
	if err := syscall.Flock(int(f.Fd()), syscall.LOCK_UN); err != nil {
		t.Fatal(err)
	}

	inventory := p.next("inventory")
	equal(t, "scan_counter", inventory["scan_counter"], float64(2))
	equal(t, "skills", strings.Join(skillNames(inventory), " "), "review")
	// Each request is answered on its own, so the two answers come in
	// either order.
	answered := map[any]any{}
	for range 2 {
		var m jsonEvent
		if err := json.Unmarshal([]byte(<-p.lines), &m); err != nil {
			t.Fatal(err)
		}
		answered[m["id"]] = m["result"].(map[string]any)["scan_counter"]
	}
	alike(t, "the counters the refreshes were answered with", answered, map[any]any{"r1": float64(2), "r2": float64(2)})
	equal(t, "exit", p.close(), 0)
}

func TestServeRescansOnVersionBumpWithoutInventory(t *testing.T) {
	t.Parallel()
	h := serveHarness(t)
	p := h.serve(t, "--json")
	p.next("inventory")
	// Wait until serve is idle: its first scan created the lock file, a
	// change in agentx home that schedules one more scan.
	p.refreshed("idle")

	// A one-shot mutation that changes nothing the inventory shows.
	out := h.run("config", "set", "accept_operations", "true")
	equal(t, "exit", out.exit, 0)
	equal(t, "version", readVersion(t, h), 1)
	e := p.refreshed("after-bump")
	equal(t, "scan_counter", e["scan_counter"], float64(1))

	// A change the inventory shows: the counter moves and the inventory precedes the acknowledgement.
	h.addLibrarySkill(t, "commit")
	p.refresh("after-skill")
	inventory := p.next("inventory")
	equal(t, "scan_counter", inventory["scan_counter"], float64(2))
	e = p.answered("after-skill")
	equal(t, "scan_counter", e["scan_counter"], float64(2))
	equal(t, "exit", p.close(), 0)
}

// TestServeWatchesTheLibrary takes one skill through the library while
// serve runs, each step a change signal with no refresh asked for: the
// skill arrives, an edit inside its directory, watched from the rescan that
// found it, shows, and the directory goes, its watch with it. The loop
// still scans and acknowledges after that.
func TestServeWatchesTheLibrary(t *testing.T) {
	t.Parallel()
	h := serveHarness(t)
	p := h.serve(t, "--json")
	p.next("inventory")

	h.addLibrarySkill(t, "commit")
	inventory := p.next("inventory")
	equal(t, "scan_counter", inventory["scan_counter"], float64(2))
	equal(t, "skills", strings.Join(skillNames(inventory), " "), "commit")

	h.editLibrarySkill(t, "commit", "Write a commit message")
	inventory = p.next("inventory")
	equal(t, "scan_counter", inventory["scan_counter"], float64(3))
	equal(t, "skills", strings.Join(skillDescriptions(inventory), " "), "Write a commit message")

	if err := os.RemoveAll(filepath.Join(h.library, "commit")); err != nil {
		t.Fatal(err)
	}
	inventory = p.next("inventory")
	equal(t, "scan_counter", inventory["scan_counter"], float64(4))
	equal(t, "skills", strings.Join(skillNames(inventory), " "), "")

	e := p.refreshed("r1")
	equal(t, "scan_counter", e["scan_counter"], float64(4))
	equal(t, "exit", p.close(), 0)
	equal(t, "stderr", p.stderr.String(), "")
}

func TestServeWatchesInsideSkills(t *testing.T) {
	t.Parallel()
	h := serveHarness(t)
	h.addLibrarySkill(t, "commit")
	p := h.serve(t, "--json")
	inventory := p.next("inventory")
	equal(t, "skills", strings.Join(skillDescriptions(inventory), " "), "A commit skill")
	// Wait until serve is idle: its first scan created the lock file, a
	// change in agentx home that schedules one more scan.
	p.refreshed("idle")

	// An edit inside the skill directory is a change signal: no refresh is requested.
	h.editLibrarySkill(t, "commit", "Write a commit message")
	inventory = p.next("inventory")
	equal(t, "scan_counter", inventory["scan_counter"], float64(2))
	equal(t, "skills", strings.Join(skillDescriptions(inventory), " "), "Write a commit message")
	equal(t, "exit", p.close(), 0)
	equal(t, "stderr", p.stderr.String(), "")
}

// TestWatchedCoversEverySkillsDirectoryOnce pins what serve asks the
// watcher for: agentx home, the store and its logs and logs/refs flat,
// the directories of the other tools' install records flat, then every
// tree, each path once however many clients read it. The flat logs
// directories are where a skill's first publish shows: it creates
// logs/refs/remotes and everything below it at once.
func TestWatchedCoversEverySkillsDirectoryOnce(t *testing.T) {
	t.Parallel()
	inv := &invocation{dirs: home.Dirs{
		User:      "/u",
		Home:      "/u/.agentx",
		Library:   "/u/.agentx/skills",
		Universal: "/u/.agents/skills",
		Config:    "/u/.config",
	}}
	set := inv.watched()
	repo := gitx.StorePath("/u/.agentx")
	// The lock files of the Vercel skills CLI, then Skillshare's
	// configuration and the folder its store is in.
	want := []string{"/u/.agentx", repo, repo + "/logs", repo + "/logs/refs", "/u/.local/state/skills", "/u/.agents", "/u/.config/skillshare", "/u/.config/skillshare/skills"}
	if !reflect.DeepEqual(set.Dirs, want) {
		t.Errorf("flat directories = %v, want %v", set.Dirs, want)
	}
	// The reflogs of the fork branches are where a commit made with git on
	// a fork's branch shows.
	logs := repo + "/logs/refs"
	if got, want := set.Trees[:3], []string{logs + "/heads/skills", "/u/.agentx/skills", "/u/.claude/skills"}; !reflect.DeepEqual(got, want) {
		t.Errorf("first trees = %v, want %v", got, want)
	}
	seen := map[string]bool{}
	for _, dir := range set.Trees {
		if seen[dir] {
			t.Errorf("tree %s is watched twice", dir)
		}
		seen[dir] = true
	}
	// Several clients read Universal's folder: it is one tree, not one per
	// client. Codex's own skills are hidden in its skills folder, which a
	// tree leaves out, so they are a tree of their own.
	for _, dir := range []string{"/u/.agents/skills", "/u/.codex/skills/.system", "/u/.config/opencode/skills"} {
		if !seen[dir] {
			t.Errorf("%s is not watched", dir)
		}
	}
}

// TestServeWatchesAClientSkillsDirectory covers a skill an agent client
// reads from its own directory rather than from the library: the scan reads
// it, so an edit to it is a change signal like a library edit is.
func TestServeWatchesAClientSkillsDirectory(t *testing.T) {
	t.Parallel()
	h := serveHarness(t)
	skills := filepath.Join(h.home, ".claude", "skills")
	h.addSkill(t, skills, "commit")
	p := h.serve(t, "--json")
	inventory := p.next("inventory")
	equal(t, "skills", strings.Join(skillDescriptions(inventory), " "), "A commit skill")
	// Wait until serve is idle: its first scan created the lock file, a
	// change in agentx home that schedules one more scan.
	p.refreshed("idle")

	// An edit inside the skill directory is a change signal: no refresh is requested.
	h.editSkill(t, skills, "commit", "Write a commit message")
	inventory = p.next("inventory")
	equal(t, "scan_counter", inventory["scan_counter"], float64(2))
	equal(t, "skills", strings.Join(skillDescriptions(inventory), " "), "Write a commit message")

	// So is a skill added to that directory. Skill nodes are ordered by
	// identity, which is content, so the names are compared sorted.
	h.addSkill(t, skills, "review")
	inventory = p.next("inventory")
	equal(t, "scan_counter", inventory["scan_counter"], float64(3))
	names := skillNames(inventory)
	sort.Strings(names)
	equal(t, "skills", strings.Join(names, " "), "commit review")
	equal(t, "exit", p.close(), 0)
	equal(t, "stderr", p.stderr.String(), "")
}

// TestServeWatchesAToolsInstallRecords covers a tool that writes its record
// after the skill's folder: the record alone is a change signal, and the
// inventory that follows names the skill as one that tool installed.
func TestServeWatchesAToolsInstallRecords(t *testing.T) {
	t.Parallel()
	h := serveHarness(t)
	h.addSkill(t, h.universal, "commit")
	if err := os.MkdirAll(filepath.Dir(h.lockPath()), 0o755); err != nil {
		t.Fatal(err)
	}
	p := h.serve(t, "--json")
	inventory := p.next("inventory")
	equal(t, "adoptable", len(inventory["adoptable"].([]any)), 0)
	// Wait until serve is idle: its first scan created the lock file, a
	// change in agentx home that schedules one more scan.
	p.refreshed("idle")

	h.writeLock(h.lockPath(), map[string]lockEntry{
		"commit": {Source: "owner/repo", SourceType: "github", SourceURL: "https://github.com/owner/repo.git"},
	})
	inventory = p.next("inventory")
	equal(t, "scan_counter", inventory["scan_counter"], float64(2))
	if got, want := inventory["adoptable"], []any{map[string]any{"tool": toolVercel, "source": "https://github.com/owner/repo", "skills": []any{"commit"}}}; !reflect.DeepEqual(got, want) {
		t.Errorf("adoptable = %v, want %v", got, want)
	}
	equal(t, "exit", p.close(), 0)
	equal(t, "stderr", p.stderr.String(), "")
}

// TestServeWatchesPluginsAndMCPServers covers what agents read besides
// their skills folders: a plugin that leaves an agent's plugin cache, and an
// MCP server written into an agent's configuration file, reach the next
// inventory without a refresh.
func TestServeWatchesPluginsAndMCPServers(t *testing.T) {
	t.Parallel()
	h := serveHarness(t)
	count := func(inventory jsonEvent, key string) int {
		list, _ := inventory[key].([]any)
		return len(list)
	}
	formatter := filepath.Join(h.home, ".codex", "plugins", "cache", "acme", "formatter")
	writeFile(t, mkdirs(t, filepath.Join(formatter, "1.0.0", ".codex-plugin"), "plugin.json"), `{"name": "formatter", "version": "1.0.0"}`)
	writeFile(t, mkdirs(t, filepath.Join(formatter, "1.0.0", "skills", "format"), "SKILL.md"), skill("format", "Format the code"))
	mkdirs(t, filepath.Join(h.home, ".claude"), "settings.json")
	p := h.serve(t, "--json")
	equal(t, "plugins", count(p.next("inventory"), "plugins"), 1)
	// Wait until serve is idle: its first scan created the lock file, a
	// change in agentx home that schedules one more scan.
	p.refreshed("idle")

	remove(t, formatter)
	equal(t, "plugins after the removal", count(p.next("inventory"), "plugins"), 0)
	replaceFile(t, filepath.Join(h.home, ".claude.json"), `{"mcpServers": {"docs": {"command": "docs-server"}}}`)
	equal(t, "mcp_servers", count(p.next("inventory"), "mcp_servers"), 1)
	equal(t, "exit", p.close(), 0)
	equal(t, "stderr", p.stderr.String(), "")
}

// TestServeKeepsServingWhenTheStoreCannotBeRead breaks the home
// repo under a running serve and repairs it. The scan in between still
// succeeds, with the library listed empty and a warning saying why, so the
// desktop app keeps the rest of its inventory; the first scan after the
// repair gives the library back, with a skill edited meanwhile modified.
func TestServeKeepsServingWhenTheStoreCannotBeRead(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha")
	store := gitx.StorePath(h.agentx)
	head := filepath.Join(store, "HEAD")
	healthy, err := os.ReadFile(head)
	if err != nil {
		t.Fatal(err)
	}
	// Each HEAD is renamed into place, so no scan reads one half written.
	setHead := func(content string) {
		t.Helper()
		writeFile(t, head+".new", content)
		if err := os.Rename(head+".new", head); err != nil {
			t.Fatal(err)
		}
	}
	p := h.serve(t, "--json")
	first := p.next("inventory")
	equal(t, "library at start", len(first["library"].([]any)), 1)
	// The check at launch fetches the source, and the inventory after it
	// lists the fetch: it is out once a refresh sent after the check is
	// answered.
	if !waitFor(filepath.Join(h.agentx, "checks", "updates")) {
		t.Fatal("the check at launch recorded no time")
	}
	p.passInventories = true
	p.refreshed("idle")
	p.passInventories = false

	inventoryUntil := func(id string) jsonEvent {
		t.Helper()
		var last jsonEvent
		for _, e := range p.until(id) {
			if e["type"] == "inventory" {
				last = e
			}
		}
		if last == nil {
			t.Fatalf("no inventory before the response to %s", id)
		}
		return last
	}

	setHead("garbage\n")
	broken := inventoryUntil("broken")
	equal(t, "library while broken", len(broken["library"].([]any)), 0)
	equal(t, "skills while broken", strings.Join(skillNames(broken), " "), "alpha")
	warnings := broken["warnings"].([]any)
	if len(warnings) != 1 || !strings.Contains(warnings[0].(string), store) {
		t.Errorf("warnings = %q, want one naming %s", warnings, store)
	}

	replaceFile(t, filepath.Join(h.library, "alpha", "notes.md"), "edited while the store was broken\n")
	setHead(string(healthy))
	repaired := inventoryUntil("repaired")
	library := repaired["library"].([]any)
	if len(library) != 1 {
		t.Fatalf("library after the repair = %v, want alpha alone", library)
	}
	entry := library[0].(map[string]any)
	equal(t, "the skill after the repair", entry["name"], "alpha")
	equal(t, "its state after the repair", entry["state"], stateModified)
	equal(t, "warnings after the repair", len(repaired["warnings"].([]any)), 0)
	equal(t, "exit", p.close(), 0)
}

func TestServeEndsOnCancel(t *testing.T) {
	t.Parallel()
	h := serveHarness(t)
	p := h.serve(t, "--json")
	p.next("inventory")
	equal(t, "exit", p.cancelRun(), 0)
	equal(t, "stderr", p.stderr.String(), "")
}

// A directory serve cannot watch is reported, and serve goes on: it scans
// when it is asked to, and reads the sets alone when it is asked for them.
func TestServeGoesOnWhenWatchingFails(t *testing.T) {
	t.Parallel()
	h := serveHarness(t)
	// A library that resolves to a symlink loop cannot be watched.
	if err := os.Remove(h.library); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(h.library, h.library); err != nil {
		t.Fatal(err)
	}
	p := h.serve(t, "--json")
	e := p.next("error")
	equal(t, "error.code", e["code"], "refused")
	contains(t, "error.message", e["message"].(string), "cannot watch for changes")
	contains(t, "error.message", e["message"].(string), h.library)
	contains(t, "error.hint", e["hint"].(string), "watch limit")
	p.next("inventory")
	equal(t, "refresh", p.refreshed("r1")["scan_counter"], float64(1))
	h.mustRun("set", "create", "Writing")
	p.request("r2", "refresh", map[string]any{"only": "sets"})
	equal(t, "sets", len(p.next("inventory")["sets"].([]any)), 1)
	equal(t, "refresh of the sets", p.answered("r2")["scan_counter"], float64(2))
	equal(t, "exit", p.close(), 0)
}

// A scan that fails at start, as one does while git is broken, is
// reported with the code of its error, and serve goes on: the first scan
// that succeeds, here the one a refresh asks for, emits inventory 1.
func TestServeGoesOnFromAFailedInitialScan(t *testing.T) {
	t.Parallel()
	h := serveHarness(t)
	broken := filepath.Join(t.TempDir(), "broken")
	writeFile(t, broken, "")
	stubGit(t, h, "#!/bin/sh\n"+hostPATH()+"if [ -e "+shellWord(broken)+" ]; then echo 'git is broken' >&2; exit 1; fi\nexec git \"$@\"\n")
	p := h.serve(t, "--json")
	e := p.next("error")
	equal(t, "error.code", e["code"], "git")
	contains(t, "error.message", e["message"].(string), "git is broken")

	if err := os.Remove(broken); err != nil {
		t.Fatal(err)
	}
	p.refresh("r1")
	equal(t, "the first inventory", p.next("inventory")["scan_counter"], float64(1))
	equal(t, "refresh", p.answered("r1")["scan_counter"], float64(1))
	equal(t, "exit", p.close(), 0)
}
