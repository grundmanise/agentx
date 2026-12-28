// What the activity log keeps of a command (src/store/activity-log.ts), as tables over its pure
// functions: the credentials it replaces, the fields it leaves out, how it quotes a command line,
// what it keeps of a failed command, and how many lines it holds. No page: the module runs here,
// as the app runs it.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { CliEvent, LogEvent } from "#/cli/events.gen.ts";
import {
  commandLine,
  eventLine,
  LINE_LIMIT,
  logCommandEnd,
  logCommandStart,
  redact,
  useActivityLog,
} from "#/store/activity-log.ts";

test("a URL's credentials are replaced: its user and password, and its query parameters that name one", () => {
  const cases: [string, string][] = [
    ["https://me:s3cret@host.example/acme", "https://***@host.example/acme"],
    [
      "https://host.example/acme?access_token=abc123&ref=main",
      "https://host.example/acme?access_token=***&ref=main",
    ],
    [
      "cannot fetch https://host.example/r.git?private_token=abc&x=1#main: denied",
      "cannot fetch https://host.example/r.git?private_token=***&x=1#main: denied",
    ],
    ["https://h.example/r?password=p%40ss", "https://h.example/r?password=***"],
    [
      "https://h.example/r?a=1&API_KEY=k&auth=z",
      "https://h.example/r?a=1&API_KEY=***&auth=***",
    ],
    [
      "https://h.example/r?X-Amz-Signature=ff00",
      "https://h.example/r?X-Amz-Signature=***",
    ],
    [
      "https://h.example/r?client_secret=s;sig=1",
      "https://h.example/r?client_secret=***;sig=***",
    ],
    // A parameter that names no credential stays.
    [
      "https://h.example/r?ref=main&page=2",
      "https://h.example/r?ref=main&page=2",
    ],
  ];
  for (const [text, safe] of cases) {
    assert.equal(redact(text), safe);
  }
});

test("a command line is quoted for a shell, with its credentials replaced", () => {
  const cases: [string[], string][] = [
    [["skill", "check-updates"], "agentx skill check-updates"],
    [
      ["skill", "publish", "pdf", "-m", "fix it's typo"],
      "agentx skill publish pdf -m 'fix it'\\''s typo'",
    ],
    // A shell expands a tilde and starts a comment at a hash.
    [
      ["snapshot", "apply", "~/snapshot.json"],
      "agentx snapshot apply '~/snapshot.json'",
    ],
    [
      ["source", "add", "acme/skills#main"],
      "agentx source add 'acme/skills#main'",
    ],
    [["config", "set", "label", "#1"], "agentx config set label '#1'"],
    [
      ["source", "add", "https://host.example/r?access_token=abc123"],
      "agentx source add 'https://host.example/r?access_token=***'",
    ],
  ];
  for (const [args, line] of cases) {
    assert.equal(commandLine(args), line);
  }
});

test("an agent's event keeps nothing of the agent's own files", () => {
  const event = {
    config: {
      exists: true,
      format: "json",
      options: [
        {
          listed: true,
          path: ["model"],
          set: true,
          type: "string",
          value: "sk-live-123",
        },
      ],
      path: "/home/me/.claude/settings.json",
    },
    history: { changes: [], texts: { h: "a private rule" } },
    id: "claude-code",
    instructions: [],
    known: true,
    name: "Claude Code",
    path: "/home/me/.claude",
    readers: [],
    schema_version: 8,
    type: "agent",
    universal: null,
  } satisfies CliEvent;
  assert.equal(eventLine(event), "agent");
});

test("an event keeps no file content and no patch, only their length", () => {
  const file = {
    binary: false,
    content: "API_KEY=sk-live-123\nmore",
    name: "pdf",
    path: ".env",
    schema_version: 8,
    size: 24,
    type: "skill_file",
  } satisfies CliEvent;
  assert.equal(
    eventLine(file),
    'skill_file {"binary":false,"content":"24 characters left out","name":"pdf","path":".env","size":24}'
  );
  const diff = {
    name: "pdf",
    patch: "@@ -1 +1 @@\n-token: old\n+token: new\n",
    path: "SKILL.md",
    schema_version: 8,
    status: "modified",
    type: "diff",
  } satisfies CliEvent;
  assert.equal(
    eventLine(diff),
    'diff {"name":"pdf","patch":"36 characters left out","path":"SKILL.md","status":"modified"}'
  );
});

