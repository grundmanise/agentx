// How the Plugins screen shows a plugin: its version, and one row per install of a plugin node.
import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Configuration,
  InventoryEvent,
  McpServer,
  SkillNode,
} from "#/cli/events.gen.ts";
import { countsOf } from "#/screens/agents/counts.ts";
import { projectPlugins, shortVersion } from "#/screens/plugins/projection.ts";

test("a commit id shows as its first seven characters, any other version as it is", () => {
  assert.equal(
    shortVersion("305bdd24b3e770484cf4c1c5b6a72334c68ba598"),
    "305bdd2"
  );
  assert.equal(shortVersion("A".repeat(64)), "AAAAAAA");
  assert.equal(shortVersion("1.4.0"), "1.4.0");
  assert.equal(shortVersion("2026120812345678"), "2026120812345678");
  assert.equal(shortVersion(""), "");
});

const configuration = (id: string, name: string): Configuration => ({
  client: id,
  enabled: true,
  id,
  name,
  path: `/home/me/.${id}`,
  placement: "symlink",
  reads_library: false,
  skill_dirs: [`/home/me/.${id}/skills`],
});

const CLAUDE_DIR = "/home/me/.claude/plugins/acme-tools/1.4.0";
const CURSOR_DIR = "/home/me/.cursor/plugins/acme-tools";

/** The plugin's skill, read from both installs. */
const skill: SkillNode = {
  logical_id: "skill:acme-tools:commit-helper",
  name: "commit-helper",
  origin: { kind: "plugin", plugin: "plugin:acme-tools" },
  physical_id: "skill:acme-tools:commit-helper:machine-1",
  placements: [CLAUDE_DIR, CURSOR_DIR].map((dir) => ({
    content_hash: "h-commit",
    id: `placement:${dir}`,
    kind: "directory" as const,
    path: `${dir}/skills/commit-helper`,
    resolved_path: `${dir}/skills/commit-helper`,
  })),
  versions: [{ content_hash: "h-commit", description: "Write commits" }],
};

/** The plugin's server, which only the Claude Code install declares. */
const server: McpServer = {
  logical_id: "server:team-db",
  name: "team-db",
  occurrences: [
    {
      args: [],
      command: "node",
      config_file: `${CLAUDE_DIR}/.mcp.json`,
      configuration: "claude-code",
      env_keys: [],
      handshake: false,
      header_keys: [],
      id: "occurrence:team-db",
      name: "team-db",
      plugin: "acme-tools",
      signature: "none",
      transport: "stdio",
      url: "",
    },
  ],
  physical_id: "server:team-db:machine-1",
  versions: [],
};

/** acme-tools installed in Claude Code and in Cursor, at two versions: one node, two placements. */
const inventory: InventoryEvent = {
  adoptable: [],
  configurations: [
    configuration("claude-code", "Claude Code"),
    configuration("cursor", "Cursor"),
  ],
  edges: [
    { from: "claude-code", to: "plugin:acme-tools:machine-1" },
    { from: "claude-code", to: server.physical_id },
    { from: "cursor", to: "plugin:acme-tools:machine-1" },
    { from: "plugin:acme-tools:machine-1", to: server.physical_id },
    { from: "plugin:acme-tools:machine-1", to: skill.physical_id },
  ],
  installs: [],
  instance_id: "instance-1",
  library: [],
  machine: {
    derivation: "random",
    home: "/home/me/.agentx",
    id: "machine-1",
    label: "studio-mac",
    library: "/home/me/.agents/skills",
    settings_file: "/home/me/.agentx/settings.json",
  },
  mcp_servers: [server],
  plugins: [
    {
      logical_id: "plugin:acme-tools",
      marketplace: "acme",
      name: "acme-tools",
      physical_id: "plugin:acme-tools:machine-1",
      placements: [
        {
          configuration: "claude-code",
          hooks: [{ event: "PostToolUse", name: "format" }],
          id: "placement:claude",
          path: CLAUDE_DIR,
          version: "1.4.0",
        },
        {
          configuration: "cursor",
          enabled: false,
          hooks: [],
          id: "placement:cursor",
          path: CURSOR_DIR,
          version: "1.3.0",
        },
      ],
    },
  ],
  scan_counter: 1,
  schema_version: 7,
  settings: { ignore_system_files: true },
  skills: [skill],
  sources: [],
  type: "inventory",
  warnings: [],
};

test("a plugin installed in two agents is a row in each, with what that install holds", () => {
  const rows = projectPlugins(inventory);
  const byAgent = new Map(rows.map((r) => [r.configuration, r]));
  assert.equal(rows.length, 2);
  const claude = byAgent.get("claude-code");
  const cursor = byAgent.get("cursor");
  assert.deepEqual(
    [claude?.key, claude?.version, claude?.path, claude?.disabled],
    ["placement:claude", "1.4.0", CLAUDE_DIR, false]
  );
  assert.deepEqual(
    [cursor?.key, cursor?.version, cursor?.path, cursor?.disabled],
    ["placement:cursor", "1.3.0", CURSOR_DIR, true]
  );
  assert.deepEqual(
    claude?.skills.map((s) => s.name),
    ["commit-helper"]
  );
  assert.deepEqual(
    cursor?.skills.map((s) => s.name),
    ["commit-helper"]
  );
  assert.deepEqual(
    claude?.servers.map((s) => s.name),
    ["team-db"]
  );
  assert.deepEqual(cursor?.servers, []);
  assert.deepEqual(
    claude?.hooks.map((h) => h.name),
    ["format"]
  );
  assert.deepEqual(cursor?.hooks, []);
});

test("each agent counts the plugin installed in it", () => {
  for (const c of inventory.configurations) {
    assert.equal(countsOf(inventory, c).plugins, 1, c.id);
  }
  const [claude] = inventory.configurations;
  assert.ok(claude !== undefined);
  assert.equal(countsOf(inventory, claude).servers, 1);
});
