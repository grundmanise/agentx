// The machine the Evals tests run against: a skill of this machine, one of a source that is not
// installed, the agents that can run an eval, and what `eval run` emits as it goes.
import type {
  EvalCheck,
  EvalEvent,
  EvalRun,
  EvalRunEvent,
  EvalSide,
} from "#/cli/events.gen.ts";

import {
  configuration,
  libraryPath,
  occurrenceAt,
  skillNode,
} from "../harness/cli.ts";
import type { InlineEvent } from "../harness/cli.ts";

export const SOURCE_URL = "https://github.com/acme/skills.git";

const librarySkill = (name: string, description: string) => ({
  entry: {
    content_hash: `hash-${name}`,
    kind: "managed" as const,
    name,
    placements: [],
  },
  node: skillNode(`skill:${name}`, name, { kind: "own" }, description, [
    occurrenceAt(`${libraryPath}/${name}`, `hash-${name}`),
  ]),
});

const installed = [
  librarySkill("release-notes", "Write release notes people can read"),
  librarySkill("review", "Review a change for bugs"),
];

/** Serve's first inventory of that machine. */
export const inventory = {
  configurations: [
    configuration("claude-code", { name: "Claude Code" }),
    configuration("codex", { name: "Codex" }),
  ],
  library: installed.map((s) => s.entry),
  scan_counter: 1,
  skills: installed.map((s) => s.node),
  sources: [{ commit: "4e1c9aa", id: "source-1", skills: 1, url: SOURCE_URL }],
  type: "inventory",
} satisfies InlineEvent;

/** The skills of its source, none of them installed. */
export const listing = [
  {
    description: "Design a page",
    name: "frontend-design",
    subpath: "skills/frontend-design",
    tree: "tree-1",
  },
];

/** What `eval agents` emits: Claude Code can run, Codex is not installed. */
export const agents: InlineEvent[] = [
  {
    agent: "claude-code",
    models: [
      { efforts: ["low", "medium", "high"], id: "opus", label: "Opus" },
      { efforts: ["low", "medium", "high"], id: "sonnet", label: "Sonnet" },
    ],
    type: "eval_agent",
  },
  { agent: "codex", models: [], reason: "not_installed", type: "eval_agent" },
  {
    confidence: [0.61, 0.69, 0.74, 0.78, 0.81, 0.84, 0.86, 0.88, 0.9, 0.91],
    type: "eval_confidence",
    with: 0.8,
    without: 0.5,
  },
];

const mean = (values: number[]) =>
  values.reduce((sum, v) => sum + v, 0) / values.length;

/** A graded run: which checks it passed, what it took and what it answered. */
const run = (
  passed: boolean[],
  evidence: string[],
  overrides: Partial<EvalRun> = {}
): EvalRun => ({
  results: passed.map((ok, i) => ({ evidence: evidence[i] ?? "", passed: ok })),
  score: mean(passed.map(Number)),
  skill_used: false,
  state: "done",
  usage: { cost_usd: 0.08, duration_ms: 31_000, tokens: 14_900 },
  ...overrides,
});

const side = (runs: EvalRun[]): EvalSide => ({
  runs,
  score: mean(runs.flatMap((r) => r.score ?? [])),
  skill_used: runs.filter((r) => r.skill_used).length,
});

const checks: EvalCheck[] = [
  { given: true, text: "Grouped by what users notice" },
  { given: true, text: "No internal changes" },
  { given: true, text: "No commit prefixes" },
  { given: true, text: "Short lines" },
];

const onDiff = `diff --git a/CHANGELOG.md b/CHANGELOG.md
index 1a2b3c4..5d6e7f8 100644
--- a/CHANGELOG.md
+++ b/CHANGELOG.md
@@ -1,3 +1,13 @@
 # Changelog
 
+## v1.5
+
+### New
+- Pay with a saved card at checkout
+- Filter orders by date
+
+### Fixed
+- The cart keeps its items after signing in
+
 ## v1.4
`;

const offDiff = `diff --git a/CHANGELOG.md b/CHANGELOG.md
index 1a2b3c4..9a8b7c6 100644
--- a/CHANGELOG.md
+++ b/CHANGELOG.md
@@ -1,3 +1,10 @@
 # Changelog
 
+## v1.5
+
+- feat(checkout): saved cards (#212)
+- feat(orders): date filter (#219)
+- fix(cart): merge guest cart (#221)
+- chore: bump vite to 8.1 (#222)
+
 ## v1.4
`;

const onRun = (all: boolean, ms: number) =>
  run(
    [true, all, true, true],
    [
      "New and Fixed sections",
      all ? "Leaves out the 4 chores and refactors" : "Lists the Vite update",
      "None left",
      "The longest line has 9 words",
    ],
    {
      answer:
        "I added the v1.5 notes to CHANGELOG.md.\n\nThey cover 2 new features and 1 fix. I left out 4 internal changes.",
      diff: onDiff,
      skill_used: true,
      usage: { cost_usd: 0.11, duration_ms: ms, tokens: 21_400 },
    }
  );

