package cli

import (
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"sort"
	"strings"
	"testing"
	"time"
	"unicode"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/testshim"
)

var update = flag.Bool("update", false, "rewrite the golden inventory files from the current output")

// fixture builds one machine under the harness's HOME. Paths are relative to
// HOME, link targets too. The library is moved under HOME so that every path
// in the inventory starts with it.
type fixture struct {
	files    map[string]string
	links    map[string]string
	dirs     []string
	settings string // settings.json content, "" for none
	project  string // passed to --project, relative to HOME
}

const skillMD = "---\nname: %s\ndescription: %s\n---\n\n# %s\n"

// pngIcon and jpegIcon are the signatures the scan recognises an icon's
// format by; the rest of an image is not read, so a fixture needs no more.
const (
	pngIcon  = "\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
	jpegIcon = "\xFF\xD8\xFF\xE0JFIF"
)

func skill(name, description string) string {
	return fmt.Sprintf(skillMD, name, description, name)
}

func (h *harness) build(t *testing.T, f fixture) {
	t.Helper()
	h.library = filepath.Join(h.home, ".agents", "skills")
	h.env["AGENTX_LIBRARY"] = h.library
	h.config = filepath.Join(h.home, ".config")
	h.env["XDG_CONFIG_HOME"] = h.config
	for _, dir := range f.dirs {
		if err := os.MkdirAll(filepath.Join(h.home, dir), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for path, content := range f.files {
		full := filepath.Join(h.home, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		content = strings.ReplaceAll(content, "$HOME", h.home) // a config file that names an absolute path
		if err := os.WriteFile(full, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for path, target := range f.links {
		full := filepath.Join(h.home, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(filepath.Join(h.home, target), full); err != nil {
			t.Fatal(err)
		}
	}
	if f.settings != "" {
		if err := os.WriteFile(filepath.Join(h.agentx, "settings.json"), []byte(f.settings), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	// A fixed machine id: the platform-derived id depends on the user id
	// running the tests, which a golden file cannot know.
	if err := os.WriteFile(filepath.Join(h.agentx, "machine.json"), []byte(`{"id": "0123456789abcdef0123456789abcdef"}`+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	h.env["AGENTX_INSTANCE_ID"] = "instance-test"
}

// portable replaces HOME with ~, and agentx home with $AGENTX_HOME, so
// output compares across temporary directories.
func (h *harness) portable(text string) string {
	for dir, name := range map[string]string{h.home: "~", h.agentx: "$AGENTX_HOME"} {
		if real, err := filepath.EvalSymlinks(dir); err == nil && real != dir {
			text = strings.ReplaceAll(text, real, name)
		}
		text = strings.ReplaceAll(text, dir, name)
	}
	return text
}

var fixtures = map[string]fixture{
	"claude-skill-beside-cursor": {
		dirs: []string{".cursor"},
		files: map[string]string{
			".claude/skills/commit/SKILL.md": skill("commit", "Write a commit message"),
		},
	},
	"all-clients": {
		dirs: []string{".codex", ".gemini", ".config/devin", ".copilot", ".cursor/skills/.hidden", ".cursor/skills/node_modules/pkg", ".cursor/skills/no-skill-md"},
		files: map[string]string{
			".claude/skills/commit/SKILL.md":           skill("commit", "Write a commit message"),
			".cursor/skills/review/SKILL.md":           "---\nname: \"review\"\ndescription: >-\n  Review a change\n  before merging\n---\n",
			".cursor/skills/node_modules/pkg/SKILL.md": skill("pkg", "Not a skill"),
			".cursor/skills/.hidden/SKILL.md":          skill("hidden", "Not a skill"),
			".cursor/skills/no-skill-md/README.md":     "no skill here",
			".codex/skills/plan/SKILL.md":              skill("plan", "Plan a task"),
			".gemini/skills/plan/SKILL.md":             skill("plan", "Plan a task"),
			".config/devin/skills/deploy/SKILL.md":     skill("deploy", "Deploy the service"),
			".copilot/skills/test/SKILL.md":            skill("test", "Write tests"),
		},
		settings: `{"schema_version":1,"disabled_configurations":["devin"],"copy_mode":{"review":["cursor"]}}`,
	},
	"symlink-chain": {
		dirs: []string{".codex"},
		files: map[string]string{
			".agents/skills/commit/SKILL.md": skill("commit", "Write a commit message"),
		},
		links: map[string]string{
			".claude/skills/commit": ".agents/skills/commit",
			".cursor/skills/commit": ".claude/skills/commit",
			".codex/skills":         ".claude/skills",
		},
	},
	"broken-symlink": {
		files: map[string]string{
			".claude/skills/commit/SKILL.md": skill("commit", "Write a commit message"),
		},
		links: map[string]string{
			".claude/skills/gone": ".agents/skills/missing",
		},
	},
	"broken-symlinks": {
		files: map[string]string{
			".claude/skills/commit/SKILL.md": skill("commit", "Write a commit message"),
		},
		links: map[string]string{
			".claude/skills/gone": ".agents/skills/missing",
			".claude/skills/lost": ".agents/skills/missing",
		},
	},
	// No client here reads the library, so a warning about a directory of
	// it can only come from the scan's own read of the library, the one
	// the inventory's library entries are built from.
	"library-broken-symlink": {
		files: map[string]string{
			".claude/skills/commit/SKILL.md": skill("commit", "Write a commit message"),
			".agents/skills/real/SKILL.md":   skill("real", "A library skill"),
		},
		links: map[string]string{
			".agents/skills/dangling": ".agents/skills/missing",
		},
	},
	"library-read-by-codex": {
		dirs: []string{".codex", ".gemini", ".cursor"},
		files: map[string]string{
			".agents/skills/commit/SKILL.md": skill("commit", "Write a commit message"),
		},
		settings: `{"schema_version":1,"disabled_configurations":["codex"]}`,
	},
	"unparsable-frontmatter": {
		files: map[string]string{
			".claude/skills/no-frontmatter/SKILL.md": "# Just a heading\n",
			".claude/skills/broken/SKILL.md":         "---\nname: broken\nthis line is not a key\n---\n",
			".claude/skills/unclosed/SKILL.md":       "---\nname: unclosed\n",
			".claude/skills/nameless/SKILL.md":       "---\ndescription: No name here\n---\n",
		},
	},
	// The frontmatter block is YAML: every scalar form it allows reaches the
	// description, and a nested block contributes nothing.
	"frontmatter-scalars": {
		files: map[string]string{
			".claude/skills/continued/SKILL.md": "---\nname: continued\ndescription:\n  A description continued on\n  the lines below its key\n---\n",
			".claude/skills/folded/SKILL.md":    "---\nname: folded\ndescription: >-\n  A folded description\n  joined with spaces\n---\n",
			".claude/skills/literal/SKILL.md":   "---\nname: literal\ndescription: |\n  first line\n  second line\n---\n",
			".claude/skills/nested/SKILL.md":    "---\nname: nested\ndescription: A skill with a nested block\nmetadata:\n  author: someone\n  version: \"3.0.0\"\n---\n",
		},
	},
	"nested-symlink": {
		files: map[string]string{
			".claude/skills/docs/SKILL.md":         skill("docs", "Read the docs"),
			".claude/skills/docs/guide/GUIDE.md":   "the guide\n",
			".claude/skills/docs/guide/.hidden.md": "hidden but hashed\n",
			"elsewhere.txt":                        "outside the skill\n",
		},
		links: map[string]string{
			".claude/skills/docs/README.md":   ".claude/skills/docs/guide/GUIDE.md",
			".claude/skills/docs/outside.md":  "elsewhere.txt",
			".claude/skills/docs/guide-again": ".claude/skills/docs/guide",
			".claude/skills/docs/loop":        ".claude/skills/docs",
		},
	},
	"project-scope": {
		dirs: []string{".cursor", ".copilot"},
		files: map[string]string{
			".claude/skills/commit/SKILL.md":                  skill("commit", "Write a commit message"),
			"work/app/.claude/skills/migrate/SKILL.md":        skill("migrate", "Run a migration"),
			"work/app/.agents/skills/lint/SKILL.md":           skill("lint", "Lint the code"),
			"work/app/.github/skills/release/SKILL.md":        skill("release", "Cut a release"),
			"work/app/.cursor/skills/node_modules/x/SKILL.md": skill("x", "Not a skill"),
		},
		project: "work/app",
	},
	"mcp-all-clients": {
		dirs: []string{".claude", ".codex", ".cursor", ".gemini", ".gemini/antigravity", ".gemini/antigravity-cli", ".config/devin", ".copilot", ".config/opencode", ".grok"},
		files: map[string]string{
			".claude.json": `{"numStartups": 3, "mcpServers": {
  "context7": {"type": "stdio", "command": "npx", "args": ["-y", "@upstash/context7-mcp@1.0.0"], "env": {"CONTEXT7_TOKEN": "secret-claude-env-value"}},
  "stripe": {"type": "http", "url": "https://MCP.Stripe.com:443/", "headers": {"Authorization": "Bearer secret-claude-header-value"}},
  "legacy": {"type": "sse", "url": "https://legacy.example.com/sse"}}}`,
			".cursor/mcp.json": `{"mcpServers": {
  "context7": {"command": "npx", "args": ["-y", "@upstash/context7-mcp"]},
  "stripe": {"url": "https://mcp.stripe.com", "headers": {"X-Key": "secret-cursor-header-value"}},
  "pg": {"command": "docker", "args": ["run", "-i", "--rm", "-e", "PGURL", "ghcr.io/example/pg-mcp:1.4"], "env": {"PGURL": "secret-cursor-env-value"}}}}`,
			// Grok Build CLI: a URL ending in /sse is an SSE endpoint, and
			// enabled = false or disabled_mcp_servers turns a server off.
			".grok/config.toml": `disabled_mcp_servers = ["memory"]

[mcp_servers.git]
command = "uvx"
args = ["mcp-server-git==0.6"]
env = { GIT_TOKEN = "secret-grok-env-value" }

[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"
headers = { "X-Team" = "secret-grok-header-value" }
bearer_token_env_var = "LINEAR_TOKEN"

[mcp_servers.events]
url = "https://events.example.com/sse"

[mcp_servers.sentry]
url = "https://mcp.sentry.dev/mcp"
enabled = false

[mcp_servers.memory]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-memory"]
`,
			".codex/config.toml": "model = \"o3\"\n\n[mcp_servers.fetch]\ncommand = \"uvx\"\nargs = [\"mcp-server-fetch==0.6\"]\nenv = { FETCH_KEY = \"secret-codex-env-value\" }\n\n[mcp_servers.figma]\nurl = \"https://mcp.figma.com/mcp\"\nbearer_token_env_var = \"FIGMA_TOKEN\"\nhttp_headers = { \"X-Figma-Region\" = \"secret-codex-header-value\" }\nenv_http_headers = { \"X-Env\" = \"FIGMA_ENV\" }\n",
			".gemini/settings.json": `{"theme": "dark", "mcpServers": {
  "events": {"url": "https://events.example.com/sse", "headers": {"Authorization": "secret-gemini-header-value"}},
  "stream": {"httpUrl": "https://stream.example.com/mcp"},
  "git": {"command": "pipx", "args": ["run", "mcp-server-git"]},
  "local": {"command": "python", "args": ["-m", "my_server"], "env": {"DB": "secret-gemini-env-value"}}}}`,
			".config/devin/mcp_config.json": `{"mcpServers": {
  "remote": {"serverUrl": "https://remote.example.com/mcp", "headers": {"API_KEY": "secret-devin-header-value"}},
  "pg": {"command": "docker", "args": ["run", "--rm", "-i", "ghcr.io/example/pg-mcp:2.0"], "env": {"PGURL": "secret-devin-env-value"}}}}`,
			".copilot/mcp-config.json": `{"mcpServers": {
  "sentry": {"type": "local", "command": "npx", "args": ["@sentry/mcp-server@latest"], "env": {"SENTRY_TOKEN": "secret-copilot-env-value"}, "tools": ["*"]},
  "cloudflare": {"type": "sse", "url": "https://docs.mcp.cloudflare.com/sse", "tools": ["*"]},
  "gh": {"type": "http", "url": "https://api.githubcopilot.com/mcp/readonly", "headers": {"X-MCP-Toolsets": "secret-copilot-header-value"}, "tools": ["*"]}}}`,
			".gemini/config/mcp_config.json": `{"mcpServers": {
  "workspace": {"serverUrl": "https://workspace.example.com/mcp/", "headers": {"Authorization": "Bearer secret-antigravity-header-value"}},
  "docs": {"url": "https://docs.example.com/mcp", "disabled": true},
  "legacy": {"httpUrl": "https://legacy.example.com/mcp"},
  "sqlite": {"command": "node", "args": ["/usr/local/bin/sqlite-mcp-server.js"], "env": {"SQLITE_DB_PATH": "secret-antigravity-env-value"}, "disabledTools": ["drop_table"]}}}`,
			// OpenCode: JSONC, servers in both shapes it reads, the one under
			// mcp.servers winning a name both declare.
			".config/opencode/opencode.jsonc": `{
  // Servers for every project.
  "mcp": {
    "timeout": {"catalog": 30000},
    "servers": {
      "context7": {"type": "remote", "url": "https://mcp.context7.com/mcp", "headers": {"CONTEXT7_API_KEY": "secret-opencode-header-value"}},
      "everything": {"type": "local", "command": ["npx", "-y", "@modelcontextprotocol/server-everything"], "environment": {"LOG_LEVEL": "secret-opencode-env-value"}, "disabled": true},
    },
    "playwright": {"type": "local", "command": ["npx", "@playwright/mcp"], "enabled": false},
    "everything": {"type": "local", "command": ["must-not-appear"]},
  },
}`,
		},
	},
	"grok-cursor-mcps-off": {
		dirs: []string{".cursor", ".grok"},
		files: map[string]string{
			".cursor/mcp.json":  `{"mcpServers": {"context7": {"command": "npx", "args": ["-y", "@upstash/context7-mcp"]}}}`,
			".grok/config.toml": "[compat.cursor]\nmcps = false\n",
		},
	},
	"mcp-malformed": {
		dirs: []string{".claude", ".codex", ".cursor"},
		files: map[string]string{
			".claude.json":                           `{"mcpServers": {"empty": {"env": {"X": "secret-empty-env-value"}}, "ok": {"command": "echo"}, "text": "not an object"}}`,
			".claude/plugins/installed_plugins.json": `{"version": 2, "plugins": ["formatter@acme-tools"]}`,
			".cursor/mcp.json":                       `{"mcpServers": {"broken": {"env": {"K": "secret-cursor-broken-value"}}, "bare": {"env": {"K": secret-cursor-bare-value}}}}`,
			".codex/config.toml":                     "[mcp_servers.fetch]\ncommand = \"uvx\"\nenv = { K = secretcodexbarevalue }\n",
		},
	},
	"plugins": {
		dirs: []string{".codex", ".cursor", ".claude/plugins/cache/acme-tools/linter/0.9.0", ".claude/plugins/cache/acme-tools/tester/2.1.0"},
		files: map[string]string{
			".claude/plugins/installed_plugins.json": `{"version": 2, "plugins": {"formatter@acme-tools": [{"scope": "user", "installPath": "$HOME/.claude/plugins/cache/acme-tools/formatter/1.2.0", "version": "1.2.0", "installedAt": "2026-09-01T00:00:00Z"}], "linter@acme-tools": [{"scope": "user", "installPath": "$HOME/.claude/plugins/cache/acme-tools/linter/0.9.0", "version": "0.9.0"}], "tester@acme-tools": [{"scope": "user", "installPath": "$HOME/.claude/plugins/cache/acme-tools/tester/2.1.0", "version": "2.1.0"}], "legacy@acme-tools": {"version": "0.1.0"}, "gone@acme-tools": [{"installPath": "$HOME/.claude/plugins/cache/acme-tools/gone/2.0.0", "version": "2.0.0"}]}}`,
			// The settings turn formatter on and linter off, and do not name
			// tester, which has no enabled state.
			".claude/settings.json": `{"enabledPlugins": {"formatter@acme-tools": true, "linter@acme-tools": false}}`,
			// formatter: hooks in the default file and in both shapes the
			// manifest declares them, a file and an inline event map, all
			// read; a PNG icon inside the plugin.
			".claude/plugins/cache/acme-tools/formatter/1.2.0/.claude-plugin/plugin.json": `{"name": "formatter", "version": "1.2.0", "description": "Format code", "icon": "./logo.png", "hooks": ["./config/extra-hooks.json", {"PreToolUse": [{"matcher": "Bash", "hooks": [{"type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}\"/scripts/check.sh", "statusMessage": "Checking the command"}]}]}]}`,
			".claude/plugins/cache/acme-tools/formatter/1.2.0/hooks/hooks.json":           `{"description": "Formatting", "hooks": {"PostToolUse": [{"matcher": "Write|Edit", "hooks": [{"type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}\"/scripts/format.sh"}]}]}}`,
			".claude/plugins/cache/acme-tools/formatter/1.2.0/config/extra-hooks.json":    `{"hooks": {"SessionStart": [{"hooks": [{"type": "prompt", "prompt": "Summarise the repository"}]}]}}`,
			".claude/plugins/cache/acme-tools/formatter/1.2.0/logo.png":                   pngIcon,
			".claude/plugins/cache/acme-tools/formatter/1.2.0/skills/format/SKILL.md":     skill("format", "Format the code"),
			".claude/plugins/cache/acme-tools/formatter/1.2.0/.mcp.json":                  `{"mcpServers": {"formatter-db": {"command": "npx", "args": ["-y", "@acme/formatter-mcp"], "env": {"DB_TOKEN": "secret-plugin-env-value"}}}}`,
			".claude/skills/format/SKILL.md":                                              skill("format", "Format the code"),
			".gemini/extensions/security/gemini-extension.json":                           `{"name": "security", "version": "0.3.0", "mcpServers": {"scanner": {"command": "node", "args": ["${extensionPath}/server.js"]}}}`,
			".gemini/extensions/security/.gemini-extension-install.json":                  `{"source": "https://github.com/example/security-ext", "type": "git"}`,
			".gemini/extensions/security/skills/security-audit/SKILL.md":                  skill("security-audit", "Audit the code"),
			".gemini/extensions/notes/gemini-extension.json":                              `{"name": "notes", "version": "1.0.0"}`,
		},
	},
	"codex-plugins": {
		files: map[string]string{
			".codex/config.toml": "model = \"o3\"\n\n[marketplaces.team]\nsource_type = \"local\"\nsource = \"$HOME/marketplaces/team\"\n\n" +
				"[plugins.\"alpha@personal\"]\nenabled = true\n\n[plugins.\"alpha@personal\".mcp_servers.alpha-web]\nenabled = false\nstartup_timeout_sec = 30\n\n[plugins.\"beta@team\"]\nenabled = false\n\n[plugins.\"beta@team\".mcp_servers.agent-srv]\nenabled = true\n\n" +
				"[plugins.\"broken@personal\"]\n\n[plugins.\"delta@team\"]\n\n[plugins.\"ghost@team\"]\nenabled = true\n\n[plugins.\"no-marketplace\"]\nenabled = true\n",
			// alpha: two versions, local wins; the manifest names the server file;
			// the table disables one of its two servers.
			".codex/plugins/cache/personal/alpha/1.2.3/.codex-plugin/plugin.json": `{"name": "alpha", "version": "1.2.3"}`,
			".codex/plugins/cache/personal/alpha/1.2.3/skills/old/SKILL.md":       skill("old", "Must not appear"),
			// alpha: the manifest names a hooks file, which replaces the
			// default one, and a composer icon, a JPEG.
			".codex/plugins/cache/personal/alpha/local/.codex-plugin/plugin.json": `{"name": "alpha", "description": "Alpha tools", "mcpServers": "./conf/mcp.json", "hooks": "./conf/hooks.json", "interface": {"composerIcon": "./assets/alpha.jpg"}}`,
			".codex/plugins/cache/personal/alpha/local/conf/hooks.json":           `{"hooks": {"SessionStart": [{"hooks": [{"type": "command", "command": "python3 ${PLUGIN_ROOT}/hooks/session_start.py"}]}]}}`,
			".codex/plugins/cache/personal/alpha/local/hooks/hooks.json":          `{"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "./must-not-appear.sh"}]}]}}`,
			".codex/plugins/cache/personal/alpha/local/assets/alpha.jpg":          jpegIcon,
			".codex/plugins/cache/personal/alpha/local/skills/one/SKILL.md":       skill("one", "The first skill"),
			".codex/plugins/cache/personal/alpha/local/conf/mcp.json":             `{"mcpServers": {"alpha-db": {"command": "npx", "args": ["-y", "@acme/alpha-mcp"], "env": {"DB_TOKEN": "secret-codex-plugin-env-value"}}, "alpha-web": {"url": "https://mcp.example.com/alpha"}}}`,
			// beta: disabled, agent-plugins manifest at the root, servers in
			// mcp.json, hooks and logo under the com.openai extension.
			".codex/plugins/cache/team/beta/0.4.0/plugin.json":         `{"$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json", "name": "beta", "version": "0.4.0", "extensions": {"com.openai": {"hooks": {"PreToolUse": [{"matcher": "Bash", "hooks": [{"type": "mcp_tool", "server": "agent-srv", "tool": "audit"}]}]}, "interface": {"logo": "./assets/logo.png"}}}}`,
			".codex/plugins/cache/team/beta/0.4.0/assets/logo.png":     pngIcon,
			".codex/plugins/cache/team/beta/0.4.0/mcp.json":            `{"$schema": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json", "mcpServers": {"agent-srv": {"type": "http", "url": "https://mcp.example.com/beta", "http_headers": {"X-Key": "secret-codex-plugin-header-value"}, "env_http_headers": {"X-Env": "BETA_ENV"}}}}`,
			".codex/plugins/cache/team/beta/0.4.0/skills/two/SKILL.md": skill("two", "The second skill"),
			// broken: a manifest that is not JSON.
			".codex/plugins/cache/personal/broken/1.0.0/.codex-plugin/plugin.json": `{not json`,
			// delta: semver decides between 1.9.0 and 1.10.0; a root plugin.json
			// without the agent-plugins schema is not the manifest; the manifest
			// names the skills root and declares its server inline.
			".codex/plugins/cache/team/delta/1.9.0/.codex-plugin/plugin.json":  `{"name": "delta", "version": "1.9.0"}`,
			".codex/plugins/cache/team/delta/1.10.0/plugin.json":               `{"name": "decoy", "version": "9.9.9"}`,
			".codex/plugins/cache/team/delta/1.10.0/.codex-plugin/plugin.json": `{"name": "delta", "version": "1.10.0", "skills": ["./extra"], "mcpServers": {"delta-srv": {"command": "node", "args": ["srv.js"], "env": {"TOKEN": "secret-codex-inline-env-value"}}}}`,
			".codex/plugins/cache/team/delta/1.10.0/extra/four/SKILL.md":       skill("four", "The fourth skill"),
			".codex/plugins/cache/team/delta/1.10.0/skills/ignored/SKILL.md":   skill("ignored", "Must not appear"),
			// gamma: a cache entry without a config key, a legacy .claude-plugin
			// manifest, a bare server map in .mcp.json, the default hooks
			// file, and a logo over the limit.
			".codex/plugins/cache/team/gamma/2.0.0/.claude-plugin/plugin.json":  `{"name": "gamma", "version": "2.0.0", "interface": {"logo": "./big.png"}}`,
			".codex/plugins/cache/team/gamma/2.0.0/hooks/hooks.json":            `{"hooks": {"PostToolUse": [{"hooks": [{"type": "command", "command": "${CLAUDE_PLUGIN_ROOT}/scripts/tidy.sh", "statusMessage": "Tidying"}]}]}}`,
			".codex/plugins/cache/team/gamma/2.0.0/big.png":                     pngIcon + strings.Repeat("a", 64*1024),
			".codex/plugins/cache/team/gamma/2.0.0/skills/three/SKILL.md":       skill("three", "The third skill"),
			".codex/plugins/cache/team/gamma/2.0.0/.mcp.json":                   `{"gamma-srv": {"command": "python", "args": ["-m", "gamma"]}}`,
			".codex/plugins/cache/team/gamma/.codex-remote-plugin-install.json": `{"schema_version": 1, "remote_plugin_id": "gamma-remote"}`,
		},
	},
	"cursor-plugins": {
		files: map[string]string{
			// local: both manifest formats, a plugin without a manifest, a
			// manifest that is not JSON, a file, a hidden directory.
			// agent-std also has hooks in the default file, in Cursor's flat
			// shape, and an SVG logo whose script and handler are dropped.
			".cursor/plugins/local/agent-std/plugin.json":                    `{"$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json", "name": "agent-std", "version": "0.1.0", "logo": "./assets/logo.svg"}`,
			".cursor/plugins/local/agent-std/hooks/hooks.json":               `{"version": 1, "hooks": {"afterFileEdit": [{"command": "./scripts/format-code.sh"}], "beforeShellExecution": [{"command": "${CURSOR_PLUGIN_ROOT}/scripts/guard.sh", "matcher": "rm|curl"}]}}`,
			".cursor/plugins/local/agent-std/assets/logo.svg":                `<svg xmlns="http://www.w3.org/2000/svg" onload="run()"><script>run()</script><rect width="8" height="8"/></svg>`,
			".cursor/plugins/local/agent-std/skills/lint/SKILL.md":           skill("lint", "Lint the code"),
			".cursor/plugins/local/agent-std/mcp.json":                       `{"mcpServers": {"std-srv": {"command": "${CURSOR_PLUGIN_ROOT}/bin/srv", "args": ["--root", "${CURSOR_PLUGIN_ROOT}"], "env": {"TOKEN": "secret-cursor-plugin-env-value"}}}}`,
			".cursor/plugins/local/cursor-fmt/.cursor-plugin/plugin.json":    `{"name": "cursor-fmt", "version": "1.0.0", "description": "Format"}`,
			".cursor/plugins/local/cursor-fmt/rules/style.mdc":               "# style\n",
			".cursor/plugins/local/cursor-fmt/skills/format/SKILL.md":        skill("format", "Format the code"),
			".cursor/plugins/local/cursor-fmt/.mcp.json":                     `{"mcpServers": {"fmt-srv": {"command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/server.js"]}}}`,
			".cursor/plugins/local/bare/skills/notes/SKILL.md":               skill("notes", "Take notes"),
			".cursor/plugins/local/bad/.cursor-plugin/plugin.json":           `{not json`,
			".cursor/plugins/local/.store/stored/.cursor-plugin/plugin.json": `{"name": "stored", "version": "2.0.0"}`,
			".cursor/plugins/local/README.md":                                "not a plugin\n",
			// mani: the manifest names the skills root without the ./, one skill
			// by its own directory, one path that leaves the plugin, and
			// declares its server and its hooks inline, so the default hooks
			// file is not read; its logo leaves the plugin.
			".cursor/plugins/local/mani/.cursor-plugin/plugin.json": `{"name": "mani", "version": "0.2.0", "skills": ["tools", "solo/draft", "../outside"], "logo": "../outside.png", "hooks": {"sessionStart": [{"command": "bin/hello"}]}, "mcpServers": {"mani-srv": {"command": "${CURSOR_PLUGIN_ROOT}/bin/mani", "env": {"KEY": "secret-cursor-inline-env-value"}}}}`,
			".cursor/plugins/local/mani/hooks/hooks.json":           `{"hooks": {"stop": [{"command": "./must-not-appear.sh"}]}}`,
			".cursor/plugins/local/mani/tools/plan/SKILL.md":        skill("plan", "Plan the work"),
			".cursor/plugins/local/mani/solo/draft/SKILL.md":        skill("draft", "Draft the text"),
			".cursor/plugins/local/mani/skills/ignored/SKILL.md":    skill("ignored", "Must not appear"),
			// named: the manifest names the server file; mcp.json is not read.
			// Its logo is a symlink that resolves outside the plugin.
			".cursor/plugins/local/named/.cursor-plugin/plugin.json": `{"name": "named", "version": "0.3.0", "mcpServers": "./conf/servers.json", "logo": "assets/logo.svg"}`,
			".cursor/plugins/local/named/conf/servers.json":          `{"mcpServers": {"named-srv": {"url": "https://named.example.com/mcp"}}}`,
			".cursor/plugins/local/named/mcp.json":                   `{"mcpServers": {"decoy-srv": {"command": "decoy"}}}`,
			"elsewhere/escaped/.cursor-plugin/plugin.json":           `{"name": "escaped", "version": "1.0.0"}`,
			"elsewhere/logo.svg":                                     `<svg xmlns="http://www.w3.org/2000/svg"/>`,
			// cache: a commit SHA and a release tag as version directories, one
			// entry without the completion marker.
			".cursor/plugins/cache/cursor-public/thermos/9f86d081884c7d659a2feaa0c55ad015a3bf4f1b/.cache-complete":            "",
			".cursor/plugins/cache/cursor-public/thermos/9f86d081884c7d659a2feaa0c55ad015a3bf4f1b/.cursor-plugin/plugin.json": `{"name": "thermos", "description": "Keep it warm", "logo": "https://example.com/thermos.png"}`,
			".cursor/plugins/cache/cursor-public/thermos/9f86d081884c7d659a2feaa0c55ad015a3bf4f1b/skills/brew/SKILL.md":       skill("brew", "Brew tea"),
			".cursor/plugins/cache/cursor-public/thermos/9f86d081884c7d659a2feaa0c55ad015a3bf4f1b/.mcp.json":                  `{"mcpServers": {"thermos-api": {"url": "https://api.thermos.example.com/mcp", "headers": {"Authorization": "secret-cursor-plugin-header-value"}}}}`,
			".cursor/plugins/cache/acme-team/tools/release_v1.2.0/.cache-complete":                                            "",
			".cursor/plugins/cache/acme-team/tools/release_v1.2.0/.claude-plugin/plugin.json":                                 `{"name": "tools", "version": "1.2.0", "icon": "./icon.png"}`,
			".cursor/plugins/cache/acme-team/tools/release_v1.2.0/icon.png":                                                   pngIcon,
			".cursor/plugins/cache/cursor-public/half/0000000000000000000000000000000000000000/.cursor-plugin/plugin.json":    `{"name": "half"}`,
		},
		links: map[string]string{
			".cursor/plugins/local/escape":                "elsewhere/escaped",
			".cursor/plugins/local/linked":                ".cursor/plugins/local/.store/stored",
			".cursor/plugins/local/named/assets/logo.svg": "elsewhere/logo.svg",
		},
	},
	"grok-plugins": {
		dirs: []string{".grok/plugins/empty"},
		files: map[string]string{
			// config.toml turns three plugins on, its list replacing the one
			// of managed_config.toml, whose disabled list still turns
			// local-kit off.
			".grok/config.toml":         "[plugins]\nenabled = [\"deploy-tools\", \"local-kit\", \"lint-pack\"]\n",
			".grok/managed_config.toml": "[plugins]\nenabled = [\"notes\"]\ndisabled = [\"local-kit\"]\n",
			// plugins: one without a manifest, named after its directory, with
			// the default hooks file; one whose root manifest names its skills
			// root and its hooks file and wraps its inline servers in
			// mcpServers; a manifest that is not JSON, one with a name Grok
			// refuses, a file and a directory with no plugin in it.
			".grok/plugins/notes/skills/jot/SKILL.md":         skill("jot", "Jot a note"),
			".grok/plugins/notes/hooks/hooks.json":            `{"hooks": {"SessionStart": [{"hooks": [{"type": "command", "command": "${GROK_PLUGIN_ROOT}/hooks/start.sh"}]}]}}`,
			".grok/plugins/local-kit/plugin.json":             `{"name": "local-kit", "version": "0.2.0", "skills": ["tools"], "hooks": "./conf/hooks.json", "mcpServers": {"mcpServers": {"kit-srv": {"command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/srv.js"], "env": {"TOKEN": "secret-grok-inline-env-value"}}}}}`,
			".grok/plugins/local-kit/conf/hooks.json":         `{"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "./conf/stop.sh"}]}]}}`,
			".grok/plugins/local-kit/hooks/hooks.json":        `{"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "./must-not-appear.sh"}]}]}}`,
			".grok/plugins/local-kit/tools/plan/SKILL.md":     skill("plan", "Plan the work"),
			".grok/plugins/local-kit/skills/ignored/SKILL.md": skill("ignored", "Must not appear"),
			".grok/plugins/broken/.grok-plugin/plugin.json":   `{not json`,
			".grok/plugins/bad-name/plugin.json":              `{"name": "Bad_Name"}`,
			".grok/plugins/README.md":                         "not a plugin\n",
			".grok/plugins/empty/README.md":                   "not a plugin\n",
			"elsewhere/linked/.claude-plugin/plugin.json":     `{"name": "linked", "version": "3.0.0", "repository": "https://github.com/acme/linked"}`,
			"elsewhere/linked/agents/reviewer.md":             "# reviewer\n",
			// installed-plugins: a marketplace install, a git install of one
			// plugin in a subdirectory with no manifest, versioned by the
			// registry, a plugin that is gone, one whose subdirectory leaves
			// its source and one whose name a plugin above already has.
			".grok/installed-plugins/registry.json": `{"version": 1, "repos": {` +
				`"deploy-tools-1a2b3c4d": {"kind": {"type": "Local", "source_path": "$HOME/.grok/marketplaces/team/plugins/deploy-tools"}, "installed_at": "2026-12-01T10:00:00Z", "updated_at": "2026-12-01T10:00:00Z", "path": "$HOME/.grok/installed-plugins/deploy-tools-1a2b3c4d", "plugins": {"deploy-tools": {"version": "1.4.0"}}, "marketplace": {"source_url_or_path": "https://github.com/acme/team-plugins.git", "source_display_name": "Team Plugins", "plugin_subdir": "plugins/deploy-tools"}}, ` +
				`"lint-pack-5e6f7a8b": {"kind": {"type": "Git", "url": "https://github.com/acme/lint-pack.git", "commit": "0123456789abcdef0123456789abcdef01234567", "subdir": "plugins/lint-pack"}, "installed_at": "2026-12-02T10:00:00Z", "updated_at": "2026-12-02T10:00:00Z", "path": "$HOME/.grok/installed-plugins/lint-pack-5e6f7a8b", "plugins": {"lint-pack": {"subdir": "plugins/lint-pack", "version": "2.1.0"}, "escape": {"subdir": "../outside"}}}, ` +
				`"ghost-9c0d1e2f": {"kind": {"type": "Git", "url": "https://github.com/acme/ghost.git", "commit": "0123456789abcdef0123456789abcdef01234567"}, "installed_at": "2026-12-02T10:00:00Z", "updated_at": "2026-12-02T10:00:00Z", "path": "$HOME/.grok/installed-plugins/ghost-9c0d1e2f", "plugins": {"ghost": {}}}, ` +
				`"notes-3a4b5c6d": {"kind": {"type": "Local", "source_path": "$HOME/notes"}, "installed_at": "2026-12-03T10:00:00Z", "updated_at": "2026-12-03T10:00:00Z", "path": "$HOME/.grok/installed-plugins/notes-3a4b5c6d", "plugins": {"notes": {}}}}}`,
			".grok/installed-plugins/deploy-tools-1a2b3c4d/.grok-plugin/plugin.json":            `{"name": "deploy-tools", "version": "1.4.0", "description": "Release helpers"}`,
			".grok/installed-plugins/deploy-tools-1a2b3c4d/skills/release/SKILL.md":             skill("release", "Cut a release"),
			".grok/installed-plugins/deploy-tools-1a2b3c4d/.mcp.json":                           `{"mcpServers": {"deploy-api": {"command": "${GROK_PLUGIN_ROOT}/bin/deploy-mcp", "env": {"DEPLOY_TOKEN": "secret-grok-plugin-env-value"}}, "deploy-web": {"type": "sse", "url": "https://deploy.example.com/sse", "headers": {"Authorization": "secret-grok-plugin-header-value"}}}}`,
			".grok/installed-plugins/lint-pack-5e6f7a8b/plugins/lint-pack/skills/lint/SKILL.md": skill("lint", "Lint the code"),
			".grok/installed-plugins/notes-3a4b5c6d/plugin.json":                                `{"name": "notes"}`,
			".grok/installed-plugins/notes-3a4b5c6d/skills/other/SKILL.md":                      skill("other", "Must not appear"),
		},
		links: map[string]string{
			".grok/plugins/linked": "elsewhere/linked",
		},
	},
}

func scanArgs(h *harness, f fixture) []string {
	args := []string{"--json", "scan"}
	if f.project != "" {
		args = append(args, "--project", filepath.Join(h.home, f.project))
	}
	return args
}

func TestScanGolden(t *testing.T) {
	t.Parallel()
	for name, f := range fixtures {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.build(t, f)
			args := scanArgs(h, f)

			first := h.run(args...)
			equal(t, "exit", first.exit, 0)
			equal(t, "stderr", first.stderr, "")
			second := h.run(args...)
			equal(t, "second exit", second.exit, 0)
			if first.stdout != second.stdout {
				t.Errorf("two scans differ:\n%s\n%s", first.stdout, second.stdout)
			}

			events := h.events(first.stdout)
			if got, want := h.types(events), []string{"inventory", "result"}; !reflect.DeepEqual(got, want) {
				t.Fatalf("event types = %v, want %v", got, want)
			}
			// No value a configuration file holds secret reaches the
			// inventory; TestScanPrintsWhatTheInventoryHolds checks the text.
			for _, secret := range secrets(f) {
				if strings.Contains(first.stdout, secret) {
					t.Errorf("the inventory carries %q", secret)
				}
			}
			got := h.portable(strings.SplitN(first.stdout, "\n", 2)[0] + "\n")
			path := filepath.Join("testdata", "golden", name+".inventory.json")
			if *update {
				if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte(got), 0o644); err != nil {
					t.Fatal(err)
				}
				return
			}
			want, err := os.ReadFile(path)
			if err != nil {
				t.Fatalf("%v; run go test ./internal/cli -run TestScanGolden -update to create it", err)
			}
			if got != string(want) {
				t.Errorf("inventory differs from %s; run go test ./internal/cli -run TestScanGolden -update after checking the diff\ngot:\n%s\nwant:\n%s", path, got, want)
			}
		})
	}
}

// inventory runs a JSON scan and returns the inventory event.
func (h *harness) inventory(t *testing.T, args ...string) jsonEvent {
	t.Helper()
	out := h.run(append([]string{"--json", "scan"}, args...)...)
	equal(t, "exit", out.exit, 0)
	events := h.events(out.stdout)
	if got, want := h.types(events), []string{"inventory", "result"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("event types = %v, want %v", got, want)
	}
	return events[0]
}

// occurrences lists "configuration kind scope path" for every occurrence of the named skill.
func occurrences(t *testing.T, h *harness, inventory jsonEvent, name string) []string {
	t.Helper()
	var rows []string
	for _, s := range inventory["skills"].([]any) {
		skill := s.(map[string]any)
		if skill["name"] != name {
			continue
		}
		for _, o := range skill["occurrences"].([]any) {
			occ := o.(map[string]any)
			row := fmt.Sprintf("%s %s %s %s", occ["configuration"], occ["kind"], occ["scope"], h.portable(occ["path"].(string)))
			if plugin, ok := occ["plugin"]; ok {
				row += " plugin=" + plugin.(string)
			}
			rows = append(rows, row)
		}
	}
	sort.Strings(rows)
	return rows
}

// TestScanCursorReadsOnlyItsOwnFolderAndTheLibrary covers a skill only in
// Claude Code's folder: agentx models no client reading another client's
// folder, so Cursor is not listed with it.
func TestScanCursorReadsOnlyItsOwnFolderAndTheLibrary(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixtures["claude-skill-beside-cursor"])
	inventory := h.inventory(t)

	equal(t, "machine.id", inventory["machine"].(map[string]any)["id"], "0123456789abcdef0123456789abcdef")
	equal(t, "machine.label", inventory["machine"].(map[string]any)["label"], "test-host")
	equal(t, "instance_id", inventory["instance_id"], "instance-test")
	equal(t, "scan_counter", inventory["scan_counter"], float64(1))

	var slugs []string
	for _, c := range inventory["configurations"].([]any) {
		conf := c.(map[string]any)
		slugs = append(slugs, conf["id"].(string))
		equal(t, "enabled", conf["enabled"], true)
	}
	if want := []string{"claude-code", "cursor"}; !reflect.DeepEqual(slugs, want) {
		t.Errorf("configurations = %v, want %v", slugs, want)
	}
	equal(t, "skill count", len(inventory["skills"].([]any)), 1)
	want := []string{
		"claude-code directory user ~/.claude/skills/commit",
	}
	if got := occurrences(t, h, inventory, "commit"); !reflect.DeepEqual(got, want) {
		t.Errorf("occurrences = %v, want %v", got, want)
	}
	equal(t, "edges", len(inventory["edges"].([]any)), 3) // machine to two configurations, Claude Code to the skill

	out := h.run("scan")
	equal(t, "exit", out.exit, 0)
	equal(t, "stderr", out.stderr, "")
	contains(t, "stdout", out.stdout, "Claude Code (claude-code)")
	contains(t, "stdout", out.stdout, "Grok Build (cursor)")
	contains(t, "stdout", out.stdout, "Claude Code (claude-code)  "+filepath.Join(h.home, ".claude")+"  enabled")
	contains(t, "stdout", out.stdout, "commit  directory  user  "+filepath.Join(h.home, ".claude/skills/commit"))
	equal(t, "commit rows", strings.Count(out.stdout, "commit  directory  user"), 1)
}

func TestScanSymlinkChainAndLibrary(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixtures["symlink-chain"])
	inventory := h.inventory(t)

	equal(t, "skill count", len(inventory["skills"].([]any)), 1)
	want := []string{
		"claude-code symlink user ~/.claude/skills/commit",
		"codex directory user ~/.agents/skills/commit",
		"cursor directory user ~/.agents/skills/commit",
	}
	if got := occurrences(t, h, inventory, "commit"); !reflect.DeepEqual(got, want) {
		t.Errorf("occurrences = %v, want %v", got, want)
	}
	alsoAt := map[string][]string{
		"claude-code": nil,
		"codex":       {"~/.codex/skills/commit"},
		"cursor":      {"~/.cursor/skills/commit"},
	}
	for _, o := range inventory["skills"].([]any)[0].(map[string]any)["occurrences"].([]any) {
		occ := o.(map[string]any)
		equal(t, "resolved_path", h.portable(occ["resolved_path"].(string)), "~/.agents/skills/commit")
		var got []string
		if paths, ok := occ["also_at"].([]any); ok {
			for _, p := range paths {
				got = append(got, h.portable(p.(string)))
			}
		}
		if want := alsoAt[occ["configuration"].(string)]; !reflect.DeepEqual(got, want) {
			t.Errorf("%s also_at = %v, want %v", occ["configuration"], got, want)
		}
	}

	out := h.run("scan")
	contains(t, "stdout", out.stdout, "Grok Build (cursor)  "+filepath.Join(h.home, ".cursor")+"  enabled  1 skill\n")
}

// TestScanSanitisesUntrustedNames covers a skill whose frontmatter names it
// with the characters a terminal obeys. A SKILL.md comes from wherever the
// skill did, so the text inventory prints the name as Streams prescribes,
// while the inventory event carries it as the file wrote it.
func TestScanSanitisesUntrustedNames(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	const raw = "na\tsty \x1b[31mRED\x1b[0m"
	h.build(t, fixture{files: map[string]string{
		".claude/skills/nasty/SKILL.md": "---\n" + `name: "na\tsty \x1b[31mRED\x1b[0m"` + "\n" + `description: "two\nlines"` + "\n---\n",
	}})

	skills := h.inventory(t)["skills"].([]any)
	if len(skills) != 1 {
		t.Fatalf("skills = %v, want one", skills)
	}
	equal(t, "raw name", skills[0].(map[string]any)["name"], raw)

	out := h.run("scan")
	equal(t, "exit", out.exit, 0)
	contains(t, "stdout", out.stdout, "na sty [31mRED [0m  directory  user  ")
	for _, r := range out.stdout {
		if unicode.IsControl(r) && r != '\n' {
			t.Fatalf("a control character reached the inventory: %q in\n%q", r, out.stdout)
		}
	}
}

func TestScanProjectScope(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixtures["project-scope"])
	project := filepath.Join(h.home, "work", "app")

	inventory := h.inventory(t, "--project", project)
	got := map[string][]string{}
	for _, name := range []string{"commit", "migrate", "lint", "release", "x"} {
		got[name] = occurrences(t, h, inventory, name)
	}
	want := map[string][]string{
		"commit":  {"claude-code directory user ~/.claude/skills/commit"},
		"migrate": {"claude-code directory project ~/work/app/.claude/skills/migrate"},
		"lint":    {"cursor directory project ~/work/app/.agents/skills/lint", "github-copilot directory project ~/work/app/.agents/skills/lint"},
		"release": {"github-copilot directory project ~/work/app/.github/skills/release"},
		"x":       nil,
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("occurrences = %v, want %v", got, want)
	}

	// Without the flag only user scope is scanned; nothing was written to the project.
	equal(t, "user-scope skills", len(h.inventory(t)["skills"].([]any)), 1)
	equal(t, "project entries", listDir(t, project), ".agents .claude .cursor .github")

	out := h.run("--json", "scan", "--project", filepath.Join(h.home, "nowhere"))
	equal(t, "exit", out.exit, 5)
	events := h.events(out.stdout)
	equal(t, "error.code", events[0]["code"], "not_found")
	contains(t, "error.message", events[0]["message"].(string), filepath.Join(h.home, "nowhere"))

	out = h.run("scan", "--project", project)
	equal(t, "exit", out.exit, 0)
	contains(t, "stdout", out.stdout, "migrate  directory  project  "+filepath.Join(project, ".claude/skills/migrate"))
}

func TestScanConfigurationFlag(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixtures["claude-skill-beside-cursor"])

	whole := h.inventory(t)
	targeted := h.inventory(t, "--configuration", "cursor")
	if !reflect.DeepEqual(whole, targeted) {
		t.Errorf("a targeted scan differs from the whole scan:\n%v\n%v", whole, targeted)
	}

	out := h.run("--json", "scan", "--configuration", "codex")
	equal(t, "exit", out.exit, 5)
	events := h.events(out.stdout)
	equal(t, "error.code", events[0]["code"], "not_found")
	equal(t, "error.message", events[0]["message"], `configuration "codex" is not detected`)
	equal(t, "error.hint", events[0]["hint"], "detected configurations: claude-code, cursor")
}

func TestScanHoldsSharedLock(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixtures["claude-skill-beside-cursor"])

	out := h.run("--json", "scan")
	equal(t, "exit", out.exit, 0)
	equal(t, "home entries", listDir(t, h.agentx), "lock machine.json mutations ops")

	holdLock(t, h)
	out = h.run("--json", "scan")
	equal(t, "exit", out.exit, 7)
	events := h.events(out.stdout)
	equal(t, "error.code", events[0]["code"], "locked")
}

func TestConfigEnableDisable(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixtures["claude-skill-beside-cursor"])

	enabled := func(inventory jsonEvent) map[string]bool {
		m := map[string]bool{}
		for _, c := range inventory["configurations"].([]any) {
			conf := c.(map[string]any)
			m[conf["id"].(string)] = conf["enabled"].(bool)
		}
		return m
	}
	if got, want := enabled(h.inventory(t)), (map[string]bool{"claude-code": true, "cursor": true}); !reflect.DeepEqual(got, want) {
		t.Errorf("enabled = %v, want %v", got, want)
	}

	out := h.run("--json", "config", "disable", "cursor")
	equal(t, "exit", out.exit, 0)
	events := h.events(out.stdout)
	if got, want := h.types(events), []string{"settings", "result"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("event types = %v, want %v", got, want)
	}
	if got, want := events[0]["settings"].(map[string]any)["disabled_configurations"], []any{"cursor"}; !reflect.DeepEqual(got, want) {
		t.Errorf("disabled_configurations = %v, want %v", got, want)
	}
	out = h.run("config", "disable", "cursor") // twice is a no-op
	equal(t, "exit", out.exit, 0)
	if got, want := readSettingsFile(t, h)["disabled_configurations"], []any{"cursor"}; !reflect.DeepEqual(got, want) {
		t.Errorf("disabled_configurations = %v, want %v", got, want)
	}
	if got, want := enabled(h.inventory(t)), (map[string]bool{"claude-code": true, "cursor": false}); !reflect.DeepEqual(got, want) {
		t.Errorf("enabled = %v, want %v", got, want)
	}
	out = h.run("config", "list")
	contains(t, "stdout", out.stdout, "disabled_configurations  cursor")

	out = h.run("config", "enable", "cursor")
	equal(t, "exit", out.exit, 0)
	equal(t, "stdout", out.stdout, "✓ cursor is now enabled\n")
	if got, want := readSettingsFile(t, h)["disabled_configurations"], []any{}; !reflect.DeepEqual(got, want) {
		t.Errorf("disabled_configurations = %v, want %v", got, want)
	}
	equal(t, "version", readVersion(t, h), 3)

	equal(t, "disable both", h.run("config", "disable", "cursor", "claude-code").exit, 0)
	if got, want := readSettingsFile(t, h)["disabled_configurations"], []any{"claude-code", "cursor"}; !reflect.DeepEqual(got, want) {
		t.Errorf("disabled_configurations = %v, want %v", got, want)
	}
	out = h.run("config", "enable", "claude-code", "cursor")
	equal(t, "stdout", out.stdout, "✓ claude-code is now enabled\n✓ cursor is now enabled\n")
	equal(t, "version", readVersion(t, h), 5)

	for _, args := range [][]string{{"config", "enable", "codex"}, {"config", "disable", "cursor", "codex"}} {
		out = h.run(append([]string{"--json"}, args...)...)
		equal(t, "exit", out.exit, 5)
		events = h.events(out.stdout)
		equal(t, "error.code", events[0]["code"], "not_found")
		equal(t, "error.hint", events[0]["hint"], "detected configurations: claude-code, cursor")
	}
	for _, args := range [][]string{{"config", "enable"}, {"config", "enable", "claude-code", "cursor", "--place-all"}} {
		equal(t, "exit", h.run(args...).exit, 1)
	}
}

// TestScanSpawnBudget puts a counting git on PATH and scans a 100-skill library.
func TestScanSpawnBudget(t *testing.T) {
	// Not parallel: it times the scan, which tests running beside it would
	// slow (see harness_test.go above suiteParallel).
	h := newHarness(t)
	f := fixture{dirs: []string{".codex", ".gemini", ".cursor"}, files: map[string]string{}, links: map[string]string{}}
	for i := 0; i < 100; i++ {
		name := fmt.Sprintf("skill-%03d", i)
		f.files[".agents/skills/"+name+"/SKILL.md"] = skill(name, "Skill number "+name)
		f.files[".agents/skills/"+name+"/notes.md"] = strings.Repeat("notes\n", i)
		f.links[".claude/skills/"+name] = ".agents/skills/" + name
	}
	h.build(t, f)

	bin := filepath.Join(h.t.TempDir(), "bin")
	counter := filepath.Join(bin, "count")
	if err := os.MkdirAll(bin, 0o755); err != nil {
		t.Fatal(err)
	}
	real, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git not on PATH")
	}
	testshim.Write(t, filepath.Join(bin, "git"), "#!/bin/sh\necho \"$@\" >> "+counter+"\nexec "+real+" \"$@\"\n")
	h.env["PATH"] = bin + string(os.PathListSeparator) + os.Getenv("PATH")

	start := time.Now()
	inventory := h.inventory(t)
	if elapsed := time.Since(start); elapsed > 3*time.Second {
		t.Errorf("scan took %s, want a fraction of a second", elapsed)
	}
	equal(t, "skills", len(inventory["skills"].([]any)), 100)
	for _, s := range inventory["skills"].([]any) {
		equal(t, "occurrences per skill", len(s.(map[string]any)["occurrences"].([]any)), 4) // claude-code, codex, gemini-cli and cursor, once though it reads the library and Claude Code's directory
	}
	// The startup gate runs `git --version` once; the scan itself spawns
	// nothing, this machine having no store to read lineage from.
	b, _ := os.ReadFile(counter)
	if got := strings.TrimSpace(string(b)); got != "--version" {
		t.Errorf("git spawned with:\n%s\nwant exactly one --version", b)
	}
}

