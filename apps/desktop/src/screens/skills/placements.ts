// What the AGENTS rows, the banners and the Remove dialog say about a skill's placements, the
// `skill import` command line that takes over an unmanaged skill, and what the toasts after their
// commands say: pure functions over a row, the configurations and a command's events, so that
// every control reads a placement the same way. Nothing here predicts: a row's state comes from
// the inventory, and a count from the CLI's result.
import type { CliEvent, Configuration } from "#/cli/events.gen.ts";
import type { AgentToggleState } from "#/components/agent-toggle.tsx";
import { plural } from "#/lib/plural.ts";
import {
  directoryName,
  isDisplaced,
  sightingOf,
} from "#/screens/skills/projection.ts";
import type {
  Refusal,
  RowPlacement,
  SkillRow,
} from "#/screens/skills/projection.ts";
import { UNIVERSAL } from "#/screens/skills/sightings.ts";
import type { Sighting } from "#/screens/skills/sightings.ts";

/**
 * Whether a configuration sees the skill: through its placement, displaced when the placement's
 * kind on disk is not the one agentx keeps for it (drift `displaced`) or a link of the user's is in
 * its place, or through a sighting.
 */
export const toggleStateOf = (
  row: SkillRow,
  c: Configuration
): AgentToggleState => {
  const placement = row.entry?.placements.find((p) => p.configuration === c.id);
  if (placement !== undefined) {
    return isDisplaced(placement) ? "displaced" : "on";
  }
  return row.sightings.some((o) => o.configuration === c.id) ? "on" : "off";
};

/**
 * Why the switch of a row in `state` is disabled, or undefined when a click changes what the agent
 * sees: a displaced placement is put back from the banner first.
 */
export const inertReason = (
  row: SkillRow,
  c: Configuration,
  state: AgentToggleState
): string | undefined => {
  if (state !== "displaced") {
    return undefined;
  }
  const placement = row.entry?.placements.find((p) => p.configuration === c.id);
  const what =
    placement?.linksTo === undefined
      ? `uses its own copy of ${row.name}`
      : `uses another folder for ${row.name}`;
  return `${c.name} ${what}, so changes in your library don't reach it. Click Use library version in the banner to manage it here`;
};

/** `skill import <name>`. It names no tool, so the CLI decides by itself how it takes the skill. */
/** A name that starts with a dash goes after `--`, so the CLI does not read it as a flag. */
const adoptLine = (name: string): string[] =>
  name.startsWith("-")
    ? ["skill", "import", "--", name]
    : ["skill", "import", name];

/**
 * What Import does for an unmanaged skill: the command line of `adoptArgs`, or why `skill import`
 * cannot take it, with the library skill in the way when that is why. Undefined for a skill agentx
 * manages and for a plugin's skill.
 */
export type Importability =
  | { args: string[] }
  | {
      why: string;
      inTheWay?: string;
      /** The library skill this skill is a copy of, by the name its SKILL.md gives. */
      copyOf?: string;
    };

/**
 * Why `skill import` cannot take a skill another tool installed, and what to do about it, from
 * the reason the inventory lists and the paths it is about. A reason the app does not know says
 * only that.
 */
export const refusalText = ({
  libraryPath,
  link,
  path = "",
  reason,
}: Refusal): string => {
  switch (reason) {
    case "name_taken": {
      return `agentx already manages a skill of this name, whose folder ${libraryPath} is missing. To import this one, remove that skill first`;
    }
    case "symlink": {
      return `A symlink to ${path}. To import it, move that folder to ${link ?? libraryPath}`;
    }
    case "file": {
      return `A file, and a skill is a folder. To import it, put the skill's folder at ${libraryPath}`;
    }
    case "no_skill_file": {
      return `A folder with no SKILL.md file. To import it, add a SKILL.md to ${libraryPath}`;
    }
    case "tracked": {
      return "A whole repository that Skillshare tracks. Add that repository as a source, then install its skills";
    }
    case "unplaced": {
      return `Only in ${path}, where no agent looks for skills. To import it, move that folder to ${libraryPath}`;
    }
    case "invalid_name": {
      return `A name agentx can't store a skill under. To import it, rename ${path}`;
    }
    case "repository": {
      return `A Git repository of its own. To import it, move ${path} out of the folder`;
    }
    default: {
      return "It can't be imported";
    }
  }
};

