package scan

import (
	"path/filepath"
	"slices"

	"github.com/BurntSushi/toml"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/mcp"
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