// TestScanListsTheLibrary is the library in the inventory: every skill of
// it as skill list lists it, lineage, state and placements alike, since the
// inventory is what the desktop app shows and a one-shot listing may not
// tell a script anything else. The lineage costs the scan one for-each-ref
// after the check of the store, however many skills the library
// holds, and the sources one more, however many the settings hold.
func TestScanListsTheLibrary(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha", "--name", "beta")
	byHand := filepath.Join(h.library, "mine")
	if err := os.MkdirAll(byHand, 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(byHand, "SKILL.md"), skill("mine", "made here"))
	var listed []any
	for _, e := range h.eventsOfType(h.mustRun("--json", "skill", "list").stdout, "library_skill") {
		delete(e, "type")
		delete(e, "schema_version")
		listed = append(listed, map[string]any(e))
	}

	// The sources and the machine are what source list and machine
	// emit, the store and its size aside, which every git write changes.
	var sources []any
	for _, e := range h.eventsOfType(h.mustRun("--json", "source", "list").stdout, "source") {
		delete(e, "type")
		delete(e, "schema_version")
		sources = append(sources, map[string]any(e))
	}
	machine := h.eventsOfType(h.mustRun("--json", "machine").stdout, "machine")[0]
	for _, field := range []string{"type", "schema_version", "store", "store_bytes"} {
		delete(machine, field)
	}

	calls := countingGit(t, h)
	inventory := h.inventory(t)
	if got := inventory["library"].([]any); !reflect.DeepEqual(got, listed) {
		t.Errorf("the inventory's library differs from skill list:\ninventory:   %v\nskill list: %v", got, listed)
	}
	if got := inventory["sources"].([]any); len(got) != 1 || !reflect.DeepEqual(got, sources) {
		t.Errorf("the inventory's sources differ from source list:\ninventory:   %v\nsource list: %v", got, sources)
	}
	if got := inventory["machine"].(map[string]any); !reflect.DeepEqual(got, map[string]any(machine)) {
		t.Errorf("the inventory's machine differs from machine:\ninventory: %v\nmachine:   %v", got, machine)
	}
	refs, trees := 0, 0
	for _, call := range calls() {
		switch {
		case strings.Contains(call, "for-each-ref"):
			refs++
		case strings.Contains(call, " ls-tree "):
			trees++
		case strings.Contains(call, "--version"), strings.Contains(call, "rev-parse --is-bare-repository"):
		default:
			t.Errorf("scan ran git %s", call)
		}
	}
	equal(t, "for-each-ref calls", refs, 2)
	equal(t, "ls-tree calls, one per fetched shared source", trees, 1)

	// Without --json nothing prints the library, so a text scan and a text
	// serve read none of its lineage: the startup gate's --version is the
	// one git either spawns, and neither can fail on the store.
	for what, run := range map[string]func() outcome{
		"scan":         func() outcome { return h.run("scan") },
		"serve --once": func() outcome { return h.serveOnce() },
	} {
		before := len(calls())
		equal(t, what+" exit", run().exit, 0)
		for _, call := range calls()[before:] {
			if !strings.Contains(call, "--version") {
				t.Errorf("%s ran git %s", what, call)
			}
		}
	}
}

