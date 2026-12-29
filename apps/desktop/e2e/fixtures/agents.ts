// The machine the placement and Agents tests run against: the Skills fixture's library and skills
// on four configurations that place skills in their own directories, Universal and two that read
// it, with MCP servers and the inventory's edges, which the Agents page counts from, and
// two sources.
import type {
  AgentEvent,
  AgentOptionValue,
  Configuration,
  Edge,
  InventoryEvent,
  McpServer,
  ServerOccurrence,
  Source,
} from "#/cli/events.gen.ts";

import { configuration, universalConfiguration } from "../harness/cli.ts";
import type { InlineEvent } from "../harness/cli.ts";
import {
  MINE,
  configurations as four,
  inventory as skillsInventory,
} from "./skills.ts";

/** `list` sorted by id, as an inventory lists configurations. */
const byId = (list: Configuration[]) => {
  const sorted = [...list];
  sorted.sort((a, b) => a.id.localeCompare(b.id));
  return sorted;
};

/** Sorted by id, as an inventory lists them: four direct, Universal and two reading it. */
export const configurations: Configuration[] = byId([
  ...four,
  configuration("devin", { name: "Devin" }),
  configuration("github-copilot", { name: "GitHub Copilot" }),
]);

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

/** One server two direct clients share, one declared by a client that reads Universal. */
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
 * configuration to the servers it declares, and each plugin to what it provides; sorted by `from`
 * then `to`, each pair once.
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

/** The sources the inventory lists: one shared with others and the user's own. */
const sources: Source[] = [
  { id: "1111111111111111", url: "https://github.com/acme/skills" },
  { id: "2222222222222222", url: MINE },
];

/** The serve child's first inventory on this machine. */
export const inventory = {
  ...skillsInventory,
  configurations,
  edges: edgesOf(nodes),
  mcp_servers: servers,
  sources,
} satisfies InlineEvent;

const many: [id: string, name: string, readsUniversal?: boolean][] = [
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
 * skills in their own directories, Universal and five that read it, sorted by id.
 */
export const manyConfigurations: Configuration[] = byId([
  ...many.map(([id, name, readsUniversal = false]) =>
    configuration(id, { name, reads_universal: readsUniversal })
  ),
  universalConfiguration(),
]);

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
          }
        : entry
    ),
  }) satisfies InlineEvent;

/** The library's path on this machine. */
export const LIBRARY = "/home/me/.agentx/skills";

const HOME = "/home/me";
const UNIVERSAL_FILE = `${HOME}/.agents/AGENTS.md`;
const SETTINGS = `${HOME}/.claude-code/settings.json`;
const CLAUDE_MD = `${HOME}/.claude-code/CLAUDE.md`;

const hour = (at: number) => `2026-10-02T${String(at).padStart(2, "0")}:00:00Z`;

const facts: Record<string, Configuration["files"]> = {
  "claude-code": {
    config: { exists: true, path: SETTINGS, set: 4 },
    instructions: [CLAUDE_MD, `${HOME}/.claude-code/rules/go.md`],
    last_change: { at: hour(9), by: "outside" },
    universal: false,
  },
  codex: {
    config: {
      error: "line 2, column 1 is not valid TOML",
      exists: true,
      path: `${HOME}/.codex/config.toml`,
      set: 0,
    },
    instructions: [],
    last_change: null,
    universal: true,
  },
  cursor: {
    account_instructions: "User Rules",
    config: { exists: false, path: `${HOME}/.cursor/permissions.json`, set: 0 },
    instructions: [],
    last_change: null,
    universal: null,
  },
  universal: {
    config: null,
    instructions: [UNIVERSAL_FILE],
    last_change: { at: hour(8) },
    universal: null,
  },
};

/** The inventory with what agentx says of the own files of the agents that have facts. */
export const withFiles = {
  ...inventory,
  configurations: configurations.map((c) => ({
    ...c,
    files: facts[c.id] ?? null,
  })),
} satisfies InlineEvent;

type InlineAgent = Omit<AgentEvent, "schema_version">;

const agentEvent = (id: string, event: Partial<InlineAgent>): InlineAgent => ({
  config: null,
  history: { changes: [], texts: {} },
  id,
  instructions: [],
  known: true,
  name: configurations.find((c) => c.id === id)?.name ?? id,
  path: `${HOME}/.${id}`,
  readers: [],
  type: "agent",
  universal: null,
  ...event,
});

/** A group of options that the file has. */
export const group = (...path: string[]): AgentOptionValue => ({
  group: true,
  listed: true,
  path,
  set: true,
  type: "object",
});

