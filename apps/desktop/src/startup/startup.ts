// The launch sequence and the state of the startup layer. On launch the app resolves the CLI, runs
// `version` and `doctor` at the same time, then starts the serve child and waits for its first
// inventory, or for a problem it reports. Both commands run through serve, so the first of them
// starts its child; serve's own events count from the serve step on. The layer shows only when a
// check of the launch fails; manual mode, Run checks, shows them in a dialog instead
// (src/app/checks-dialog.tsx). After the launch, the checks run only when the user asks: a store
// problem shows a toast with Run checks. Until the checks pass, the panel shows the kept inventory
// under a frosted pane (src/store/launch-cache.ts), or, on a launch with none, that it loads. The only commands it runs are `version`, `doctor` and `serve`, and
// it asks the app where the terminal's `agentx` comes from: it changes nothing on disk.
import { create } from "zustand";

import { cliCommand } from "#/app/cli-command.ts";
import { EXIT_CODES } from "#/cli/events.gen.ts";
import type {
  CliEvent,
  DoctorEvent,
  InventoryEvent,
} from "#/cli/events.gen.ts";
import { resolveCli, run } from "#/cli/transport.ts";
import type { RefreshCompleteEvent, RunResult } from "#/cli/transport.ts";
import { notifyError } from "#/components/toast.tsx";
import type { ToastAction } from "#/components/toast.tsx";
import { doctorRule } from "#/lib/app-hint.ts";
import { noResultOf } from "#/lib/problem-text.ts";
import { readChecks } from "#/startup/checks.ts";
import type { Findings, Problem } from "#/startup/checks.ts";
import { connect, refresh, startServe } from "#/store/feed.ts";
import { keepLaunch, restoreLaunch } from "#/store/launch-cache.ts";
import { useAppStore } from "#/store/store.ts";
import type { ServeEnd, ServeError } from "#/store/store.ts";

/** How long a check may take before it fails. A launch normally takes well under a second. */
export const CHECK_DEADLINE_MS = 30_000;
const deadline = `${CHECK_DEADLINE_MS / 1000} seconds`;
/**
 * Since when (`Date.now()`) the sequence waits for what it waits for now: first the CLI, `version`
 * and `doctor`, then serve's first inventory. A check's deadline counts from then.
 */
export interface Step {
  startedAt: number;
}

export interface StartupState {
  /** Whether the layer shows. */
  open: boolean;
  /** The checks passed once: the screens show this machine as it is, and commands run. */
  ready: boolean;
  /**
   * The store holds the kept inventory: the screens mount before the checks pass, and no command
   * runs until they do.
   */
  cached: boolean;
  /**
   * "launch" shows the layer, which closes once the checks pass; "manual" shows the Run checks
   * dialog, which stays until Done.
   */
  mode: "launch" | "manual";
  running: boolean;
  /** What the running sequence waits for. */
  step: Step | undefined;
  /** The sequence runs again after a failure. */
  retrying: boolean;
  findings: Findings;
  /** What the last sequence found once it ended: a sequence that runs keeps it until its end. */
  settled: Findings;
}

/** The startup state. Outside React, getState() reads it and setState() changes it. */
export const useStartup = create<StartupState>()(() => ({
  cached: false,
  findings: {},
  mode: "launch",
  open: false,
  ready: false,
  retrying: false,
  // The launch sequence starts with the app.
  running: true,
  settled: {},
  step: undefined,
}));

const update = (patch: Partial<StartupState>) => {
  useStartup.setState(patch);
};

const problemOf = (events: CliEvent[], fallback: string): Problem => {
  const error = events.find((e) => e.type === "error");
  if (error === undefined) {
    return { message: fallback };
  }
  return error.hint === undefined
    ? { message: error.message }
    : { hint: error.hint, message: error.message };
};

type ServeOutcome = { inventory: InventoryEvent } | { error: Problem };

/**
 * What serve child `childId`, or a later one, has reported: its first inventory, a problem it
 * reported before that, or its end, if any is in. `ended` is a child that had already ended when
 * the wait began: not the answer, since the next child is. `reported` is a problem the last wait
 * already showed: not the answer either, since a Retry asks again.
 */
