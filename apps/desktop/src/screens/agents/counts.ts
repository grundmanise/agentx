// What the table of the Agents page says about each agent configuration, read from the inventory
// and nothing else: its counts from the inventory's edges, the skills it sees and the plugin
// folders it reads, and what its own files hold.
import type { Configuration, InventoryEvent } from "#/cli/events.gen.ts";
import { fileName } from "#/screens/agents/paths.ts";
import { sightingsOf } from "#/screens/skills/sightings.ts";

export interface Counts {
  skills: number;
  /** Undefined for a client whose MCP servers or plugins agentx does not read. */
  servers?: number;
  plugins?: number;
}

/** The clients whose MCP servers agentx reads (docs/spec/cli-contract.md, MCP servers). */
const readsServers = new Set([
  "antigravity",
  "antigravity-cli",
  "claude-code",
  "codex",
  "cursor",
  "devin",
  "gemini-cli",
  "github-copilot",
  "grok",
  "opencode",
]);

/** The clients whose plugins agentx reads (docs/spec/cli-contract.md, Plugins). */
const readsPlugins = new Set([
  "claude-code",
  "codex",
  "cursor",
  "gemini-cli",
  "grok",
]);

/**
 * How many skills, MCP servers and plugins the configuration has: the skills it sees an occurrence
 * of, the servers the edges that leave it point at, and the plugin folders it reads.
 */
export const countsOf = (
  inventory: InventoryEvent,
  c: Configuration
): Counts => {
  const servers = new Set(inventory.mcp_servers.map((n) => n.physical_id));
  const counts = { plugins: 0, servers: 0, skills: 0 };
  for (const sightings of sightingsOf(inventory).values()) {
    if (sightings.some((s) => s.configuration === c.id)) {
      counts.skills += 1;
    }
  }
  for (const edge of inventory.edges) {
    if (edge.from === c.id && servers.has(edge.to)) {
      counts.servers += 1;
    }
  }
  for (const plugin of inventory.plugins) {
    counts.plugins += plugin.occurrences.filter((at) =>
      c.plugin_dirs.includes(at.path)
    ).length;
  }
  return {
    skills: counts.skills,
    ...(readsServers.has(c.client) ? { servers: counts.servers } : {}),
    ...(readsPlugins.has(c.client) ? { plugins: counts.plugins } : {}),
  };
};

/** What a cell says of an agent's files, and whether there is something of its own to open. */
export interface FilesCell {
  text: string;
  own: boolean;
  title?: string;
}

/** What a cell says when it does not apply, or cannot be read. */
export const NONE: FilesCell = { own: false, text: "–" };

/** The Instructions cell: the agent's first file and how many more, or what it reads instead. */
export const instructionsCell = ({ files }: Configuration): FilesCell => {
  if (!files) {
    return NONE;
  }
  const [first, ...more] = files.instructions;
  if (first !== undefined) {
    return {
      own: true,
      text: `${fileName(first)}${more.length === 0 ? "" : ` +${more.length}`}`,
      title: files.instructions.join("\n"),
    };
  }
  return { own: false, text: files.universal === true ? "Universal" : "None" };
};

/** The Config cell: how many options the agent's configuration file sets. */
export const configCell = ({ files }: Configuration): FilesCell => {
  const config = files?.config;
  if (!config) {
    return NONE;
  }
  if (config.error !== undefined) {
    return {
      ...NONE,
      own: true,
      title: `${fileName(config.path)} cannot be read: ${config.error}`,
    };
  }
  return { own: true, text: `${config.set} set` };
};

/**
 * How many library skills the configuration holds as `mode`: what `config placement <id>
 * <other mode> --convert` would convert.
 */
export const placedAsCount = (
  inventory: InventoryEvent,
  id: string,
  mode: "symlink" | "copy"
) =>
  inventory.library.filter((e) =>
    e.placements.some((p) => p.configuration === id && p.mode === mode)
  ).length;
