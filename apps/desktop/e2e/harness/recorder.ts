// What a real serve sent a page of the serve suite, recorded as a fixture the mocked suite loads in
// place of hand-written events. A test opts in with `test.use({ recordAs: "<name>" })`; with
// RECORD_FIXTURES set, it writes e2e/fixtures/recorded/<name>.ts in Chromium: every run the page
// asked for with its events, logs and exit code, serve's own events (the last inventory of them),
// and serve's answers to listing requests. The home's path is /home/me there, as in the mocked
// suite.
//
//   RECORD_FIXTURES=1 pnpm test:serve --project=chromium e2e/serve/install-and-remove.spec.ts
//
// A fixture is typed by the generated event types (src/cli/events.gen.ts) with every field the CLI
// writes, so `pnpm check` fails when the CLI adds a field, drops one, or renames one, and a mocked
// test that loads it fills in nothing.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Page, TestInfo } from "@playwright/test";

import type {
  CliEvent,
  ListingMethodResult,
  LogEvent,
} from "#/cli/events.gen.ts";

/** One command line the page ran, as serve answered it. */
export interface RecordedRun {
  /** The arguments, with the --json serve adds. */
  args: string[];
  events: CliEvent[];
  logs: LogEvent[];
  exit_code: number | null;
}

export interface Recording {
  runs: RecordedRun[];
  /** The events of serve's own: its last inventory, and everything else it sent. */
  serve: CliEvent[];
  listings: ListingMethodResult[];
}

/** The run of a recording whose arguments start with `words`. */
export const recordedRun = (
  recording: Recording,
  ...words: string[]
): RecordedRun => {
  const run = recording.runs.find((r) =>
    words.every((word, i) => r.args[i] === word)
  );
  if (run === undefined) {
    throw new Error(`the recording has no run of ${words.join(" ")}`);
  }
  return run;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** An event is recorded as serve sent it; the type check of the fixture says whether it fits. */
const isEvent = (value: unknown): value is CliEvent & LogEvent =>
  isObject(value) && typeof value.type === "string";

const isListing = (value: unknown): value is ListingMethodResult =>
  isObject(value) && Array.isArray(value.skills);

const parse = (payload: string | Buffer): Record<string, unknown> => {
  try {
    const message: unknown = JSON.parse(String(payload));
    return isObject(message) ? message : {};
  } catch {
    return {};
  }
};

/** Records every frame between the page and serve from now on; the recording so far, when called. */
export const recordServe = (page: Page): (() => Recording) => {
  const runs = new Map<unknown, RecordedRun>();
  const listingIds = new Set<unknown>();
  const recording: Recording = { listings: [], runs: [], serve: [] };
  page.on("websocket", (ws) => {
    ws.on("framesent", ({ payload }) => {
      const { id, method, params } = parse(payload);
      if (method === "run" && isObject(params) && Array.isArray(params.args)) {
        const run: RecordedRun = {
          args: [...params.args.map(String), "--json"],
          events: [],
          exit_code: null,
          logs: [],
        };
        runs.set(id, run);
        recording.runs.push(run);
      } else if (method === "listing") {
        listingIds.add(id);
      }
    });
    ws.on("framereceived", ({ payload }) => {
      const { id, method, params, result } = parse(payload);
      if (method === "event" && isObject(params) && isEvent(params.event)) {
        const { event } = params;
        const run = runs.get(params.id);
        if (params.id === undefined && params.stream === "stdout") {
          recording.serve.push(event);
        } else if (run !== undefined && params.stream === "stdout") {
          run.events.push(event);
        } else if (run !== undefined) {
          run.logs.push(event);
        }
      } else if (isObject(result) && runs.has(id)) {
        const run = runs.get(id);
        if (run !== undefined) {
          run.exit_code =
            typeof result.exit_code === "number" ? result.exit_code : null;
        }
      } else if (isListing(result) && listingIds.has(id)) {
        recording.listings.push(result);
      }
    });
  });
  return () => recording;
};

/** The value with each object's keys in order, as the lint wants them in a fixture. */
const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(sorted);
  }
  if (isObject(value)) {
    const keys = Object.keys(value);
    keys.sort();
    return Object.fromEntries(keys.map((key) => [key, sorted(value[key])]));
  }
  return value;
};

/** The serve events kept: the last inventory, and every other event. */
const kept = (events: CliEvent[]): CliEvent[] => {
  let last: CliEvent | undefined;
  for (const event of events) {
    if (event.type === "inventory") {
      last = event;
    }
  }
  return events.filter((e) => e.type !== "inventory" || e === last);
};

const appDir = path.join(import.meta.dirname, "..", "..");

/** Writes the recording of a test as e2e/fixtures/recorded/<name>.ts, with `home` as /home/me. */
export const writeRecording = (
  testInfo: TestInfo,
  name: string,
  recording: Recording,
  { home, remotes }: { home: string; remotes: string }
) => {
  const spec = path.basename(testInfo.file, ".spec.ts");
  const file = path.join(appDir, "e2e", "fixtures", "recorded", `${name}.ts`);
  const json = JSON.stringify(
    sorted({ ...recording, serve: kept(recording.serve) }),
    null,
    2
  )
    .replaceAll(remotes, "/srv/remotes")
    .replaceAll(home, "/home/me");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(
    file,
    [
      `// What serve sent the page in e2e/serve/${spec}.spec.ts. Generated: do not edit. To record it`,
      "// again, run in apps/desktop:",
      `//   RECORD_FIXTURES=1 pnpm test:serve --project=chromium e2e/serve/${spec}.spec.ts`,
      'import type { Recording } from "../../harness/recorder.ts";',
      "",
      `export const recording = ${json} satisfies Recording;`,
      "",
    ].join("\n")
  );
  spawnSync(path.join(appDir, "node_modules", ".bin", "oxfmt"), [file], {
    cwd: appDir,
  });
};
