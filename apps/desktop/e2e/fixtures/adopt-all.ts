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

import { occurrenceAt, skillNode } from "../harness/cli.ts";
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
  content_hash: `h-${name}`,
  kind: "managed",
  name,
  placements: libraryPlacements(name),
  source,
  source_hash: `h-${name}`,
  state: "current",
  subpath: name,
  universal,
});

/** The node of a library skill, of this machine, or of `source` once it is adopted from there. */
const node = (name: string, source?: string): SkillNode =>
  skillNode(
    `skill:h-${name}`,
    name,
    source === undefined ? { kind: "machine" } : { kind: "source", source },
    `Use this skill to ${name.replace("__", " ")}`,
    [occurrenceAt(`${LIBRARY}/${name}`, `h-${name}`)]
  );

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
    skills: [
      ...skillsInventory.skills.map((n) =>
        managed.includes(n.name)
          ? { ...n, origin: { kind: "source" as const, source: VERCEL } }
          : n
      ),
      ...added.map((name) =>
        managed.includes(name)
          ? node(name, skillshareNames.includes(name) ? TEAM : VERCEL)
          : node(name)
      ),
    ],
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
  schema_version: 7,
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
  schema_version: 7,
  state: "refused",
  tool: "vercel",
  type: "adoption",
};

/** The warning a run of every skill logs for legacy, which it cannot adopt. */
const legacyWarning = `legacy could not be imported: ${legacyReason}`;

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
 * `skill import --all`'s progress, in the order the CLI reports it: the fetch of each source it
 * adds, then the files of each of its skills; then each skill's import commit; then each skill's
 * install as it is staged; then the rescan.
 */
const progressOf = (sources: [string, string[]][]): InlineEvent[] => {
  const names = sources.flatMap(([, skills]) => skills);
  const total = sources.length + 3 * names.length + 1;
  let current = 0;
  const step = (phase: ProgressPhase, subject?: string) => {
    current += 1;
    return progress(phase, subject, current, total);
  };
  return [
    ...sources.flatMap(([url, skills]) => [
      step("fetch", url),
      ...skills.map((name) => step("blobs", name)),
    ]),
    ...names.map((name) => step("import", name)),
    ...names.map((name) => step("install", name)),
    step("rescan"),
  ];
};

/** The skill no tool recorded, in Cursor's folder, which a run of every skill imports as it is. */
export const LOOSE = "notes";

/** Every skill a run of every skill imports, by origin: the Skills CLI's, Skillshare's, notes. */
export const allNames = [...skillsCliNames, ...skillshareNames, LOOSE];

const toolsImported = inventoryWith([...skillsCliNames, ...skillshareNames]);

/** The machine once the tools' skills were imported and notes removed: none is left to import. */
export const nothingToImport = {
  ...toolsImported,
  skills: toolsImported.skills.filter((skill) => skill.name !== LOOSE),
} satisfies InlineEvent;

/** The skills of both tools a run of every skill installs from their source. */
const installed = ["deck-outline", "scratch", ...skillshareNames];

/**
 * `skill import --all`, which imports notes as it is, then adds both sources and installs every
 * skill of both tools but commit-style, which the source no longer holds. It imported what it
 * could, so it exits 0.
 */
export const allRun: InlineEvent[] = [
  { name: LOOSE, type: "library_skill" },
  ...progressOf([
    [VERCEL, ["deck-outline", "scratch"]],
    [TEAM, skillshareNames],
  ]),
  ...installed.map((name): InlineEvent => ({ name, type: "library_skill" })),
  record("commit-style", "vercel", "refused", movedReason, "removed"),
  record("deck-outline", "vercel", "adopted"),
  legacyRecord,
  record("scratch", "vercel", "adopted"),
  ...skillshareNames.map((name) => record(name, "skillshare", "adopted")),
];

/** The name frontend__ui's SKILL.md gives it, which `skill import` gives it too. */
export const RENAMED = "ui";

/** The name api-docs's SKILL.md gives it, which another skill has. */
export const TAKEN = "docs";

/** The machine where frontend__ui's SKILL.md names it ui, and api-docs's names it docs, which is taken. */
export const renamedInventory = {
  ...inventoryWith(),
  adoptable: adoptableWith([]).map((records) =>
    records.tool === "skillshare"
      ? {
          ...records,
          as: { frontend__ui: RENAMED },
          taken: { "api-docs": TAKEN },
        }
      : records
  ),
} satisfies InlineEvent;

/** `skill import --all` on that machine: it installs frontend__ui as ui. */
export const renamedRun: InlineEvent[] = allRun.map((event) => {
  if (event.type === "adoption" && event.name === "frontend__ui") {
    return { ...event, as: RENAMED };
  }
  if (event.type === "library_skill" && event.name === "frontend__ui") {
    return { ...event, name: RENAMED };
  }
  return event.type === "progress" &&
    event.phase === "install" &&
    event.subject === "frontend__ui"
    ? { ...event, subject: RENAMED }
    : event;
});

/** The warnings that run logs once it ends, in name order. */
export const allWarnings = [
  `commit-style could not be imported: ${movedReason}`,
  legacyWarning,
];

/** Why a run fails Skillshare's skills when its source cannot be read. */
const unreachable = `could not fetch ${TEAM}: repository not found`;

/** Why a run fails notes. */
export const looseReason = "its folder changed while it was read";

/**
 * `skill import --all` on a machine where Skillshare's source cannot be read and notes changes
 * while it is read: it installs the Skills CLI's skills but commit-style, and exits 0.
 */
export const allUnreachableRun: InlineEvent[] = [
  ...progressOf([[VERCEL, ["deck-outline", "scratch"]]]),
  { name: "deck-outline", type: "library_skill" },
  { name: "scratch", type: "library_skill" },
  record("commit-style", "vercel", "refused", movedReason, "removed"),
  record("deck-outline", "vercel", "adopted"),
  legacyRecord,
  record("scratch", "vercel", "adopted"),
  ...skillshareNames.map((name) =>
    record(name, "skillshare", "refused", unreachable, "source")
  ),
];

/** The warnings that run logs once it ends, in name order. */
export const allUnreachableWarnings = [
  ...skillshareNames.map(
    (name) => `${name} could not be imported: ${unreachable}`
  ),
  `commit-style could not be imported: ${movedReason}`,
  legacyWarning,
  `${LOOSE} could not be imported: ${looseReason}`,
];
