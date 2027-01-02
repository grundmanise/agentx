// The evals, the agents that can run one, the form of a new one and the eval that runs. They live
// outside the screen, so an eval runs on while another screen shows. Each comes from the `eval`
// commands: the inventory holds none of it.
import { create } from "zustand";

import { EVALS_PATH } from "#/app/screens.ts";
import type {
  CliEvent,
  EvalAgentEvent,
  EvalEvent,
  EvalRunEvent,
  EvalSideName,
} from "#/cli/events.gen.ts";
import { currentRoute, navigateTo } from "#/lib/navigate.ts";
import { openEval, openNewEval } from "#/screens/evals/open.ts";
import type { EvalSkill } from "#/screens/evals/skills.ts";
import { shortSource } from "#/screens/skills/projection.ts";
import { checksPass } from "#/startup/startup.ts";
import { agentx, cancelCommand } from "#/store/runner.ts";

/** What the New eval form holds. */
export interface Draft {
  skill?: EvalSkill;
  prompt: string;
  /** What a good answer has, one per line. */
  checks: string;
  /** The agent's id; undefined until one is picked, which stands for the first that can run. */
  agent?: string;
  /** The model's id; undefined for the agent's first. */
  model?: string;
  /** "" for the model's own. */
  effort: string;
  runs: number;
  /** "" for an empty folder. */
  folder: string;
}

/** The eval that runs: what it was asked, and the last state of each run so far. */
export interface RunningEval {
  eval: EvalEvent;
  runs: Partial<Record<string, EvalRunEvent>>;
}

interface EvalsState {
  /** Undefined until they were read. */
  evals?: EvalEvent[];
  agents?: EvalAgentEvent[];
  /** The confidence to expect by the number of runs, from 1 up. */
  confidence: number[];
  /** The evals read with the answers of their runs, by id. */
  read: Partial<Record<string, EvalEvent>>;
  draft: Draft;
  running?: RunningEval;
}

const DEFAULT_RUNS = 3;

const emptyDraft: Draft = {
  checks: "",
  effort: "",
  folder: "",
  prompt: "",
  runs: DEFAULT_RUNS,
};

export const useEvals = create<EvalsState>()(() => ({
  confidence: [],
  draft: emptyDraft,
  read: {},
}));

export const changeDraft = (change: Partial<Draft>) => {
  useEvals.setState(({ draft }) => ({ draft: { ...draft, ...change } }));
};

/** Fills the form with what `result` was asked, to run it again. */
export const againDraft = (result: EvalEvent) => {
  const { selector, skill, source } = result;
  changeDraft({
    agent: result.agent,
    checks: result.checks
      .filter((c) => c.given)
      .map((c) => c.text)
      .join("\n"),
    effort: result.effort,
    folder: result.folder,
    model: result.model,
    prompt: result.prompt,
    runs: result.runs,
    skill: {
      arg: selector,
      key: source === undefined ? selector : `${source} ${selector}`,
      name: skill,
      origin: source === undefined ? "" : shortSource(source),
      ...(source === undefined ? {} : { source }),
    },
  });
};

/** The checks of a draft, one per line that says something. */
export const checksOf = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

/** Names a run of the eval that runs. */
export const runKey = (side: EvalSideName, run: number) => `${side} ${run}`;

/** Reads the evals of this machine, newest first. */
const loadEvals = async (): Promise<void> => {
  const { evals } = useEvals.getState();
  const { events, exitCode } = await agentx(["eval", "list"], {
    label: "eval list",
    sideEffect: false,
  });
  if (exitCode !== 0) {
    return;
  }
  // An eval that ended or was removed meanwhile may not be as this list has it.
  if (useEvals.getState().evals === evals) {
    useEvals.setState({ evals: events.filter((e) => e.type === "eval") });
  } else {
    await loadEvals();
  }
};

/** Reads the agents that can run an eval, with their models. */
const loadAgents = async () => {
  const { events, exitCode } = await agentx(["eval", "agents"], {
    label: "eval agents",
    sideEffect: false,
  });
  if (exitCode === 0) {
    useEvals.setState({
      agents: events.filter((e) => e.type === "eval_agent"),
      confidence:
        events.find((e) => e.type === "eval_confidence")?.confidence ?? [],
    });
  }
};

