package scan

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// TestManifestWebURL reads where a plugin can be seen off its manifest:
// the repository, a string or npm's object with a url, before the
// homepage, each as a web URL, and a value of another type or shape as
// none.
func TestManifestWebURL(t *testing.T) {
	t.Parallel()
	for manifest, want := range map[string]string{
		`{"repository": "https://github.com/acme/formatter", "homepage": "https://acme.dev"}`: "https://github.com/acme/formatter",
		`{"repository": {"type": "git", "url": "git+https://github.com/acme/formatter.git"}}`: "https://github.com/acme/formatter",
		`{"repository": "git@github.com:acme/formatter.git"}`:                                 "https://github.com/acme/formatter",
		`{"repository": "./not-a-url", "homepage": "https://acme.dev/formatter/"}`:            "https://acme.dev/formatter",
		`{"repository": 42, "homepage": "https://acme.dev"}`:                                  "https://acme.dev",
		`{"homepage": "https://me:secret@acme.dev"}`:                                          "https://acme.dev",
		`{"homepage": ["https://acme.dev"]}`:                                                  "",
		`{"homepage": "file:///home/me/formatter"}`:                                           "",
		`{"name": "formatter"}`:                                                               "",
	} {
		var m pluginManifest
		if err := json.Unmarshal([]byte(manifest), &m); err != nil {
			t.Fatalf("%s: %v", manifest, err)
		}
		if got := m.webURL(); got != want {
			t.Errorf("%s: webURL = %q, want %q", manifest, got, want)
		}
	}
}

// TestMarketplaceURLs reads the web URL of each marketplace Claude Code
// knows of from its GitHub repository or git URL, and none for another
// kind of source or a value of another shape; a file that is missing or
// is no JSON object gives none at all.
func TestMarketplaceURLs(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	path := filepath.Join(dir, "known_marketplaces.json")
	if got := marketplaceURLs(path); len(got) != 0 {
		t.Errorf("a missing file gives %v", got)
	}
	if err := os.WriteFile(path, []byte(`{
		"acme": {"source": {"source": "github", "repo": "acme/plugins"}, "installLocation": "/x", "lastUpdated": "2026-09-01T00:00:00.000Z"},
		"tools": {"source": {"source": "git", "url": "https://me:token@gitlab.com/team/tools.git"}},
		"ssh": {"source": {"source": "git", "url": "git@git.example.com:team/more.git"}},
		"local": {"source": {"source": "directory", "path": "/home/me/marketplace"}},
		"remote": {"source": {"source": "url", "url": "https://example.com/marketplace.json"}},
		"odd": {"source": {"source": "github", "repo": "../../evil"}},
		"broken": {"source": "github"}
	}`), 0o600); err != nil {
		t.Fatal(err)
	}
	want := map[string]string{
		"acme":  "https://github.com/acme/plugins",
		"tools": "https://gitlab.com/team/tools",
		"ssh":   "https://git.example.com/team/more",
	}
	if got := marketplaceURLs(path); !reflect.DeepEqual(got, want) {
		t.Errorf("marketplaceURLs = %v, want %v", got, want)
	}
	if err := os.WriteFile(path, []byte(`["acme"]`), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := marketplaceURLs(path); len(got) != 0 {
		t.Errorf("a file that is no object gives %v", got)
	}
}

// TestGrokPluginID is the ID Grok gives a user-scope plugin: the first 4
// bytes of the SHA-256 of its real path, in hex, between the scope and the
// name.
func TestGrokPluginID(t *testing.T) {
	t.Parallel()
	if got, want := grokPluginID("/home/u/.grok/plugins/deploy", "deploy"), "user/d847698c/deploy"; got != want {
		t.Errorf("grokPluginID = %q, want %q", got, want)
	}
}

// TestGrokPluginsEnabled turns a Grok plugin on by its name or its ID in
// the enabled list, and off by either in the disabled list, which wins; a
// plugin in neither is off. A plugin's data directory is under
// plugin-data by its ID.
func TestGrokPluginsEnabled(t *testing.T) {
	t.Parallel()
	user := t.TempDir()
	grokHome := filepath.Join(user, ".grok")
	ids := map[string]string{}
	for _, name := range []string{"by-id", "by-name", "both", "unlisted"} {
		dir := filepath.Join(grokHome, "plugins", name)
		if err := os.MkdirAll(filepath.Join(dir, "skills"), 0o755); err != nil {
			t.Fatal(err)
		}
		real, err := filepath.EvalSymlinks(dir)
		if err != nil {
			t.Fatal(err)
		}
		ids[name] = grokPluginID(real, name)
	}
	config := "[plugins]\nenabled = [\"" + ids["by-id"] + "\", \"by-name\", \"both\"]\ndisabled = [\"" + ids["both"] + "\"]\n"
	if err := os.WriteFile(filepath.Join(grokHome, "config.toml"), []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}
	var warnings []string
	plugins := grok{pathClient{config: ".grok"}}.Plugins(home.Dirs{User: user}, func(w string) { warnings = append(warnings, w) })
	if len(warnings) > 0 {
		t.Errorf("warnings: %v", warnings)
	}
	got := map[string]bool{}
	for _, p := range plugins {
		got[p.Name] = p.Enabled != nil && *p.Enabled
		if data := p.Servers.Vars["GROK_PLUGIN_DATA"]; !strings.HasSuffix(data, filepath.FromSlash("/.grok/plugin-data/"+ids[p.Name])) {
			t.Errorf("%s: GROK_PLUGIN_DATA = %q", p.Name, data)
		}
	}
	want := map[string]bool{"by-id": true, "by-name": true, "both": false, "unlisted": false}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("enabled = %v, want %v", got, want)
	}
}

