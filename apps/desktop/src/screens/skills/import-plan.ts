// The skills an import run covers, and how it ended for each (`adopt.ts` runs it, and
// `adopt-dialog.tsx` shows both): pure functions over the rows, the inventory and the run's
// events. A skill whose SKILL.md names it otherwise than its folder is imported under that name,
// so the run may call it by either.
import type {
  AdoptionEvent,
  AdoptionProblem,
  AdoptionTool,
  CliEvent,
  FolderImportAction,
  InventoryEvent,
} from "#/cli/events.gen.ts";
import { importOf } from "#/screens/skills/placements.ts";
import {
  contentHashOf,
  sightingOf,
  shortSource,
  sorted,
  toolName,
} from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { skillFileNameOf } from "#/screens/skills/sightings.ts";
import type { Outcome } from "#/store/runner.ts";

/** Where a skill comes from: the tool that recorded it, none, or a folder dropped on the window. */
export type Origin = AdoptionTool | "other" | "folder";

/** The origins of the skills Import all covers, in the order the dialog groups them. */
export const ORIGINS: Exclude<Origin, "folder">[] = [
  "vercel",
  "skillshare",
  "other",
];

/** An origin as the product calls it: "Skills CLI", "Skillshare", "Other". */
export const originName = (origin: Exclude<Origin, "folder">) =>
  origin === "other" ? "Other" : toolName(origin);

/** A skill a run imports. */
export interface ImportSkill {
  /** The name `skill import` takes it by: its own, or its folder's for one in an agent's folder. */
  name: string;
  origin: Origin;
  /**
   * Where it is from: its record's source, else the agent whose folder holds it, or Library; for
   * a skill of a dropped folder, the folder that holds its skill folder.
   */
  from: string;
  /** For a skill of a dropped folder: its skill folder, which Add imports. */
  folder?: string;
  /** For a skill of a dropped folder: what adding it does with its folder. */
  action?: FolderImportAction;
  /** For a skill of a dropped folder: where it installs from, in the app's words. */
  how?: string;
  /** For a skill of a dropped folder that moves: the folder its skill folder moves into, with `~`. */
  movesTo?: string;
  /** The name the import gives it, when its SKILL.md names it otherwise than `name`. */
  as?: string;
  /** The name its SKILL.md gives, when another skill has it, so the import keeps `name`. */
  taken?: string;
}

/** An unmanaged skill `skill import` cannot take, and why. */
export interface LeftOut extends ImportSkill {
  why: string;
}

/** The skills of a dialog: the ones its run imports, then the ones it cannot. */
export interface ImportPlan {
  skills: ImportSkill[];
  leftOut: LeftOut[];
}

const byName = (a: { name: string }, b: { name: string }) =>
  a.name < b.name ? -1 : Number(a.name > b.name);

/** Where an unmanaged skill is from, as its row shows it. */
const fromOf = (row: SkillRow, inventory: InventoryEvent) => {
  const source = row.recorded?.source;
  if (source !== undefined) {
    return shortSource(source);
  }
  if (row.entry !== undefined) {
    return "Library";
  }
  const id = sightingOf(row)?.configuration;
  return inventory.configurations.find((c) => c.id === id)?.name ?? "";
};

/** Whether the library can hold a skill named `name`. */
const storable = (name: string) =>
  name !== "" &&
  !name.includes("/") &&
  !name.includes("\\") &&
  !name.startsWith(".");

/**
 * What `skill import` does with the name of `row`, a skill no tool recorded that the plan lists as
 * `name`, when its SKILL.md names it otherwise and the library can hold that name: `as` that name,
 * or `taken` that name when `taken` has it. Pure.
 */
export const renameOf = (
  row: SkillRow,
  name: string,
  taken: ReadonlySet<string>
): Pick<ImportSkill, "as" | "taken"> => {
  const named =
    row.node === undefined
      ? undefined
      : skillFileNameOf(row.node, contentHashOf(row));
  if (named === undefined || named === name || !storable(named)) {
    return {};
  }
  return taken.has(named) ? { taken: named } : { as: named };
};

/**
 * The unmanaged skills, in name order: the ones `skill import` takes, each with the name it gets
 * when its SKILL.md names it otherwise, and the ones it does not take.
 */
export const importPlan = (
  rows: readonly SkillRow[],
  inventory: InventoryEvent | undefined
): ImportPlan => {
  const skills: ImportSkill[] = [];
  const leftOut: LeftOut[] = [];
  if (inventory === undefined) {
    return { leftOut, skills };
  }
  const others = new Map<string, SkillRow>();
  for (const row of rows) {
    const origin = row.recorded?.tool ?? "other";
    const result = importOf(row);
    if (result !== undefined) {
      const from = fromOf(row, inventory);
      if ("args" in result) {
        const name = result.args.at(-1) ?? row.name;
        if (!skills.some((s) => s.name === name)) {
          const as = row.recorded?.as;
          const kept = row.recorded?.taken;
          skills.push({
            from,
            name,
            origin,
            ...(as === undefined || as === name ? {} : { as }),
            ...(kept === undefined ? {} : { taken: kept }),
          });
          if (origin === "other") {
            others.set(name, row);
          }
        }
      } else {
        leftOut.push({ from, name: row.name, origin, why: result.why });
      }
    }
  }
  const inOrder = sorted(skills, byName);
  const taken = new Set([
    ...inventory.library.map((e) => e.name),
    ...inOrder.flatMap((s) => (s.as === undefined ? [s.name] : [s.name, s.as])),
  ]);
  for (const skill of inOrder) {
    const row = others.get(skill.name);
    const named = row === undefined ? {} : renameOf(row, skill.name, taken);
    Object.assign(skill, named);
    if (named.as !== undefined) {
      taken.add(named.as);
    }
  }
  return { leftOut: sorted(leftOut, byName), skills: inOrder };
};

