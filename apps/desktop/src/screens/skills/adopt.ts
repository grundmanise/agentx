// Importing unmanaged skills in bulk: the skills one run covers, by where they come from, and the
// run, which the Unmanaged group's Import all and the Import skills row of Settings both start
// through the import dialog (`adopt-dialog.tsx`). Import all runs `skill import --all`, which
// takes every unmanaged skill the CLI can: the ones the Skills CLI and Skillshare recorded, from
// their source, and every other one with its files as they are. Settings runs
// `skill import --from <tool> --all` for the skills one tool recorded. The run reports steps, not
// skills, and says how each skill ended only once it ends, so the dialog changes only between
// three phases: before the run, while it runs, and once every skill has an outcome. The dialog
// shows the result, so no toast does; the Activity log has the command line and how it ended.
import { create } from "zustand";

import { EXIT_CODES } from "#/cli/events.gen.ts";
import type {
  AdoptionEvent,
  AdoptionProblem,
  AdoptionTool,
  CliEvent,
  InventoryEvent,
} from "#/cli/events.gen.ts";
import { againRule, doctorRule, rewriteHint } from "#/lib/app-hint.ts";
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

/** The value of `skill import --from` that names a tool. */
export type ToolArg = "skills-cli" | "skillshare";

/** The `--from` value of each tool, in the order the app lists them. */
export const TOOL_ARGS: Record<AdoptionTool, ToolArg> = {
  skillshare: "skillshare",
  vercel: "skills-cli",
};

/** What a run covers: every unmanaged skill, or the skills one tool recorded. */
export type ImportScope = "all" | ToolArg;

/** Where an unmanaged skill comes from: the tool that recorded it, or none. */
export type Origin = AdoptionTool | "other";

/** The origins, in the order the dialog groups them. */
export const ORIGINS: Origin[] = ["vercel", "skillshare", "other"];

/** An origin as the product calls it: "Skills CLI", "Skillshare", "Other". */
export const originName = (origin: Origin) =>
  origin === "other" ? "Other" : toolName(origin);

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

