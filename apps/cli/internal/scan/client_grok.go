package scan

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"github.com/BurntSushi/toml"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/mcp"
	"github.com/grundmanise/agentx/apps/cli/internal/weburl"
)

// grok is the Grok Build CLI, which keeps its configuration in ~/.grok.
type grok struct{ pathClient }

// MCPConfigs is config.toml, where disabled_mcp_servers also lists the
// servers `grok mcp disable` turned off, and the Grok Build desktop app's
// ~/.cursor/mcp.json, which the CLI also reads unless [compat.cursor] sets
// mcps = false. A file that cannot be read turns nothing off.
func (g grok) MCPConfigs(d home.Dirs) []MCPConfig {
	path := filepath.Join(g.ConfigDir(d), "config.toml")
	var config struct {
		Disabled []string `toml:"disabled_mcp_servers"`
		Compat   struct {
			Cursor struct {
				MCPs *bool `toml:"mcps"`
			} `toml:"cursor"`
		} `toml:"compat"`
	}
	_, _ = toml.DecodeFile(path, &config)
	disabled := func(name string) bool { return slices.Contains(config.Disabled, name) }
	configs := []MCPConfig{{Path: path, Format: mcp.GrokTOML, Disabled: disabled}}
	if on := config.Compat.Cursor.MCPs; on == nil || *on {
		configs = append(configs, MCPConfig{Path: filepath.Join(d.User, ".cursor", "mcp.json"), Format: mcp.GrokJSON, Disabled: disabled})
	}
	return configs
}

// grokPluginsConfig is the [plugins] table of managed_config.toml and
// config.toml in ~/.grok. A list or install_dir set in config.toml
// replaces the one of managed_config.toml.
type grokPluginsConfig struct {
	Enabled, Disabled []string
	InstallDir        string
}

// grokRegistry is registry.json in the install directory, where
// `grok plugin install` records each source it copied there: its directory,
// the plugins in it with their subdirectory and version, the git URL it was
// cloned from and the marketplace it was installed from.
type grokRegistry struct {
	Repos map[string]struct {
		Kind struct {
			Type string `json:"type"`
			URL  string `json:"url"`
		} `json:"kind"`
		Path    string `json:"path"`
		Plugins map[string]struct {
			Subdir  string `json:"subdir"`
			Version string `json:"version"`
		} `json:"plugins"`
		Marketplace *struct {
			Source string `json:"source_url_or_path"`
			Name   string `json:"source_display_name"`
		} `json:"marketplace"`
	} `json:"repos"`
}