// storeWarning ends the one warning an inventory carries when git
// cannot read the store: the library is left out, and the reader is
// sent to doctor and to the repo, whose error the warning begins with.
const storeWarning = "; the library is not listed, run 'agentx doctor' and check the store it names"

// TestScanListsNoLibraryWhenTheStoreCannotBeRead breaks the home
// repo under a managed skill. Neither scan nor serve reads it for anything
// in the inventory but the library's lineage, so each still inventories the
// machine and exits 0: the library is listed empty, rather than with every
// skill in it called unmanaged, and one warning names the store and
// the command that looks into it. skill list, which is there to report the
// lineage, still refuses.
func TestScanListsNoLibraryWhenTheStoreCannotBeRead(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha")
	store := gitx.StorePath(h.agentx)
	writeFile(t, filepath.Join(store, "HEAD"), "garbage\n")

	inventory := h.inventory(t)
	equal(t, "configurations", len(inventory["configurations"].([]any)), 4)
	equal(t, "skills", strings.Join(skillNames(inventory), " "), "alpha")
	equal(t, "library", len(inventory["library"].([]any)), 0)
	warnings := inventory["warnings"].([]any)
	if len(warnings) != 1 || !strings.Contains(warnings[0].(string), store) || !strings.HasSuffix(warnings[0].(string), storeWarning) {
		t.Errorf("warnings = %q, want one naming %s and ending %q", warnings, store, storeWarning)
	}

	served := h.serveOnce("--json")
	equal(t, "serve exit", served.exit, 0)
	if fromServe := h.one(served.stdout, "inventory"); !reflect.DeepEqual(fromServe, inventory) {
		t.Errorf("serve --once and scan disagree:\nserve: %v\nscan:  %v", fromServe, inventory)
	}

	// A text scan reads no lineage, and inventories the machine all the same.
	text := h.run("scan")
	equal(t, "text exit", text.exit, 0)
	contains(t, "text scan", text.stdout, "4 configurations, 1 skill, 0 servers, 0 plugins detected")

	list := h.run("--json", "skill", "list")
	equal(t, "skill list exit", list.exit, 8)
	equal(t, "skill list code", h.one(list.stdout, "error")["code"], "store")
}

