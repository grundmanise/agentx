package scan

import (
	"path/filepath"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/mcp"
)

// antigravity is the Antigravity app or the Antigravity CLI: the app keeps
// its skills in ~/.gemini/config/skills, the CLI in its own directory, and
// both read their user-scope MCP servers from ~/.gemini/config/mcp_config.json.
type antigravity struct{ pathClient }

func (antigravity) MCPConfigs(d home.Dirs) []MCPConfig {
	return []MCPConfig{{Path: filepath.Join(d.User, ".gemini", "config", "mcp_config.json"), Format: mcp.AntigravityJSON}}
}
