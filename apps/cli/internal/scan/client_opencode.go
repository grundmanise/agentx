package scan

import (
	"path/filepath"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/mcp"
)

type openCode struct{}

func (openCode) Slug() string                   { return "opencode" }
func (openCode) Name() string                   { return "OpenCode" }
func (openCode) ConfigDir(d home.Dirs) string   { return filepath.Join(d.Config, "opencode") }
func (c openCode) SkillsDir(d home.Dirs) string { return filepath.Join(c.ConfigDir(d), "skills") }
func (openCode) ProjectSkillsDir() string       { return ".agents/skills" }

// MCPConfigs are the global opencode.json and opencode.jsonc, which
// OpenCode both reads.
func (c openCode) MCPConfigs(d home.Dirs) []MCPConfig {
	return []MCPConfig{
		{Path: filepath.Join(c.ConfigDir(d), "opencode.json"), Format: mcp.OpenCodeJSON},
		{Path: filepath.Join(c.ConfigDir(d), "opencode.jsonc"), Format: mcp.OpenCodeJSON},
	}
}
func (openCode) Plugins(home.Dirs, func(string)) []InstalledPlugin { return nil }
func (openCode) PluginInputs(home.Dirs) Inputs                     { return Inputs{} }