const outcomeOf = (
  childId: number,
  ended: ServeEnd | undefined,
  reported: ServeError | undefined
): ServeOutcome | undefined => {
  const { applied, inventory, serveEnd, serveError } = useAppStore.getState();
  const after = Math.max(childId, (ended?.childId ?? 0) + 1);
  if (
    applied !== undefined &&
    inventory !== undefined &&
    applied.childId >= after
  ) {
    return { inventory };
  }
  // Serve keeps running when it cannot scan or watch this machine, and says why.
  if (
    serveError !== undefined &&
    serveError !== reported &&
    serveError.childId >= childId
  ) {
    return { error: serveError.problem };
  }
  if (
    serveEnd !== undefined &&
    serveEnd !== ended &&
    serveEnd.childId >= childId
  ) {
    return { error: serveEnd.problem };
  }
  return undefined;
};

/**
 * Waits for serve child `childId`, or a later one, to write an inventory, to report a problem
 * other than `reported`, or to end, until the deadline. `rescanning`, the scan a Retry asked a
 * running child for, ends the wait too when it fails. A child that is only slow keeps running: a
 * Retry waits for it again.
 */
const serveOutcome = async (
  childId: number,
  reported: ServeError | undefined,
  rescanning: Promise<RefreshCompleteEvent | undefined> | undefined
): Promise<ServeOutcome> => {
  const ended = useAppStore.getState().serveEnd;
  let unsubscribe: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const outcomes = new ReadableStream<ServeOutcome>({
    start: (controller) => {
      const check = () => {
        const outcome = outcomeOf(childId, ended, reported);
        if (outcome !== undefined) {
          controller.enqueue(outcome);
        }
      };
      const failedScan = async () => {
        const answer = await rescanning;
        if (answer?.ok === false) {
          controller.enqueue({
            error: { message: answer.error ?? "the scan failed" },
          });
        }
      };
      unsubscribe = useAppStore.subscribe(check);
      timer = setTimeout(() => {
        controller.enqueue({
          error: {
            message: `agentx serve wrote no inventory in ${deadline}`,
          },
        });
      }, CHECK_DEADLINE_MS);
      check();
      void failedScan();
    },
  });
  try {
    const { value } = await outcomes.getReader().read();
    if (value === undefined) {
      throw new Error("serve's outcome stream closed empty");
    }
    return value;
  } finally {
    clearTimeout(timer);
    unsubscribe?.();
  }
};

/**
 * Runs a command as part of the sequence; a CLI that could not start, a run whose result is lost,
 * or one that did not finish by the deadline, is reported as a problem.
 */
const oneShot = async (
  args: string[]
): Promise<RunResult | { error: Problem }> => {
  const started = run(args, { deadlineMs: CHECK_DEADLINE_MS });
  try {
    const result = await started.result;
    const lost = noResultOf(result);
    if (lost !== undefined) {
      return { error: { message: lost } };
    }
    return result.timedOut
      ? {
          error: {
            message: `agentx ${args.join(" ")} did not finish in ${deadline}`,
          },
        }
      : result;
  } catch (error) {
    return { error: { message: String(error) } };
  }
};

// Each sequence gets a number; a later one makes the earlier one's findings stale.
let generation = 0;
/** The serve child the last serve step waited for. */
let waitedFor: number | undefined;

