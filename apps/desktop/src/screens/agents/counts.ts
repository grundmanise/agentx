// What the table of the Agents page says about each agent configuration, read from the inventory
// and nothing else: the skills it sees, the MCP servers it declares and the plugin folders it reads,
// which the agent's own tabs list, and what its own files hold.
import type { Configuration, InventoryEvent } from "#/cli/events.gen.ts";
import { fileName } from "#/screens/agents/paths.ts";
import { projectServers } from "#/screens/servers/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";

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
  const [clients, what] =
    of === "servers"
      ? ([serverClients, "MCPs"] as const)
      : ([pluginClients, "plugins"] as const);
  return clients.has(c.client)
    ? `No ${what}`
    : `agentx does not read the ${what} of ${c.name} yet`;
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

/** How much an agent is used: all the skills, MCP servers and plugins it has. */
export const totalOf = ({ skills, servers = 0, plugins = 0 }: Counts) =>
  skills + servers + plugins;

/** What a cell says of an agent's files, and whether there is something of its own to open. */
export interface FilesCell {
  text: string;
  own: boolean;
  title?: string;
}

/**
 * The Instructions cell: the agent's first file and how many more, or what it reads instead. An
 * agent that keeps instructions in the user's account may have some that agentx cannot read.
 */
export const instructionsCell = ({ files }: Configuration): FilesCell => {
  if (!files) {
    return { own: false, text: "–" };
  }
  const [first, ...more] = files.instructions;
  if (first !== undefined) {
    return {
      own: true,
      text: `${fileName(first)}${more.length === 0 ? "" : ` +${more.length}`}`,
      title: files.instructions.join("\n"),
    };
  }
  if (files.universal === true) {
    return { own: false, text: "Universal" };
  }
  return {
    own: false,
    text: files.account_instructions === undefined ? "None" : "–",
  };
};
