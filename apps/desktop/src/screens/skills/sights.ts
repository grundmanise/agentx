// What each agent sees of the skills that share a name: the places on the machine that hold a skill
// of the name, and the agents that find it there. Every fact comes from the inventory: which
// folder holds which skill, and which configuration sees it. What an agent does with two skills
// of one name is the agent's own business, so nothing here says which one it uses. The notice and
// the table's words are templates filled from those facts.
import type { Configuration } from "#/cli/events.gen.ts";
import { byPopularity } from "#/lib/agent-popularity.ts";
import { removeName } from "#/screens/skills/placements.ts";
import { agentNameOf, contentHashOf } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { UNIVERSAL } from "#/screens/skills/sightings.ts";
import type { Sighting } from "#/screens/skills/sightings.ts";

/** Where a skill of the name is: your library, a plugin or an agent's own folder. */
export type PlaceKind = "library" | "plugin" | "folder";

/** One place that holds a skill of the name, and the agents that see it there, the most used first. */
export interface Place {
  key: string;
  kind: PlaceKind;
  /** The plugin's name, or the name of the agent whose folder it is. */
  label: string;
  /**
   * What tells the skill there from the others: its content hash, so that copies with the same
   * content are one skill, or, for a plugin's, the place itself, since a plugin's skill changes
   * with the plugin.
   */
  content: string;
  agents: Configuration[];
}

/** The places of a skill's name, and which of them hold the selected skill. */
export interface NameSights {
  name: string;
  places: Place[];
  /** The keys of the places that hold the selected skill itself. */
  own: string[];
}

const LIBRARY = "library";

/** The folder a sighting is in, as the configuration whose folder holds it: `c.path` holds it. */
const ownerOf = (o: Sighting, configurations: Configuration[]) =>
  configurations.find(
    (c) => c.path !== "" && o.path.startsWith(`${c.path}/`)
  ) ?? configurations.find((c) => c.id === o.configuration);

/**
 * The place a sighting of a skill outside the library is in. An agent's folder is keyed by the
 * skill's own directory too: two directories there whose skills share a name are two skills,
 * while one directory seen by several agents stays one place.
 */
const placeOf = (
  o: Sighting,
  configurations: Configuration[]
): Omit<Place, "agents" | "content"> => {
  if (o.plugin !== undefined) {
    return { key: `plugin:${o.plugin}`, kind: "plugin", label: o.plugin };
  }
  const owner = ownerOf(o, configurations);
  return {
    key: `folder:${owner?.id ?? o.configuration}:${o.path}`,
    kind: "folder",
    label: owner?.name ?? o.configuration,
  };
};

/**
 * The agents that see a library skill: each agent that has it, through a placement, Universal's
 * included, or through a link or a copy outside a plugin.
 */
const libraryAgents = (
  row: SkillRow,
  configurations: Configuration[]
): Configuration[] => {
  const byId = new Map(configurations.map((c) => [c.id, c]));
  const seen = new Map<string, Configuration>();
  // A plugin's copy is a place of its own, see sightsOf, so an agent that has only that does not
  // see the library's.
  for (const o of row.sightings) {
    const c = byId.get(o.configuration);
    if (c !== undefined && o.plugin === undefined) {
      seen.set(c.id, c);
    }
  }
  for (const p of row.entry?.placements ?? []) {
    const c = byId.get(p.configuration);
    if (c !== undefined && row.agents.includes(c.id)) {
      seen.set(c.id, c);
    }
  }
  return [...seen.values()];
};

/** The library first, then the plugins, then the agents' own folders. */
const rank: Record<PlaceKind, number> = {
  folder: 2,
  library: 0,
  plugin: 1,
};

/**
 * The places that hold a skill named as `row` is, `row` and the `others` of its name together,
 * with the agents that see each; a place no agent sees is left out.
 */