const offRun = (short: boolean, grouped: boolean, ms: number) =>
  run(
    [grouped, false, false, short],
    [
      grouped ? "Splits features and fixes" : "One flat list",
      "Includes a Vite update and a refactor",
      "feat(checkout): saved cards",
      short ? "The longest line has 6 words" : "One line has 31 words",
    ],
    {
      answer:
        "Done. I read the commits since v1.4 and wrote a v1.5 section with all 6 of them.",
      diff: offDiff,
      usage: { cost_usd: 0.08, duration_ms: ms, tokens: 14_900 },
    }
  );

/** An eval with its answers, as `eval show` and the end of `eval run` give it. */
export const releaseNotes: EvalEvent = {
  agent: "claude-code",
  checks,
  confidence: 0.91,
  duration_ms: 142_000,
  effort: "medium",
  folder: "/home/me/Code/shop",
  grading: { cost_usd: 0.12, duration_ms: 54_000, tokens: 40_000 },
  id: "eval-1",
  model: "opus",
  model_used: "claude-opus-5-6",
  prompt: "Write the release notes for everything merged since v1.4",
  runs: 3,
  schema_version: 10,
  selector: "release-notes",
  skill: "release-notes",
  started_at: "2026-12-30T14:02:00Z",
  type: "eval",
  with: side([onRun(true, 48_000), onRun(true, 51_000), onRun(false, 45_000)]),
  without: side([
    offRun(true, false, 30_000),
    offRun(false, true, 33_000),
    offRun(true, true, 31_000),
  ]),
};

/** An eval of a skill of a source that made the answers worse. */
export const frontendDesign: EvalEvent = {
  ...releaseNotes,
  checks: [
    { given: false, text: "Shows three plans" },
    { given: false, text: "Each plan has a price and a button" },
  ],
  confidence: 0.97,
  folder: "",
  id: "eval-2",
  model: "sonnet",
  model_used: "claude-sonnet-5-6",
  prompt: "Build a pricing page with three plans",
  selector: "frontend-design",
  skill: "frontend-design",
  source: SOURCE_URL,
  started_at: "2026-12-28T09:40:00Z",
  with: side(
    [true, false, false].map((used) =>
      run([false, false], ["One plan card", "No button"], {
        answer: "index.html has a full-width hero, one plan and a quote.",
        skill_used: used,
      })
    )
  ),
  without: side(
    [true, true, false].map((both) =>
      run([true, both], ["Free, Team and Scale", "One per plan"], {
        answer: "index.html has three plan cards side by side.",
      })
    )
  ),
};

/** An eval that changed nothing: its skill was never read. */
export const review: EvalEvent = {
  ...releaseNotes,
  checks: [
    { given: false, text: "Finds the off by one in the page count" },
    { given: false, text: "Names the file and line of each bug" },
  ],
  confidence: 0.5,
  id: "eval-3",
  prompt: "Review the changes on this branch",
  selector: "review",
  skill: "review",
  started_at: "2026-12-27T18:20:00Z",
  with: side(
    [1, 2, 3].map(() =>
      run([true, true], ["orders.ts line 88", "Both bugs have one"], {
        answer: "I found two problems.",
      })
    )
  ),
  without: side(
    [1, 2, 3].map(() =>
      run([true, true], ["orders.ts line 88", "Both bugs have one"], {
        answer: "I found two problems.",
      })
    )
  ),
};

const bare = (s: EvalSide): EvalSide => ({
  ...s,
  runs: s.runs.map((r) => ({ ...r, answer: undefined, diff: undefined })),
});

/** An eval as `eval list` gives it, without the answers of its runs. */
export const listed = (event: EvalEvent): EvalEvent => ({
  ...event,
  with: bare(event.with),
  without: bare(event.without),
});

/** An eval as `eval run` emits it first. */
export const started = (event: EvalEvent): EvalEvent => ({
  ...event,
  confidence: null,
  with: { runs: [], score: null, skill_used: 0 },
  without: { runs: [], score: null, skill_used: 0 },
});

/** The states the runs of `event` go through, pair after pair. */
export const runStates = (event: EvalEvent): EvalRunEvent[] => {
  const say = (
    name: "with" | "without",
    at: number,
    state: EvalRunEvent["state"]
  ): EvalRunEvent => {
    const graded = event[name].runs[at];
    return {
      duration_ms: state === "running" ? 0 : (graded?.usage.duration_ms ?? 0),
      id: event.id,
      run: at + 1,
      schema_version: event.schema_version,
      score: state === "done" ? (graded?.score ?? null) : null,
      side: name,
      state,
      type: "eval_run",
    };
  };
  return Array.from({ length: event.runs }, (_, at) => at).flatMap((at) => [
    say("with", at, "running"),
    say("without", at, "running"),
    say("without", at, "grading"),
    say("with", at, "grading"),
    say("without", at, "done"),
    say("with", at, "done"),
  ]);
};
