// Importing unmanaged skills in bulk: the skills one run covers, by where they come from, and the
// run, which the Unmanaged group's Import all and the Import all of Settings both start through the
// import dialog (`adopt-dialog.tsx`). It runs `skill import --all`, which takes every unmanaged
// skill the CLI can: the ones the Skills CLI and Skillshare recorded, from their source, and every
// other one with its files as they are. The run reports steps, not
// skills, and says how each skill ended only once it ends, so the dialog changes only between
// three phases: before the run, while it runs, and once every skill has an outcome. The dialog
// shows the result, so no toast does; the Activity log has the command line and how it ended.
//
// Folders dropped on the window run `skill import <folder>...` (`importFolders`), which adopts each
// skill folder where it is, and each skill folder a folder with no SKILL.md holds. That run starts
// in the dialog's second phase: its rows are the folders dropped until it ends, then the skills
// it imported. A dropped file is no folder: the CLI refuses it, and the run goes on without it.
import { create } from "zustand";

import { EXIT_CODES } from "#/cli/events.gen.ts";
import type {
  AdoptionEvent,
  AdoptionProblem,
  AdoptionTool,
  CliEvent,
  InventoryEvent,
} from "#/cli/events.gen.ts";
import { notify } from "#/components/toast.tsx";
import { againRule, doctorRule, rewriteHint } from "#/lib/app-hint.ts";
import { noResultOf } from "#/lib/problem-text.ts";
import {
  folderPlan,
  folderResults,
  refusedFile,
} from "#/screens/skills/dropped-folders.ts";
import { importOf } from "#/screens/skills/placements.ts";
import {
  occurrenceOf,
  shortSource,
  sorted,
  toolName,
} from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { asOneUpdate } from "#/store/feed.ts";
import { agentx, cancelCommand } from "#/store/runner.ts";
import type { Outcome } from "#/store/runner.ts";
import type { Problem } from "#/store/store.ts";

/** Where a skill comes from: the tool that recorded it, none, or a folder dropped on the window. */
export type Origin = AdoptionTool | "other" | "folder";

/** The origins, in the order the dialog groups them. */
export const ORIGINS: Origin[] = ["vercel", "skillshare", "other", "folder"];

/** An origin as the product calls it: "Skills CLI", "Skillshare", "Other", "Folders". */
export const originName = (origin: Origin) => {
  if (origin === "other") {
    return "Other";
  }
  return origin === "folder" ? "Folders" : toolName(origin);
};

/** A skill a run imports. */
export interface ImportSkill {
  /** The name `skill import` takes it by: its own, or its folder's for one in an agent's folder. */
  name: string;
  origin: Origin;
  /** Where it is from: its record's source, else the agent whose folder holds it, or Library. */
  from: string;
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
  const id = occurrenceOf(row)?.configuration;
  return inventory.configurations.find((c) => c.id === id)?.name ?? "";
};