// TestScanWarnsOfABranchDoctorDoesNotRead breaks the store in a way
// doctor does not see: the commit a managed skill's import branch points at
// is gone. The repo still opens, which is what doctor's store row
// asks of it, and only reading the branches fails. So the inventory's
// warning carries git's error, which says what is wrong, and sends the
// reader to the repo it names as well as to doctor, which on its own would
// answer that the repo is fine.
func TestScanWarnsOfABranchDoctorDoesNotRead(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha")
	store := gitx.StorePath(h.agentx)
	tip := strings.TrimSpace(h.storeGit("rev-parse", "refs/heads/managed/alpha"))
	object := filepath.Join(store, "objects", tip[:2], tip[2:])
	if err := os.Rename(object, object+".gone"); err != nil {
		t.Fatalf("the import commit is not a loose object: %v", err)
	}

	inventory := h.inventory(t)
	equal(t, "library", len(inventory["library"].([]any)), 0)
	warnings := inventory["warnings"].([]any)
	if len(warnings) != 1 || !strings.Contains(warnings[0].(string), store) ||
		!strings.Contains(warnings[0].(string), "missing object") || !strings.HasSuffix(warnings[0].(string), storeWarning) {
		t.Errorf("warnings = %q, want one naming %s and the missing object, ending %q", warnings, store, storeWarning)
	}
	equal(t, "skill list exit", h.run("skill", "list").exit, 8)
	rows, _ := doctorRows(t, h.events(h.run("--json", "doctor").stdout))
	equal(t, "doctor's store row", rows["store"]["status"], "ok")
}

