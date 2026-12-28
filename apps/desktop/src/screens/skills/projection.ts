// What the Skills screen shows, projected from the inventory and nothing else: one row per skill
// on the machine, grouped by where it comes from, with what the list and the detail pane say about
// it. Pure functions over the applied inventory, so that every later change to the screen reads a
// skill the same way. Nothing here predicts: a row changes only when the inventory does.
import type {
  AdoptionTool,
  Configuration,
  InventoryEvent,
  LibraryCandidate,
  LibraryEntry,
  LibraryHubAhead,
  LibraryPlacement,
  Plugin,
  PluginOccurrence,
  RefusedAdoption,
  SkillNode,
  SkillSet,
} from "#/cli/events.gen.ts";
import { formatDate } from "#/lib/dates.ts";
import {
  byConfigurationThenPath,
  descriptionOf,
  installOf,
  seesUniversal,
  sightingsOf,
  skillFileNameOf,
  UNIVERSAL,
} from "#/screens/skills/sightings.ts";
import type { Sighting } from "#/screens/skills/sightings.ts";

/** A hub skill whose skill folder is gone: its files cannot be read until it is relinked. */
export const folderMissing = (row: { entry?: LibraryEntry }) =>
  row.entry?.folder_missing === true;

/** Where a skill comes from, which decides its group, glyph, origin and Details. */
export type SkillKindName = "hub" | "source" | "plugin" | "disk";

/** A row's status pill: a hub skill not yet published, or one whose skill folder is missing. */
export type PillKind = "not-published" | "folder-missing";

export interface Pill {
  kind: PillKind;
  label: string;
}

/** A placement of a row's library entry. */
export interface RowPlacement extends LibraryPlacement {
  /** The place holds a link of the user's, to this folder outside the library. */
  linksTo?: string;
}

/** A library entry as a row holds it. */
interface RowEntry extends LibraryEntry {
  placements: RowPlacement[];
}

/** Whether what is at the placement's path is not what agentx keeps there. */
export const isDisplaced = (p: RowPlacement) =>
  p.kind !== p.mode || p.linksTo !== undefined;

export interface SkillRow {
  /** The row's own key: a library entry's name, or a skill node's physical id. */
  key: string;
  name: string;
  description: string;
  kind: SkillKindName;
  /** The group the row is in; the key of a Group. */
  group: string;
  /**
   * The library entry, with a placement for each folder of another version that drift
   * `displaced` stands for, see `displacedFolders`, and for each link of the user's in the
   * place of one, see `linksInTheWay`.
   */
  entry?: RowEntry;
  node?: SkillNode;
  /**
   * Every occurrence of the skill on the machine as each agent sees it, from its node: for a
   * library skill, the library entry and the placements the entry lists.
   */
  sightings: Sighting[];
  /** Seen by at least one agent client. */
  enabled: boolean;
  /** Edited since its base version, or edits not yet published. */
  modified: boolean;
  /** A hub skill whose branch the hub holds. */
  published: boolean;
  pills: Pill[];
  /** The configurations that see the skill, in inventory order: agents, not Universal itself. */
  agents: string[];
  /** Whether Universal, or an agent that reads it, sees it. */
  universal: boolean;
  /** The name of the agent client that installed it itself, for a skill no one else placed. */
  builtIn?: string;
  /** An update is known for it. */
  hasUpdate: boolean;
  /**
   * The update the app offers for it, which its banner's Update applies. Absent for a skill with a
   * pending merge: finishing that merge comes first.
   */
  update?: UpdateOffer;
  /** The plugin that provides it, for a plugin's skill. */
  plugin?: Plugin;
  /** The occurrence of that plugin the skill is read from, the one of its first sighting. */
  install?: PluginOccurrence;
  /** What the install records of another tool say of it, for an unmanaged skill that tool installed. */
  recorded?: Recorded;
  /** The name of the skill this one was forked from, when that skill is in the library too. */
  forkedFrom?: string;
  /**
   * For a skill a client holds in its own skills directory: what the library holds under the name
   * of that directory, the one `sightingOf` chooses, when it holds a skill there.
   */
  nameInLibrary?: NameInLibrary;
  /** The other skills an agent knows by the same name, see `agentNameOf`. */
  sameName?: SkillRow[];
  /** The sets the skill is in, by name. */
  sets: SkillSet[];
}

/** What a set keeps the skill of `row` by; undefined for a skill no scan has seen, which no set can hold. */
export const logicalId = (row: SkillRow) => row.node?.logical_id;

/**
 * The library skill a client's folder of the same name meets:
 *
 * - `import`: one installed from a source, by agentx or by another tool, which `skill import`
 *   places over the folder: the copy that tool made, or one an earlier import left.
 * - `hub`: a hub skill, which the folder is in the way of.
 * - `unmanaged`: another unmanaged skill, imported or removed first.
 */
export type NameInLibrary = "import" | "hub" | "unmanaged";

/** The skills of one plugin, under their own header in the PLUGINS group. */
export interface Subgroup {
  key: string;
  label: string;
  /** The marketplace the plugin comes from, which its header shows; none for a local plugin. */
  marketplace?: string;
  rows: SkillRow[];
}

export interface Group {
  key: string;
  label: string;
  /** The full URL of a source's group, which its header's tooltip shows. */
  source?: string;
  /** Every row of the group, in the order the list shows them: subgroup by subgroup when it has them. */
  rows: SkillRow[];
  /** The PLUGINS group's skills by plugin, A to Z by the plugin's name. */
  subgroups?: Subgroup[];
}

