package scan

import (
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/BurntSushi/toml"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/mcp"
)

type codex struct{}

func (codex) Slug() string                   { return "codex" }
func (codex) Name() string                   { return "Codex" }
func (codex) ConfigDir(d home.Dirs) string   { return filepath.Join(d.User, ".codex") }
func (c codex) SkillsDir(d home.Dirs) string { return filepath.Join(c.ConfigDir(d), "skills") }
func (codex) ProjectSkillsDir() string       { return ".codex/skills" }

// BuiltInSkillsDir holds the system skills Codex installs and updates.
func (c codex) BuiltInSkillsDir(d home.Dirs) string { return filepath.Join(c.SkillsDir(d), ".system") }

// codexBuiltInMarketplaces are the marketplaces whose plugins Codex installs
// itself: the ones its app ships and the ones its runtime brings.
var codexBuiltInMarketplaces = []string{"openai-bundled", "openai-primary-runtime"}

func (c codex) MCPConfigs(d home.Dirs) []MCPConfig {
	return []MCPConfig{{Path: filepath.Join(c.ConfigDir(d), "config.toml"), Format: mcp.CodexTOML}}
}

// codexPluginTable is one `[plugins."<name>@<marketplace>"]` table of
// config.toml: the plugin's enabled state and, under mcp_servers, one
// overlay per server the plugin provides, which can turn that server off.
type codexPluginTable struct {
	Enabled *bool `toml:"enabled"`
	Servers map[string]struct {
		Enabled *bool `toml:"enabled"`
	} `toml:"mcp_servers"`
}

// disabledServers names the servers whose overlay sets enabled = false.
func (t codexPluginTable) disabledServers() []string {
	var names []string
	for name, s := range t.Servers {
		if s.Enabled != nil && !*s.Enabled {
			names = append(names, name)
		}
	}
	return names
}

// Plugins joins the `[plugins."<name>@<marketplace>"]` tables of config.toml,
// each with its enabled state and its server overlays, with the bundles under
// plugins/cache/<marketplace>/<name>/<version>. A table without a bundle is
// a warning; a bundle without a table, which is how a remote install shows
// up, is reported without an enabled state.
func (c codex) Plugins(d home.Dirs, warn func(string)) []InstalledPlugin {
	configPath := filepath.Join(c.ConfigDir(d), "config.toml")
	var config struct {
		Plugins map[string]codexPluginTable `toml:"plugins"`
	}
	if b, err := os.ReadFile(configPath); err != nil {
		if !os.IsNotExist(err) {
			warn(err.Error() + ", skipped")
		}
	} else if toml.Unmarshal(b, &config) != nil {
		warn(configPath + ": invalid TOML, skipped")
	}
	cache := filepath.Join(c.ConfigDir(d), "plugins", "cache")
	bundles := map[string]string{} // <name>@<marketplace> to the active version's directory
	for _, marketplace := range subdirs(cache, warn) {
		for _, name := range subdirs(filepath.Join(cache, marketplace), warn) {
			if v := activeVersion(subdirs(filepath.Join(cache, marketplace, name), warn)); v != "" {
				bundles[name+"@"+marketplace] = filepath.Join(cache, marketplace, name, v)
			}
		}
	}
	tables := map[string]codexPluginTable{}
	for key, table := range config.Plugins {
		name, marketplace, ok := pluginKey(key)
		if !ok {
			warn(configPath + ": plugin key " + strconv.Quote(key) + " is not <name>@<marketplace>, skipped")
			continue
		}
		if _, ok := bundles[key]; !ok {
			warn(filepath.Join(cache, marketplace, name) + ": plugin " + key + " is not installed there, skipped")
			continue
		}
		tables[key] = table
	}
	var plugins []InstalledPlugin
	for _, key := range slices.Sorted(maps.Keys(bundles)) {
		name, marketplace, _ := pluginKey(key)
		p := codexPlugin(name, marketplace, bundles[key], warn)
		if table, ok := tables[key]; ok {
			on := table.Enabled == nil || *table.Enabled
			p.Enabled = &on
			p.DisabledServers = table.disabledServers()
		}
		plugins = append(plugins, p)
	}
	return plugins
}

// pluginKey splits a Codex plugin id on its last @ into the plugin and
// marketplace names, both non-empty.
func pluginKey(key string) (name, marketplace string, ok bool) {
	at := strings.LastIndex(key, "@")
	if at <= 0 || at == len(key)-1 {
		return "", "", false
	}
	return key[:at], key[at+1:], true
}

