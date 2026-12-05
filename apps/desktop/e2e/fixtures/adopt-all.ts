// The Skills fixture's machine with more skills other tools installed: three the Skills CLI added
// (the Skills fixture's scratch among them), two Skillshare added, and one the CLI refuses to
// adopt; the Skills fixture's notes, in Cursor's folder, no tool recorded. The `skill import` runs
// the import dialog is tested against, and the machine as each run leaves it.
import type {
  Adoptable,
  AdoptionEvent,
  AdoptionProblem,
  LibraryEntry,
  ProgressPhase,
  SkillNode,
} from "#/cli/events.gen.ts";

import type { InlineEvent } from "../harness/cli.ts";
import { inventory as skillsInventory } from "./skills.ts";

export const VERCEL = "https://github.com/vercel/skills";
export const TEAM = "https://github.com/team/skills";
const LIBRARY = "/home/me/.agents/skills";
const LOCK = "/home/me/.agents/.skill-lock.json";
const STORE = "/home/me/.config/skillshare/skills/.metadata.json";
const universal = ["codex", "gemini-cli"];

/** The Skills CLI's skills to adopt, in name order. */
export const skillsCliNames = ["commit-style", "deck-outline", "scratch"];
/** Skillshare's skills to adopt. */
export const skillshareNames = ["api-docs", "frontend__ui"];
/** The Skills CLI's skill whose source no longer holds it, so a run fails to adopt it. */
export const MOVED = "commit-style";
export const movedReason = `${VERCEL} holds no skill at commit-style now`;

const libraryPlacements = (name: string) =>
  universal.map((id) => ({
    configuration: id,
    kind: "library" as const,
    mode: "library" as const,
    path: `${LIBRARY}/${name}`,
  }));

/** A library directory another tool installed, which agentx does not manage yet. */
const unmanaged = (name: string): LibraryEntry => ({
  content_hash: `h-${name}`,
  kind: "unmanaged",
  name,
  placements: libraryPlacements(name),
  universal,
});

/** The same directory once adopted: a skill of the source the tool installed it from. */
const adopted = (name: string, source: string): LibraryEntry => ({
  base_hash: `h-${name}`,
  content_hash: `h-${name}`,
  kind: "managed",
  name,
  placements: libraryPlacements(name),
  source,
  state: "current",
  subpath: name,
  universal,
  upstream_commit: "7c7c7c7c7c7c",
});

const node = (name: string): SkillNode => ({
  content_hash: `h-${name}`,
  description: `Use this skill to ${name.replace("__", " ")}`,
  logical_id: `skill:h-${name}`,
  name,
  occurrences: universal.map((id) => ({
    configuration: id,
    id: `${id}:${LIBRARY}/${name}`,
    kind: "directory" as const,
    path: `${LIBRARY}/${name}`,
    resolved_path: `${LIBRARY}/${name}`,
    scope: "user" as const,
  })),
  physical_id: `skill:h-${name}`,
});

/** The names this fixture adds to the Skills fixture's library; scratch is there already. */
const added = ["deck-outline", MOVED, ...skillshareNames, "legacy"];

/** The records of `tool` that name `source`, with `managed` adopted. */
const recordsOf = (
  tool: Adoptable["tool"],
  source: string,
  names: string[],
  managed: string[]
): Adoptable => {
  const taken = names.filter((name) => managed.includes(name));
  return {
    skills: names.filter((name) => !managed.includes(name)),
    source,
    tool,
    ...(taken.length === 0 ? {} : { managed: taken }),
  };
};

/**
 * What the tools' records hold with `managed` adopted: legacy, whose record names no source and
 * which the library holds as a symlink, then the skills of each tool, by the source they name.
 */
const adoptableWith = (managed: string[]): Adoptable[] => [
  {
    refused: [
      { name: "legacy", path: "/home/me/work/legacy", reason: "symlink" },
    ],
    skills: [],
    tool: "vercel",
  },
  recordsOf("vercel", VERCEL, skillsCliNames, managed),
  recordsOf("skillshare", TEAM, skillshareNames, managed),
];