/** The unmanaged skills, in name order: the ones `skill import` takes, and not. */
export const importPlan = (
  rows: readonly SkillRow[],
  inventory: InventoryEvent | undefined
): ImportPlan => {
  const skills: ImportSkill[] = [];
  const leftOut: LeftOut[] = [];
  if (inventory === undefined) {
    return { leftOut, skills };
  }
  for (const row of rows) {
    const origin = row.recorded?.tool ?? "other";
    const result = importOf(row);
    if (result !== undefined) {
      const from = fromOf(row, inventory);
      if ("args" in result) {
        const name = result.args.at(-1) ?? row.name;
        if (!skills.some((s) => s.name === name)) {
          skills.push({ from, name, origin });
        }
      } else {
        leftOut.push({ from, name: row.name, origin, why: result.why });
      }
    }
  }
  return { leftOut: sorted(leftOut, byName), skills: sorted(skills, byName) };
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

/** The run of the dialog. */
export interface ImportRun {
  /** The skills, as the dialog listed them when Import was pressed. */
  plan: ImportPlan;
  /** `running` until the run ends; `ended` with every skill's outcome; `failed` with none. */
  phase: "running" | "ended" | "failed";
  /** The skills the run is done with: installed, or imported as they are. */
  done: ReadonlySet<string>;
  results?: Results;
  /** Why the run failed as a whole. */
  failure?: Problem;
  /** For a run of folders dropped on the window: the folders it imports, as dropped. */
  folders?: string[];
}

/** The one import run, from Import until the dialog is closed after it: one at a time. */
export const useAdoptRun = create<{ run: ImportRun | undefined }>()(() => ({
  run: undefined,
}));

const update = (change: (run: ImportRun) => ImportRun) => {
  useAdoptRun.setState(({ run }) => ({
    run: run === undefined ? run : change(run),
  }));
};

/** The label of the run's command. */
const LABEL = "import all";

/** The label of the command of a run of dropped folders. */
const FOLDERS_LABEL = "import folders";

/** Stops the run of the dialog, if one runs. */
export const stopAdoptRun = () => {
  const { run } = useAdoptRun.getState();
  if (run?.phase === "running") {
    void cancelCommand(run.folders === undefined ? LABEL : FOLDERS_LABEL);
  }
};

/** Forgets the run once its dialog closes. A run still going is never forgotten. */
export const dismissAdoptRun = () => {
  if (useAdoptRun.getState().run?.phase !== "running") {
    useAdoptRun.setState({ run: undefined });
  }
};

/** The share of the skills the run is done with, which the bar shows as the count says it. */
export const doneShare = ({ done, plan }: ImportRun) =>
  plan.skills.length === 0 ? 0 : done.size / plan.skills.length;

/** "Importing 2 of 38": the skills the run is done with. */
export const progressText = ({ done, plan }: ImportRun) =>
  `Importing ${done.size} of ${plan.skills.length}`;

/** "Imported 35 of 38". */
export const summaryText = ({ plan, results }: ImportRun) =>
  `Imported ${results?.imported.length ?? 0} of ${plan.skills.length}`;

const add = (set: ReadonlySet<string>, name: string) => new Set([...set, name]);

/** The skill an event says the run is done with: its install step, or it landed as it is. */
const doneWith = (event: CliEvent) => {
  if (event.type === "library_skill") {
    return event.name;
  }
  return event.type === "progress" && event.phase === "install"
    ? event.subject
    : undefined;
};

/** What the run says of a skill as it goes: once it is done with one, it counts. */
const followed = (run: ImportRun, event: CliEvent): ImportRun => {
  const name = doneWith(event);
  return name === undefined ||
    run.done.has(name) ||
    !run.plan.skills.some((s) => s.name === name)
    ? run
    : { ...run, done: add(run.done, name) };
};

/** The warnings of a run, in the order it logged them. */
const warningsOf = (outcome: Outcome) =>
  outcome.logs.filter((l) => l.level === "warn").map((l) => l.message);

/** Whether a warning is about the skill `name`: "<name> could not be imported: …", "<name>: …". */
const about = (message: string, name: string) =>
  message === name ||
  message.startsWith(`${name} `) ||
  message.startsWith(`${name}:`);

/** What the run's warnings say of why `name` was not imported, in the CLI's words. */
const reasonIn = (warnings: string[], name: string): string | undefined => {
  const message = warnings.find((m) => about(m, name));
  if (message === undefined) {
    return undefined;
  }
  for (const lead of [`${name} could not be imported: `, `${name}: `]) {
    if (message.startsWith(lead)) {
      return message.slice(lead.length);
    }
  }
  return message;
};

/**
 * How the run ended for each skill. A skill a tool recorded has its `adoption` event; any other
 * one was imported when the run reported it as a library skill, and else failed with what its
 * warning says.
 */
const resultsOf = (plan: ImportPlan, outcome: Outcome): Results => {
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
    const event =
      skill.origin === "other" ? undefined : adoption.get(skill.name);
    // A skill agentx already manages is placed over the folder an earlier
    // import left after its event: a placement that fails says so in a warning.
    const unplaced = warnings.some((m) =>
      m.startsWith(`${skill.name} could not be imported: `)
    );
    if (
      !unplaced &&
      (event?.state === "adopted" ||
        event?.state === "managed" ||
        (event === undefined && landed.has(skill.name)))
    ) {
      imported.push(skill);
    } else {
      const reason = event?.reason ?? reasonIn(warnings, skill.name);
      failed.push({
        ...skill,
        kind: event?.problem ?? "other",
        ...(reason === undefined ? {} : { reason }),
      });
    }
  }
  return { failed, imported };
};