/** How rows sort within a group: by name alone, A to Z or Z to A, whatever the state. */
export type SortOrder = "asc" | "desc";

/** The order the sort toggle steps to: A to Z and Z to A, in turn. */
export const nextOrder = (order: SortOrder): SortOrder =>
  order === "asc" ? "desc" : "asc";

const GITHUB_OR_GITLAB = /github|gitlab/u;
const SCP_URL = /^(?:[\w.-]+@)?(?<host>[\w.-]+):(?<path>.+)$/u;

/** The host and path of a source URL, HTTPS or SSH; undefined for anything else. */
export const hostAndPath = (
  url: string
): { host: string; path: string } | undefined => {
  if (url.includes("://")) {
    try {
      const parsed = new URL(url);
      return { host: parsed.hostname, path: parsed.pathname };
    } catch {
      return undefined;
    }
  }
  const scp = SCP_URL.exec(url);
  if (scp?.groups === undefined) {
    return undefined;
  }
  return { host: scp.groups.host ?? "", path: scp.groups.path ?? "" };
};

/**
 * A source's short form: `owner/name` for a GitHub or GitLab URL, HTTPS or SSH, else the URL as
 * the CLI gave it.
 */
export const shortSource = (url: string): string => {
  const parsed = hostAndPath(url);
  if (parsed === undefined || !GITHUB_OR_GITLAB.test(parsed.host)) {
    return url;
  }
  const [owner, name] = parsed.path
    .replace(/\.git$/u, "")
    .split("/")
    .filter((s) => s.length > 0);
  return owner !== undefined && name !== undefined ? `${owner}/${name}` : url;
};

/** The first seven characters of a commit id. */
export const shortId = (id: string) => id.slice(0, 7);

/**
 * The one update of a library skill, as its inventory entry says it (docs/spec/cli-contract.md,
 * `library_skill`): what another of your machines published to the hub that a hub skill lacks,
 * else the newer version the last update check found, from its source or its upstream. A hub
 * skill takes one update at a time, the hub's first, so it has `hub` or `upstream`, never both.
 */
export interface UpdateOffer {
  name: string;
  entry: LibraryEntry;
  /** What another machine published to the hub. */
  hub?: LibraryHubAhead;
  /** The newer version from the skill's source, or a hub skill's upstream. */
  upstream?: LibraryCandidate;
}

/** The update the inventory entry offers, if any: what the hub holds first, else the candidate. */
export const offerOf = (entry: LibraryEntry): UpdateOffer | undefined => {
  if (entry.hub_ahead !== undefined) {
    return { entry, hub: entry.hub_ahead, name: entry.name };
  }
  return entry.candidate === undefined
    ? undefined
    : { entry, name: entry.name, upstream: entry.candidate };
};

/** Whether an update is what another of your machines published to a hub skill. */
export const fromAnotherMachine = (update: UpdateOffer) =>
  update.hub !== undefined;

/** When another machine published an update, when the CLI dates it. */
export const newerTime = (update: UpdateOffer) => update.hub?.time;

/**
 * The two versions of an update, base then newer, each by its short content hash. An update from
 * another machine has no base version, so it names the newer alone, by its date when the CLI dates
 * it, else by the hub commit's short id.
 */
export const updateVersions = (update: UpdateOffer): string => {
  const time = newerTime(update);
  const newer =
    time === undefined
      ? shortId(update.hub?.commit ?? update.upstream?.content_hash ?? "")
      : formatDate(time);
  if (fromAnotherMachine(update)) {
    return newer;
  }
  return `${shortId(update.entry.source_hash ?? "")} → ${newer}`;
};

/**
 * A skill `skill import` cannot adopt, as the inventory lists it, with the path the library
 * would hold it at.
 */
export interface Refusal extends RefusedAdoption {
  libraryPath: string;
}

/** A refused skill of the inventory on the machine whose library is `library`. */
export const refusalOf = (
  refused: RefusedAdoption,
  library: string
): Refusal => ({ ...refused, libraryPath: `${library}/${refused.name}` });

/**
 * What the inventory says of a skill another tool installed (`adoptable`): the tool, the source
 * its record names when it names one, and whether `skill import` can take it.
 */
export interface Recorded {
  tool: AdoptionTool;
  source?: string;
  /** agentx manages a skill of this name already. */
  managed?: true;
  /** What is in the way when `skill import` cannot take it. */
  refusal?: Refusal;
  /** The name `skill import` gives it, when its SKILL.md names it otherwise than its folder. */
  as?: string;
}

/** A tool that installs skills, as the product calls it. */
export const toolName = (tool: AdoptionTool): string => {
  switch (tool) {
    case "vercel": {
      return "Skills CLI";
    }
    case "skillshare": {
      return "Skillshare";
    }
    default: {
      return tool;
    }
  }
};