export const importOf = (row: SkillRow): Importability | undefined => {
  if (row.kind !== "disk" || row.builtIn !== undefined) {
    return undefined;
  }
  const { recorded } = row;
  if (recorded?.refusal !== undefined) {
    return { why: refusalText(recorded.refusal) };
  }
  const kept = row.sameName?.find(
    (r) => r.entry !== undefined && r.kind !== "disk"
  );
  if (
    kept !== undefined &&
    row.entry === undefined &&
    row.nameInLibrary === undefined
  ) {
    return {
      copyOf: kept.name,
      why: `There is already a "${kept.name}" skill in your library`,
    };
  }
  if (recorded !== undefined && recorded.managed !== true) {
    return { args: adoptLine(row.name) };
  }
  if (row.entry !== undefined) {
    return recorded === undefined
      ? { args: adoptLine(row.name) }
      : { why: "agentx already manages it" };
  }
  const sighting = sightingOf(row);
  if (sighting === undefined) {
    return { why: "It's in a project's folder, so it can't be imported" };
  }
  if (sighting.kind !== "directory") {
    return { why: "It's a link, so it can't be imported" };
  }
  const folder = directoryName(sighting.path);
  switch (row.nameInLibrary) {
    case undefined:
    case "import": {
      // Importing the library skill of this name places it over this folder.
      return { args: adoptLine(folder) };
    }
    case "hub": {
      return {
        inTheWay: folder,
        why: `Your library already has a skill named ${folder}. Rename this skill to import it`,
      };
    }
    case "unmanaged": {
      return {
        inTheWay: folder,
        why: `Your library already has a skill named ${folder}, this folder's name. Import or remove that skill first`,
      };
    }
    default: {
      return undefined;
    }
  }
};

/**
 * The `skill import` command line that takes over an unmanaged skill, or undefined when
 * `skill import` has no way to take it:
 *
 * - a skill another tool recorded, which the CLI can adopt, is installed from its source, or
 *   becomes a hub skill with its files as they are when the record names none;
 * - a library skill no tool recorded becomes a hub skill in its place;
 * - a skill a client holds as a real directory in its own skills directory is named by that
 *   directory, which moves into the library, unless the library holds another skill under that
 *   name.
 *
 * A skill whose record the CLI refuses is one no form of `skill import` takes. A skill of a
 * project, a symlink in a client's skills directory, a plugin's skill and a skill an agent
 * client installed itself are not its to take either.
 */
export const adoptArgs = (row: SkillRow): string[] | undefined => {
  const result = importOf(row);
  return result !== undefined && "args" in result ? result.args : undefined;
};

/** Why no row of a skill can be changed, and the control that unlocks them when there is one. */
export interface Lock {
  reason: string;
  /** What the toast of a locked row offers: Adopt, for a skill `adoptArgs` has a command for. */
  action?: "adopt";
}

const UNMANAGED = "This skill is not managed by agentx";

/**
 * Why no row of the skill can be changed, or undefined when they can: a plugin's skill belongs
 * to its plugin, and an unmanaged skill is not agentx's to place until it is adopted.
 */
export const lockOf = (row: SkillRow): Lock | undefined => {
  switch (row.kind) {
    case "plugin": {
      const plugin = row.plugin?.name ?? row.sightings[0]?.plugin ?? "";
      return { reason: `Comes with the ${plugin} plugin. Fork to edit` };
    }
    case "disk": {
      if (row.builtIn !== undefined) {
        return { reason: `Comes with ${row.builtIn}` };
      }
      return adoptArgs(row) === undefined
        ? { reason: UNMANAGED }
        : { action: "adopt", reason: `${UNMANAGED}. Import it to manage` };
    }
    case "source":
    case "hub": {
      return undefined;
    }
    default: {
      return undefined;
    }
  }
};

/** The reason of `lockOf`, for a row's title. */
export const lockReason = (row: SkillRow): string | undefined =>
  lockOf(row)?.reason;

/** The row's title: what a click does, or why it does nothing. */
export const toggleTitle = (
  row: SkillRow,
  c: Configuration,
  state: AgentToggleState
): string => {
  const locked = lockReason(row);
  if (locked !== undefined) {
    return locked;
  }
  if (state === "off") {
    return `Add to ${c.name}`;
  }
  return inertReason(row, c, state) ?? `Remove from ${c.name}`;
};

/** The first placement whose place holds something agentx does not keep there. */
export const displacedPlacement = (row: SkillRow): RowPlacement | undefined =>
  row.entry?.placements.find(isDisplaced);

/**
 * The name `skill remove` takes a skill by: a library skill's, or, for a skill only agents' own
 * skills folders hold, the name of its folder or link there, unless the library holds another skill
 * under it. Undefined for a skill no removal takes: a plugin's, a project's, or one an agent
 * installed itself.
 */
export const removeName = (row: SkillRow): string | undefined => {
  if (row.entry !== undefined) {
    return row.name;
  }
  if (
    row.kind !== "disk" ||
    row.builtIn !== undefined ||
    row.nameInLibrary !== undefined
  ) {
    return undefined;
  }
  const sighting = sightingOf(row);
  return sighting === undefined ? undefined : directoryName(sighting.path);
};

/** `skill remove <name>`, with a name that starts with a dash after `--`. */
export const removeArgs = (name: string): string[] =>
  name.startsWith("-")
    ? ["skill", "remove", "--", name]
    : ["skill", "remove", name];

