// What the Plugins screen shows, projected from the store and nothing else: one row per occurrence
// of a plugin node and agent configuration that reads its folder, one install of the plugin in one
// version as one agent reads it, with the skills and servers the inventory's edges say the plugin
// provides that the folder holds, and the hooks the folder lists. The rows are grouped by agent
// configuration, filtered by name and agent, and sorted as the sort toggle says. Pure functions over the applied
// inventory, so that every later change reads a plugin the same way. Nothing here predicts: a row
// changes only when the inventory does.
import type {
  Configuration,
  InventoryEvent,
  McpServer,
  Plugin,
  PluginOccurrence,
  SkillNode,
} from "#/cli/events.gen.ts";
import { plural } from "#/lib/plural.ts";
import { shortId } from "#/screens/skills/projection.ts";
import {
  descriptionOf,
  pluginOff,
  readersOf,
} from "#/screens/skills/sightings.ts";

/** One row of a plugin's contents: a skill, a server or a hook. */
export interface PluginItem {
  /** The row's key, and for a skill or a server what opens it: the skill's row key, the server's logical id. */
  key: string;
  name: string;
  /** The second column: a skill's description, a server's transport, a hook's event. */
  meta: string;
}

export interface PluginRow {
  /** The row's key: the id of the agent configuration and of the plugin's occurrence it shows. */
  key: string;
  /** The id of the agent configuration that reads it. */
  configuration: string;
  name: string;
  /** The installed version, or empty when the agent client records none. */
  version: string;
  /** Where it was installed from, or empty for a local plugin. */
  marketplace: string;
  /** The display name of the agent configuration that reads it. */
  agent: string;
  /** Where it is installed on this machine. */
  path: string;
  /** The agent client records the plugin as turned off. */
  disabled: boolean;
  /** The plugin's own icon as a data URL, when the inventory carries one. */
  icon?: string;
  skills: PluginItem[];
  servers: PluginItem[];
  hooks: PluginItem[];
}

/** A whole git commit id, which some agents record as a plugin's version. */
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/iu;

/** A version as the screen shows it: a commit id as its first seven characters, else as it is. */
export const shortVersion = (version: string) =>
  COMMIT.test(version) ? shortId(version) : version;

/** What a plugin brings, for its row: "5 skills · 2 servers". */
export const contentsOf = (row: PluginRow) =>
  [
    row.skills.length > 0 && plural(row.skills.length, "skill"),
    row.servers.length > 0 && plural(row.servers.length, "server"),
    row.hooks.length > 0 && plural(row.hooks.length, "hook"),
  ]
    .filter((part) => part !== false)
    .join(" · ");

const compareNames = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/** A sorted copy of `items`; `items` is left as it is. */
const sorted = <T>(items: T[], compare: (a: T, b: T) => number): T[] => {
  const copy = [...items];
  copy.sort(compare);
  return copy;
};

/** The ids the plugin's edges point to. */
const providedBy = (plugin: Plugin, inventory: InventoryEvent) =>
  new Set(
    inventory.edges
      .filter((e) => e.from === plugin.physical_id)
      .map((e) => e.to)
  );

/** Whether `path` is the folder `dir` or inside it. */
const inside = (path: string, dir: string) =>
  path === dir || path.startsWith(`${dir}/`);

/** The skills the plugin provides, by its edges, that the folder holds, each by the key its Skills row has. */
const skillsOf = (
  at: PluginOccurrence,
  provided: Set<string>,
  skills: SkillNode[]
): PluginItem[] =>
  sorted(
    skills
      .filter(
        (n) =>
          provided.has(n.physical_id) &&
          n.occurrences.some((p) => inside(p.path, at.path))
      )
      .map((n) => ({
        key: n.physical_id,
        meta: descriptionOf(n),
        name: n.name,
      })),
    compareNames
  );

