// Importing unmanaged skills in bulk: the run over the skills one plan covers (`import-plan.ts`),
// which the Unmanaged group's Import all and the Import all of Settings both start through the
// import dialog (`adopt-dialog.tsx`). It runs `skill import --all`, which takes every unmanaged
// skill the CLI can: the ones the Skills CLI and Skillshare recorded, from their source, and every
// other one with its files as they are. The run reports steps, not
// skills, and says how each skill ended only once it ends, so the dialog changes only between
// three phases: before the run, while it runs, and once every skill has an outcome. The dialog
// shows the result, so no toast does; the Activity log has the command line and how it ended.
//
// Folders dropped on the window first run `skill import --dry-run <folder>...` (`previewFolders`),
// which says what adding them would do and changes nothing: the dialog shows each skill it would
// add and each folder it would not, with why. Add runs `skill import <folder>...` over the skill
// folders it would add (`addFolders`), and the dialog follows that run as it follows Import all;
// Cancel forgets the drop.
import { create } from "zustand";

import { EXIT_CODES } from "#/cli/events.gen.ts";
import type { CliEvent } from "#/cli/events.gen.ts";
import { againRule, doctorRule, rewriteHint } from "#/lib/app-hint.ts";
import { homeFolder } from "#/lib/home-folder.ts";
import { noResultOf } from "#/lib/problem-text.ts";
import { folderPlan, previewPlan } from "#/screens/skills/dropped-folders.ts";
import { doneSkill, resultsOf } from "#/screens/skills/import-plan.ts";
import type { ImportPlan, Results } from "#/screens/skills/import-plan.ts";
import { asOneUpdate } from "#/store/feed.ts";
import { agentx, cancelCommand } from "#/store/runner.ts";
import type { Outcome } from "#/store/runner.ts";
import type { Problem } from "#/store/store.ts";

/** The run of the dialog. */
export interface ImportRun {
  /** The skills, as the dialog listed them when Import was pressed. */
  plan: ImportPlan;
  /**
   * For dropped folders, `previewing` while the CLI says what adding them would do, and
   * `previewed` once it said it, or failed to (`failure`). Then `running` until the run ends;
   * `ended` with every skill's outcome; `failed` with none.
   */
  phase: "previewing" | "previewed" | "running" | "ended" | "failed";
  /** The skills the run is done with: installed, or imported as they are. */
  done: ReadonlySet<string>;
  results?: Results;
  /** Why the run, or the preview of dropped folders, failed as a whole. */
  failure?: Problem;
  /** For folders dropped on the window: the folders, as dropped. */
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

/** The label of the command that says what adding dropped folders would do. */
const PREVIEW_LABEL = "preview folders";

/** Stops the run of the dialog, or the preview of dropped folders, if one runs. */
export const stopAdoptRun = () => {
  const { run } = useAdoptRun.getState();
  if (run?.phase === "running") {
    void cancelCommand(run.folders === undefined ? LABEL : FOLDERS_LABEL);
  } else if (run?.phase === "previewing") {
    void cancelCommand(PREVIEW_LABEL);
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

/** "Importing 2 of 38", or for dropped folders "Adding 2 of 3": the skills the run is done with. */
export const progressText = ({ done, folders, plan }: ImportRun) =>
  `${folders === undefined ? "Importing" : "Adding"} ${done.size} of ${plan.skills.length}`;

/** "Imported 35 of 38", or for dropped folders "Added 3 of 3". */
export const summaryText = ({ folders, plan, results }: ImportRun) =>
  `${folders === undefined ? "Imported" : "Added"} ${results?.imported.length ?? 0} of ${plan.skills.length}`;

const add = (set: ReadonlySet<string>, name: string) => new Set([...set, name]);

/** What the run says of a skill as it goes: once it is done with one, it counts. */
const followed = (run: ImportRun, event: CliEvent): ImportRun => {
  const name = doneSkill(run.plan.skills, event);
  return name === undefined || run.done.has(name)
    ? run
    : { ...run, done: add(run.done, name) };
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
 * Runs `args`, the import of the run that is `running`, and ends the run with how each skill went.
 * A run stopped, which closed the dialog, is forgotten. One the runner answered before it
 * reported a skill, as when another command holds the lock, goes back to `before`, so the dialog
 * is as it was and its button can run again.
 */
const runImport = async (
  args: readonly string[],
  label: string,
  before?: ImportRun
) => {
  const outcome = await asOneUpdate(
    async () =>
      await agentx(args, {
        label,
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
      useAdoptRun.setState({ run: before });
      return;
    }
    update((run) => ({ ...run, failure: failureOf(outcome), phase: "failed" }));
    return;
  }
  update((run) => {
    const results = resultsOf(run.plan, outcome);
    return {
      ...run,
      phase: "ended",
      results,
      ...(outcome.exitCode !== EXIT_CODES.ok &&
      results.failed.some((f) => f.reason === undefined)
        ? { failure: failureOf(outcome) }
        : {}),
    };
  });
};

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
  await runImport(["skill", "import", "--all"], LABEL);
};

/**
 * Asks the CLI what adding the folders `paths`, dropped on the window, would do, and shows it in
 * the dialog: `skill import --dry-run`, which changes nothing. A preview the runner answered
 * itself, or one stopped, is forgotten. False when it did not start, as another import runs.
 */
export const previewFolders = async (paths: readonly string[]) => {
  if (useAdoptRun.getState().run !== undefined) {
    return false;
  }
  const folders = [...new Set(paths)];
  const started: ImportRun = {
    done: new Set(),
    folders,
    phase: "previewing",
    plan: folderPlan(folders),
  };
  useAdoptRun.setState({ run: started });
  const [home, outcome] = await Promise.all([
    homeFolder(),
    agentx(["skill", "import", "--dry-run", ...folders], {
      label: PREVIEW_LABEL,
      ownFailure: true,
      sideEffect: false,
    }),
  ]);
  if (useAdoptRun.getState().run !== started) {
    return true;
  }
  const previewed = outcome.events.some((e) => e.type === "folder_import");
  if (outcome.cancelled || (!previewed && answeredByRunner(outcome))) {
    useAdoptRun.setState({ run: undefined });
    return true;
  }
  update((run) => ({
    ...run,
    phase: "previewed",
    plan: previewPlan(outcome.events, home),
    ...(previewed ? {} : { failure: failureOf(outcome) }),
  }));
  return true;
};

/**
 * Adds the skills the preview of dropped folders would add, in one run of
 * `skill import <folder>...` over their skill folders, which the dialog follows as it follows
 * Import all. A run the runner answered before it reported a skill goes back to the preview.
 */
export const addFolders = async () => {
  const previewed = useAdoptRun.getState().run;
  if (previewed?.phase !== "previewed" || previewed.plan.skills.length === 0) {
    return;
  }
  const folders = [
    ...new Set(previewed.plan.skills.map((s) => s.folder ?? s.name)),
  ];
  useAdoptRun.setState({ run: { ...previewed, phase: "running" } });
  await runImport(["skill", "import", ...folders], FOLDERS_LABEL, previewed);
};
