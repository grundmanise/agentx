// How the Evals screen words what an eval measured: the scores, their difference and how sure it
// is, and the time, tokens and cost of its runs.
import type { EvalEvent, EvalRun, EvalSide } from "#/cli/events.gen.ts";

/** A score of the CLI's, 0 to 1, as the points the app shows, 0 to 100. */
export const points = (score: number) => Math.round(score * 100);

/** The points the skill adds; undefined until both sides have a score. */
export const difference = ({
  with: on,
  without: off,
}: Pick<EvalEvent, "with" | "without">) =>
  on.score === null || off.score === null
    ? undefined
    : points(on.score) - points(off.score);

/** A difference with its sign: "+38", "−12", "0". */
export const signed = (n: number) => {
  if (n === 0) {
    return "0";
  }
  return n > 0 ? `+${n}` : `−${-n}`;
};

/** From how much confidence on a difference takes a colour. */
const SURE = 0.8;

export type Tone = "better" | "worse" | "unsure";

export const toneOf = (
  result: Pick<EvalEvent, "confidence" | "with" | "without">
): Tone => {
  const by = difference(result) ?? 0;
  if (by === 0 || (result.confidence ?? 0) < SURE) {
    return "unsure";
  }
  return by > 0 ? "better" : "worse";
};

export const percent = (share: number) => `${Math.round(share * 100)}%`;

const SECOND = 1000;
const MINUTE = 60;

/** A time in seconds, and past a minute in minutes: "48 s", "2 min", "2 min 10 s". */
export const duration = (ms: number) => {
  const seconds = Math.max(1, Math.round(ms / SECOND));
  if (seconds < MINUTE) {
    return `${seconds} s`;
  }
  const minutes = `${Math.floor(seconds / MINUTE)} min`;
  const rest = seconds % MINUTE;
  return rest === 0 ? minutes : `${minutes} ${rest} s`;
};

/** An estimated time, its unit apart: 45 "s", 2.4 "min", 12 "min". */
export const roughly = (ms: number) => {
  const minutes = ms / SECOND / MINUTE;
  return minutes < 1
    ? { unit: "s", value: String(Math.round(ms / SECOND)) }
    : { unit: "min", value: minutes.toFixed(minutes < 10 ? 1 : 0) };
};

const THOUSAND = 1000;

export const tokenCount = (tokens: number) => {
  const n = Math.round(tokens);
  if (n < THOUSAND) {
    return String(n);
  }
  return n < THOUSAND * THOUSAND
    ? `${(n / THOUSAND).toFixed(n < 100 * THOUSAND ? 1 : 0)}k`
    : `${(n / THOUSAND / THOUSAND).toFixed(1)}M`;
};

export const dollars = (usd: number) =>
  usd > 0 && usd < 0.01 ? "<$0.01" : `$${usd.toFixed(2)}`;

export const mean = (values: number[]) =>
  values.length === 0
    ? undefined
    : values.reduce((sum, v) => sum + v, 0) / values.length;

/** The runs of a side that gave an answer. */
export const finished = (side: EvalSide): EvalRun[] =>
  side.runs.filter((run) => run.state === "done");

/** The mean cost of `runs`; undefined when the agent gives none. */
export const meanCost = (runs: EvalRun[]) =>
  mean(runs.flatMap((run) => run.usage.cost_usd ?? []));

/** How many of a side's runs passed the check at `index`. */
export const passes = (side: EvalSide, index: number) =>
  finished(side).filter((run) => run.results[index]?.passed).length;