const sequence = async () => {
  generation += 1;
  const mine = generation;
  let findings: Findings = {};
  const found = (more: Findings) => {
    findings = { ...findings, ...more };
    if (mine === generation) {
      update({ findings });
    }
  };
  const nextStep = () => {
    if (mine === generation) {
      update({ step: { startedAt: Date.now() } });
    }
  };
  update({ findings, running: true });
  nextStep();
  try {
    const resolution = await resolveCli().catch(() => ({ path: null }));
    found({ cli: { path: resolution.path } });
    if (resolution.path === null) {
      return;
    }

    // They read the machine and none waits for another. A version that is known shows with
    // doctor's rows and the terminal's agentx, in one update: Settings shows the CLI's version and
    // git's as one line.
    nextStep();
    const versioning = oneShot(["version"]);
    const checking = oneShot(["doctor"]);
    const locating = cliCommand();
    const version = await versioning;
    if ("error" in version) {
      found({ version });
      return;
    }
    const cliVersion = version.events.find((e) => e.type === "version");
    if (version.exitCode !== EXIT_CODES.ok || cliVersion === undefined) {
      found({
        version: {
          error: problemOf(
            version.events,
            `agentx version exited with code ${version.exitCode}`
          ),
        },
      });
      return;
    }
    const known = { cliVersion: cliVersion.cli_version };
    const terminal = await locating;

    const doctor = await checking;
    if ("error" in doctor) {
      found({
        doctor: { error: doctor.error, exitCode: null, rows: [] },
        terminal,
        version: known,
      });
      return;
    }
    const rows = doctor.events.filter(
      (e): e is DoctorEvent => e.type === "doctor"
    );
    // Doctor exits 2 or 8 with a failed row, which the checks show; any other exit but 0 is a
    // doctor that could not check.
    found({
      doctor: {
        exitCode: doctor.exitCode,
        rows,
        ...(doctor.exitCode === EXIT_CODES.ok
          ? {}
          : {
              error: problemOf(
                doctor.events,
                `agentx doctor exited with code ${doctor.exitCode}`
              ),
            }),
      },
      terminal,
      version: known,
    });
    if (readChecks(findings, false).failure !== undefined) {
      return;
    }

    nextStep();
    // A problem the child the last step waited for reported is the one a Retry asks about again.
    // Any other is new: serve holds its lines until it is started, and passes them on as it starts.
    const { serveError } = useAppStore.getState();
    const reported = serveError?.childId === waitedFor ? serveError : undefined;
    let childId: number;
    try {
      childId = await startServe();
    } catch (error) {
      found({ serve: { error: { message: String(error) } } });
      return;
    }
    // A Retry asks a child that still runs with no inventory to scan again: one that could not
    // scan reports its problem once, and scans again only when something changes.
    const again =
      childId === waitedFor &&
      useAppStore.getState().applied?.childId !== childId;
    waitedFor = childId;
    found({
      serve: await serveOutcome(
        childId,
        reported,
        again ? refresh() : undefined
      ),
    });
  } finally {
    if (mine === generation) {
      const { passed } = readChecks(findings, false);
      update({
        // A failure shows the layer, or the dialog in manual mode; a pass closes the layer at once.
        open: !passed || useStartup.getState().mode === "manual",
        ready: useStartup.getState().ready || passed,
        retrying: false,
        running: false,
        settled: findings,
        step: undefined,
      });
      if (passed) {
        keepLaunch();
      }
    }
  }
};

/**
 * Opens the Run checks dialog and runs the checks: Settings › Run checks and a store problem's
 * toast. After the launch, nothing else opens the checks.
 */
export const runChecks = () => {
  update({ mode: "manual", open: true });
  void sequence();
};

/** Run checks, on the toast of a store problem. */
export const runChecksAction: ToastAction = {
  label: "Run checks",
  onClick: runChecks,
  track: "toast.run-checks",
};

/**
 * A store problem serve reported after the launch: a toast with Run checks. Doctor's hint is left
 * out, since the action does what it says. While the checks run or show, they report it.
 */
const storeLost = (problem: Problem) => {
  const { open, running } = useStartup.getState();
  if (open || running) {
    return;
  }
  const hint =
    problem.hint === undefined || doctorRule.cli.test(problem.hint)
      ? {}
      : { hint: problem.hint };
  notifyError({
    ...hint,
    action: runChecksAction,
    lasting: true,
    message: problem.message,
  });
};

/** Shows a toast whenever serve reports a `store` error. */
const listen = () => {
  useAppStore.subscribe(({ serveError }, previous) => {
    if (serveError !== previous.serveError && serveError?.code === "store") {
      storeLost(serveError.problem);
    }
  });
};

/**
 * Fills the store with the kept inventory, if there is one, so that the screens mount with the
 * first render. Called once, before that render.
 */
export const showKept = () => {
  if (restoreLaunch()) {
    update({ cached: true });
  }
};

/**
 * Waits for the checks while the screens show the kept inventory: a read a screen starts as it
 * mounts under the frosted pane runs once they pass, however long that takes. A check that fails
 * keeps it waiting, until a Retry passes.
 */
export const checksPass = async (): Promise<void> => {
  const { cached, ready } = useStartup.getState();
  if (ready || !cached) {
    return;
  }
  let unsubscribe: (() => void) | undefined;
  const passed = new ReadableStream<true>({
    start: (controller) => {
      unsubscribe = useStartup.subscribe((state) => {
        if (state.ready) {
          controller.enqueue(true);
        }
      });
    },
  });
  try {
    await passed.getReader().read();
  } finally {
    unsubscribe?.();
  }
};

let launched = false;

/** Listens to the CLI, then runs the launch sequence: once, when the app starts. */
export const launch = () => {
  if (!launched) {
    launched = true;
    void (async () => {
      await connect();
      listen();
      await sequence();
    })();
  }
};

/** Retry: runs the whole sequence again. */
export const retry = () => {
  update({ retrying: true });
  void sequence();
};

/** Closes the Run checks dialog: a check that fails later shows the layer. */
export const closeChecks = () => {
  update({ mode: "launch", open: false });
};
