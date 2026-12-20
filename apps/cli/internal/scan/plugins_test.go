package scan

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"slices"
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
// occurrence per folder, each with its own version and no configuration,
// and an update to another version leaves its id as it was. Each
// configuration lists the plugin folders its agent reads and the plugins
// its client records as on or off; an edge leads from the node to the
// skill it provides, which each configuration sees inside the folder it
// reads. A folder two configurations read is one occurrence both see.
func TestAPluginIsOneNodePerMachine(t *testing.T) {
	t.Parallel()
	user := t.TempDir()
	d := home.Dirs{
		User:      user,
		Home:      filepath.Join(user, ".agentx"),
		Library:   filepath.Join(user, ".agentx", "skills"),
		Universal: filepath.Join(user, ".agents", "skills"),
		Config:    filepath.Join(user, ".config"),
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
	codexAt := filepath.Join(codex, "plugins", "cache", "acme", "fmt", "1.1.0")
	bundle(codexAt)
	write(t, filepath.Join(codex, "config.toml"), "[plugins.\"fmt@acme\"]\nenabled = false\n")

	scanned := func() Inventory {
		inventory, _ := Read(Options{Dirs: d, MachineID: "m"}).Inventory()
		if len(inventory.Warnings) > 0 {
			t.Fatalf("warnings: %v", inventory.Warnings)
		}
		return inventory
	}
	configuration := func(inventory Inventory, id string) Configuration {
		for _, conf := range inventory.Configurations {
			if conf.ID == id {
				return conf
			}
		}
		t.Fatalf("no configuration %s in %+v", id, inventory.Configurations)
		return Configuration{}
	}
	logical := id("plugin", "acme", "fmt")
	physical := id("plugin", logical, "m")

	at := install("1.0.0")
	inventory := scanned()
	if len(inventory.Plugins) != 1 {
		t.Fatalf("plugins = %+v, want one node", inventory.Plugins)
	}
	node := inventory.Plugins[0]
	if node.PhysicalID != physical || node.LogicalID != logical || node.Name != "fmt" || node.Marketplace != "acme" || node.BuiltIn {
		t.Errorf("node = %+v, want physical id %s and logical id %s", node, physical, logical)
	}
	versions := map[string]string{}
	for _, p := range node.Occurrences {
		versions[p.Path] = p.Version
		if p.ID != id("occurrence", physical, "~/"+filepath.ToSlash(p.Path[len(user)+1:])) {
			t.Errorf("%s: occurrence id %s is not the node's and its path's", p.Path, p.ID)
		}
	}
	if len(node.Occurrences) != 2 || versions[at] != "1.0.0" || versions[codexAt] != "1.1.0" {
		t.Errorf("occurrences = %+v, want one at %s at 1.0.0 and one at %s at 1.1.0", node.Occurrences, at, codexAt)
	}
	claudeConf, codexConf := configuration(inventory, "claude-code"), configuration(inventory, "codex")
	if !slices.Equal(claudeConf.PluginDirs, []string{at}) || len(claudeConf.EnabledPlugins) != 0 {
		t.Errorf("claude-code: plugin dirs %v, enabled plugins %v; want %s and none recorded", claudeConf.PluginDirs, claudeConf.EnabledPlugins, at)
	}
	if !slices.Equal(codexConf.PluginDirs, []string{codexAt}) || !reflect.DeepEqual(codexConf.EnabledPlugins, map[string]bool{logical: false}) || !codexConf.PluginOff(logical) {
		t.Errorf("codex: plugin dirs %v, enabled plugins %v; want %s and the plugin off", codexConf.PluginDirs, codexConf.EnabledPlugins, codexAt)
	}
	edges := map[Edge]bool{}
	for _, e := range inventory.Edges {
		edges[e] = true
	}
	if len(inventory.Skills) != 1 || !edges[Edge{From: physical, To: inventory.Skills[0].PhysicalID}] {
		t.Errorf("skills = %+v, want the plugin's one skill with an edge from the plugin", inventory.Skills)
	}
	seen := map[string]string{}
	for _, s := range inventory.Sightings() {
		seen[s.Configuration] = s.Path
	}
	if seen["claude-code"] != filepath.Join(at, "skills", "format") || seen["codex"] != filepath.Join(codexAt, "skills", "format") {
		t.Errorf("sightings by configuration = %v, want each in the folder it reads", seen)
	}

	if err := os.RemoveAll(at); err != nil {
		t.Fatal(err)
	}
	at = install("2.0.0")
	updated := scanned()
	if len(updated.Plugins) != 1 || updated.Plugins[0].PhysicalID != physical {
		t.Fatalf("after an update plugins = %+v, want the same node %s", updated.Plugins, physical)
	}
	for _, p := range updated.Plugins[0].Occurrences {
		if p.Path == at && p.Version != "2.0.0" {
			t.Errorf("the occurrence at %s = %+v, want version 2.0.0", at, p)
		}
	}

	// Grok's install registry names Claude Code's folder: one occurrence,
	// which both configurations' plugin folders hold and both see.
	mkdir(t, filepath.Join(at, ".claude-plugin"))
	write(t, filepath.Join(at, ".claude-plugin", "plugin.json"), `{"name": "fmt", "version": "2.0.0"}`)
	mkdir(t, filepath.Join(user, ".grok", "installed-plugins"))
	write(t, filepath.Join(user, ".grok", "installed-plugins", "registry.json"),
		`{"repos": {"fmt": {"kind": {"type": "Local"}, "path": "`+filepath.ToSlash(at)+`", "plugins": {"fmt": {}}, "marketplace": {"source_url_or_path": "acme", "source_display_name": "acme"}}}}`)
	shared := scanned()
	if len(shared.Plugins) != 1 || len(shared.Plugins[0].Occurrences) != 2 {
		t.Fatalf("plugins = %+v, want one node with an occurrence at %s and one at %s", shared.Plugins, at, codexAt)
	}
	var readers []string
	for _, conf := range shared.PluginReaders(at) {
		readers = append(readers, conf.ID)
	}
	if !slices.Equal(readers, []string{"claude-code", "grok"}) || !configuration(shared, "grok").ReadsPlugin(at) {
		t.Errorf("the readers of %s = %v, want claude-code and grok", at, readers)
	}
	var sightings []string
	for _, s := range shared.Sightings() {
		if s.Path == filepath.Join(at, "skills", "format") {
			sightings = append(sightings, s.Configuration)
		}
	}
	if !slices.Equal(sightings, []string{"claude-code", "grok"}) {
		t.Errorf("the configurations that see the skill at %s = %v, want claude-code and grok", at, sightings)
	}
}