/** The unmanaged skills `scope` covers, in name order: the ones `skill import` takes, and not. */
export const importPlan = (
  rows: readonly SkillRow[],
  inventory: InventoryEvent | undefined,
  scope: ImportScope
): ImportPlan => {
  const skills: ImportSkill[] = [];
  const leftOut: LeftOut[] = [];
  if (inventory === undefined) {
    return { leftOut, skills };
  }
  for (const row of rows) {
    const origin = row.recorded?.tool ?? "other";
    const result = importOf(row);
    if (
      result !== undefined &&
      (scope === "all" || (origin !== "other" && TOOL_ARGS[origin] === scope))
    ) {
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

/** The failure groups, in the order the dialog shows them. */
export const FAIL_KINDS: FailKind[] = ["removed", "source", "other"];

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
  scope: ImportScope;
  /** The skills, as the dialog listed them when Import was pressed. */
  plan: ImportPlan;
  /** `running` until the run ends; `ended` with every skill's outcome; `failed` with none. */
  phase: "running" | "ended" | "failed";
  /** The skills whose install began, and the ones it finished: the share of the run done. */
  begun: ReadonlySet<string>;
  finished: ReadonlySet<string>;
  results?: Results;
  /** Why the run failed as a whole. */
  failure?: Problem;
  /** The warnings the run logged that no skill's outcome says. */
  warnings: string[];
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
const labelOf = (scope: ImportScope) => `import ${scope}`;

/** The command line of a run over `scope`. */
const argsOf = (scope: ImportScope) =>
  scope === "all"
    ? ["skill", "import", "--all"]
    : ["skill", "import", "--from", scope, "--all"];

/** Stops the run of the dialog, if one runs. */
export const stopAdoptRun = () => {
  const { run } = useAdoptRun.getState();
  if (run?.phase === "running") {
    void cancelCommand(labelOf(run.scope));
  }
};

/** Forgets the run once its dialog closes. A run still going is never forgotten. */
export const dismissAdoptRun = () => {
  if (useAdoptRun.getState().run?.phase !== "running") {
    useAdoptRun.setState({ run: undefined });
  }
};

/** The share of the run done: each skill's install begins, then ends. */
export const doneShare = ({ begun, finished, plan }: ImportRun) =>
  plan.skills.length === 0
    ? 0
    : (begun.size + finished.size) / (2 * plan.skills.length);

/** "Importing 2 of 38": the skill the run is on, from the first. */
export const progressText = ({ begun, plan }: ImportRun) => {
  const total = plan.skills.length;
  return `Importing ${Math.min(Math.max(begun.size, 1), total)} of ${total}`;
};

/** "Imported 35 of 38". */
export const summaryText = ({ plan, results }: ImportRun) =>
  `Imported ${results?.imported.length ?? 0} of ${plan.skills.length}`;

const add = (set: ReadonlySet<string>, name: string) => new Set([...set, name]);

/** What the run says of a skill as it goes: its install begins, ends, or it lands at once. */
const followed = (run: ImportRun, event: CliEvent): ImportRun => {
  const named = (name: string | undefined) =>
    name !== undefined && run.plan.skills.some((s) => s.name === name);
  if (event.type === "library_skill" && named(event.name)) {
    return {
      ...run,
      begun: add(run.begun, event.name),
      finished: add(run.finished, event.name),
    };
  }
  if (event.type === "progress" && named(event.subject)) {
    const subject = event.subject ?? "";
    if (event.phase === "blobs") {
      return { ...run, begun: add(run.begun, subject) };
    }
    if (event.phase === "install") {
      return { ...run, finished: add(run.finished, subject) };
    }
  }
  return run;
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
    if (
      event?.state === "adopted" ||
      event?.state === "managed" ||
      (event === undefined && landed.has(skill.name))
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

/** The warnings of a run that name no skill of the dialog, whose outcome says them. */
const otherWarnings = (plan: ImportPlan, outcome: Outcome) =>
  warningsOf(outcome).filter(
    (m) => ![...plan.skills, ...plan.leftOut].some((s) => about(m, s.name))
  );

/** A run that failed as a whole: the CLI's problem, its hint in the app's words. */
const failureOf = (outcome: Outcome): Problem => {
  const error = outcome.events.find((e) => e.type === "error");
  if (error === undefined) {
    return {
      message:
        outcome.startError === undefined
          ? "The import did not finish"
          : `agentx could not start: ${outcome.startError}`,
    };
  }
  const hint = rewriteHint(error.hint, [doctorRule, againRule("try again")]);
  return hint === undefined
    ? { message: error.message }
    : { hint, message: error.message };
};

/** Whether a run ended in a way the runner answers itself: the lock, the store, a cancel. */
const answeredByRunner = (outcome: Outcome) =>
  outcome.exitCode === EXIT_CODES.locked ||
  outcome.exitCode === EXIT_CODES.store ||
  outcome.cancelled;

/** Whether the run said how it went for any skill. */
const reported = (outcome: Outcome) =>
  outcome.events.some(
    (e) => e.type === "adoption" || e.type === "library_skill"
  );

/**
 * Imports every skill of `plan` in one run over `scope`. The inventory follows the run. A run
 * stopped, which closed the dialog, is forgotten; one the runner answered before it reported a
 * skill leaves the dialog as it was before, so Import can run again.
 */
export const importAll = async (scope: ImportScope, plan: ImportPlan) => {
  if (useAdoptRun.getState().run !== undefined) {
    return;
  }
  useAdoptRun.setState({
    run: {
      begun: new Set(),
      finished: new Set(),
      phase: "running",
      plan,
      scope,
      warnings: [],
    },
  });
  const outcome = await asOneUpdate(
    async () =>
      await agentx(argsOf(scope), {
        label: labelOf(scope),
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
    warnings: otherWarnings(plan, outcome),
    ...(outcome.exitCode !== EXIT_CODES.ok &&
    results.failed.some((f) => f.reason === undefined)
      ? { failure: failureOf(outcome) }
      : {}),
  }));
};