// TestAPluginIsOneNodePerMachine: a plugin's physical id is its logical id
// and the machine, whatever its versions and configurations. One plugin
// installed in two configurations, in two versions, is one node with one
// placement per install, each with its own version and configuration, and
// an update to another version leaves its id as it was. The edges from
// each configuration lead to the node, and from the node to the skill it
// provides, which each configuration sees inside its own install.
func TestAPluginIsOneNodePerMachine(t *testing.T) {
	t.Parallel()
	user := t.TempDir()
	d := home.Dirs{
		User:    user,
		Home:    filepath.Join(user, ".agentx"),
		Library: filepath.Join(user, ".agents", "skills"),
		Config:  filepath.Join(user, ".config"),
	}
	claude := filepath.Join(user, ".claude")
	codex := filepath.Join(user, ".codex")
	bundle := func(dir string) {
		mkdir(t, filepath.Join(dir, "skills", "format"))
		write(t, filepath.Join(dir, "skills", "format", "SKILL.md"), "---\nname: format\ndescription: format\n---\n\nformat\n")
	}
	install := func(version string) string {
		dir := filepath.Join(claude, "plugins", "cache", "acme", "fmt", version)
		bundle(dir)
		write(t, filepath.Join(claude, "plugins", "installed_plugins.json"),
			`{"version": 2, "plugins": {"fmt@acme": [{"installPath": "`+filepath.ToSlash(dir)+`", "version": "`+version+`"}]}}`)
		return dir
	}
	bundle(filepath.Join(codex, "plugins", "cache", "acme", "fmt", "1.1.0"))
	write(t, filepath.Join(codex, "config.toml"), "[plugins.\"fmt@acme\"]\nenabled = true\n")

	scanned := func() Inventory {
		inventory, _ := Read(Options{Dirs: d, MachineID: "m"}).Inventory()
		if len(inventory.Warnings) > 0 {
			t.Fatalf("warnings: %v", inventory.Warnings)
		}
		return inventory
	}
	logical := id("plugin", "acme", "fmt")
	physical := id("plugin", logical, "m")

	at := install("1.0.0")
	inventory := scanned()
	if len(inventory.Plugins) != 1 {
		t.Fatalf("plugins = %+v, want one node", inventory.Plugins)
	}
	node := inventory.Plugins[0]
	if node.PhysicalID != physical || node.LogicalID != logical || node.Name != "fmt" || node.Marketplace != "acme" {
		t.Errorf("node = %+v, want physical id %s and logical id %s", node, physical, logical)
	}
	versions := map[string]string{}
	for _, p := range node.Placements {
		versions[p.Configuration] = p.Version
		if p.ID != id("placement", physical, "~/"+filepath.ToSlash(p.Path[len(user)+1:])) {
			t.Errorf("%s: placement id %s is not the node's and its path's", p.Path, p.ID)
		}
	}
	if len(node.Placements) != 2 || versions["claude-code"] != "1.0.0" || versions["codex"] != "1.1.0" {
		t.Errorf("placements = %+v, want one in claude-code at 1.0.0 and one in codex at 1.1.0", node.Placements)
	}
	edges := map[Edge]bool{}
	for _, e := range inventory.Edges {
		edges[e] = true
	}
	for _, conf := range []string{"claude-code", "codex"} {
		if !edges[Edge{From: "m", To: conf}] || !edges[Edge{From: conf, To: physical}] {
			t.Errorf("no edges from the machine to %s and from %s to the plugin: %v", conf, conf, inventory.Edges)
		}
	}
	if len(inventory.Skills) != 1 || !edges[Edge{From: physical, To: inventory.Skills[0].PhysicalID}] {
		t.Errorf("skills = %+v, want the plugin's one skill with an edge from the plugin", inventory.Skills)
	}
	seen := map[string]string{}
	for _, s := range inventory.Sightings() {
		seen[s.Configuration] = s.Path
	}
	if seen["claude-code"] != filepath.Join(at, "skills", "format") || seen["codex"] != filepath.Join(codex, "plugins", "cache", "acme", "fmt", "1.1.0", "skills", "format") {
		t.Errorf("sightings by configuration = %v, want each in its own install", seen)
	}

	if err := os.RemoveAll(at); err != nil {
		t.Fatal(err)
	}
	install("2.0.0")
	updated := scanned()
	if len(updated.Plugins) != 1 || updated.Plugins[0].PhysicalID != physical {
		t.Fatalf("after an update plugins = %+v, want the same node %s", updated.Plugins, physical)
	}
	for _, p := range updated.Plugins[0].Placements {
		if p.Configuration == "claude-code" && p.Version != "2.0.0" {
			t.Errorf("claude-code's placement = %+v, want version 2.0.0", p)
		}
	}
}
