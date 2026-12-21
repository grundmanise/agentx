// What History shows of an entry: a fork's origin, linked by its name, and the meta line.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { HistoryEvent } from "#/cli/events.gen.ts";
import {
  isShown,
  metaOf,
  originPage,
  originParts,
  subjectSegments,
} from "#/screens/skills/history-entry.ts";

/** An entry of a skill's history, made with Git: no machine, no origin. */
const first: HistoryEvent = {
  author: "Me <me@example.com>",
  commit: "9b41c07aaaa",
  files: [{ path: "examples.md", status: "modified" }],
  message: "Tighten the examples",
  name: "pdf-letters",
  parents: [],
  schema_version: 8,
  subject: "Tighten the examples",
  time: "2026-10-02T14:03:00Z",
  type: "history",
};

test("a fork's origin links its name, and only to an https page", () => {
  const origin = {
    kind: "plugin" as const,
    plugin: "chrome-devtools-mcp",
    skill: "a11y-debugging",
  };
  const url = "https://github.com/ChromeDevTools/chrome-devtools-mcp";
  const fork = {
    ...first,
    origin: { ...origin, url },
    subject: "Fork a11y-debugging from plugin chrome-devtools-mcp",
  };
  assert.equal(originPage(fork), url);
  assert.deepEqual(originParts(fork), {
    after: "",
    before: "Fork a11y-debugging from plugin ",
    name: "chrome-devtools-mcp",
  });
  // The skill a fork of a fork came from, named after "from" even when the fork shares the word.
  assert.deepEqual(
    originParts({
      ...first,
      origin: { kind: "skill", skill: "alpha" },
      subject: "Fork alpha-2 from alpha",
    }),
    { after: "", before: "Fork alpha-2 from ", name: "alpha" }
  );
  // A source's path as the CLI writes it into the subject, its runs of spaces as one.
  assert.equal(
    originParts({
      ...first,
      origin: {
        kind: "source",
        path: "tools/two  words",
        skill: "words",
        source: "https://github.com/acme/skills",
      },
      subject:
        "Fork words from https://github.com/acme/skills/tools/two words at 3f2a9c1",
    })?.name,
    "https://github.com/acme/skills/tools/two words"
  );
  assert.equal(originParts({ ...fork, subject: "Rename it" }), undefined);
  assert.deepEqual(
    subjectSegments(fork).map((r) => r.page),
    [undefined, url]
  );
  // A source's skill links its name to the skill's folder, never the fork's name.
  const acme = "https://github.com/acme/skills";
  const folder = `${acme}/tree/HEAD/pdf`;
  assert.deepEqual(
    subjectSegments({
      ...first,
      origin: {
        kind: "source",
        path: "pdf",
        skill: "pdf",
        skill_url: folder,
        source: acme,
        url: acme,
      },
      subject: `Fork pdf from ${acme}/pdf at 3f2a9c1`,
    }),
    [
      { text: "Fork pdf from " },
      { page: folder, text: `${acme}/pdf` },
      { text: " at 3f2a9c1" },
    ]
  );

  assert.equal(originPage({ ...fork, origin }), undefined);
  assert.equal(
    originPage({ ...fork, origin: { ...origin, url: "http://example.com" } }),
    undefined
  );
  assert.equal(originPage(first), undefined);
});

test("the meta line names the machine, and stored upstream versions are left out", () => {
  const at = {
    ...first,
    files: [{ path: "SKILL.md", status: "modified" as const }],
    time: "2026-10-02T14:03:00Z",
  };
  assert.match(
    metaOf({ ...at, machine: "m-1" }, "m-1"),
    /· this (?:machine|Mac) · 1 file$/u
  );
  assert.match(
    metaOf({ ...at, machine: "7c41e09b5a2d4f6e8b1c3d5e7f9a0b2c" }, "m-1"),
    /· 7c41e09b · 1 file$/u
  );
  assert.match(metaOf(at, "m-1"), /^[^·]+ · 1 file$/u);
  // A commit that changed no file, such as a fork of an unedited skill, gives no count.
  assert.match(
    metaOf({ ...at, files: [], machine: "m-1" }, "m-1"),
    /· this (?:machine|Mac)$/u
  );
  assert.equal(isShown({ ...at, import: true }), false);
  assert.equal(isShown(at), true);
});
