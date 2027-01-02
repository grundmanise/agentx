// What an eval will take before it runs, by its runs on each side: from the evals this machine ran
// with the same agent, model and effort, else with the same agent, else from the defaults below.
import type { EvalEvent } from "#/cli/events.gen.ts";
import { finished, mean } from "#/screens/evals/scores.ts";

/** What one run takes, and grading one pair of runs, one of each side. */
interface Typical {
  cost?: number;
  ms: number;
  tokens: number;
}

const DEFAULTS: { run: Typical; grading: Typical } = {
  grading: { cost: 0.05, ms: 20_000, tokens: 20_000 },
  run: { cost: 0.09, ms: 30_000, tokens: 100_000 },
};

/** The agents whose command line tool says what a run cost. */
const SAYS_COST = new Set(["claude-code"]);

/** How many agent processes an eval runs at a time. */
const AT_A_TIME = 4;

export interface Estimate {
  /** In dollars; undefined for an agent that does not say what its runs cost. */
  cost?: number;
  ms: number;
  tokens: number;
}

export interface Setup {
  agent: string;
  effort: string;
  model: string;
}

const typicalOf = (usages: EvalEvent["grading"][]): Typical | undefined => {
  const ms = mean(usages.map((u) => u.duration_ms));
  const tokens = mean(usages.map((u) => u.tokens));
  if (ms === undefined || tokens === undefined) {
    return undefined;
  }
  return {
    cost: mean(usages.flatMap((u) => u.cost_usd ?? [])),
    ms,
    tokens,
  };
};

const typical = (evals: EvalEvent[], setup: Setup) => {
  const ofAgent = evals.filter(
    (e) => e.agent === setup.agent && e.confidence !== null
  );
  const same = ofAgent.filter(
    (e) => e.model === setup.model && e.effort === setup.effort
  );
  const past = same.length > 0 ? same : ofAgent;
  const run = typicalOf(
    past.flatMap((e) =>
      [...finished(e.with), ...finished(e.without)].map((r) => r.usage)
    )
  );
  // An eval's grading is of all its pairs.
  const grading = typicalOf(
    past.map(({ grading: { cost_usd: cost, duration_ms, tokens }, runs }) => ({
      cost_usd: cost === null ? null : cost / runs,
      duration_ms: duration_ms / runs,
      tokens: tokens / runs,
    }))
  );
  if (run !== undefined && grading !== undefined) {
    return { grading, run };
  }
  return SAYS_COST.has(setup.agent)
    ? DEFAULTS
    : {
        grading: { ...DEFAULTS.grading, cost: undefined },
        run: { ...DEFAULTS.run, cost: undefined },
      };
};

/** What an eval of `runs` runs on each side is likely to take. */
export const estimate = (
  evals: EvalEvent[],
  setup: Setup,
  runs: number
): Estimate => {
  const { run, grading } = typical(evals, setup);
  const total = (one: number, pair: number) => runs * (2 * one + pair);
  return {
    cost:
      run.cost === undefined || grading.cost === undefined
        ? undefined
        : total(run.cost, grading.cost),
    // The work shared by the processes, and the last pair, which some of them wait for.
    ms: total(run.ms, grading.ms) / AT_A_TIME + (run.ms + grading.ms) / 2,
    tokens: total(run.tokens, grading.tokens),
  };
};