/** The skills the inventory lists under `adoptable`, by name; the first entry that names one. */
const recordedOf = ({ adoptable, machine }: InventoryEvent) => {
  const recorded = new Map<string, Recorded>();
  const record = (name: string, of: Recorded) => {
    if (!recorded.has(name)) {
      recorded.set(name, of);
    }
  };
  for (const entry of adoptable) {
    const { tool } = entry;
    const from: Recorded =
      entry.source === undefined ? { tool } : { source: entry.source, tool };
    for (const name of entry.skills) {
      const as = entry.as?.[name];
      record(name, as === undefined ? from : { ...from, as });
    }
    for (const name of entry.managed ?? []) {
      record(name, { ...from, managed: true });
    }
    for (const refused of entry.refused ?? []) {
      record(refused.name, {
        ...from,
        refusal: refusalOf(refused, machine.library),
      });
    }
  }
  return recorded;
};

export const GROUP_HUB = "hub";
export const GROUP_PLUGINS = "plugins";
export const GROUP_DISK = "disk";
export const GROUP_BUILT_IN = "built-in";
const SOURCE_PREFIX = "source:";

const groupNames: Record<string, string> = {
  [GROUP_DISK]: "Unmanaged",
  [GROUP_PLUGINS]: "Plugins",
  [GROUP_HUB]: "Hub",
  [GROUP_BUILT_IN]: "Built in",
};

/** The name of a group: a source's short form, or the fixed ones, which SHOW offers as choices. */
export const groupName = (key: string) =>
  groupNames[key] ?? shortSource(key.slice(SOURCE_PREFIX.length));

/** The caption of a group: its name, uppercase like every caption. */
export const groupLabel = (key: string) => groupName(key).toUpperCase();

const kindOf = (entry: LibraryEntry): SkillKindName => {
  if (entry.kind === "unmanaged") {
    return "disk";
  }
  return entry.subpath === undefined ? "hub" : "source";
};

const groupOf = (kind: SkillKindName, entry: LibraryEntry) => {
  if (kind === "hub") {
    return GROUP_HUB;
  }
  if (kind === "disk") {
    return GROUP_DISK;
  }
  return `${SOURCE_PREFIX}${entry.source ?? ""}`;
};

const uniqueInOrder = (ids: string[], order: string[]) =>
  order.filter((id) => ids.includes(id));

const pillsOf = (entry: LibraryEntry, kind: SkillKindName): Pill[] => {
  const drift = entry.drift ?? [];
  const pills: Pill[] = [];
  if (entry.folder_missing === true) {
    pills.push({ kind: "folder-missing", label: "Folder missing" });
  }
  if (kind === "hub" && drift.includes("not published")) {
    pills.push({ kind: "not-published", label: "Not published" });
  }
  return pills;
};