// Plugins are the plugins the Grok Build CLI discovers in ~/.grok: each
// directory under plugins, a symlink followed, and each plugin `grok plugin
// install` copied under installed-plugins, or the install_dir of [plugins],
// as registry.json there records it, with its version, the marketplace it
// came from and the git URL it was cloned from. A directory found twice is
// one plugin, and of two plugins with one name the first is kept. A plugin
// is on when the enabled list of [plugins] names it, by its name or its ID
// user/<hash>/<name>, and the disabled list does not: Grok turns no plugin
// on by itself. The Claude Code plugins Grok also discovers are reported
// under Claude Code only.
func (g grok) Plugins(d home.Dirs, warn func(string)) []InstalledPlugin {
	dir := g.ConfigDir(d)
	config := readGrokPluginsConfig(dir, warn)
	type found struct {
		dir, version, marketplace, url string
	}
	var candidates []found
	plugins := filepath.Join(dir, "plugins")
	entries, err := os.ReadDir(plugins)
	if err != nil && !os.IsNotExist(err) {
		warn(err.Error() + ", skipped")
	}
	for _, e := range entries {
		path := filepath.Join(plugins, e.Name())
		if info, err := os.Stat(path); err == nil && info.IsDir() {
			candidates = append(candidates, found{dir: path})
		}
	}
	installDir := grokInstallDir(d, dir, config)
	var registry grokRegistry
	readJSON(filepath.Join(installDir, "registry.json"), &registry, warn)
	for _, key := range slices.Sorted(maps.Keys(registry.Repos)) {
		repo := registry.Repos[key]
		url := ""
		if repo.Kind.Type == "Git" {
			url = weburl.Of(repo.Kind.URL)
		}
		var marketplace string
		if repo.Marketplace != nil {
			marketplace = repo.Marketplace.Name
			if url == "" {
				url = weburl.Of(repo.Marketplace.Source)
			}
		}
		for _, name := range slices.Sorted(maps.Keys(repo.Plugins)) {
			plugin := repo.Plugins[name]
			path := repo.Path
			if plugin.Subdir != "" {
				if filepath.IsAbs(plugin.Subdir) || slices.Contains(strings.Split(filepath.ToSlash(plugin.Subdir), "/"), "..") {
					warn(filepath.Join(installDir, "registry.json") + ": plugin " + name + " has a subdir outside its source, skipped")
					continue
				}
				path = filepath.Join(path, plugin.Subdir)
			}
			if info, err := os.Stat(path); err != nil || !info.IsDir() {
				warn(path + ": plugin " + name + " is not installed there, skipped")
				continue
			}
			candidates = append(candidates, found{path, plugin.Version, marketplace, url})
		}
	}
	var out []InstalledPlugin
	seen := map[string]bool{}
	names := map[string]string{}
	for _, c := range candidates {
		real, err := filepath.EvalSymlinks(c.dir)
		if err != nil || seen[real] {
			continue
		}
		seen[real] = true
		p, ok := grokPlugin(c.dir, dir, real, warn)
		if !ok {
			continue
		}
		if first, ok := names[p.Name]; ok {
			warn(c.dir + ": plugin " + p.Name + " is also at " + first + ", skipped")
			continue
		}
		names[p.Name] = c.dir
		id := grokPluginID(real, p.Name)
		on := (slices.Contains(config.Enabled, p.Name) || slices.Contains(config.Enabled, id)) &&
			!slices.Contains(config.Disabled, p.Name) && !slices.Contains(config.Disabled, id)
		p.Enabled = &on
		p.Marketplace = c.marketplace
		if p.Version == "" {
			p.Version = c.version
		}
		if p.URL == "" {
			p.URL = c.url
		}
		out = append(out, p)
	}
	return out
}

// readGrokPluginsConfig reads the [plugins] table of managed_config.toml,
// then config.toml, in the Grok home dir. A list that is not a list of
// strings is left out.
// grokInstallDir is where Grok installs plugins: installed-plugins in its
// configuration directory dir, or the directory config names.
func grokInstallDir(d home.Dirs, dir string, config grokPluginsConfig) string {
	if rel, ok := strings.CutPrefix(config.InstallDir, "~/"); ok {
		return filepath.Join(d.User, rel)
	}
	if config.InstallDir != "" {
		return config.InstallDir
	}
	return filepath.Join(dir, "installed-plugins")
}

func readGrokPluginsConfig(dir string, warn func(string)) grokPluginsConfig {
	var config grokPluginsConfig
	for _, name := range []string{"managed_config.toml", "config.toml"} {
		path := filepath.Join(dir, name)
		var file struct {
			Plugins map[string]toml.Primitive `toml:"plugins"`
		}
		b, err := os.ReadFile(path)
		if err != nil {
			if !os.IsNotExist(err) {
				warn(err.Error() + ", skipped")
			}
			continue
		}
		md, err := toml.Decode(string(b), &file)
		if err != nil {
			warn(path + ": invalid TOML, skipped")
			continue
		}
		for key, value := range file.Plugins {
			var list []string
			switch key {
			case "enabled":
				if md.PrimitiveDecode(value, &list) == nil {
					config.Enabled = list
				}
			case "disabled":
				if md.PrimitiveDecode(value, &list) == nil {
					config.Disabled = list
				}
			case "install_dir":
				_ = md.PrimitiveDecode(value, &config.InstallDir)
			}
		}
	}
	return config
}

