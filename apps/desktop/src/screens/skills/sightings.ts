// Which agents see each placement of a skill, joined from the inventory: a placement names no
// agent, and an agent configuration sees it when one of its skill directories holds it, or, for a
// placement inside a plugin, when the install of the plugin whose folder holds it is in that configuration.
// The CLI joins them the same way for its own commands (Inventory.Sightings in the scan package).
import type {
  InventoryEvent,
  Plugin,
  PluginPlacement,
  SkillNode,
  SkillPlacement,
} from "#/cli/events.gen.ts";

/** One placement of a skill as one agent configuration sees it. */
export interface Sighting extends SkillPlacement {
  configuration: string;
  /** The name of the plugin the placement is inside. */
  plugin?: string;
  /** The agent installed it itself: in its built-in skills folder, or in a plugin it installed. */
  built_in?: true;
}

const dirname = (path: string) => {
  const at = path.lastIndexOf("/");
  return at <= 0 ? path : path.slice(0, at);
};

/**
 * The plugin a placement of `node` is inside, with the install that holds it: the plugin of its
 * origin and its placement whose folder holds the path.
 */
const pluginAt = (
  node: SkillNode,
  placement: SkillPlacement,
  plugins: Plugin[]
): { plugin: Plugin; at: PluginPlacement } | undefined => {
  if (node.origin.kind !== "plugin") {
    return undefined;
  }
  for (const plugin of plugins) {
    if (plugin.logical_id !== node.origin.plugin) {
      continue;
    }
    const at = plugin.placements.find(
      (p) =>
        placement.path === p.path || placement.path.startsWith(`${p.path}/`)
    );
    if (at !== undefined) {
      return { at, plugin };
    }
  }
  return undefined;
};

/** The install of a plugin a sighting is inside, with its plugin node. */
export const installOf = (
  inventory: InventoryEvent,
  sighting: Sighting
): { plugin: Plugin; at: PluginPlacement } | undefined => {
  for (const plugin of inventory.plugins) {
    const at = plugin.placements.find(
      (p) =>
        p.configuration === sighting.configuration &&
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
 * reaches a library skill through a link to it in its own skills folder, so it sees it once: at
 * the library, else at the first of the paths.
 */
export const sightingsOf = (
  inventory: InventoryEvent
): Map<string, Sighting[]> => {
  const known = joined.get(inventory);
  if (known !== undefined) {
    return known;
  }
  const { library } = inventory.machine;
  const sightings = new Map<string, Sighting[]>();
  for (const node of inventory.skills) {
    const found: Sighting[] = [];
    for (const placement of node.placements) {
      const inPlugin = pluginAt(node, placement, inventory.plugins);
      if (inPlugin !== undefined) {
        found.push({
          ...placement,
          configuration: inPlugin.at.configuration,
          plugin: inPlugin.plugin.name,
          ...(inPlugin.at.built_in === true ? { built_in: true } : {}),
        });
        continue;
      }
      const dir = dirname(placement.path);
      for (const c of inventory.configurations) {
        if (c.skill_dirs.includes(dir)) {
          found.push({
            ...placement,
            configuration: c.id,
            ...(node.origin.kind === "agent" ? { built_in: true } : {}),
          });
        }
      }
    }
    found.sort(
      (a, b) =>
        a.configuration.localeCompare(b.configuration) ||
        Number(dirname(b.path) === library) -
          Number(dirname(a.path) === library) ||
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

/** The description of the version of `node` whose content hash is `hash`, else of its first. */
export const descriptionOf = (node: SkillNode, hash?: string) =>
  (node.versions.find((v) => v.content_hash === hash) ?? node.versions[0])
    ?.description ?? "";