/** A run that failed as a whole: the CLI's problem, its hint in the app's words. */
const failureOf = (outcome: Outcome): Problem => {
  const error = outcome.events.find((e) => e.type === "error");
  if (error === undefined) {
    return {
      message: noResultOf(outcome) ?? "The import did not finish",
    };
  }
  const hint = rewriteHint(error.hint, [doctorRule, againRule("try again")]);
  return hint === undefined
    ? { message: error.message }
    : { hint, message: error.message };
};

/** Whether a run ended in a way the runner answers itself: the lock or a cancel. */
const answeredByRunner = (outcome: Outcome) =>
  outcome.exitCode === EXIT_CODES.locked || outcome.cancelled;

/** Whether the run said how it went for any skill. */
const reported = (outcome: Outcome) =>
  outcome.events.some(
    (e) => e.type === "adoption" || e.type === "library_skill"
  );

/**
 * Imports every skill of `plan` in one run. The inventory follows the run. A run
 * stopped, which closed the dialog, is forgotten; one the runner answered before it reported a
 * skill leaves the dialog as it was before, so Import can run again.
 */
export const importAll = async (plan: ImportPlan) => {
  if (useAdoptRun.getState().run !== undefined) {
    return;
  }
  useAdoptRun.setState({
    run: {
      done: new Set(),
      phase: "running",
      plan,
    },
  });
  const outcome = await asOneUpdate(
    async () =>
      await agentx(["skill", "import", "--all"], {
        label: LABEL,
        onEvent: (event) => {
          update((run) => followed(run, event));
        },
        ownFailure: true,
      })
  );
  if (outcome.cancelled) {
    useAdoptRun.setState({ run: undefined });
    return;
  }
  if (!reported(outcome) && outcome.exitCode !== EXIT_CODES.ok) {
    if (answeredByRunner(outcome)) {
      useAdoptRun.setState({ run: undefined });
      return;
    }
    update((run) => ({ ...run, failure: failureOf(outcome), phase: "failed" }));
    return;
  }
  const results = resultsOf(plan, outcome);
  update((run) => ({
    ...run,
    phase: "ended",
    results,
    ...(outcome.exitCode !== EXIT_CODES.ok &&
    results.failed.some((f) => f.reason === undefined)
      ? { failure: failureOf(outcome) }
      : {}),
  }));
};

/**
 * Imports the folders `paths`, dropped on the window, in one run, which the dialog follows from
 * its second phase. A path the CLI refuses as a file is left out, and the run starts again with
 * the rest: a refusal changes nothing. False when it did not start, as another import runs.
 */
export const importFolders = async (paths: readonly string[]) => {
  if (useAdoptRun.getState().run !== undefined) {
    return false;
  }
  let folders = [...new Set(paths)];
  useAdoptRun.setState({
    run: {
      done: new Set(),
      folders,
      phase: "running",
      plan: folderPlan(folders),
    },
  });
  const outcome = await asOneUpdate(async () => {
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- each run follows the refusal of the last
      const ran = await agentx(["skill", "import", ...folders], {
        label: FOLDERS_LABEL,
        onEvent: (event) => {
          update((run) => followed(run, event));
        },
        ownFailure: true,
      });
      const file = refusedFile(ran, folders);
      if (file === undefined) {
        return ran;
      }
      folders = folders.filter((f) => f !== file);
      if (folders.length === 0) {
        return null;
      }
      const left = folders;
      update((run) => ({ ...run, folders: left, plan: folderPlan(left) }));
    }
  });
  if (outcome === null) {
    useAdoptRun.setState({ run: undefined });
    notify("Didn't import anything: only folders can be added to the hub");
    return true;
  }
  if (outcome.cancelled) {
    useAdoptRun.setState({ run: undefined });
    return true;
  }
  if (!reported(outcome) && outcome.exitCode !== EXIT_CODES.ok) {
    if (answeredByRunner(outcome)) {
      useAdoptRun.setState({ run: undefined });
      return true;
    }
    update((run) => ({ ...run, failure: failureOf(outcome), phase: "failed" }));
    return true;
  }
  const imported = folderResults(outcome.events);
  update((run) => ({
    ...run,
    done: new Set(imported.map((s) => s.name)),
    phase: "ended",
    plan: { leftOut: [], skills: imported },
    results: { failed: [], imported },
    ...(outcome.exitCode === EXIT_CODES.ok
      ? {}
      : { failure: failureOf(outcome) }),
  }));
  return true;
};