// codexPlugin reads the bundle at dir. The manifest is plugin.json at the
// root when it is in the agent-plugins format, else the first of the
// .codex-plugin, .claude-plugin and .cursor-plugin manifests. The version
// falls back to the directory name. Skills live in the manifest's skills
// paths, else under skills; servers are the manifest's mcpServers object or
// the file it names, else .mcp.json, else mcp.json. Hooks are what the
// manifest's hooks declares, else hooks/hooks.json; the icon is the
// interface's logo, else its composer icon. An agent-plugins manifest
// keeps both under extensions."com.openai" when it has that object. Its
// URL is the manifest's.
func codexPlugin(name, marketplace, dir string, warn func(string)) InstalledPlugin {
	p := InstalledPlugin{
		Name:        name,
		Marketplace: marketplace,
		Version:     filepath.Base(dir),
		Path:        dir,
		BuiltIn:     slices.Contains(codexBuiltInMarketplaces, marketplace),
	}
	var m pluginManifest
	manifest := firstFile(dir, "plugin.json")
	if manifest == "" || !readJSON(manifest, &m, warn) || !strings.HasPrefix(m.Schema, "https://agent-plugins.org/schemas/") {
		m = pluginManifest{}
		if manifest = firstFile(dir, ".codex-plugin/plugin.json", ".claude-plugin/plugin.json", ".cursor-plugin/plugin.json"); manifest != "" {
			readJSON(manifest, &m, warn)
		}
	}
	if m.Version != "" {
		p.Version = m.Version
	}
	p.Skills = manifestSkills(m, manifest, dir, false, warn)
	p.Servers = MCPConfig{Format: mcp.CodexJSON}
	hooks, iface := m.Hooks, m.Interface
	if strings.HasPrefix(m.Schema, "https://agent-plugins.org/schemas/") {
		// An Agent Plugins bundle: ${PLUGIN_ROOT} stands for dir, and a
		// server that names no cwd runs there.
		p.Servers.Vars = map[string]string{"PLUGIN_ROOT": dir}
		p.Servers.RunInRoot = true
		if openai := m.Extensions.OpenAI; len(openai.Hooks) > 0 || openai.Interface != (codexInterface{}) {
			hooks, iface = openai.Hooks, openai.Interface
		}
	}
	p.Servers.Path, p.Servers.Data = manifestServers(m, manifest, dir, false, warn, ".mcp.json", "mcp.json")
	if manifest == "" {
		manifest = filepath.Join(dir, ".codex-plugin", "plugin.json")
	}
	p.Hooks = manifestHooks(hooks, manifest, dir, false, false, warn)
	icon, field := iface.icon()
	p.Icon = pluginIcon(icon, manifest, field, dir, false, warn)
	p.URL = m.webURL()
	return p
}

// versionName is what Codex allows in a version directory name.
var versionName = regexp.MustCompile(`^[A-Za-z0-9.+_-]+$`)

// activeVersion is the version directory Codex loads: local when present,
// else the highest by semver, comparing as strings where either side is not
// one. Names that are not versions are ignored.
func activeVersion(names []string) string {
	best := ""
	for _, n := range names {
		if !versionName.MatchString(n) {
			continue
		}
		if n == "local" {
			return n
		}
		if best == "" || versionLess(best, n) {
			best = n
		}
	}
	return best
}

// versionLess orders two version names: numerically by semver when both
// parse, a pre-release before its release, else by bytes.
func versionLess(a, b string) bool {
	x, okA := semver(a)
	y, okB := semver(b)
	if !okA || !okB {
		return a < b
	}
	for i := range 3 {
		if x.core[i] != y.core[i] {
			return x.core[i] < y.core[i]
		}
	}
	if (x.pre == "") != (y.pre == "") {
		return x.pre != ""
	}
	return x.pre < y.pre
}

type version struct {
	core [3]int
	pre  string
}

// semver parses MAJOR.MINOR.PATCH with an optional -pre-release and +build.
func semver(s string) (version, bool) {
	var v version
	s, _, _ = strings.Cut(s, "+")
	s, v.pre, _ = strings.Cut(s, "-")
	parts := strings.Split(s, ".")
	if len(parts) != 3 {
		return v, false
	}
	for i, part := range parts {
		n, err := strconv.Atoi(part)
		if err != nil || n < 0 || part != strconv.Itoa(n) {
			return v, false
		}
		v.core[i] = n
	}
	return v, true
}

// PluginInputs: Codex keeps one folder per plugin version in its cache:
// watched down to each version's own folder.
func (c codex) PluginInputs(d home.Dirs) Inputs {
	cache := filepath.Join(c.ConfigDir(d), "plugins", "cache")
	return Inputs{Folders: []Folder{{Path: cache, Depth: 3}}, Content: []string{cache}}
}