/** The machine with `managed` adopted, each from the source of the tool that installed it. */
export const inventoryWith = (managed: string[] = []) =>
  ({
    ...skillsInventory,
    adoptable: adoptableWith(managed),
    library: [
      ...skillsInventory.library.filter((e) => !managed.includes(e.name)),
      ...added
        .filter((name) => !managed.includes(name))
        .map((name) => unmanaged(name)),
      ...managed.map((name) =>
        adopted(name, skillshareNames.includes(name) ? TEAM : VERCEL)
      ),
    ],
    scan_counter: managed.length + 1,
    skills: [...skillsInventory.skills, ...added.map((name) => node(name))],
  }) satisfies InlineEvent;

const record = (
  name: string,
  tool: AdoptionEvent["tool"],
  state: AdoptionEvent["state"],
  reason?: string,
  problem?: AdoptionProblem
): AdoptionEvent => ({
  file: tool === "vercel" ? LOCK : STORE,
  name,
  schema_version: 5,
  source: tool === "vercel" ? VERCEL : TEAM,
  state,
  subpath: name,
  tool,
  type: "adoption",
  ...(reason === undefined ? {} : { reason }),
  ...(problem === undefined ? {} : { problem }),
});

/**
 * Why a run of every skill refuses legacy: its record names nowhere to install it from, and the
 * library holds a symlink of it.
 */
const legacyReason = `a symlink to /home/me/work/legacy. To import it, move that folder to ${LIBRARY}/legacy`;

/** The record of legacy: refused, with no source, since it names none agentx can install from. */
const legacyRecord: AdoptionEvent = {
  file: LOCK,
  name: "legacy",
  reason: legacyReason,
  schema_version: 5,
  state: "refused",
  tool: "vercel",
  type: "adoption",
};

/** The warning a run of every skill logs for legacy, which it cannot adopt. */
const legacyWarning = `legacy could not be imported: ${legacyReason}`;

/** The hint of a run that failed because the source no longer holds a skill. */
const movedHint =
  "the source moved or removed it; leave the skill unmanaged, or install another with 'agentx skill add'";

const progress = (
  phase: ProgressPhase,
  subject: string | undefined,
  current: number,
  total: number
): InlineEvent => ({
  current,
  phase,
  total,
  type: "progress",
  ...(subject === undefined ? {} : { subject }),
});

/**
 * `skill import --from <tool> --all`'s progress: the fetch of each source it adds, the three
 * steps of an install per skill, then the rescan.
 */
const progressOf = (sources: string[], names: string[]): InlineEvent[] => {
  const total = sources.length + 3 * names.length + 1;
  return [
    ...sources.map((url, i) => progress("fetch", url, i + 1, total)),
    ...names.flatMap((name, i) =>
      (["blobs", "import", "install"] as const).map((phase, step) =>
        progress(phase, name, sources.length + 3 * i + step + 1, total)
      )
    ),
    progress("rescan", undefined, total, total),
  ];
};

/**
 * `skill import --from skillshare --all`, which adds Skillshare's source, adopts both its skills
 * and exits 0.
 */
export const skillshareRun: InlineEvent[] = [
  ...progressOf([TEAM], skillshareNames),
  ...skillshareNames.map((name): InlineEvent => ({
    name,
    type: "library_skill",
  })),
  ...skillshareNames.map((name) => record(name, "skillshare", "adopted")),
  { ok: true, summary: "imported 2 skills", type: "result" },
];

/**
 * `skill import --from skills-cli --all`, which adds the Skills CLI's source and adopts two of
 * its three skills: the source no longer holds commit-style, so it exits 5. It covers the record it
 * cannot adopt as well.
 */