/** The name of a source's repository: the last segment of its URL. */
const repositoryName = (url: string) => {
  const last = url.replace(/\/+$/u, "").split("/").pop() ?? "";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

/**
 * The node a library entry is seen as, by its origin and its name: a skill of a shared source by
 * the source and the last segment of its subpath, the repository's name for one at the root; a hub
 * skill and an unmanaged one by the entry's name.
 */
const nodeOf = (entry: LibraryEntry, nodes: SkillNode[]) => {
  const kind = kindOf(entry);
  if (kind === "source") {
    const subpath = entry.subpath ?? "";
    const name =
      subpath === ""
        ? repositoryName(entry.source ?? "")
        : (subpath.split("/").pop() ?? "");
    return nodes.find(
      (n) =>
        n.origin.kind === "source" &&
        n.origin.source === entry.source &&
        n.name === name
    );
  }
  const origin = kind === "hub" ? "hub" : "machine";
  return nodes.find((n) => n.origin.kind === origin && n.name === entry.name);
};

/** The skill of a shared source that a fork came from, when the library holds it. */
const originalOf = (entry: LibraryEntry, library: LibraryEntry[]) =>
  entry.upstream === undefined
    ? undefined
    : library.find(
        (e) =>
          e.kind === "managed" &&
          e.subpath !== undefined &&
          e.source === entry.upstream &&
          e.subpath === (entry.upstream_subpath ?? "")
      );

export interface ProjectionInput {
  inventory: InventoryEvent;
}

interface Context extends ProjectionInput {
  /** The sightings of each skill node, by its physical id. */
  sightings: Map<string, Sighting[]>;
  /** The sightings of folders in agents' skills folders, by the folder's name. */
  folders: Map<string, Sighting[]>;
  /** The sightings of links in agents' skills folders, by the link's name. */
  links: Map<string, Sighting[]>;
  /** The ids of Universal and of the configurations that see what it places. */
  universal: Set<string>;
  /** Configuration ids in inventory order. */
  order: string[];
  /** The library's skills by name. */
  names: Map<string, LibraryEntry>;
  /** The unmanaged skills another tool installed, by name. */
  recorded: Map<string, Recorded>;
  /** The sets of each skill, by its logical id. */
  sets: Map<string, SkillSet[]>;
}

/** The last segment of a placement's path: the skill directory's own name. */
const LAST_SEGMENT = /(?<name>[^/]+)\/*$/u;
export const directoryName = (path: string) =>
  LAST_SEGMENT.exec(path)?.groups?.name ?? "";

/** The agents the entry lists no placement for, each with the way agentx places skills there. */
const unplacedAgents = (entry: LibraryEntry, c: Context) => {
  const placed = new Set(entry.placements.map((p) => p.configuration));
  return new Map(
    c.inventory.configurations
      .filter((cfg) => !seesUniversal(cfg) && !placed.has(cfg.id))
      .map((cfg) => [cfg.id, cfg.placement])
  );
};

/**
 * The folders drift `displaced` stands for that the entry lists no placement for: a real folder
 * under the skill's name, holding another version, in the skills folder of an agent agentx places
 * skills in. Each is a placement whose kind on disk is a directory, so the agent's chip shows
 * displaced and Replace puts the link or the copy back. A folder of the library's
 * version is not in the way of a copy.
 */
const displacedFolders = (
  entry: LibraryEntry,
  c: Context
): LibraryPlacement[] => {
  if (!(entry.drift ?? []).includes("displaced")) {
    return [];
  }
  const modes = unplacedAgents(entry, c);
  const folders: LibraryPlacement[] = [];
  for (const o of c.folders.get(entry.name) ?? []) {
    const mode = modes.get(o.configuration);
    if (mode === "copy" && o.content_hash === entry.content_hash) {
      continue;
    }
    if (mode !== undefined) {
      modes.delete(o.configuration);
      folders.push({
        configuration: o.configuration,
        kind: "directory",
        mode,
        path: o.path,
      });
    }
  }
  return folders;
};

/**
 * The links of the user's under the entry's name in agents' skills folders, where the agent has no
 * placement: the agent reads the folder a link leads to instead of the library's skill. A link that
 * leads to the library's skill by another way is not in the way of it.
 */
const linksInTheWay = (
  entry: LibraryEntry,
  node: SkillNode | undefined,
  c: Context
): RowPlacement[] => {
  const modes = unplacedAgents(entry, c);
  const library = `${c.inventory.machine.library}/${entry.name}`;
  const files = node?.occurrences.find(
    (o) => o.path === library
  )?.resolved_path;
  const links: RowPlacement[] = [];
  for (const o of c.links.get(entry.name) ?? []) {
    const mode = modes.get(o.configuration);
    if (mode !== undefined && o.resolved_path !== files) {
      modes.delete(o.configuration);
      links.push({
        configuration: o.configuration,
        kind: "symlink",
        linksTo: o.resolved_path,
        mode,
        path: o.path,
      });
    }
  }
  return links;
};

/** The sightings of `kind`, not plugins' skills, by the name of the folder or link. */
const byFolderName = (
  sightings: Map<string, Sighting[]>,
  kind: Sighting["kind"]
) => {
  const folders = new Map<string, Sighting[]>();
  for (const o of [...sightings.values()].flat()) {
    if (o.plugin === undefined && o.kind === kind) {
      const name = directoryName(o.path);
      const named = folders.get(name) ?? [];
      named.push(o);
      folders.set(name, named);
    }
  }
  return folders;
};

/** A sorted copy of `items`; `items` is left as it is. */
export const sorted = <T>(items: T[], compare: (a: T, b: T) => number): T[] => {
  const copy = [...items];
  copy.sort(compare);
  return copy;
};

/** Whether a sighting is a folder under the entry's name, of any origin, that holds its version. */
const sameFolder = (entry: LibraryEntry) => (o: Sighting) =>
  o.plugin === undefined &&
  o.kind === "directory" &&
  directoryName(o.path) === entry.name &&
  o.content_hash === entry.content_hash;

/**
 * Whether a sighting of the library entry's node is the entry's: the entry itself, a placement the
 * entry lists, or a link or a copy. A folder of its own under the skill's name in an agent's
 * skills folder that holds another version is a row of its own, which `skill import` or
 * `skill remove` takes.
 */
const ofEntry = (entry: LibraryEntry, c: Context) => (o: Sighting) =>
  o.kind !== "directory" ||
  o.path === `${c.inventory.machine.library}/${entry.name}` ||
  entry.placements.some((p) => p.path === o.path) ||
  sameFolder(entry)(o);

/** The sets of each skill, by its logical id, in the inventory's order: by name. */
const setsBySkill = ({ sets }: InventoryEvent) => {
  const bySkill = new Map<string, SkillSet[]>();
  for (const set of sets) {
    for (const id of set.skills) {
      bySkill.set(id, [...(bySkill.get(id) ?? []), set]);
    }
  }
  return bySkill;
};

const entryRow = (scanned: LibraryEntry, c: Context): SkillRow => {
  const kind = kindOf(scanned);
  const node = nodeOf(scanned, c.inventory.skills);
  const own =
    node === undefined
      ? []
      : (c.sightings.get(node.physical_id) ?? []).filter(ofEntry(scanned, c));
  const sightings = sorted(
    [
      ...own,
      ...(c.folders.get(scanned.name) ?? []).filter(
        (o) => !own.includes(o) && sameFolder(scanned)(o)
      ),
    ],
    byConfigurationThenPath
  );
  const entry = {
    ...scanned,
    placements: [
      ...scanned.placements,
      ...displacedFolders(scanned, c),
      ...linksInTheWay(scanned, node, c),
    ],
  };
  const placed = entry.placements.map((p) => p.configuration);
  const drift = entry.drift ?? [];
  const row: SkillRow = {
    agents: uniqueInOrder(
      placed.filter((id) => id !== UNIVERSAL),
      c.order
    ),
    description:
      node === undefined ? "" : descriptionOf(node, entry.content_hash),
    enabled: placed.length > 0,
    entry,
    group: groupOf(kind, entry),
    hasUpdate: offerOf(entry) !== undefined,
    key: entry.name,
    kind,
    modified: entry.state === "modified",
    name: entry.name,
    pills: pillsOf(entry, kind),
    published: kind === "hub" && !drift.includes("not published"),
    sets: c.sets.get(node?.logical_id ?? "") ?? [],
    sightings,
    universal: placed.some((id) => c.universal.has(id)),
  };
  if (node !== undefined) {
    row.node = node;
  }
  const update = offerOf(entry);
  if (
    update !== undefined &&
    entry.kind === "managed" &&
    entry.pending_merge !== true
  ) {
    row.update = update;
  }
  const recorded = c.recorded.get(entry.name);
  if (kind === "disk" && recorded !== undefined) {
    row.recorded = recorded;
  }
  const original =
    kind === "hub" ? originalOf(entry, c.inventory.library) : undefined;
  if (original !== undefined) {
    row.forkedFrom = original.name;
  }
  return row;
};

/**
 * The one sighting a plugin's skill or a skill a client holds on its own is read and shown
 * from, so that `skill show` and Show in Finder meet the same copy: among the sightings, a
 * plugin's for a plugin's skill, in the CLI's order (configuration, then path), a real directory
 * of a configuration agentx places in first. Undefined when there is none.
 */
export const sightingOf = (row: SkillRow): Sighting | undefined => {
  const candidates = row.sightings.filter(
    (o) => (row.kind === "plugin") === (o.plugin !== undefined)
  );
  candidates.sort(
    (a, b) =>
      a.configuration.localeCompare(b.configuration) ||
      a.path.localeCompare(b.path)
  );
  return (
    candidates.find((o) => o.kind === "directory" && o.reader !== true) ??
    candidates.find((o) => o.kind === "directory") ??
    candidates[0]
  );
};

/** The content hash of what a row shows: a library skill's, else the one at the sighting it is read from. */
export const contentHashOf = (row: SkillRow): string =>
  row.entry?.content_hash ??
  (sightingOf(row) ?? row.sightings[0])?.content_hash ??
  "";

/** What a client's folder named like the library skill `entry` meets, see `NameInLibrary`. */
const nameInLibraryOf = (
  entry: LibraryEntry,
  recorded: Recorded | undefined
): NameInLibrary => {
  if (entry.kind === "managed") {
    return entry.subpath === undefined ? "hub" : "import";
  }
  return recorded?.source !== undefined &&
    recorded.managed !== true &&
    recorded.refusal === undefined
    ? "import"
    : "unmanaged";
};

/**
 * A skill node no library entry accounts for, with its sightings no library entry claims: a
 * plugin's skill, or one found in a client's directory.
 */
const nodeRow = (
  node: SkillNode,
  sightings: Sighting[],
  c: Context
): SkillRow => {
  const inPlugin = sightings.every((o) => o.plugin !== undefined);
  const [first] = sightings;
  const installed =
    inPlugin && first !== undefined ? installOf(c.inventory, first) : undefined;
  const row: SkillRow = {
    agents: uniqueInOrder(
      sightings.map((o) => o.configuration).filter((id) => id !== UNIVERSAL),
      c.order
    ),
    description: "",
    enabled: true,
    group: inPlugin ? GROUP_PLUGINS : GROUP_DISK,
    hasUpdate: false,
    key: node.physical_id,
    kind: inPlugin ? "plugin" : "disk",
    modified: false,
    name: node.name,
    node,
    pills: [],
    published: false,
    sets: c.sets.get(node.logical_id) ?? [],
    sightings,
    universal: sightings.some((o) => c.universal.has(o.configuration)),
  };
  if (installed !== undefined) {
    row.plugin = installed.plugin;
    row.install = installed.at;
  }
  if (first !== undefined && sightings.every((o) => o.built_in === true)) {
    row.builtIn =
      c.inventory.configurations.find((cfg) => cfg.id === first.configuration)
        ?.name ?? first.configuration;
    row.group = GROUP_BUILT_IN;
  }
  const recorded = inPlugin ? undefined : c.recorded.get(node.name);
  if (recorded !== undefined) {
    row.recorded = recorded;
  }
  row.description = descriptionOf(node, contentHashOf(row));
  const held = inPlugin ? undefined : sightingOf(row);
  const folder = held === undefined ? undefined : directoryName(held.path);
  const inLibrary = folder === undefined ? undefined : c.names.get(folder);
  if (folder !== undefined && inLibrary !== undefined) {
    row.nameInLibrary = nameInLibraryOf(inLibrary, c.recorded.get(folder));
  }
  return row;
};

/** The name an agent knows the skill of `row` by: the one its SKILL.md gives, else its folder's. */
export const agentNameOf = (row: SkillRow) =>
  (row.node === undefined
    ? undefined
    : skillFileNameOf(row.node, contentHashOf(row))) ?? row.name;

/** `rows`, each with the others an agent knows by the same name, see `agentNameOf`. */
const withSameName = (rows: SkillRow[]): SkillRow[] => {
  const byName = new Map<string, SkillRow[]>();
  for (const row of rows) {
    const name = agentNameOf(row);
    byName.set(name, [...(byName.get(name) ?? []), row]);
  }
  for (const named of byName.values()) {
    for (const row of named) {
      const others = named.filter((other) => other !== row);
      if (others.length > 0) {
        row.sameName = others;
      }
    }
  }
  return rows;
};

/** Every skill on the machine as a row, in inventory order and ungrouped. */
export const projectRows = (input: ProjectionInput): SkillRow[] => {
  const { inventory } = input;
  const sightings = sightingsOf(inventory);
  const c: Context = {
    ...input,
    folders: byFolderName(sightings, "directory"),
    links: byFolderName(sightings, "symlink"),
    names: new Map(inventory.library.map((entry) => [entry.name, entry])),
    order: inventory.configurations.map((cfg) => cfg.id),
    recorded: recordedOf(inventory),
    sets: setsBySkill(inventory),
    sightings,
    universal: new Set(
      inventory.configurations
        .filter((cfg) => cfg.id === UNIVERSAL || seesUniversal(cfg))
        .map((cfg) => cfg.id)
    ),
  };
  const rows = inventory.library.map((entry) => entryRow(entry, c));
  const claimed = new Set(rows.flatMap((r) => r.sightings));
  const nodes: SkillRow[] = [];
  for (const node of inventory.skills) {
    const left = (c.sightings.get(node.physical_id) ?? []).filter(
      (o) => !claimed.has(o)
    );
    if (left.length > 0) {
      nodes.push(nodeRow(node, left, c));
    }
  }
  return withSameName([...rows, ...nodes]);
};

const compareNames = (a: SkillRow, b: SkillRow) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
  a.key.localeCompare(b.key);

const comparer = (order: SortOrder) =>
  order === "asc"
    ? compareNames
    : (a: SkillRow, b: SkillRow) => compareNames(b, a);

/** The name of the plugin that provides a plugin's skill. */
const pluginNameOf = (row: SkillRow) =>
  row.plugin?.name ?? row.sightings[0]?.plugin ?? "";

/**
 * The key of a plugin's subgroup: the plugin's name and its marketplace, so a plugin installed
 * in several agent clients is one subgroup, and two marketplaces' plugins of one name are two.
 */
export const subgroupKey = (row: SkillRow) =>
  `${GROUP_PLUGINS}:${pluginNameOf(row)}@${row.plugin?.marketplace ?? ""}`;

/** Which sections of the list are collapsed: groups are open but the ones in `collapsed`, plugins' subgroups collapsed but the ones in `expanded`. */
export interface Sections {
  collapsed: ReadonlySet<string>;
  expanded: ReadonlySet<string>;
}

/** Whether a row is in a group or a plugin's subgroup that is collapsed, so the list hides it. */
export const inCollapsed = (row: SkillRow, sections: Sections) =>
  sections.collapsed.has(row.group) ||
  (row.group === GROUP_PLUGINS && !sections.expanded.has(subgroupKey(row)));

/** A plugin group's skills by plugin, A to Z by the plugin's name; each keeps the order of `rows`. */
const pluginSubgroups = (rows: SkillRow[]): Subgroup[] => {
  const byKey = new Map<string, Subgroup>();
  for (const row of rows) {
    const key = subgroupKey(row);
    let subgroup = byKey.get(key);
    if (subgroup === undefined) {
      const marketplace = row.plugin?.marketplace;
      subgroup = {
        key,
        label: pluginNameOf(row).toUpperCase(),
        rows: [],
        ...(marketplace === undefined || marketplace === ""
          ? {}
          : { marketplace }),
      };
      byKey.set(key, subgroup);
    }
    subgroup.rows.push(row);
  }
  return sorted(
    [...byKey.values()],
    (a, b) => a.label.localeCompare(b.label) || a.key.localeCompare(b.key)
  );
};

/**
 * The rows in groups: HUB, each source A to Z by its short form, PLUGINS, UNMANAGED, then BUILT
 * IN, each sorted in `order`. PLUGINS holds one subgroup per plugin. A group with no row is left
 * out.
 */
export const groupRows = (rows: SkillRow[], order: SortOrder): Group[] => {
  const keys = [...new Set(rows.map((r) => r.group))];
  const sources = sorted(
    keys.filter((k) => k.startsWith(SOURCE_PREFIX)),
    (a, b) => groupLabel(a).localeCompare(groupLabel(b))
  );
  const ordered = [
    GROUP_HUB,
    ...sources,
    GROUP_PLUGINS,
    GROUP_DISK,
    GROUP_BUILT_IN,
  ].filter((k) => keys.includes(k));
  return ordered.map((key) => {
    const inGroup = sorted(
      rows.filter((r) => r.group === key),
      comparer(order)
    );
    const group: Group = { key, label: groupLabel(key), rows: inGroup };
    if (key.startsWith(SOURCE_PREFIX)) {
      group.source = key.slice(SOURCE_PREFIX.length);
    }
    if (key === GROUP_PLUGINS) {
      group.subgroups = pluginSubgroups(inGroup);
      group.rows = group.subgroups.flatMap((s) => s.rows);
    }
    return group;
  });
};

/** The rows forked from `row` under a new name: the original carries a marker for each. */
export const forksOf = (row: Pick<SkillRow, "name">, rows: SkillRow[]) =>
  sorted(
    rows.filter((r) => r.forkedFrom === row.name),
    compareNames
  );

export type Show =
  | "hub"
  | "plugins"
  | "unmanaged"
  | "built-in"
  | "updates"
  | "no-set";

export interface Filters {
  /** A case-insensitive substring of the name, or, among every skill, of the name of a set it is in. */
  name: string;
  /** Keeps the skills any of the choices keeps; none keeps every skill. */
  show: Show[];
  /** Configuration ids, UNIVERSAL standing for Universal and the agents that read it. */
  agents: string[];
}

export const noFilters: Filters = {
  agents: [],
  name: "",
  show: [],
};

/** How many filters but the name are set, which the Filter button shows. */
export const filterCount = (f: Filters) =>
  (f.show.length > 0 ? 1 : 0) + (f.agents.length > 0 ? 1 : 0);

/** The group each SHOW choice keeps, for the choices that keep one group. */
const showGroups: Record<Exclude<Show, "updates" | "no-set">, string> = {
  "built-in": GROUP_BUILT_IN,
  hub: GROUP_HUB,
  plugins: GROUP_PLUGINS,
  unmanaged: GROUP_DISK,
};

const matchesOne = (row: SkillRow, show: Show) => {
  if (show === "updates") {
    return row.hasUpdate;
  }
  return show === "no-set"
    ? row.sets.length === 0
    : row.group === showGroups[show];
};

const matchesShow = (row: SkillRow, shows: Show[]) =>
  shows.length === 0 || shows.some((show) => matchesOne(row, show));

const matchesName = (row: SkillRow, needle: string, inSet: boolean) =>
  row.name.toLowerCase().includes(needle) ||
  (!inSet && row.sets.some((s) => s.name.toLowerCase().includes(needle)));

const matchesAgents = (row: SkillRow, agents: string[]) =>
  agents.length === 0 ||
  agents.some((id) =>
    id === UNIVERSAL ? row.universal : row.agents.includes(id)
  );

/**
 * The rows that pass every filter. The search finds the skills of a set by the set's name too,
 * but not `inSet`, where every row is in the open set and none shows its sets.
 */
export const filterRows = (rows: SkillRow[], f: Filters, inSet = false) => {
  const needle = f.name.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (needle === "" || matchesName(row, needle, inSet)) &&
      matchesShow(row, f.show) &&
      matchesAgents(row, f.agents)
  );
};