/** Claude Code: a few options, set and not, one secret, its CLAUDE.md and three changes. */
export const claudeAgent = agentEvent("claude-code", {
  config: {
    exists: true,
    format: "json",
    options: [
      {
        choices: ["low", "high"],
        default: "low",
        listed: true,
        path: ["effortLevel"],
        set: false,
        type: "enum",
      },
      group("env"),
      {
        listed: false,
        path: ["env", "DOCS_TOKEN"],
        secret: true,
        set: true,
        type: "string",
        value: "made-up",
      },
      {
        description: "The model a session starts with",
        listed: true,
        path: ["model"],
        set: true,
        type: "string",
        value: "opus",
      },
      group("permissions"),
      {
        listed: true,
        path: ["permissions", "allow"],
        set: true,
        type: "list",
        value: ["Read"],
      },
      group("sandbox"),
      {
        default: false,
        listed: true,
        path: ["sandbox", "enabled"],
        set: true,
        type: "boolean",
        value: true,
      },
    ],
    path: SETTINGS,
  },
  history: {
    changes: [
      {
        at: hour(9),
        file: CLAUDE_MD,
        id: 3,
        new_text: "hash-now",
        old_text: "hash-before",
      },
      {
        at: hour(8),
        by: "outside",
        file: SETTINGS,
        id: 2,
        new: ["Read"],
        old: ["Read", "Edit"],
        option: ["permissions", "allow"],
      },
      {
        at: hour(7),
        by: "you",
        file: SETTINGS,
        id: 1,
        new: "opus",
        old: "haiku",
        option: ["model"],
      },
    ],
    texts: { "hash-before": "Be brief.\n", "hash-now": "Be very brief.\n" },
  },
  instructions: [
    {
      exists: true,
      hash: "hash-now",
      path: CLAUDE_MD,
      text: "Be very brief.\n",
    },
  ],
  universal: {
    changeable: true,
    file: CLAUDE_MD,
    how: "import",
    path: UNIVERSAL_FILE,
    reads: false,
  },
});

/** Claude Code once the option at `path` is `value`, or taken out for undefined. */
export const claudeWith = (path: string[], value?: unknown): InlineAgent => ({
  ...claudeAgent,
  config: claudeAgent.config && {
    ...claudeAgent.config,
    options: claudeAgent.config.options.map((option) => {
      if (option.path.join("/") !== path.join("/")) {
        return option;
      }
      const { value: _, ...unset } = option;
      return value === undefined
        ? { ...unset, set: false }
        : { ...unset, set: true, value };
    }),
  },
});

/** Claude Code once its file has `options` too. */
export const claudeWithMore = (
  ...options: AgentOptionValue[]
): InlineAgent => ({
  ...claudeAgent,
  config: claudeAgent.config && {
    ...claudeAgent.config,
    options: [...claudeAgent.config.options, ...options],
  },
});

/** Claude Code once its CLAUDE.md says `text`, which `hash` names. */
export const claudeWrote = (text: string, hash: string): InlineAgent => ({
  ...claudeAgent,
  instructions: [{ exists: true, hash, path: CLAUDE_MD, text }],
});

/** Codex, whose configuration file does not parse and whose AGENTS.md is a link to Universal's. */
export const codexAgent = agentEvent("codex", {
  config: {
    error: "line 2, column 1 is not valid TOML",
    exists: true,
    format: "toml",
    options: [{ listed: true, path: ["model"], set: false, type: "string" }],
    path: `${HOME}/.codex/config.toml`,
  },
  universal: {
    changeable: true,
    file: `${HOME}/.codex/AGENTS.md`,
    how: "link",
    path: UNIVERSAL_FILE,
    reads: true,
  },
});

/** Gemini CLI, which has a GEMINI.md with a text. */
export const geminiAgent = agentEvent("gemini-cli", {
  universal: {
    changeable: true,
    file: `${HOME}/.gemini/GEMINI.md`,
    how: "link",
    path: UNIVERSAL_FILE,
    reads: false,
    replaces: true,
  },
});

/** Universal: the file every agent can be made to read, and those that agentx knows. */
export const universalAgent = agentEvent("universal", {
  instructions: [
    {
      exists: true,
      hash: "hash-universal",
      path: UNIVERSAL_FILE,
      text: "# Everyone\n\nUse the **metric** system.\n",
    },
  ],
  path: universalConfiguration().path,
  readers: [claudeAgent, codexAgent, geminiAgent].flatMap(
    ({ id, name, universal }) =>
      universal === null ? [] : [{ id, name, universal }]
  ),
});

/** Cursor, which keeps its User Rules in the account, options in its app, and has no rule file here. */
export const cursorAgent = agentEvent("cursor", {
  account_instructions: "User Rules",
  config: {
    exists: false,
    format: "json",
    options: [],
    path: `${HOME}/.cursor/permissions.json`,
  },
  options_in_app: true,
});

/** Cursor once it has a rule file too. */
export const cursorWithRule: InlineAgent = {
  ...cursorAgent,
  instructions: [
    {
      exists: true,
      hash: "hash-rule",
      path: `${HOME}/.cursor/rules/brief.mdc`,
      text: "---\nalwaysApply: true\n---\n\nBe brief.\n",
    },
  ],
};

/** An agent whose files agentx does not know. */
export const unknownAgent = agentEvent("devin", { known: false });