/** Reads what the screen shows, each time it shows: the command line can change it too. */
export const loadScreen = async () => {
  await checksPass();
  await Promise.all([loadEvals(), loadAgents()]);
};

/** Reads an eval with the answers of its runs, once. */
export const loadEval = async (id: string) => {
  if (useEvals.getState().read[id] !== undefined) {
    return;
  }
  const { events } = await agentx(["eval", "show", id], {
    label: `eval show ${id}`,
    sideEffect: false,
  });
  const event = events.find((e) => e.type === "eval");
  if (event !== undefined) {
    useEvals.setState((s) => ({ read: { ...s.read, [id]: event } }));
  }
};

/** The label of the eval that runs. */
export const RUN_LABEL = "eval run";

/** Whether the Evals screen shows. */
const screenShows = () => {
  const { pathname } = currentRoute();
  return pathname === EVALS_PATH || pathname.startsWith(`${EVALS_PATH}/`);
};

const routeIs = (id: string) =>
  currentRoute().pathname === `${EVALS_PATH}/${encodeURIComponent(id)}`;

/** `eval run` with what the form holds. */
export const runArgs = (
  draft: Draft & { skill: EvalSkill },
  setup: { agent: string; model: string; effort: string }
) => [
  "eval",
  "run",
  draft.skill.arg,
  ...(draft.skill.source === undefined
    ? []
    : [`--source=${draft.skill.source}`]),
  `--prompt=${draft.prompt.trim()}`,
  ...checksOf(draft.checks).map((check) => `--check=${check}`),
  ...(draft.folder === "" ? [] : [`--folder=${draft.folder}`]),
  `--agent=${setup.agent}`,
  ...(setup.model === "" ? [] : [`--model=${setup.model}`]),
  ...(setup.effort === "" ? [] : [`--effort=${setup.effort}`]),
  `--runs=${draft.runs}`,
];

/** Keeps what `eval run` says: the eval as it starts, each run's state, and the result. */
const follow = (event: CliEvent) => {
  if (event.type === "eval_run") {
    useEvals.setState(({ running }) =>
      running === undefined
        ? {}
        : {
            running: {
              ...running,
              runs: { ...running.runs, [runKey(event.side, event.run)]: event },
            },
          }
    );
  } else if (event.type === "eval") {
    if (useEvals.getState().running === undefined) {
      useEvals.setState({ running: { eval: event, runs: {} } });
      if (screenShows()) {
        openEval(event.id);
      }
    } else {
      useEvals.setState(({ evals = [], read }) => ({
        evals: [event, ...evals.filter((e) => e.id !== event.id)],
        read: { ...read, [event.id]: event },
        running: undefined,
      }));
    }
  }
};

/** Runs an eval. Its page opens once it started; one that ends with no result opens the form again. */
export const startEval = async (args: string[], skill: string) => {
  await agentx(args, {
    action: () => {
      const id = useEvals.getState().evals?.[0]?.id;
      return id === undefined
        ? undefined
        : {
            label: "Open",
            onClick: () => {
              openEval(id);
            },
            track: "evals.toast-open",
          };
    },
    label: RUN_LABEL,
    onEvent: follow,
    sideEffect: false,
    // The page shows the result; elsewhere, a toast says it is there.
    success: () => (screenShows() ? undefined : `${skill} eval finished`),
  });
  const { running } = useEvals.getState();
  if (running !== undefined) {
    useEvals.setState({ running: undefined });
    if (routeIs(running.eval.id)) {
      openNewEval({ replace: true });
    }
  }
};

export const stopEval = async () => {
  await cancelCommand(RUN_LABEL);
};

export const removeLabel = (id: string) => `eval remove ${id}`;

/** Removes an eval; its page gives way to the newest one left. */
export const removeEval = async (id: string) => {
  const { exitCode } = await agentx(["eval", "remove", id], {
    label: removeLabel(id),
    sideEffect: false,
    success: "Eval removed",
  });
  if (exitCode !== 0) {
    return;
  }
  useEvals.setState(({ evals = [] }) => ({
    evals: evals.filter((e) => e.id !== id),
  }));
  if (routeIs(id)) {
    navigateTo(EVALS_PATH, { replace: true });
  }
};
