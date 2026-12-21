package scan

import (
	"path/filepath"
	"slices"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// Folder is a directory serve watches with its subdirectories Depth levels
// down: deep enough to see a plugin arrive or leave, not every file in it.
type Folder struct {
	Path  string
	Depth int
}

// recorded is a client that reads its plugins, and whether they and its MCP
// servers are on, from files and folders besides its MCP configuration
// files.
type recorded interface {
	Records(d home.Dirs) (files []string, folders []Folder)
}

// ConfigInputs are the user-scope files and folders the registered clients'
// MCP servers and plugins are read from, each once, in registry order: every
// MCP configuration file, and the records and plugin folders of each client
// that has them. Like UserSkillsDirs, it leaves detection out: these are
// what serve watches.
func ConfigInputs(d home.Dirs) (files []string, folders []Folder) {
	for _, c := range registry {
		for _, config := range c.MCPConfigs(d) {
			if !slices.Contains(files, config.Path) {
				files = append(files, config.Path)
			}
		}
		r, ok := c.(recorded)
		if !ok {
			continue
		}
		fs, ds := r.Records(d)
		for _, f := range fs {
			if !slices.Contains(files, f) {
				files = append(files, f)
			}
		}
		for _, folder := range ds {
			if !slices.ContainsFunc(folders, func(f Folder) bool { return f.Path == folder.Path }) {
				folders = append(folders, folder)
			}
		}
	}
	return files, folders
}

// Records: the install records, the known marketplaces and the settings
// that turn plugins on and off.
func (c claudeCode) Records(d home.Dirs) ([]string, []Folder) {
	plugins := filepath.Join(c.ConfigDir(d), "plugins")
	return []string{
		filepath.Join(plugins, "installed_plugins.json"),
		filepath.Join(plugins, "known_marketplaces.json"),
		filepath.Join(c.ConfigDir(d), "settings.json"),
	}, nil
}

// Records: the plugin cache, down to each version's own files.
func (c codex) Records(d home.Dirs) ([]string, []Folder) {
	return nil, []Folder{{Path: filepath.Join(c.ConfigDir(d), "plugins", "cache"), Depth: 3}}
}

// Records: the local plugins and the plugin cache, down to each version's
// own files, where the marker of a finished copy lands.
func (c cursor) Records(d home.Dirs) ([]string, []Folder) {
	root := filepath.Join(c.ConfigDir(d), "plugins")
	return nil, []Folder{{Path: filepath.Join(root, "local")}, {Path: filepath.Join(root, "cache"), Depth: 3}}
}

// Records: the servers `gemini mcp disable` turned off, and the extensions
// with their manifests.
func (c geminiCLI) Records(d home.Dirs) ([]string, []Folder) {
	return []string{filepath.Join(c.ConfigDir(d), "mcp-server-enablement.json")},
		[]Folder{{Path: filepath.Join(c.ConfigDir(d), "extensions"), Depth: 1}}
}

// Records: the settings that turn servers off.
func (c githubCopilot) Records(d home.Dirs) ([]string, []Folder) {
	return []string{filepath.Join(c.ConfigDir(d), "settings.json")}, nil
}

// Records: the managed configuration, the plugins folder and the registry
// of installed plugins, where the configuration says it is.
func (g grok) Records(d home.Dirs) ([]string, []Folder) {
	dir := g.ConfigDir(d)
	installDir := grokInstallDir(d, dir, readGrokPluginsConfig(dir, func(string) {}))
	return []string{filepath.Join(dir, "managed_config.toml"), filepath.Join(installDir, "registry.json")},
		[]Folder{{Path: filepath.Join(dir, "plugins")}}
}