/**
 * What `skill remove <name>` does to the agents that see a skill: it deletes the library entry,
 * each placement agentx keeps as it made it, and every folder of the skill under its name in an
 * agent's own skills folder, the folders holding the skill's files. A folder under another name
 * stays, and so does a link of the user's, but for a skill the library does not hold, whose links
 * under its name go too; a link into what goes no longer reaches the skill. `losing` are the agents
 * that see the skill now and nowhere else, in inventory order; `keeping` those that still see it in
 * a place that stays. Universal is a folder the agents that read it see through, not one of them.
 * `origins` are the folders the links that go lead to, which stay.
 */
export const removalOf = (
  row: SkillRow,
  configurations: Configuration[]
): {
  losing: Configuration[];
  keeping: Configuration[];
  origins: string[];
} => {
  const name = removeName(row);
  const deleted = new Set(
    (row.entry?.placements ?? [])
      .filter((p) => !isDisplaced(p))
      .map((p) => p.path)
  );
  const goes = (o: Sighting) =>
    deleted.has(o.path) ||
    (o.plugin === undefined &&
      (o.kind === "directory" || row.entry === undefined) &&
      directoryName(o.path) === name);
  const gone = new Set(row.sightings.filter(goes).map((o) => o.resolved_path));
  const stays = (o: Sighting) =>
    !goes(o) && !(o.kind === "symlink" && gone.has(o.resolved_path));
  const keeps = new Set([
    ...row.sightings
      .filter((o) => o.plugin === undefined && stays(o))
      .map((o) => o.configuration),
    ...(row.entry?.placements ?? [])
      .filter((p) => p.linksTo !== undefined && !gone.has(p.linksTo))
      .map((p) => p.configuration),
  ]);
  const sees = new Set([
    ...row.agents,
    ...row.sightings
      .filter((o) => o.plugin === undefined)
      .map((o) => o.configuration),
  ]);
  const agents = configurations.filter((c) => c.id !== UNIVERSAL);
  const folders = new Set(
    row.sightings.filter((o) => o.kind === "directory").map((o) => o.path)
  );
  const origins = row.sightings
    .filter(
      (o) =>
        row.entry === undefined &&
        o.kind === "symlink" &&
        goes(o) &&
        !folders.has(o.resolved_path)
    )
    .map((o) => o.resolved_path);
  return {
    keeping: agents.filter((c) => keeps.has(c.id)),
    losing: agents.filter((c) => sees.has(c.id) && !keeps.has(c.id)),
    origins: [...new Set(origins)],
  };
};

/** The label of the row of `c` for `row`: the control's name in the runner. */
export const toggleLabel = (row: SkillRow, c: Configuration) =>
  `agent ${row.key} ${c.id}`;

export const agentsWord = (n: number) => plural(n, "agent");

const summaryOf = (events: CliEvent[]) =>
  events.find((e) => e.type === "result")?.summary ?? "";

/** The number the `n` group of `pattern` matches in `text`, or undefined when it does not match. */
const firstNumber = (text: string, pattern: RegExp): number | undefined => {
  const n = pattern.exec(text)?.groups?.n;
  return n === undefined ? undefined : Number(n);
};

/**
 * How many configurations `skill place <name>` placed the skill in, from its result: `placed
 * <name> in <n> configurations`; failing that, the placements of the library_skill event that
 * are not Universal's seen by the agents that read it.
 */
export const placedCount = (events: CliEvent[]): number =>
  firstNumber(summaryOf(events), /ed \S+ in (?<n>\d+) configurations?/u) ??
  (events.find((e) => e.type === "library_skill")?.placements ?? []).filter(
    (p) => p.mode !== "universal"
  ).length;

/**
 * Whether `skill place <name> --to <id>` placed the skill nowhere, as its result says: `placed
 * <name> in 0 configurations`, with every placement skipped and a warning for each.
 */
export const placedNowhere = (events: CliEvent[]): boolean =>
  firstNumber(
    summaryOf(events),
    /^placed \S+ in (?<n>\d+) configurations?/u
  ) === 0;

/**
 * The toast after `config placement <id> <mode> --convert`, from its result: `<id> now places
 * <mode>s, <k> skills converted[, <s> skipped]`. A skipped skill is a copy edited in place, which
 * the CLI keeps.
 */
export const convertedText = (
  events: CliEvent[],
  agent: string,
  mode: "symlink" | "copy"
): string => {
  const summary = summaryOf(events);
  const converted = firstNumber(summary, /(?<n>\d+) skills? converted/u) ?? 0;
  const skipped = firstNumber(summary, /(?<n>\d+) skipped/u) ?? 0;
  const text = `Converted ${plural(converted, "skill")} in ${agent} to ${mode === "copy" ? "copies" : "symlinks"}`;
  return skipped > 0
    ? `${text}. Kept ${skipped} edited ${skipped === 1 ? "copy" : "copies"}`
    : text;
};

/** The error of a `skill place` refused because the directory holds another version (exit code 6). */
export const holdsOtherContent = (events: CliEvent[]) =>
  events.some(
    (e) =>
      e.type === "error" &&
      e.message.includes("content differs from the library")
  );
