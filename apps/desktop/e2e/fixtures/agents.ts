// The machine the placement and Agents tests run against: the Skills fixture's library and skills
// on four configurations that place skills in their own directories and two that read the
// library, with MCP servers and the inventory's edges, which the Agents page counts from, and an
// hub among the sources.
import type {
  Configuration,
  Edge,
  InventoryEvent,
  McpServer,
  ServerOccurrence,
  Source,
} from "#/cli/events.gen.ts";

import { configuration } from "../harness/cli.ts";
import type { InlineEvent } from "../harness/cli.ts";
import {
  HUB,
  configurations as four,
  inventory as skillsInventory,
} from "./skills.ts";

/** Sorted by id, as an inventory lists them: four direct, two reading the library. */
export const configurations: Configuration[] = [
  ...four.filter((c) => c.id < "devin"),
  configuration("devin", { enabled: false, name: "Devin" }),
  ...four.filter((c) => c.id > "devin"),
  configuration("github-copilot", { name: "GitHub Copilot" }),
];

const serverOccurrence = (
  configurationId: string,
  name: string
): ServerOccurrence => ({
  args: [],
  command: "npx",
  config_file: `/home/me/.${configurationId}/mcp.json`,
  configuration: configurationId,
  env_keys: [],
  handshake: false,
  header_keys: [],
  id: `${configurationId}:${name}`,
  name,
  signature: "none",
  transport: "stdio",
  url: "",
});

const server = (name: string, inConfigurations: string[]): McpServer => ({
  logical_id: `server:${name}`,
  name,
  occurrences: inConfigurations.map((id) => serverOccurrence(id, name)),
  physical_id: `server:${name}`,
  versions: [],
});

/** One server two direct clients share, one declared by a client that reads the library. */
export const servers: McpServer[] = [
  server("filesystem", ["claude-code", "cursor"]),
  server("github", ["codex"]),
];

type Nodes = Pick<
  InventoryEvent,
  "configurations" | "skills" | "mcp_servers" | "plugins"
>;

/**
 * The edges an inventory carries for these nodes: the machine to each configuration, each
 * configuration to the servers it declares and the plugins it has, and each plugin to what it
 * provides; sorted by `from` then `to`, each pair once.
 */
export const edgesOf = (nodes: Nodes, machineId = "machine-1"): Edge[] => {
  const pairs = new Set<string>();
  const add = (from: string, to: string) => {
    pairs.add(`${from}\u0000${to}`);
  };
  for (const c of nodes.configurations) {
    add(machineId, c.id);
  }
  for (const skill of nodes.skills) {
    for (const p of nodes.plugins) {
      if (p.logical_id === skill.origin.plugin) {
        add(p.physical_id, skill.physical_id);
      }
    }
  }
  for (const s of nodes.mcp_servers) {
    for (const o of s.occurrences) {
      add(o.configuration, s.physical_id);
      if (o.plugin !== undefined) {
        add(`plugin:${o.plugin}`, s.physical_id);
      }
    }
  }
  for (const p of nodes.plugins) {
    for (const at of p.placements) {
      add(at.configuration, p.physical_id);
    }
  }
  const edges = [...pairs].map((pair) => {
    const [from = "", to = ""] = pair.split("\u0000");
    return { from, to };
  });
  edges.sort(
    (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to)
  );
  return edges;
};

const nodes: Nodes = {
  configurations,
  mcp_servers: servers,
  plugins: skillsInventory.plugins,
  skills: skillsInventory.skills,
};

/** The sources the inventory lists: one shared source and the hub. */
const sources: Source[] = [
  { id: "1111111111111111", url: "https://github.com/acme/skills" },
  { hub: true, id: "2222222222222222", url: HUB },
];

/** The serve child's first inventory on this machine. */
export const inventory = {
  ...skillsInventory,
  configurations,
  edges: edgesOf(nodes),
  mcp_servers: servers,
  sources,
} satisfies InlineEvent;

const many: [id: string, name: string, readsLibrary?: boolean][] = [
  ["adal", "AdaL"],
  ["augment", "Augment"],
  ["bob", "IBM Bob"],
  ["claude-code", "Claude Code"],
  ["cline", "Cline", true],
  ["codebuddy", "CodeBuddy"],
  ["codex", "Codex", true],
  ["command-code", "Command Code"],
  ["continue", "Continue"],
  ["cortex", "Cortex Code"],
  ["crush", "Crush"],
  ["cursor", "Cursor"],
  ["devin", "Devin"],
  ["droid", "Droid"],
  ["gemini-cli", "Gemini CLI", true],
  ["github-copilot", "GitHub Copilot"],
  ["goose", "Goose"],
  ["junie", "Junie"],
  ["kilo", "Kilo Code"],
  ["kiro-cli", "Kiro CLI"],
  ["opencode", "OpenCode"],
  ["openhands", "OpenHands"],
  ["pi", "Pi"],
  ["qoder", "Qoder"],
  ["qwen-code", "Qwen Code"],
  ["roo", "Roo Code"],
  ["trae", "Trae"],
  ["warp", "Warp", true],
  ["zed", "Zed", true],
  ["zencoder", "Zencoder"],
];

/**
 * A machine where other tools left skills in many agent clients: 25 configurations that place
 * skills in their own directories and five that read the library, sorted by id.
 */
export const manyConfigurations: Configuration[] = many.map(
  ([id, name, readsLibrary = false]) =>
    configuration(id, { name, reads_library: readsLibrary })
);

/** The inventory of that machine, with the pdf skill also placed in `pdfIn`. */
export const manyAgentsInventory = (pdfIn: string[] = []) =>
  ({
    ...inventory,
    configurations: manyConfigurations,
    library: inventory.library.map((entry) =>
      entry.name === "pdf"
        ? {
            ...entry,
            placements: [
              ...entry.placements,
              ...pdfIn.map((id) => ({
                configuration: id,
                kind: "symlink" as const,
                mode: "symlink" as const,
                path: `/home/me/.${id}/skills/pdf`,
              })),
            ],
            universal: manyConfigurations
              .filter((c) => c.reads_library)
              .map((c) => c.id),
          }
        : entry
    ),
  }) satisfies InlineEvent;

/** The library's path on this machine, as its placements show it. */
export const LIBRARY = "/home/me/.agents/skills";
