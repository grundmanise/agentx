package scan

import (
	"os"
	"path/filepath"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/mcp"
)

// cursor is the Grok Build desktop app, named Cursor until November 2026,
// which still keeps its configuration in ~/.cursor. The Grok Build CLI keeps
// its own in ~/.grok and is the grok client.
type cursor struct{}

func (cursor) Slug() string                 { return "cursor" }
func (cursor) Name() string                 { return "Grok Build" }
func (cursor) ConfigDir(d home.Dirs) string { return filepath.Join(d.User, ".cursor") }

func (c cursor) SkillsDir(d home.Dirs) string { return filepath.Join(c.ConfigDir(d), "skills") }
func (cursor) ProjectSkillsDir() string       { return ".cursor/skills" }

// BuiltInSkillsDir holds the skills the app installs and updates itself.
func (c cursor) BuiltInSkillsDir(d home.Dirs) string {
	return filepath.Join(c.ConfigDir(d), "skills-cursor")
}
func (c cursor) MCPConfigs(d home.Dirs) []MCPConfig {
	return []MCPConfig{{Path: filepath.Join(c.ConfigDir(d), "mcp.json"), Format: mcp.CursorJSON}}
}

// Plugins are the user-local plugins, one per directory under plugins/local
// (a symlink is followed only when it stays inside that directory), and the
// marketplace plugins the client cached under
// plugins/cache/<marketplace>/<name>/<version> once a .cache-complete marker
// says the copy finished; a version without one is a warning. Cursor keeps
// its install records in the account, so a cached plugin is installed, not
// necessarily enabled. The Claude Code plugins Cursor imports are reported
// under Claude Code only.
func (c cursor) Plugins(d home.Dirs, warn func(string)) []InstalledPlugin {
	root := filepath.Join(c.ConfigDir(d), "plugins")
	var plugins []InstalledPlugin
	local := filepath.Join(root, "local")
	realLocal, _ := filepath.EvalSymlinks(local)
	entries, err := os.ReadDir(local)
	if err != nil && !os.IsNotExist(err) {
		warn(err.Error() + ", skipped")
	}
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".") {
			continue
		}
		path := filepath.Join(local, e.Name())
		if e.Type()&os.ModeSymlink != 0 {
			real, err := filepath.EvalSymlinks(path)
			if err != nil {
				warn(path + ": broken symlink, skipped")
				continue
			}
			if !strings.HasPrefix(real, realLocal+string(filepath.Separator)) {
				warn(path + ": symlink resolves outside " + local + ", skipped")
				continue
			}
		}
		if info, err := os.Stat(path); err != nil || !info.IsDir() {
			continue
		}
		plugins = append(plugins, cursorPlugin(e.Name(), "", "", path, warn))
	}
	cache := filepath.Join(root, "cache")
	for _, marketplace := range subdirs(cache, warn) {
		for _, name := range subdirs(filepath.Join(cache, marketplace), warn) {
			for _, version := range subdirs(filepath.Join(cache, marketplace, name), warn) {
				dir := filepath.Join(cache, marketplace, name, version)
				if firstFile(dir, ".cache-complete") == "" {
					warn(dir + ": incomplete plugin cache, skipped")
					continue
				}
				plugins = append(plugins, cursorPlugin(name, marketplace, version, dir, warn))
			}
		}
	}
	return plugins
}

// cursorPlugin reads the plugin at dir: the first of the .cursor-plugin,
// .claude-plugin and root manifests names and versions it, falling back to
// the directory names. Skills live in the manifest's skills paths, else
// under skills; servers are the manifest's mcpServers object or the file
// it names, else mcp.json, else .mcp.json, with ${CURSOR_PLUGIN_ROOT} and
// ${CLAUDE_PLUGIN_ROOT} standing for dir. Hooks are what the manifest's
// hooks declares, else hooks/hooks.json; the icon is the manifest's logo,
// else, for a Claude Code manifest, its icon. Its URL is the manifest's.
func cursorPlugin(name, marketplace, version, dir string, warn func(string)) InstalledPlugin {
	var m pluginManifest
	manifest := firstFile(dir, ".cursor-plugin/plugin.json", ".claude-plugin/plugin.json", "plugin.json")
	if manifest != "" {
		readJSON(manifest, &m, warn)
	}
	p := InstalledPlugin{
		Name:        m.Name,
		Marketplace: marketplace,
		Version:     m.Version,
		Path:        dir,
		Skills:      manifestSkills(m, manifest, dir, true, warn),
		Servers: MCPConfig{
			Format: mcp.CursorJSON,
			Vars:   map[string]string{"CURSOR_PLUGIN_ROOT": dir, "CLAUDE_PLUGIN_ROOT": dir},
		},
	}
	p.Servers.Path, p.Servers.Data = manifestServers(m, manifest, dir, true, warn, "mcp.json", ".mcp.json")
	if manifest == "" {
		manifest = filepath.Join(dir, ".cursor-plugin", "plugin.json")
	}
	p.Hooks = manifestHooks(m.Hooks, manifest, dir, true, false, warn)
	if m.Logo != "" {
		p.Icon = pluginIcon(m.Logo, manifest, "logo", dir, true, warn)
	} else {
		p.Icon = pluginIcon(m.Icon, manifest, "icon", dir, true, warn)
	}
	p.URL = m.webURL()
	if p.Name == "" {
		p.Name = name
	}
	if p.Version == "" {
		p.Version = version
	}
	return p
}

// PluginInputs: Cursor has local plugins, one folder each, and a cache with
// one folder per plugin version, watched down to each version's own folder,
// where the marker of a finished copy lands.
func (c cursor) PluginInputs(d home.Dirs) Inputs {
	local := filepath.Join(c.ConfigDir(d), "plugins", "local")
	cache := filepath.Join(c.ConfigDir(d), "plugins", "cache")
	return Inputs{Folders: []Folder{{Path: local}, {Path: cache, Depth: 3}}, Content: []string{local, cache}}
}