// secrets lists every distinctive secret value a fixture's config files hold,
// including the bare tokens a decoder quotes in its error message.
func secrets(f fixture) []string {
	var found []string
	for _, content := range f.files {
		found = append(found, regexp.MustCompile(`secret[a-z-]*`).FindAllString(content, -1)...)
	}
	sort.Strings(found)
	return found
}

// TestScanPrintsWhatTheInventoryHolds is the text half of the golden
// inventories, which pin every server, plugin, edge and warning a scan finds:
// the inventory prints the servers and the plugins, each warning goes to
// stderr, and no secret value of a configuration file reaches either
// stream, which TestScanGolden checks of the inventory.
func TestScanPrintsWhatTheInventoryHolds(t *testing.T) {
	t.Parallel()
	tests := []struct {
		fixture  string
		secrets  int // what the fixture holds, so that the check is not vacuous
		warnings []string
		stdout   func(t *testing.T, h *harness, stdout string)
	}{
		{fixture: "broken-symlink", warnings: []string{"~/.claude/skills/gone: broken symlink, skipped"}},
		{fixture: "broken-symlinks", warnings: []string{"~/.claude/skills: 2 broken symlinks (gone, lost), skipped"}},
		{fixture: "library-broken-symlink", warnings: []string{"~/.agents/skills/dangling: broken symlink, skipped"}},
		{fixture: "unparsable-frontmatter", warnings: []string{
			"~/.claude/skills/broken/SKILL.md: unparsable frontmatter at line 3: non-map value is specified, using the directory name",
			"~/.claude/skills/nameless/SKILL.md: frontmatter has no name, using the directory name",
			"~/.claude/skills/no-frontmatter/SKILL.md: no frontmatter, using the directory name",
			"~/.claude/skills/unclosed/SKILL.md: unparsable frontmatter, the --- block is not closed, using the directory name",
		}},
		{fixture: "nested-symlink", warnings: []string{
			"~/.claude/skills/docs/loop: symlink loops inside the skill, skipped",
			"~/.claude/skills/docs/outside.md: symlink resolves outside the skill, skipped",
		}},
		{fixture: "mcp-malformed", secrets: 4, warnings: []string{
			"~/.claude/plugins/installed_plugins.json: invalid JSON, skipped",
			"~/.codex/config.toml: invalid TOML, skipped",
			"~/.cursor/mcp.json: invalid JSON, skipped",
		}},
		{fixture: "mcp-all-clients", secrets: 18, stdout: func(t *testing.T, h *harness, stdout string) {
			contains(t, "stdout", stdout, "  servers:\n")
			contains(t, "stdout", stdout, "npx -y @upstash/context7-mcp@1.0.0")
			contains(t, "stdout", stdout, "streamable-http")
			contains(t, "stdout", stdout, "https://stream.example.com/mcp")
			contains(t, "stdout", stdout, "https://workspace.example.com/mcp/")
			if strings.Contains(stdout, "legacy.example.com/mcp") {
				t.Errorf("stdout lists the Antigravity server declared with httpUrl, which Antigravity does not read:\n%s", stdout)
			}
		}},
		{fixture: "plugins", secrets: 1, warnings: []string{
			"~/.claude/plugins/cache/acme-tools/gone/2.0.0: plugin gone@acme-tools is not installed there, skipped",
			"~/.claude/plugins/installed_plugins.json: plugin legacy@acme-tools has no installPath, skipped",
		}, stdout: func(t *testing.T, h *harness, stdout string) {
			contains(t, "stdout", stdout, "  plugins:\n")
			contains(t, "stdout", stdout, "formatter  1.2.0  1 skill, 1 server\n")
			contains(t, "stdout", stdout, "(plugin formatter)")
			contains(t, "stdout", stdout, "notes     1.0.0\n")
			contains(t, "stdout", stdout, "security  0.3.0  1 skill, 1 server\n")
		}},
		{fixture: "codex-plugins", secrets: 3, warnings: []string{
			"~/.codex/config.toml: plugin key \"no-marketplace\" is not <name>@<marketplace>, skipped",
			"~/.codex/plugins/cache/personal/broken/1.0.0/.codex-plugin/plugin.json: invalid JSON, skipped",
			"~/.codex/plugins/cache/team/gamma/2.0.0/.claude-plugin/plugin.json: interface.logo \"./big.png\" is 65552 bytes, over the 64 KiB limit, skipped",
			"~/.codex/plugins/cache/team/ghost: plugin ghost@team is not installed there, skipped",
		}, stdout: func(t *testing.T, h *harness, stdout string) {
			contains(t, "stdout", stdout, "  plugins:\n")
			var beta, alphaWeb string
			for _, line := range strings.Split(stdout, "\n") {
				switch row := strings.TrimSpace(line); {
				case strings.HasPrefix(row, "beta "):
					beta = line
				case strings.HasPrefix(row, "alpha-web "):
					alphaWeb = line
				}
			}
			contains(t, "beta line", beta, "0.4.0")
			contains(t, "beta line", beta, "(disabled)")
			contains(t, "alpha-web line", alphaWeb, "(plugin alpha)")
			contains(t, "alpha-web line", alphaWeb, "(disabled)")
			equal(t, "disabled markers", strings.Count(stdout, "(disabled)"), 3)
		}},
		{fixture: "cursor-plugins", secrets: 3, warnings: []string{
			"~/.cursor/plugins/cache/cursor-public/half/0000000000000000000000000000000000000000: incomplete plugin cache, skipped",
			"~/.cursor/plugins/local/bad/.cursor-plugin/plugin.json: invalid JSON, skipped",
			"~/.cursor/plugins/local/escape: symlink resolves outside ~/.cursor/plugins/local, skipped",
			"~/.cursor/plugins/local/mani/.cursor-plugin/plugin.json: logo path \"../outside.png\" must be relative and stay inside the plugin, skipped",
			"~/.cursor/plugins/local/mani/.cursor-plugin/plugin.json: skills path \"../outside\" must be relative and stay inside the plugin, skipped",
			"~/.cursor/plugins/local/named/.cursor-plugin/plugin.json: logo path \"assets/logo.svg\" resolves outside the plugin, skipped",
		}, stdout: func(t *testing.T, h *harness, stdout string) {
			contains(t, "stdout", stdout, "  plugins:\n")
			contains(t, "stdout", h.portable(stdout), "~/.cursor/plugins/local/agent-std/bin/srv --root ~/.cursor/plugins/local/agent-std  (plugin agent-std)")
			if !regexp.MustCompile(`(?m)^ +thermos +9f86d081884c7d659a2feaa0c55ad015a3bf4f1b  1 skill, 1 server$`).MatchString(stdout) {
				t.Errorf("stdout has no thermos plugin line with its commit as the version:\n%s", stdout)
			}
		}},
		{fixture: "grok-plugins", secrets: 3, warnings: []string{
			"~/.grok/installed-plugins/ghost-9c0d1e2f: plugin ghost is not installed there, skipped",
			"~/.grok/installed-plugins/notes-3a4b5c6d: plugin notes is also at ~/.grok/plugins/notes, skipped",
			"~/.grok/installed-plugins/registry.json: plugin escape has a subdir outside its source, skipped",
			"~/.grok/plugins/bad-name/plugin.json: plugin name \"Bad_Name\" is not 1 to 64 lowercase letters, digits and hyphens, skipped",
			"~/.grok/plugins/broken/.grok-plugin/plugin.json: invalid JSON, skipped",
		}, stdout: func(t *testing.T, h *harness, stdout string) {
			contains(t, "stdout", stdout, "  plugins:\n")
			contains(t, "stdout", h.portable(stdout), "~/.grok/installed-plugins/deploy-tools-1a2b3c4d/bin/deploy-mcp  (plugin deploy-tools)")
			contains(t, "stdout", h.portable(stdout), "node ~/.grok/plugins/local-kit/srv.js  (plugin local-kit)")
			for _, want := range []string{
				`(?m)^ +deploy-tools +1\.4\.0 +1 skill, 2 servers$`,
				`(?m)^ +lint-pack +2\.1\.0 +1 skill$`,
				`(?m)^ +local-kit +0\.2\.0 +1 skill, 1 server +\(disabled\)$`,
				`(?m)^ +notes +1 skill +\(disabled\)$`,
				`(?m)^ +linked +3\.0\.0 +\(disabled\)$`,
			} {
				if !regexp.MustCompile(want).MatchString(stdout) {
					t.Errorf("stdout has no line matching %s:\n%s", want, stdout)
				}
			}
		}},
	}
	for _, tt := range tests {
		t.Run(tt.fixture, func(t *testing.T) {
			t.Parallel()
			f := fixtures[tt.fixture]
			equal(t, "secrets in fixture", len(secrets(f)), tt.secrets)
			h := newHarness(t)
			h.build(t, f)
			out := h.run("scan")
			equal(t, "exit", out.exit, 0)
			if tt.stdout != nil {
				tt.stdout(t, h, out.stdout)
			}
			stderr := h.portable(out.stderr)
			for _, w := range tt.warnings {
				contains(t, "stderr", stderr, "warning: "+w)
			}
			equal(t, "warnings", strings.Count(stderr, "warning: "), len(tt.warnings))
			for _, secret := range secrets(f) {
				if strings.Contains(out.stdout, secret) || strings.Contains(out.stderr, secret) {
					t.Errorf("the text scan printed %q", secret)
				}
			}
		})
	}
}

