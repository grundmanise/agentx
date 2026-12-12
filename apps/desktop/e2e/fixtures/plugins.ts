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

import { configuration, placementAt, skillNode } from "../harness/cli.ts";
import type { InlineEvent } from "../harness/cli.ts";

export const configurations: Configuration[] = [
  configuration("claude-code", { name: "Claude Code" }),
  configuration("codex", { name: "Codex", reads_library: true }),
  configuration("cursor", { name: "Cursor" }),
];

const ACME_DIR = "/home/me/.claude/plugins/acme-tools";
const REVIEW_DIR = "/home/me/.codex/plugins/openai-plugins/codex-review";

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
    [placementAt(`${dir}/skills/${name}`, hash)]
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

/** acme-tools, installed in Claude Code with everything. */
const acme: Plugin = {
  logical_id: "plugin:acme-tools",
  marketplace: "acme-marketplace",
  name: "acme-tools",
  physical_id: "plugin:acme-tools:machine-1",
  placements: [
    {
      configuration: "claude-code",
      hooks: [
        { event: "PostToolUse", name: "format-on-save" },
        { event: "SessionStart", name: "load-context.sh" },
      ],
      icon: ACME_ICON,
      id: `placement:${ACME_DIR}`,
      path: ACME_DIR,
      version: "1.4.0",
    },
  ],
};

/** The three plugins: Claude Code's with everything, Codex's turned off, Cursor's local and bare. */
export const plugins: Plugin[] = [
  acme,
  {
    logical_id: "plugin:codex-review",
    marketplace: "openai-plugins",
    name: "codex-review",
    physical_id: "plugin:codex-review:machine-1",
    placements: [
      {
        configuration: "codex",
        enabled: false,
        hooks: [],
        id: `placement:${REVIEW_DIR}`,
        path: REVIEW_DIR,
        version: "0.3.1",
      },
    ],
  },
  {
    logical_id: "plugin:notes-local",
    marketplace: "",
    name: "notes-local",
    physical_id: "plugin:notes-local:machine-1",
    placements: [
      {
        configuration: "cursor",
        hooks: [],
        id: "placement:/home/me/.cursor/plugins/local/notes-local",
        path: "/home/me/.cursor/plugins/local/notes-local",
        version: "",
      },
    ],
  },
];

const pluginId = (name: string) =>
  plugins.find((p) => p.name === name)?.physical_id ?? "";

/** Each configuration to its plugins and servers, and each plugin to what it provides. */
export const edges: Edge[] = [
  { from: "claude-code", to: pluginId("acme-tools") },
  { from: "claude-code", to: teamDb.physical_id },
  { from: "codex", to: pluginId("codex-review") },
  ...fillers.map((s) => ({ from: "codex", to: s.physical_id })),
  { from: "cursor", to: pluginId("notes-local") },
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
  placements: [
    ...acme.placements,
    {
      configuration: "cursor",
      hooks: [],
      id: "placement:/home/me/.cursor/plugins/acme-tools",
      path: "/home/me/.cursor/plugins/acme-tools",
      version: "1.3.0",
    },
  ],
};

const aaaOff: Plugin = {
  logical_id: "plugin:aaa-off",
  marketplace: "acme-marketplace",
  name: "aaa-off",
  physical_id: "plugin:aaa-off:machine-1",
  placements: [
    {
      configuration: "claude-code",
      enabled: false,
      hooks: [],
      id: "placement:/home/me/.claude/plugins/aaa-off",
      path: "/home/me/.claude/plugins/aaa-off",
      version: "0.1.0",
    },
  ],
};

/** The machine with acme-tools installed in Cursor too and aaa-off beside the three plugins. */
export const moreInventory = {
  ...inventory,
  edges: [
    ...edges,
    { from: "cursor", to: moreAcme.physical_id },
    { from: "claude-code", to: aaaOff.physical_id },
  ],
  plugins: [moreAcme, ...plugins.slice(1), aaaOff],
} satisfies InlineEvent;