// grokPlugin reads the plugin at dir, whose real path is real, or reports
// that dir holds none. The first of the plugin.json, .grok-plugin and
// .claude-plugin manifests names and versions it; one that cannot be read
// or names it badly is a warning, and the directory is no plugin. Without a
// manifest the plugin is named after the directory, and is one only when it
// has skills, commands, agents, hooks/hooks.json, .mcp.json or .lsp.json.
// Skills live in the manifest's skills paths, else under skills; servers
// are the manifest's mcpServers object or the file it names, else .mcp.json,
// with ${GROK_PLUGIN_ROOT} and ${CLAUDE_PLUGIN_ROOT} standing for dir and
// ${GROK_PLUGIN_DATA} and ${CLAUDE_PLUGIN_DATA} for its data directory in
// grokHome. Hooks are what the manifest's hooks declares, else
// hooks/hooks.json. Its URL is the manifest's.
func grokPlugin(dir, grokHome, real string, warn func(string)) (InstalledPlugin, bool) {
	var m pluginManifest
	var name string
	manifest := firstFile(dir, "plugin.json", ".grok-plugin/plugin.json", ".claude-plugin/plugin.json")
	if manifest != "" {
		if !readJSON(manifest, &m, warn) {
			return InstalledPlugin{}, false
		}
		if name = m.Name; !grokPluginName(name) {
			warn(manifest + ": plugin name " + strconv.Quote(name) + " is not 1 to 64 lowercase letters, digits and hyphens, skipped")
			return InstalledPlugin{}, false
		}
	} else {
		name = strings.Trim(strings.Map(func(r rune) rune {
			if r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-' {
				return r
			}
			return '-'
		}, strings.ToLower(filepath.Base(dir))), "-")
		if !grokPluginName(name) || firstDir(dir, "skills", "commands", "agents") == "" &&
			firstFile(dir, "hooks/hooks.json", ".mcp.json", ".lsp.json") == "" {
			return InstalledPlugin{}, false
		}
		manifest = filepath.Join(dir, "plugin.json")
	}
	var inline map[string]json.RawMessage
	if json.Unmarshal(m.MCPServers, &inline) == nil {
		if wrapped := inline["mcpServers"]; len(wrapped) > 0 && wrapped[0] == '{' {
			m.MCPServers = wrapped
		}
	}
	data := filepath.Join(grokHome, "plugin-data", filepath.FromSlash(grokPluginID(real, name)))
	p := InstalledPlugin{
		Name:    name,
		Version: m.Version,
		Path:    dir,
		Skills:  manifestSkills(m, manifest, dir, true, warn),
		Servers: MCPConfig{
			Format: mcp.GrokJSON,
			Vars: map[string]string{
				"GROK_PLUGIN_ROOT": dir, "CLAUDE_PLUGIN_ROOT": dir,
				"GROK_PLUGIN_DATA": data, "CLAUDE_PLUGIN_DATA": data,
			},
		},
		Hooks: manifestHooks(m.Hooks, manifest, dir, true, false, warn),
		URL:   m.webURL(),
	}
	p.Servers.Path, p.Servers.Data = manifestServers(m, manifest, dir, true, warn, ".mcp.json", ".mcp.json")
	return p, true
}

// grokPluginName reports whether name is one Grok accepts: 1 to 64
// lowercase letters, digits and hyphens, neither starting nor ending with
// a hyphen.
func grokPluginName(name string) bool {
	if name == "" || len(name) > 64 || strings.HasPrefix(name, "-") || strings.HasSuffix(name, "-") {
		return false
	}
	return strings.IndexFunc(name, func(r rune) bool {
		return (r < 'a' || r > 'z') && (r < '0' || r > '9') && r != '-'
	}) < 0
}

// grokPluginID is the ID Grok gives a user-scope plugin at the real path
// real: user/<hash>/<name>, the hash being the first 4 bytes of the
// SHA-256 of the path, in hex.
func grokPluginID(real, name string) string {
	sum := sha256.Sum256([]byte(real))
	return "user/" + hex.EncodeToString(sum[:4]) + "/" + name
}

// firstDir is the first of the names that is a directory under dir, or "".
func firstDir(dir string, names ...string) string {
	for _, name := range names {
		path := filepath.Join(dir, name)
		if info, err := os.Stat(path); err == nil && info.IsDir() {
			return path
		}
	}
	return ""
}

// PluginInputs: Grok Build has a managed configuration, local plugins, one
// folder each, and installed plugins with their registry, where the
// configuration says.
func (g grok) PluginInputs(d home.Dirs) Inputs {
	dir := g.ConfigDir(d)
	plugins := filepath.Join(dir, "plugins")
	installDir := grokInstallDir(d, dir, readGrokPluginsConfig(dir, func(string) {}))
	return Inputs{
		Files:   []string{filepath.Join(dir, "managed_config.toml"), filepath.Join(installDir, "registry.json")},
		Folders: []Folder{{Path: plugins}},
		Content: []string{plugins, installDir},
	}
}
