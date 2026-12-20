// The machine the Plugins tests run against: an inventory with a plugin of every kind the screen
// shows, the skills and servers they provide, and the edges that tie them together. Inline events
// with only the fields the tests check, typed by the generated event types.
import type {
  Configuration,
  Edge,
  McpServer,
  Plugin,
  ServerOccurrence,
  SkillNode,
} from "#/cli/events.gen.ts";

import { configuration, occurrenceAt, skillNode } from "../harness/cli.ts";
import type { InlineEvent } from "../harness/cli.ts";

const ACME_DIR = "/home/me/.claude/plugins/acme-tools";
const REVIEW_DIR = "/home/me/.codex/plugins/openai-plugins/codex-review";
const NOTES_DIR = "/home/me/.cursor/plugins/local/notes-local";
const CURSOR_ACME_DIR = "/home/me/.cursor/plugins/acme-tools";
const AAA_OFF_DIR = "/home/me/.claude/plugins/aaa-off";

/** Claude Code reads acme-tools, Codex reads codex-review and turned it off, Cursor reads notes-local. */
export const configurations: Configuration[] = [
  configuration("claude-code", {
    name: "Claude Code",
    plugin_dirs: [ACME_DIR],
  }),
  configuration("codex", {
    enabled_plugins: { "plugin:codex-review": false },
    name: "Codex",
    plugin_dirs: [REVIEW_DIR],
    reads_universal: true,
  }),
  configuration("cursor", { name: "Cursor", plugin_dirs: [NOTES_DIR] }),
];

/** The icon of acme-tools: an SVG the CLI carried inline, as a data URL. */
const ACME_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#b69cff"/><path d="M12 26 20 12l8 14" fill="none" stroke="#0b0b0c" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const ACME_ICON = `data:image/svg+xml;base64,${Buffer.from(ACME_ICON_SVG).toString("base64")}`;

const pluginSkill = (
  plugin: string,
  dir: string,
  name: string,
  hash: string,
  description: string
): SkillNode =>
  skillNode(
    `skill:${hash}`,
    name,
    { kind: "plugin", plugin: `plugin:${plugin}` },
    description,
    [occurrenceAt(`${dir}/skills/${name}`, hash)]
  );

/** The two skills of acme-tools and the one of codex-review. */
export const skills: SkillNode[] = [
  pluginSkill(
    "acme-tools",
    ACME_DIR,
    "commit-helper",
    "h-commit",
    "Write commit messages the way the team does"
  ),
  pluginSkill(
    "acme-tools",
    ACME_DIR,
    "release-check",
    "h-release",
    "Check a release before it ships"
  ),
  pluginSkill(
    "codex-review",
    REVIEW_DIR,
    "review-pr",
    "h-review-pr",
    "Review a pull request"
  ),
];

/** A declaration of a server in one configuration, with `overrides` in place of the defaults. */
const declaration = (
  configurationId: string,
  name: string,
  overrides: Partial<ServerOccurrence> = {}
): ServerOccurrence => ({
  args: [],
  command: "",
  config_file: `/home/me/.${configurationId}/mcp.json`,
  configuration: configurationId,
  env_keys: [],
  handshake: false,
  header_keys: [],
  id: `occurrence:${configurationId}:${name}`,
  name,
  signature: "none",
  transport: "stdio",
  url: "",
  ...overrides,
});

/** The server acme-tools provides. Its name sorts last, so the MCP servers row is below the fold. */
export const TEAM_DB = "team-db";

const teamDb: McpServer = {
  logical_id: `server:${TEAM_DB}`,
  name: TEAM_DB,
  occurrences: [
    declaration("claude-code", TEAM_DB, {
      args: [`${ACME_DIR}/server.js`],
      command: "node",
      config_file: `${ACME_DIR}/.mcp.json`,
      plugin: "acme-tools",
    }),
  ],
  physical_id: `server:${TEAM_DB}`,
  versions: [],
};