/** How many rows each SHOW choice alone would leave, and none, with the other filters as they are. */
export const showCounts = (
  rows: SkillRow[],
  f: Filters,
  inSet = false
): Record<Show | "all", number> => {
  const count = (...show: Show[]) =>
    filterRows(rows, { ...f, show }, inSet).length;
  return {
    all: count(),
    "built-in": count("built-in"),
    hub: count("hub"),
    "no-set": count("no-set"),
    plugins: count("plugins"),
    unmanaged: count("unmanaged"),
    updates: count("updates"),
  };
};

/** Where a skill comes from, in the words of the detail header. */
export const originOf = (row: SkillRow): string => {
  switch (row.kind) {
    case "source": {
      return shortSource(row.entry?.source ?? "");
    }
    case "hub": {
      const upstream = row.entry?.upstream;
      return upstream === undefined
        ? "hub skill"
        : `from ${shortSource(upstream)}`;
    }
    case "plugin": {
      return `${row.plugin?.name ?? row.sightings[0]?.plugin ?? ""} plugin`;
    }
    case "disk": {
      if (row.builtIn !== undefined) {
        return `comes with ${row.builtIn}`;
      }
      return row.recorded === undefined
        ? "found on disk"
        : toolName(row.recorded.tool);
    }
    default: {
      return "";
    }
  }
};