/** The servers the plugin provides, by its edges, that the folder declares in `c`, each by the key its MCP servers row has. */
const serversOf = (
  plugin: Plugin,
  at: PluginOccurrence,
  c: Configuration,
  provided: Set<string>,
  servers: McpServer[]
): PluginItem[] => {
  const items = new Map<string, PluginItem>();
  for (const node of servers.filter((n) => provided.has(n.physical_id))) {
    const declared = node.occurrences.find(
      (o) =>
        o.plugin === plugin.name &&
        o.configuration === c.id &&
        inside(o.config_file, at.path)
    );
    if (declared !== undefined && !items.has(node.logical_id)) {
      items.set(node.logical_id, {
        key: node.logical_id,
        meta: declared.transport,
        name: node.name,
      });
    }
  }
  return sorted([...items.values()], compareNames);
};

/** The folder's hooks, as the CLI lists them: sorted by event, then name. */
const hooksOf = (at: PluginOccurrence): PluginItem[] =>
  at.hooks.map((h, index) => ({
    // Two handlers can share an event and a name; their place tells them apart.
    key: `${index} ${h.event} ${h.name}`,
    meta: h.event,
    name: h.name,
  }));

const rowOf = (
  plugin: Plugin,
  at: PluginOccurrence,
  c: Configuration,
  provided: Set<string>,
  inventory: InventoryEvent
): PluginRow => {
  const row: PluginRow = {
    agent: c.name,
    configuration: c.id,
    disabled: pluginOff(c, plugin),
    hooks: hooksOf(at),
    key: `${c.id} ${at.id}`,
    marketplace: plugin.marketplace,
    name: plugin.name,
    path: at.path,
    servers: serversOf(plugin, at, c, provided, inventory.mcp_servers),
    skills: skillsOf(at, provided, inventory.skills),
    version: at.version,
  };
  if (at.icon !== undefined && at.icon !== "") {
    row.icon = at.icon;
  }
  return row;
};

/** One row per occurrence of a plugin node and configuration that reads its folder, in no set order. */
export const projectPlugins = (inventory: InventoryEvent): PluginRow[] =>
  inventory.plugins.flatMap((p) => {
    const provided = providedBy(p, inventory);
    return p.occurrences.flatMap((at) =>
      readersOf(inventory, at.path).map((c) =>
        rowOf(p, at, c, provided, inventory)
      )
    );
  });

/** What the list shows: a case-insensitive part of the name, and the agent configurations. */
export interface PluginFilters {
  name: string;
  /** Configuration ids; none shows every agent. */
  agents: string[];
}

export const noPluginFilters: PluginFilters = { agents: [], name: "" };

/** The order of the sort toggle: A to Z, or Z to A, by name. */
export type PluginOrder = "asc" | "desc";

/** One group of the list: an agent configuration and its plugins. */
export interface PluginGroup {
  configuration: Configuration;
  rows: PluginRow[];
}

const byName = (a: PluginRow, b: PluginRow) =>
  compareNames(a, b) ||
  a.version.localeCompare(b.version) ||
  a.key.localeCompare(b.key);

const comparer = (order: PluginOrder) =>
  order === "asc" ? byName : (a: PluginRow, b: PluginRow) => byName(b, a);

/**
 * The rows that pass the filters, one group per agent configuration that holds any, the groups A
 * to Z by the configuration's name, the rows of each in `order`.
 */
export const groupPlugins = (
  rows: PluginRow[],
  configurations: Configuration[],
  filters: PluginFilters,
  order: PluginOrder
): PluginGroup[] => {
  const name = filters.name.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (name === "" || r.name.toLowerCase().includes(name)) &&
      (filters.agents.length === 0 || filters.agents.includes(r.configuration))
  );
  return sorted(configurations, (a, b) => a.name.localeCompare(b.name))
    .map((configuration) => ({
      configuration,
      rows: sorted(
        shown.filter((r) => r.configuration === configuration.id),
        comparer(order)
      ),
    }))
    .filter((g) => g.rows.length > 0);
};

/** The same plugin in the other agent configurations: one name from one marketplace. */
export const twinsOf = (row: PluginRow, rows: PluginRow[]): PluginRow[] =>
  sorted(
    rows.filter(
      (r) =>
        r.configuration !== row.configuration &&
        r.name === row.name &&
        r.marketplace === row.marketplace
    ),
    (a, b) => a.agent.localeCompare(b.agent)
  );
