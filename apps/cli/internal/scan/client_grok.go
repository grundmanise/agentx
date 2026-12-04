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
// servers `grok mcp disable` turned off. A file that cannot be read turns
// nothing off.
func (g grok) MCPConfigs(d home.Dirs) []MCPConfig {
	path := filepath.Join(g.ConfigDir(d), "config.toml")
	var config struct {
		Disabled []string `toml:"disabled_mcp_servers"`
	}
	_, _ = toml.DecodeFile(path, &config)
	return []MCPConfig{{
		Path:     path,
		Format:   mcp.GrokTOML,
		Disabled: func(name string) bool { return slices.Contains(config.Disabled, name) },
	}}
}