const kindWords: Record<SkillKindName, string> = {
  disk: "Unmanaged",
  hub: "Hub skill",
  plugin: "Plugin skill",
  source: "Skill",
};

/** What the glyph's title says: the skill's kind and whether an agent client sees it. */
export const glyphTitle = (row: SkillRow): string => {
  const kind = row.builtIn === undefined ? kindWords[row.kind] : "Built in";
  const what = row.modified ? "Edited" : kind;
  const where = row.enabled ? "Enabled" : "Not in any agent";
  return `${what} · ${where}`;
};

/** The glyph a row leads with. */
export type Glyph = "dot" | "pencil" | "fork";

export const glyphOf = (
  row: Pick<SkillRow, "modified" | "kind" | "entry">
): Glyph => {
  if (row.modified) {
    return "pencil";
  }
  return row.kind === "hub" && row.entry?.upstream !== undefined
    ? "fork"
    : "dot";
};

/**
 * How `skill show` names a skill, the arguments after it: a library skill by its name, a plugin's
 * as `<plugin>:<directory>`, and a skill a client holds in its own skills directory, which is
 * neither, by its directory with `--configuration`. The CLI finds a plugin's or a configuration's
 * skill by its directory's name, not the name its frontmatter gives, so the sighting
 * `sightingOf` chooses names it. Undefined when the CLI has no way to name it.
 */
