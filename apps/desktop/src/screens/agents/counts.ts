// What the Agents page says about each agent configuration, read from the inventory and nothing
// else: its counts from the inventory's edges, the skills it sees and the plugin folders it reads.
import type { Configuration, InventoryEvent } from "#/cli/events.gen.ts";
import { sightingsOf } from "#/screens/skills/sightings.ts";

export interface Counts {
  skills: number;
  servers: number;
  plugins: number;
}

/**
 * How many skills, MCP servers and plugins the configuration has: the skills it sees an occurrence
 * of, the servers the edges that leave it point at, and the plugin folders it reads.
 */
export const countsOf = (
  inventory: InventoryEvent,
  c: Configuration
): Counts => {
  const servers = new Set(inventory.mcp_servers.map((n) => n.physical_id));
  const counts: Counts = { plugins: 0, servers: 0, skills: 0 };
  for (const sightings of sightingsOf(inventory).values()) {
    if (sightings.some((s) => s.configuration === c.id)) {
      counts.skills += 1;
    }
  }
  for (const edge of inventory.edges) {
    if (edge.from === c.id && servers.has(edge.to)) {
      counts.servers += 1;
    }
  }
  for (const plugin of inventory.plugins) {
    counts.plugins += plugin.occurrences.filter((at) =>
      c.plugin_dirs.includes(at.path)
    ).length;
  }
  return counts;
};

/**
 * How many library skills the configuration holds as `mode`: what `config placement <id>
 * <other mode> --convert` would convert.
 */
export const placedAsCount = (
  inventory: InventoryEvent,
  id: string,
  mode: "symlink" | "copy"
) =>
  inventory.library.filter((e) =>
    e.placements.some((p) => p.configuration === id && p.mode === mode)
  ).length;
