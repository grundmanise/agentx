import assert from "node:assert/strict";
import { test } from "node:test";

import type { EvalEvent, EvalSide } from "#/cli/events.gen.ts";

import { estimate } from "./estimate.ts";

const setup = { agent: "claude-code", effort: "", model: "opus" };

/** A side of one run that took `cost` dollars, a minute and 1000 tokens. */
const side = (cost: number): EvalSide => ({
  runs: [
    {
      results: [],
      score: 1,
      skill_used: false,
      state: "done",
      usage: { cost_usd: cost, duration_ms: 60_000, tokens: 1000 },
    },
  ],
  score: 1,
  skill_used: 0,
});

const past = (model: string, cost: number): EvalEvent => ({
  ...setup,
  checks: [],
  confidence: 0.5,
  duration_ms: 80_000,
  folder: "",
  grading: { cost_usd: 0.1, duration_ms: 20_000, tokens: 500 },
  id: model,
  model,
  model_used: model,
  prompt: "Write the release notes",
  runs: 1,
  schema_version: 1,
  selector: "release-notes",
  skill: "release-notes",
  started_at: "2026-12-30T14:02:00Z",
  type: "eval",
  with: side(cost),
  without: side(cost),
});

const cost = (evals: EvalEvent[], of = setup) =>
  estimate(evals, of, 1).cost?.toFixed(2);

test("estimates from the evals of the same setup, else of the agent, else from the defaults", () => {
  const evals = [past("opus", 0.2), past("sonnet", 0.4)];
  assert.equal(cost(evals), "0.50");
  assert.equal(cost(evals, { ...setup, effort: "high" }), "0.70");
  assert.equal(cost([]), "0.23");
});

test("has no cost for an agent that does not say it", () => {
  const { cost: none, tokens } = estimate([], { ...setup, agent: "codex" }, 1);
  assert.equal(none, undefined);
  assert.equal(tokens, 220_000);
});

test("takes more with each run", () => {
  const two = estimate([], setup, 2);
  const three = estimate([], setup, 3);
  assert.ok(three.ms > two.ms);
  assert.ok(three.tokens > two.tokens);
});