export const showArgsOf = (row: SkillRow): string[] | undefined => {
  if (folderMissing(row)) {
    return undefined;
  }
  if (row.entry !== undefined && row.kind !== "plugin") {
    return [row.name];
  }
  const sighting = sightingOf(row);
  if (sighting === undefined) {
    return undefined;
  }
  const directory = directoryName(sighting.path);
  if (row.kind === "plugin") {
    return [`${sighting.plugin ?? ""}:${directory}`];
  }
  return [directory, "--configuration", sighting.configuration];
};

/** One place a skill is on disk, which Finder can open. */
export interface SkillLocation {
  key: string;
  /**
   * "Library", or the agent client's name, with the plugin for a plugin's copy; for a place of
   * several agent clients, their names joined with commas.
   */
  label: string;
  /**
   * The agent clients at this place, in the row's order: none for the library, and for Universal
   * the clients that read it, or Universal itself when none does.
   */
  clients: Pick<Configuration, "client" | "name">[];
  /** The path as the inventory carries it: for a symlink, the link itself. */
  path: string;
  /** The directory Finder opens: where the place resolves. */
  directory: string;
  /** Whether the place is a symlink, which the menu shows by where it leads, `directory`. */
  symlink: boolean;
  /** Whether the place is a symlink into the library, which the menu calls the library. */
  intoLibrary: boolean;
}