export const sightsOf = (
  row: SkillRow,
  others: SkillRow[],
  configurations: Configuration[]
): NameSights => {
  const places = new Map<string, Place>();
  const own = new Set<string>();
  const add = (
    place: Omit<Place, "agents" | "content">,
    content: string,
    agent: Configuration,
    mine: boolean
  ) => {
    if (agent.id === UNIVERSAL) {
      return;
    }
    const { key } = place;
    const kept = places.get(key) ?? {
      ...place,
      agents: [],
      content: place.kind === "plugin" ? place.key : content,
      key,
    };
    if (!kept.agents.some((a) => a.id === agent.id)) {
      kept.agents.push(agent);
    }
    places.set(key, kept);
    if (mine) {
      own.add(key);
    }
  };
  const byId = new Map(configurations.map((c) => [c.id, c]));
  const name = agentNameOf(row);
  for (const r of [row, ...others]) {
    const mine = r === row;
    const content = contentHashOf(r) || r.key;
    if (r.entry !== undefined) {
      for (const agent of libraryAgents(r, configurations)) {
        const library =
          r.name === name
            ? { key: LIBRARY, kind: "library" as const, label: "" }
            : {
                key: `${LIBRARY}:${r.name}`,
                kind: "library" as const,
                label: r.name,
              };
        add(library, content, agent, mine);
      }
      continue;
    }
    for (const o of r.sightings) {
      const c = byId.get(o.configuration);
      if (c !== undefined) {
        add(placeOf(o, configurations), content, c, mine);
      }
    }
  }
  const kept = [...places.values()];
  kept.sort(
    (a, b) => rank[a.kind] - rank[b.kind] || a.label.localeCompare(b.label)
  );
  for (const place of kept) {
    place.agents.sort(byPopularity);
  }
  return { name, own: [...own], places: kept };
};

/** The places each agent sees, by the agent's id. */
const placesByAgent = (sights: NameSights) => {
  const by = new Map<string, Place[]>();
  for (const place of sights.places) {
    for (const a of place.agents) {
      by.set(a.id, [...(by.get(a.id) ?? []), place]);
    }
  }
  return by;
};

/** Every agent that sees a skill of the name, the most used first. */
const agentsOf = (sights: NameSights) => {
  const all = new Map<string, Configuration>();
  for (const place of sights.places) {
    for (const a of place.agents) {
      all.set(a.id, a);
    }
  }
  const agents = [...all.values()];
  agents.sort(byPopularity);
  return agents;
};

/** How many skills `places` hold: copies with the same content outside a plugin are one skill. */
const skillsIn = (places: Place[]) =>
  new Set(places.map((p) => p.content)).size;

/**
 * The agents that see more than one skill of the name, the most used first. An agent that sees
 * copies with the same content in two places sees one skill.
 */
export const clashingOf = (sights: NameSights): Configuration[] => {
  const by = placesByAgent(sights);
  return agentsOf(sights).filter((a) => skillsIn(by.get(a.id) ?? []) > 1);
};

/** Whether an agent that sees the skill of `sights` also sees another skill of its name. */
export const seenTwice = (sights: NameSights) =>
  clashingOf(sights).some((a) =>
    sights.places.some(
      (p) => sights.own.includes(p.key) && p.agents.some((b) => b.id === a.id)
    )
  );