const log = (level: LogEvent["level"], message: string): LogEvent => ({
  level,
  message,
  schema_version: 8,
  type: "log",
});

/**
 * Records one run that ended with `events` and `logs`, and returns its line and the lines of
 * output under it.
 */
const record = (exitCode: number, events: CliEvent[], logs: LogEvent[]) => {
  const id = logCommandStart(["skill", "check-updates"]);
  logCommandEnd(id, {
    cancelled: false,
    events,
    exitCode,
    invalid: [],
    logs,
    timedOut: false,
  });
  const { lines } = useActivityLog.getState();
  const at = lines.findIndex((line) => line.id === id);
  if (at === -1) {
    throw new Error("the run was not recorded");
  }
  const rest = lines.slice(at + 1);
  const next = rest.findIndex((line) => line.at !== undefined);
  return {
    line: lines[at],
    output: (next === -1 ? rest : rest.slice(0, next)).map((l) => l.text),
  };
};

test("a command that failed keeps its last 5 lines, which say how the run ended", () => {
  const progress: CliEvent[] = Array.from({ length: 260 }, (_, i) => ({
    current: i + 1,
    phase: "fetch",
    schema_version: 8,
    total: 260,
    type: "progress",
  }));
  const error = {
    code: "source",
    message: "cannot fetch acme/skills",
    schema_version: 8,
    type: "error",
  } satisfies CliEvent;
  const failed = record(3, [...progress, error], []);
  assert.equal(failed.line?.tone, "failed");
  assert.match(failed.line?.note, /^FAILED exit 3 · /u);
  assert.equal(failed.output.length, 5);
  assert.equal(failed.output[0]?.includes('"current":257,'), true);
  assert.equal(
    failed.output.at(-1)?.includes("cannot fetch acme/skills"),
    true
  );
});

test("a command that succeeded keeps its line only, and its debug lines when it wrote any", () => {
  const passed = record(0, [], []);
  assert.equal(passed.line?.tone, "plain");
  assert.deepEqual(passed.output, []);

  const debug = Array.from({ length: 60 }, (_, i) => log("debug", `git ${i}`));
  const verbose = record(0, [], debug);
  // Its last 50.
  assert.equal(verbose.output.length, 50);
  // Each as the CLI wrote it: its message, with no level before it.
  assert.equal(verbose.output[0], "git 10");
  assert.equal(verbose.output.at(-1), "git 59");
});

test("a command that succeeded with warnings says how many, with them under it", () => {
  const warnings = Array.from({ length: 60 }, (_, i) =>
    log("warn", `skill-${i} could not be imported: gone`)
  );
  const warned = record(0, [], [log("debug", "git fetch"), ...warnings]);
  assert.equal(warned.line?.tone, "warned");
  assert.match(warned.line?.note, /^60 warnings · /u);
  // Its debug lines, then its last 50 warnings.
  assert.equal(warned.output.length, 51);
  assert.equal(warned.output[1], "skill-10 could not be imported: gone");
  assert.equal(warned.output.at(-1), "skill-59 could not be imported: gone");

  const one = record(0, [], [log("warn", "a placement was skipped")]);
  assert.match(one.line?.note, /^1 warning · /u);
  assert.deepEqual(one.output, ["a placement was skipped"]);
});

test("a line is cut after its credentials are replaced", () => {
  const long = `${"x".repeat(290)} https://me:s3cret-token@host.example/acme`;
  const { output } = record(3, [], [log("warn", long)]);
  const [line] = output;
  assert.ok(line.includes("more characters)"));
  assert.ok(!line.includes("s3cret"));
});

test("the log keeps its last lines: a line beyond the limit removes the oldest one", () => {
  const before = useActivityLog.getState();
  const ids = Array.from({ length: LINE_LIMIT + 100 }, () =>
    logCommandStart(["version"])
  );
  const { lines, dropped } = useActivityLog.getState();
  assert.equal(lines.length, LINE_LIMIT);
  assert.equal(dropped, before.dropped + before.lines.length + 100);
  assert.equal(lines[0]?.id, ids[100]);
  assert.equal(lines.at(-1)?.id, ids.at(-1));
});