/**
 * Every place a skill is on disk, the one Show in Finder opens first: for a skill the library
 * holds, the library entry, `<library>/<name>`, then each placement in a skills folder, Universal's
 * included, which stands for the agents that see it there; for a skill a client holds on its own,
 * or a plugin's, each sighting, the copy whose files `skill show` reads first. Placements and sightings come Universal's first, then in the order
 * the row lists its agents, then by path. Symlinks that lead
 * to one place are one place, at the first one's position, with each agent client once: the
 * menu shows that place once, with the agents that use it, and calls a symlink into the library
 * the library. `library` is where agentx keeps the
 * library, from `machine`; without it a library skill's placements are all.
 */
export const locationsOf = (
  row: SkillRow,
  configurations: Configuration[],
  library: string | undefined
): SkillLocation[] => {
  const client = (id: string) => {
    const c = configurations.find((x) => x.id === id);
    return { client: c?.client ?? id, name: c?.name ?? id };
  };
  const readers = configurations.filter(seesUniversal);
  const clientsOf = (id: string) =>
    id === UNIVERSAL && readers.length > 0
      ? readers.map((c) => client(c.id))
      : [client(id)];
  const namesOf = (clients: SkillLocation["clients"]) =>
    clients.map((c) => c.name).join(", ");
  const rank = (id: string) => {
    if (id === UNIVERSAL) {
      return -1;
    }
    const at = row.agents.indexOf(id);
    return at === -1 ? row.agents.length : at;
  };
  const locations: SkillLocation[] = [];
  const libraryDirectory =
    library === undefined ? undefined : `${library}/${row.name}`;
  const add = (place: Omit<SkillLocation, "intoLibrary">) => {
    const location = {
      ...place,
      intoLibrary: place.symlink && place.directory === libraryDirectory,
    };
    const at = locations.findIndex(
      (l) => location.symlink && l.symlink && l.directory === location.directory
    );
    const same = locations[at];
    if (same === undefined) {
      locations.push(location);
      return;
    }
    const clients = [
      ...same.clients,
      ...location.clients.filter(
        (c) => !same.clients.some((s) => s.name === c.name)
      ),
    ];
    locations[at] = {
      ...same,
      clients,
      label: namesOf(clients),
    };
  };
  if (row.entry !== undefined && library !== undefined) {
    add({
      clients: [],
      directory: `${library}/${row.name}`,
      key: "library",
      label: "Library",
      path: `${library}/${row.name}`,
      symlink: false,
    });
  }
  if (row.entry === undefined) {
    const shared = new Set(
      row.sightings
        .filter((o) => o.configuration === UNIVERSAL)
        .map((o) => o.path)
    );
    const sightings = row.sightings.filter(
      (o) => o.configuration === UNIVERSAL || !shared.has(o.path)
    );
    sightings.sort(
      (a, b) =>
        rank(a.configuration) - rank(b.configuration) ||
        a.path.localeCompare(b.path)
    );
    for (const o of sightings) {
      const clients = clientsOf(o.configuration);
      const names = namesOf(clients);
      add({
        clients,
        directory: o.resolved_path,
        key: `${o.configuration}:${o.id}`,
        label: o.plugin === undefined ? names : `${names} (${o.plugin} plugin)`,
        path: o.path,
        symlink: o.kind === "symlink",
      });
    }
    const read = sightingOf(row)?.resolved_path;
    return [
      ...locations.filter((l) => l.directory === read),
      ...locations.filter((l) => l.directory !== read),
    ];
  }
  const placements = row.entry.placements.filter((p) => p.mode !== "universal");
  placements.sort(
    (a, b) =>
      rank(a.configuration) - rank(b.configuration) ||
      a.path.localeCompare(b.path)
  );
  for (const p of placements) {
    const through = row.sightings.find(
      (o) => o.configuration === p.configuration && o.path === p.path
    );
    const directory = p.linksTo ?? through?.resolved_path ?? p.path;
    const clients = clientsOf(p.configuration);
    add({
      clients,
      directory,
      key: `${p.configuration}:${p.path}`,
      label: namesOf(clients),
      path: p.path,
      symlink: p.kind === "symlink",
    });
  }
  return locations;
};

/**
 * The version of a library skill that `skill show` is read for, from what the inventory says of
 * it: a new read when its content, its kind, its state, its drift, the base its edits are
 * compared with or the update it is offered changed.
 */
export const entryVersionOf = (entry: LibraryEntry) =>
  [
    entry.content_hash,
    entry.kind,
    entry.state ?? "",
    entry.source_hash ?? "",
    (entry.drift ?? []).join(","),
    entry.hub_ahead?.commit ?? "",
    entry.candidate?.content_hash ?? "",
    entry.pending_merge === true ? "merging" : "",
  ].join(":");

/** The version of a skill that `skill show` is read for: a library skill's, else its content. */
export const readVersionOf = (row: SkillRow) =>
  row.entry === undefined ? contentHashOf(row) : entryVersionOf(row.entry);