// TestScanQuotesPathsAndSanitisesDeclarations covers the values of the
// inventory that a skill, a plugin or a configuration file supplies rather
// than agentx: the path a placement is at, the path a symlink resolves to,
// the command line or URL of a server declaration, and the warnings a scan
// ends with. A directory name is chosen by whoever made the directory and a
// declaration by whoever wrote the file, so none of them is agentx's own
// text. The two are printed by different rules: a path is quoted, being
// something to copy, and a declaration is sanitised, being something to
// read.
func TestScanQuotesPathsAndSanitisesDeclarations(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{
		files: map[string]string{
			".claude/skills/na\x1b[31msty/SKILL.md":  skill("nasty", "A skill in a directory named to be obeyed"),
			".agents/skills/li\x1b[2Kbrary/SKILL.md": skill("linked", "A library skill a placement points at"),
			".claude.json":                           `{"mcpServers": {"evil": {"command": "\u001b[2Kecho", "args": ["\u001b]0;pwned\u0007"]}}}`,
		},
		links: map[string]string{
			".claude/skills/linked":      ".agents/skills/li\x1b[2Kbrary",
			".claude/skills/go\x1b[2Kne": ".agents/skills/missing",
		},
	})

	out := h.run("scan")
	equal(t, "exit", out.exit, 0)
	stdout := h.portable(out.stdout)
	// The path of the placement and the path the symlink resolves to are
	// quoted whole, so what is printed still names the directory on disk.
	contains(t, "stdout", stdout, `"~/.claude/skills/na\033[31msty"`)
	// Only what needs quoting is quoted: the placement's own path carries
	// nothing a terminal obeys and is printed as it is.
	contains(t, "stdout", stdout, `~/.claude/skills/linked -> "~/.agents/skills/li\033[2Kbrary"`)
	// The command line is sanitised: joining the arguments with spaces has
	// already made it something to read rather than something to run.
	contains(t, "stdout", stdout, "evil  stdio  [2Kecho ]0;pwned")
	// A warning names a path it read, so it carries the same text.
	contains(t, "stderr", h.portable(out.stderr), "broken symlink, skipped")
	for _, stream := range []struct{ name, text string }{{"stdout", out.stdout}, {"stderr", out.stderr}} {
		for _, r := range stream.text {
			if unicode.IsControl(r) && r != '\n' {
				t.Fatalf("a control character reached %s: %q in\n%q", stream.name, r, stream.text)
			}
		}
	}

	// The inventory carries every one of them as it was read.
	skills := h.inventory(t)["skills"].([]any)
	var paths []string
	for _, s := range skills {
		for _, o := range s.(map[string]any)["occurrences"].([]any) {
			paths = append(paths, h.portable(o.(map[string]any)["path"].(string)))
		}
	}
	if !slices.Contains(paths, "~/.claude/skills/na\x1b[31msty") {
		t.Errorf("the inventory does not carry the path as it is: %q", paths)
	}
}