/** Why a skill was not imported: the source no longer holds it, the source failed, or another. */
export type FailKind = AdoptionProblem | "other";

/** A skill the run did not import, and why: the run's own words when it said them. */
export interface Failed extends ImportSkill {
  kind: FailKind;
  reason?: string;
}

/** How the run ended for each skill. */
export interface Results {
  imported: ImportSkill[];
  failed: Failed[];
}
/** The skill an event says the run is done with: its install step, or it landed as it is. */
const doneWith = (event: CliEvent) => {
  if (event.type === "library_skill") {
    return event.name;
  }
  return event.type === "progress" && event.phase === "install"
    ? event.subject
    : undefined;
};

/** The skill the run calls `name`: by its name, else by the one the import gives it. */
const skillCalled = (skills: readonly ImportSkill[], name: string) =>
  skills.find((s) => s.name === name) ?? skills.find((s) => s.as === name);

/** The name in `skills` of the skill an event says the run is done with. Pure. */
export const doneSkill = (
  skills: readonly ImportSkill[],
  event: CliEvent
): string | undefined => {
  const called = doneWith(event);
  return called === undefined ? undefined : skillCalled(skills, called)?.name;
};

/** The warnings of a run, in the order it logged them. */
const warningsOf = (outcome: Outcome) =>
  outcome.logs.filter((l) => l.level === "warn").map((l) => l.message);

/** Whether a warning is about the skill `name`: "<name> could not be imported: …", "<name>: …". */
const about = (message: string, name: string) =>
  message === name ||
  message.startsWith(`${name} `) ||
  message.startsWith(`${name}:`);

/** The names the run may call `skill` by: its own, and the one the import gives it. */
const namesOf = (skill: ImportSkill) =>
  skill.as === undefined ? [skill.name] : [skill.name, skill.as];

/** What the run's warnings say of why `skill` was not imported, in the CLI's words. */
const reasonIn = (
  warnings: string[],
  skill: ImportSkill
): string | undefined => {
  for (const name of namesOf(skill)) {
    const message = warnings.find((m) => about(m, name));
    if (message !== undefined) {
      const lead = [`${name} could not be imported: `, `${name}: `].find((l) =>
        message.startsWith(l)
      );
      return lead === undefined ? message : message.slice(lead.length);
    }
  }
  return undefined;
};

/**
 * The name `skill` landed under: its `adoption` event's, else the one the run reported it as a
 * library skill by. Undefined when the run reported neither.
 */
const landedName = (
  skill: ImportSkill,
  event: AdoptionEvent | undefined,
  landed: ReadonlySet<string>
) =>
  event === undefined
    ? namesOf(skill).find((n) => landed.has(n))
    : (event.as ?? skill.name);

/** `skill` as the run imported it under `name`: with `as` only when that is not its own. */
const importedAs = (skill: ImportSkill, name: string): ImportSkill => {
  const { as: _planned, taken, ...rest } = skill;
  if (name !== skill.name) {
    return { ...rest, as: name };
  }
  return taken === undefined ? rest : { ...rest, taken };
};

/**
 * How the run ended for each skill, which the run may call by its name or by the one the import
 * gives it. A skill a tool recorded has its `adoption` event; any other one was imported when the
 * run reported it as a library skill, and else failed with what its warning says.
 */
export const resultsOf = (plan: ImportPlan, outcome: Outcome): Results => {
  const adoption = new Map<string, AdoptionEvent>();
  const landed = new Set<string>();
  for (const event of outcome.events) {
    if (event.type === "adoption" && !adoption.has(event.name)) {
      adoption.set(event.name, event);
    } else if (event.type === "library_skill") {
      landed.add(event.name);
    }
  }
  const warnings = warningsOf(outcome);
  const imported: ImportSkill[] = [];
  const failed: Failed[] = [];
  for (const skill of plan.skills) {
    const names = namesOf(skill);
    const event =
      skill.origin === "other"
        ? undefined
        : names.map((n) => adoption.get(n)).find((e) => e !== undefined);
    // A skill agentx already manages is placed over the folder an earlier
    // import left after its event: a placement that fails says so in a warning.
    const unplaced = warnings.some((m) =>
      names.some((n) => m.startsWith(`${n} could not be imported: `))
    );
    const name = landedName(skill, event, landed);
    if (
      !unplaced &&
      name !== undefined &&
      (event === undefined ||
        event.state === "adopted" ||
        event.state === "managed")
    ) {
      imported.push(importedAs(skill, name));
    } else {
      const reason = event?.reason ?? reasonIn(warnings, skill);
      failed.push({
        ...skill,
        kind: event?.problem ?? "other",
        ...(reason === undefined ? {} : { reason }),
      });
    }
  }
  return { failed, imported };
};