export const skillsCliRun: InlineEvent[] = [
  ...progressOf([VERCEL], ["deck-outline", "scratch"]),
  { name: "deck-outline", type: "library_skill" },
  { name: "scratch", type: "library_skill" },
  record("commit-style", "vercel", "refused", movedReason, "removed"),
  record("deck-outline", "vercel", "adopted"),
  legacyRecord,
  record("scratch", "vercel", "adopted"),
  {
    hint: movedHint,
    message: `1 of 3 skills could not be imported: commit-style: ${movedReason}`,
    type: "error",
  },
];

/** The warnings that run logs: the skill it failed to adopt, then the one it cannot adopt. */
export const skillsCliWarnings = [
  `commit-style: ${movedReason}`,
  legacyWarning,
];

/** Why a run that finds none of the Skills CLI's skills in the source fails `name`. */
const goneReason = (name: string) => `${VERCEL} holds no skill at ${name} now`;

/**
 * `skill import --from skills-cli --all` on a machine where the source holds none of the three: it
 * exits 5.
 */
export const skillsCliNoneRun: InlineEvent[] = [
  ...["commit-style", "deck-outline"].map((name) =>
    record(name, "vercel", "refused", goneReason(name), "removed")
  ),
  legacyRecord,
  record("scratch", "vercel", "refused", goneReason("scratch"), "removed"),
  {
    hint: movedHint,
    message: `3 of 3 skills could not be imported: ${[
      "commit-style",
      "deck-outline",
      "scratch",
    ]
      .map((name) => `${name}: ${goneReason(name)}`)
      .join("; ")}`,
    type: "error",
  },
];

/** The skill no tool recorded, in Cursor's folder, which a run of every skill imports as it is. */
export const LOOSE = "notes";

/** Every skill a run of every skill imports, by origin: the Skills CLI's, Skillshare's, notes. */
export const allNames = [...skillsCliNames, ...skillshareNames, LOOSE];

/** The skills of both tools a run of every skill installs from their source. */
const installed = ["deck-outline", "scratch", ...skillshareNames];

/**
 * `skill import --all`, which imports notes as it is, then adds both sources and installs every
 * skill of both tools but commit-style, which the source no longer holds: it exits 5.
 */
export const allRun: InlineEvent[] = [
  { name: LOOSE, type: "library_skill" },
  ...progressOf([VERCEL, TEAM], installed),
  ...installed.map((name): InlineEvent => ({ name, type: "library_skill" })),
  record("commit-style", "vercel", "refused", movedReason, "removed"),
  record("deck-outline", "vercel", "adopted"),
  legacyRecord,
  record("scratch", "vercel", "adopted"),
  ...skillshareNames.map((name) => record(name, "skillshare", "adopted")),
  {
    hint: movedHint,
    message: `1 of 6 skills could not be imported: commit-style: ${movedReason}`,
    type: "error",
  },
];

/** The warnings that run logs. */
export const allWarnings = [`commit-style: ${movedReason}`, legacyWarning];

/** Why a run fails Skillshare's skills when its source cannot be read. */
const unreachable = `could not fetch ${TEAM}: repository not found`;

/** Why a run fails notes. */
export const looseReason = "its folder changed while it was read";

/**
 * `skill import --all` on a machine where Skillshare's source cannot be read and notes changes
 * while it is read: it installs the Skills CLI's skills but commit-style, and exits 5.
 */
export const allUnreachableRun: InlineEvent[] = [
  ...progressOf([VERCEL], ["deck-outline", "scratch"]),
  { name: "deck-outline", type: "library_skill" },
  { name: "scratch", type: "library_skill" },
  record("commit-style", "vercel", "refused", movedReason, "removed"),
  record("deck-outline", "vercel", "adopted"),
  legacyRecord,
  record("scratch", "vercel", "adopted"),
  ...skillshareNames.map((name) =>
    record(name, "skillshare", "refused", unreachable, "source")
  ),
  {
    message: `4 of 6 skills could not be imported`,
    type: "error",
  },
];

/** The warnings that run logs. */
export const allUnreachableWarnings = [
  `${LOOSE}: ${looseReason}`,
  ...skillshareNames.map((name) => `${name}: ${unreachable}`),
  `commit-style: ${movedReason}`,
  legacyWarning,
];
