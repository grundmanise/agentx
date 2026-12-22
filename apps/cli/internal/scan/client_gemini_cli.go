package scan

import (
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/mcp"
	"github.com/grundmanise/agentx/apps/cli/internal/weburl"
)

type geminiCLI struct{}

func (geminiCLI) Slug() string                   { return "gemini-cli" }
func (geminiCLI) Name() string                   { return "Gemini CLI" }
func (geminiCLI) ConfigDir(d home.Dirs) string   { return filepath.Join(d.User, ".gemini") }
func (c geminiCLI) SkillsDir(d home.Dirs) string { return filepath.Join(c.ConfigDir(d), "skills") }
func (geminiCLI) ProjectSkillsDir() string       { return ".gemini/skills" }

func (c geminiCLI) MCPConfigs(d home.Dirs) []MCPConfig {
	return []MCPConfig{{Path: filepath.Join(c.ConfigDir(d), "settings.json"), Format: mcp.GeminiJSON, Disabled: c.disabled(d)}}
}

// disabled names the servers Gemini CLI does not start: those settings.json
// lists under mcp.excluded or leaves out of a non-empty mcp.allowed, and
// those `gemini mcp disable` recorded in mcp-server-enablement.json by
// lowercased name. A file that cannot be read turns nothing off.
func (c geminiCLI) disabled(d home.Dirs) func(string) bool {
	var settings struct {
		MCP struct {
			Allowed  []string `json:"allowed"`
			Excluded []string `json:"excluded"`
		} `json:"mcp"`
	}
	var enablement map[string]struct {
		Enabled *bool `json:"enabled"`
	}
	readQuiet(filepath.Join(c.ConfigDir(d), "settings.json"), &settings)
	readQuiet(filepath.Join(c.ConfigDir(d), "mcp-server-enablement.json"), &enablement)
	return func(name string) bool {
		if e, ok := enablement[strings.ToLower(name)]; ok && e.Enabled != nil && !*e.Enabled {
			return true
		}
		allowed := settings.MCP.Allowed
		return slices.Contains(settings.MCP.Excluded, name) || len(allowed) > 0 && !slices.Contains(allowed, name)
	}
}

// Plugins are Gemini's extensions: every ~/.gemini/extensions/<dir> holding a
// gemini-extension.json, which names the extension and declares its servers.
// The marketplace is the source recorded by the install metadata next to it,
// or empty for an extension without one; a source installed from git or a
// GitHub release is its URL too.
func (c geminiCLI) Plugins(d home.Dirs, warn func(string)) []InstalledPlugin {
	root := filepath.Join(c.ConfigDir(d), "extensions")
	entries, err := os.ReadDir(root)
	if err != nil {
		if !os.IsNotExist(err) {
			warn(err.Error() + ", skipped")
		}
		return nil
	}
	var plugins []InstalledPlugin
	for _, e := range entries {
		dir := filepath.Join(root, e.Name())
		if info, err := os.Stat(dir); err != nil || !info.IsDir() {
			continue // Gemini keeps its own files next to the extensions
		}
		manifest := filepath.Join(dir, "gemini-extension.json")
		var ext struct {
			Name    string `json:"name"`
			Version string `json:"version"`
		}
		if !readJSON(manifest, &ext, warn) {
			continue
		}
		var install struct {
			Source string `json:"source"`
			Type   string `json:"type"`
		}
		readJSON(filepath.Join(dir, ".gemini-extension-install.json"), &install, warn)
		p := InstalledPlugin{
			Name:        ext.Name,
			Marketplace: install.Source,
			Version:     ext.Version,
			Path:        dir,
			Skills:      []string{filepath.Join(dir, "skills")},
			Servers: MCPConfig{
				Path:     manifest,
				Format:   mcp.GeminiJSON,
				Vars:     map[string]string{"extensionPath": dir, "/": string(filepath.Separator), "pathSeparator": string(filepath.Separator)},
				Disabled: c.disabled(d),
			},
		}
		if install.Type == "git" || install.Type == "github-release" {
			p.URL = weburl.Of(install.Source)
		}
		if p.Name == "" {
			p.Name = e.Name()
		}
		plugins = append(plugins, p)
	}
	return plugins
}

// PluginInputs: Gemini CLI records the servers `gemini mcp disable` turned
// off, and has one folder per extension, with its manifest in it.
func (c geminiCLI) PluginInputs(d home.Dirs) Inputs {
	extensions := filepath.Join(c.ConfigDir(d), "extensions")
	return Inputs{
		Files:   []string{filepath.Join(c.ConfigDir(d), "mcp-server-enablement.json")},
		Folders: []Folder{{Path: extensions, Depth: 1}},
		Content: []string{extensions},
	}
}
