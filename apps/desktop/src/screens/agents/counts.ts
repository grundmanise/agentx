// What the table of the Agents page says about each agent configuration, read from the inventory
// and nothing else: the skills it sees, the MCP servers it declares and the plugin folders it reads,
// which the agent's own tabs list, and what its own files hold.
import type { Configuration, InventoryEvent } from "#/cli/events.gen.ts";
import { fileName } from "#/screens/agents/paths.ts";
import { projectServers } from "#/screens/servers/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { UNIVERSAL } from "#/screens/skills/sightings.ts";

export interface Counts {
  skills: number;
  /** Undefined for Universal, and for a client whose MCP servers or plugins agentx does not read. */
  servers?: number;
  plugins?: number;
}

/** The clients whose MCP servers agentx reads (docs/spec/cli-contract.md, MCP servers). */
const serverClients = new Set([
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
const pluginClients = new Set([
  "claude-code",
  "codex",
  "cursor",
  "gemini-cli",
  "grok",
]);

/** What the MCP servers or the plugins of the configuration say when it has none to list. */
export const noneText = (c: Configuration, of: "servers" | "plugins") => {
  if (c.id === UNIVERSAL) {
    return "Universal holds only skills and instructions";
  }
  const [clients, what] =
    of === "servers"
      ? ([serverClients, "MCP servers"] as const)
      : ([pluginClients, "plugins"] as const);
  return clients.has(c.client)
    ? `No ${what}`
    : `agentx cannot read the ${what} of ${c.name}`;
};

/** The rows of `skills` that the configuration sees. */
export const skillsOf = (skills: SkillRow[], c: Configuration) =>
  skills.filter((row) => row.sightings.some((s) => s.configuration === c.id));

/** The MCP servers the configuration declares, each as it alone declares it. */
export const serversOf = (inventory: InventoryEvent, c: Configuration) =>
  projectServers({
    ...inventory,
    mcp_servers: inventory.mcp_servers
      .map((node) => ({
        ...node,
        occurrences: node.occurrences.filter((o) => o.configuration === c.id),
      }))
      .filter((node) => node.occurrences.length > 0),
  });

/** How many skills, of the inventory's rows, MCP servers and plugins the configuration has. */
export const countsOf = (
  inventory: InventoryEvent,
  skills: SkillRow[],
  c: Configuration
): Counts => {
  const counts: Counts = { skills: skillsOf(skills, c).length };
  if (serverClients.has(c.client)) {
    counts.servers = serversOf(inventory, c).length;
  }
  if (pluginClients.has(c.client)) {
    counts.plugins = inventory.plugins
      .flatMap((plugin) => plugin.occurrences)
      .filter((at) => c.plugin_dirs.includes(at.path)).length;
  }
  return counts;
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
  return { own: true, text: `${config.set} changed` };
};
