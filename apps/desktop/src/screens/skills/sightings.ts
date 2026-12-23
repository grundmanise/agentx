// Which agents see each occurrence of a skill, joined from the inventory: an occurrence names no
// agent, and an agent configuration sees it when one of its skill directories holds it, or, for an
// occurrence inside a plugin, when it reads the plugin folder that holds it.
// The CLI joins them the same way for its own commands (Inventory.Sightings in the scan package).
import type {
  Configuration,
  InventoryEvent,
  Plugin,
  PluginOccurrence,
  SkillNode,
  SkillOccurrence,
} from "#/cli/events.gen.ts";

/** The id of the Universal configuration: ~/.agents/skills, which many agents read besides their own. */
export const UNIVERSAL = "universal";

/** Whether `c` sees the skills placed in Universal and has no placement of its own. */
export const seesUniversal = (c: Configuration) => c.placement === "universal";

/** `items` in their order, those whose agent, which `agentOf` names by id, is Universal first. */
export const universalFirst = <T>(
  items: readonly T[],
  agentOf: (item: T) => string
) => [
  ...items.filter((item) => agentOf(item) === UNIVERSAL),
  ...items.filter((item) => agentOf(item) !== UNIVERSAL),
];

/** One occurrence of a skill as one agent configuration sees it. */
export interface Sighting extends SkillOccurrence {
  configuration: string;
  /** The name of the plugin the occurrence is inside. */
  plugin?: string;
  /** The agent installed it itself: in its built-in skills folder, or in a plugin it installed. */
  built_in?: true;
  /** The configuration reads Universal and has no placement of its own. */
  reader?: true;
}

const dirname = (path: string) => {
  const at = path.lastIndexOf("/");
  return at <= 0 ? path : path.slice(0, at);
};

/** The configurations whose agents read the plugin folder at `path`, in inventory order. */
export const readersOf = (
  inventory: InventoryEvent,
  path: string
): Configuration[] =>
  inventory.configurations.filter((c) => c.plugin_dirs.includes(path));

/** Whether the agent client of `c` records the plugin as turned off. */
export const pluginOff = (c: Configuration, plugin: Plugin) =>
  Object.hasOwn(c.enabled_plugins, plugin.logical_id) &&
  !c.enabled_plugins[plugin.logical_id];

/**
 * The plugin an occurrence of `node` is inside, with the plugin's occurrence that holds it: the
 * plugin of its origin and its occurrence whose folder holds the path.
 */
const pluginAt = (
  node: SkillNode,
  occurrence: SkillOccurrence,
  plugins: Plugin[]
): { plugin: Plugin; at: PluginOccurrence } | undefined => {
  if (node.origin.kind !== "plugin") {
    return undefined;
  }
  for (const plugin of plugins) {
    if (plugin.logical_id !== node.origin.plugin) {
      continue;
    }
    const at = plugin.occurrences.find(
      (p) =>
        occurrence.path === p.path || occurrence.path.startsWith(`${p.path}/`)
    );
    if (at !== undefined) {
      return { at, plugin };
    }
  }
  return undefined;
};

/** The occurrence of a plugin a sighting is inside, with its plugin node. */
export const installOf = (
  inventory: InventoryEvent,
  sighting: Sighting
): { plugin: Plugin; at: PluginOccurrence } | undefined => {
  for (const plugin of inventory.plugins) {
    const at = plugin.occurrences.find((p) =>
      sighting.path.startsWith(`${p.path}/`)
    );
    if (plugin.name === sighting.plugin && at !== undefined) {
      return { at, plugin };
    }
  }
  return undefined;
};

export const byConfigurationThenPath = (a: Sighting, b: Sighting) =>
  a.configuration.localeCompare(b.configuration) ||
  a.path.localeCompare(b.path);

/** The sightings of each inventory, joined once: every screen reads them from the same event. */
const joined = new WeakMap<InventoryEvent, Map<string, Sighting[]>>();

/**
 * The sightings of every skill node, by its physical id, sorted by configuration then path. An
 * agent that reaches one folder through two of the folders it reads loads it once, as Cursor
 * reaches a skill through Universal's placement and a link in its own skills folder, so it sees it
 * once: in Universal's folder, else at the first of the paths.
 */
export const sightingsOf = (
  inventory: InventoryEvent
): Map<string, Sighting[]> => {
  const known = joined.get(inventory);
  if (known !== undefined) {
    return known;
  }
  const { universal } = inventory.machine;
  const sightings = new Map<string, Sighting[]>();
  for (const node of inventory.skills) {
    const found: Sighting[] = [];
    for (const occurrence of node.occurrences) {
      const inPlugin = pluginAt(node, occurrence, inventory.plugins);
      if (inPlugin !== undefined) {
        for (const c of readersOf(inventory, inPlugin.at.path)) {
          found.push({
            ...occurrence,
            configuration: c.id,
            plugin: inPlugin.plugin.name,
            ...(inPlugin.plugin.built_in === true ? { built_in: true } : {}),
          });
        }
        continue;
      }
      const dir = dirname(occurrence.path);
      for (const c of inventory.configurations) {
        if (c.skill_dirs.includes(dir)) {
          found.push({
            ...occurrence,
            configuration: c.id,
            ...(node.origin.kind === "agent" ? { built_in: true } : {}),
            ...(seesUniversal(c) ? { reader: true } : {}),
          });
        }
      }
    }
    found.sort(
      (a, b) =>
        a.configuration.localeCompare(b.configuration) ||
        Number(dirname(b.path) === universal) -
          Number(dirname(a.path) === universal) ||
        a.path.localeCompare(b.path)
    );
    const loaded = new Set<string>();
    const kept = found.filter((s) => {
      if (s.plugin !== undefined) {
        return true;
      }
      const key = `${s.configuration}\u0000${s.resolved_path}`;
      if (loaded.has(key)) {
        return false;
      }
      loaded.add(key);
      return true;
    });
    kept.sort(byConfigurationThenPath);
    sightings.set(node.physical_id, kept);
  }
  joined.set(inventory, sightings);
  return sightings;
};

/** The version of `node` whose content hash is `hash`, else its first. */
const versionOf = (node: SkillNode, hash?: string) =>
  node.versions.find((v) => v.content_hash === hash) ?? node.versions[0];

/** The description of the version of `node` whose content hash is `hash`, else of its first. */
export const descriptionOf = (node: SkillNode, hash?: string) =>
  versionOf(node, hash)?.description ?? "";

/** The name the SKILL.md of that version gives, when it gives one. */
export const skillFileNameOf = (node: SkillNode, hash?: string) =>
  versionOf(node, hash)?.name;