/** Agents in runs that share a key, in the order of their first agent. */
const groupBy = (
  agents: Configuration[],
  keyOf: (a: Configuration) => string
) => {
  const groups = new Map<string, Configuration[]>();
  for (const a of agents) {
    const key = keyOf(a);
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  return [...groups.values()];
};

const keyOfPlaces = (places: Place[]) => places.map((p) => p.key).join("|");

/** The places of the skills that some agent sees more than one of, in the table's order. */
const clashingPlaces = (sights: NameSights): Place[] => {
  const by = placesByAgent(sights);
  const seen = new Set(
    clashingOf(sights).flatMap((a) => (by.get(a.id) ?? []).map((p) => p.key))
  );
  return sights.places.filter((p) => seen.has(p.key));
};

/** The notice's words: a title and the line under it. */
export interface ClashText {
  title: string;
  text: string;
}

/**
 * The notice under AGENTS while some agent sees more than one skill of the name: how many skills
 * of the name such agents see, and that they may pick the wrong skill. Undefined when no agent sees
 * two.
 */
export const clashText = (sights: NameSights): ClashText | undefined => {
  const places = clashingPlaces(sights);
  if (places.length === 0) {
    return undefined;
  }
  return {
    text: "Agents that see more than one may pick the wrong skill.",
    title: `Found ${skillsIn(places)} skills named ${sights.name}`,
  };
};

/**
 * How to end the clash: the goal, with one fix as its example, the first place's, the places
 * being in the order of `rank`. Turning a skill off for an agent, uninstalling and removing a copy also reach the
 * goal, so they are not listed.
 */
const fixesOf = (places: Place[]) => {
  const [first] = places;
  const plugins = places.filter((p) => p.kind === "plugin").length;
  const examples: Record<PlaceKind, string> = {
    folder: `removing the copy in ${first?.label}'s folder`,
    library: "renaming your skill",
    plugin:
      plugins > 1
        ? "uninstalling one of the plugins"
        : `uninstalling the ${first?.label} plugin`,
  };
  return `To avoid clashes, make sure each agent sees only one, for example by ${examples[first?.kind ?? "library"]}.`;
};

/** A column of the table: a place, under a short heading. */
export interface SightsColumn {
  key: string;
  heading: string;
}

/** A row of the table: one agent that sees more than one skill, or the agents that see the same one. */
export interface SightsRow {
  key: string;
  agents: Configuration[];
  /** Whether the row's agents see the skill of each column, in the columns' order. */
  sees: boolean[];
  /** The agent sees more than one skill of the name, so the row is highlighted. */
  clash: boolean;
}

/** The table of the hover card: a column per place, a row per agent or per agents that see alike. */
export interface SightsTable {
  title: string;
  columns: SightsColumn[];
  rows: SightsRow[];
  /** What the highlighted rows mean, while there are some. */
  footer?: string;
}

const headingOf = (place: Place) => {
  switch (place.kind) {
    case "library": {
      return place.label === "" ? "Your skill" : place.label;
    }
    case "plugin": {
      return place.label;
    }
    case "folder": {
      return `${place.label}'s folder`;
    }
    default: {
      return place.label;
    }
  }
};

/**
 * The hover card's table: the agents that see more than one skill of the name first, a row each,
 * highlighted; then the agents that see one, a row for those that see the same one.
 */
export const sightsTable = (sights: NameSights): SightsTable => {
  const by = placesByAgent(sights);
  const placesOf = (a: Configuration) => by.get(a.id) ?? [];
  const seesOf = (agents: Configuration[]) => {
    const seen = new Set(agents.flatMap((a) => placesOf(a).map((p) => p.key)));
    return sights.places.map((p) => seen.has(p.key));
  };
  const clashing = clashingOf(sights);
  const rows: SightsRow[] = clashing.map((a) => ({
    agents: [a],
    clash: true,
    key: a.id,
    sees: seesOf([a]),
  }));
  const alone = agentsOf(sights).filter((a) => !clashing.includes(a));
  for (const group of groupBy(alone, (a) => keyOfPlaces(placesOf(a)))) {
    rows.push({
      agents: group,
      clash: false,
      key: group.map((a) => a.id).join(","),
      sees: seesOf(group),
    });
  }
  const table: SightsTable = {
    columns: sights.places.map((p) => ({ heading: headingOf(p), key: p.key })),
    rows,
    title: `Multiple skills named ${sights.name}`,
  };
  if (clashing.length > 0) {
    const lines = [
      clashing.length === 1
        ? "The highlighted agent sees more than one skill and decides which one to use."
        : "The highlighted agents see more than one skill, and each decides which one to use.",
      fixesOf(clashingPlaces(sights)),
    ];
    table.footer = lines.join(" ");
  }
  return table;
};

/**
 * The one copy whose removal ends the clash of `row` and `others`: a skill only agents' own
 * folders hold, beside a skill agentx manages under the same name. Undefined when there is no
 * such skill, or more than one such copy.
 */
export const removableCopy = (
  row: SkillRow,
  others: SkillRow[]
): SkillRow | undefined => {
  const all = [row, ...others];
  if (!all.some((r) => r.entry !== undefined && r.kind !== "disk")) {
    return undefined;
  }
  const copies = all.filter(
    (r) =>
      r.entry === undefined && r.kind === "disk" && removeName(r) !== undefined
  );
  return copies.length === 1 ? copies[0] : undefined;
};