/** Servers of the configurations' own, enough to push the plugin's server out of the first view. */
const fillers: McpServer[] = Array.from({ length: 9 }, (_, i) => {
  const name = `alpha-${i + 1}`;
  return {
    logical_id: `server:${name}`,
    name,
    occurrences: [
      declaration("codex", name, {
        transport: "streamable-http",
        url: `https://mcp.example.com/${name}`,
      }),
    ],
    physical_id: `server:${name}`,
    versions: [],
  };
});

export const servers: McpServer[] = [...fillers, teamDb];

/** acme-tools, installed in Claude Code's folder with everything. */
const acme: Plugin = {
  logical_id: "plugin:acme-tools",
  marketplace: "acme-marketplace",
  name: "acme-tools",
  occurrences: [
    {
      hooks: [
        { event: "PostToolUse", name: "format-on-save" },
        { event: "SessionStart", name: "load-context.sh" },
      ],
      icon: ACME_ICON,
      id: `occurrence:${ACME_DIR}`,
      path: ACME_DIR,
      version: "1.4.0",
    },
  ],
  physical_id: "plugin:acme-tools:machine-1",
};

/** The three plugins: Claude Code's with everything, Codex's turned off, Cursor's local and bare. */
export const plugins: Plugin[] = [
  acme,
  {
    logical_id: "plugin:codex-review",
    marketplace: "openai-plugins",
    name: "codex-review",
    occurrences: [
      {
        hooks: [],
        id: `occurrence:${REVIEW_DIR}`,
        path: REVIEW_DIR,
        version: "0.3.1",
      },
    ],
    physical_id: "plugin:codex-review:machine-1",
  },
  {
    logical_id: "plugin:notes-local",
    marketplace: "",
    name: "notes-local",
    occurrences: [
      {
        hooks: [],
        id: `occurrence:${NOTES_DIR}`,
        path: NOTES_DIR,
        version: "",
      },
    ],
    physical_id: "plugin:notes-local:machine-1",
  },
];

const pluginId = (name: string) =>
  plugins.find((p) => p.name === name)?.physical_id ?? "";

/** Each configuration to its servers, and each plugin to what it provides. */
export const edges: Edge[] = [
  { from: "claude-code", to: teamDb.physical_id },
  ...fillers.map((s) => ({ from: "codex", to: s.physical_id })),
  { from: pluginId("acme-tools"), to: "skill:h-commit" },
  { from: pluginId("acme-tools"), to: "skill:h-release" },
  { from: pluginId("acme-tools"), to: teamDb.physical_id },
  { from: pluginId("codex-review"), to: "skill:h-review-pr" },
];

/** The serve child's first inventory on this machine. */
export const inventory = {
  configurations,
  edges,
  mcp_servers: servers,
  plugins,
  scan_counter: 1,
  skills,
  type: "inventory",
} satisfies InlineEvent;

/** More plugins: acme-tools in Cursor too, at an older version, and one Claude Code turned off. */
const moreAcme: Plugin = {
  ...acme,
  occurrences: [
    ...acme.occurrences,
    {
      hooks: [],
      id: `occurrence:${CURSOR_ACME_DIR}`,
      path: CURSOR_ACME_DIR,
      version: "1.3.0",
    },
  ],
};

const aaaOff: Plugin = {
  logical_id: "plugin:aaa-off",
  marketplace: "acme-marketplace",
  name: "aaa-off",
  occurrences: [
    {
      hooks: [],
      id: `occurrence:${AAA_OFF_DIR}`,
      path: AAA_OFF_DIR,
      version: "0.1.0",
    },
  ],
  physical_id: "plugin:aaa-off:machine-1",
};

/** The machine with acme-tools installed in Cursor too and aaa-off beside the three plugins. */
export const moreInventory = {
  ...inventory,
  configurations: configurations.map((c) => {
    if (c.id === "claude-code") {
      return {
        ...c,
        enabled_plugins: { [aaaOff.logical_id]: false },
        plugin_dirs: [AAA_OFF_DIR, ACME_DIR],
      };
    }
    if (c.id === "cursor") {
      return { ...c, plugin_dirs: [CURSOR_ACME_DIR, NOTES_DIR] };
    }
    return c;
  }),
  plugins: [moreAcme, ...plugins.slice(1), aaaOff],
} satisfies InlineEvent;
