package scan

import (
	"path/filepath"
	"slices"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// Inputs are user-scope paths the scan reads, by how serve learns that
// one changed.
type Inputs struct {
	// Skills are skills folders, watched with every folder below them.
	Skills []string
	// Files are watched by name: MCP configuration files and the files
	// where clients record their plugins and turn them on or off.
	Files []string
	// Folders are plugin folders, watched only as deep as each says.
	Folders []Folder
	// Content are folders the scan reads whole but serve does not watch:
	// the plugins' own files. A plugin added or removed changes a file or
	// a folder above; an edit inside a plugin shows at the next scan.
	Content []string
}

// Folder is a directory serve watches with its subdirectories Depth levels
// down: deep enough to see a plugin arrive or leave, not every file in it.
type Folder struct {
	Path  string
	Depth int
}

// pluginInputs is a client that reads its plugins, and whether they and
// its MCP servers are on, from paths besides its skills folders and MCP
// configuration files.
type pluginInputs interface {
	pluginInputs(d home.Dirs) Inputs
}

// Watched is every user-scope path the scan reads skills, MCP servers and
// plugins from, each once, in registry order: the library, each client's
// skills folders, built-in skills folder and MCP configuration files, and
// the plugin records, plugin folders and plugin files of each client that
// has plugins. Detection is left out on purpose: these are the paths serve
// watches, and a client whose configuration appears while serve runs must
// be watched from the sync that first sees it. A path no detected client
// reads costs a rescan that finds the inventory unchanged.
func Watched(d home.Dirs) Inputs {
	in := Inputs{Skills: []string{d.Library}}
	for _, c := range registry {
		in.Skills = appendNew(in.Skills, SkillsDirs(c, d)...)
		if bi, ok := c.(builtInSkills); ok {
			in.Skills = appendNew(in.Skills, bi.BuiltInSkillsDir(d))
		}
		for _, config := range c.MCPConfigs(d) {
			in.Files = appendNew(in.Files, config.Path)
		}
		p, ok := c.(pluginInputs)
		if !ok {
			continue
		}
		more := p.pluginInputs(d)
		in.Skills = appendNew(in.Skills, more.Skills...)
		in.Files = appendNew(in.Files, more.Files...)
		in.Content = appendNew(in.Content, more.Content...)
		for _, folder := range more.Folders {
			if !slices.ContainsFunc(in.Folders, func(f Folder) bool { return f.Path == folder.Path }) {
				in.Folders = append(in.Folders, folder)
			}
		}
	}
	return in
}

// appendNew appends to list each of paths it does not hold yet.
func appendNew(list []string, paths ...string) []string {
	for _, p := range paths {
		if !slices.Contains(list, p) {
			list = append(list, p)
		}
	}
	return list
}

// Claude Code records its plugins and the marketplaces they come from, and
// turns plugins on and off in its settings. The plugins are copied into
// the cache.
func (c claudeCode) pluginInputs(d home.Dirs) Inputs {
	plugins := filepath.Join(c.ConfigDir(d), "plugins")
	return Inputs{
		Files: []string{
			filepath.Join(plugins, "installed_plugins.json"),
			filepath.Join(plugins, "known_marketplaces.json"),
			filepath.Join(c.ConfigDir(d), "settings.json"),
		},
		Content: []string{filepath.Join(plugins, "cache")},
	}
}

// Codex keeps one folder per plugin version in its cache: watched down to
// each version's own folder.
func (c codex) pluginInputs(d home.Dirs) Inputs {
	cache := filepath.Join(c.ConfigDir(d), "plugins", "cache")
	return Inputs{Folders: []Folder{{Path: cache, Depth: 3}}, Content: []string{cache}}
}

// Cursor has local plugins, one folder each, and a cache with one folder
// per plugin version, watched down to each version's own folder, where
// the marker of a finished copy lands.
func (c cursor) pluginInputs(d home.Dirs) Inputs {
	local := filepath.Join(c.ConfigDir(d), "plugins", "local")
	cache := filepath.Join(c.ConfigDir(d), "plugins", "cache")
	return Inputs{Folders: []Folder{{Path: local}, {Path: cache, Depth: 3}}, Content: []string{local, cache}}
}

// Gemini CLI records the servers `gemini mcp disable` turned off, and has
// one folder per extension, with its manifest in it.
func (c geminiCLI) pluginInputs(d home.Dirs) Inputs {
	extensions := filepath.Join(c.ConfigDir(d), "extensions")
	return Inputs{
		Files:   []string{filepath.Join(c.ConfigDir(d), "mcp-server-enablement.json")},
		Folders: []Folder{{Path: extensions, Depth: 1}},
		Content: []string{extensions},
	}
}

// GitHub Copilot turns servers off in its settings.
func (c githubCopilot) pluginInputs(d home.Dirs) Inputs {
	return Inputs{Files: []string{filepath.Join(c.ConfigDir(d), "settings.json")}}
}

// Grok Build has a managed configuration, local plugins, one folder each,
// and installed plugins with their registry, where the configuration says.
func (g grok) pluginInputs(d home.Dirs) Inputs {
	dir := g.ConfigDir(d)
	plugins := filepath.Join(dir, "plugins")
	installDir := grokInstallDir(d, dir, readGrokPluginsConfig(dir, func(string) {}))
	return Inputs{
		Files:   []string{filepath.Join(dir, "managed_config.toml"), filepath.Join(installDir, "registry.json")},
		Folders: []Folder{{Path: plugins}},
		Content: []string{plugins, installDir},
	}
}
