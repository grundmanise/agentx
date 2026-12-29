// Which skills there is something to publish of and where a skill can move to, from the sources this machine
// can write to.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { LibraryEntry, Source } from "#/cli/events.gen.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { moveTargets, publishItems } from "#/screens/skills/writable.ts";

const source = (id: string, access: Source["access"]): Source => ({
  access,
  id,
  url: `https://github.com/${id}/skills`,
});

const sources = [
  source("acme", "writable"),
  source("team", "writable"),
  source("vendor", "read-only"),
];

/** An edited library skill of the source `id`, or of this machine with none. */
const row = (
  name: string,
  id?: string,
  drift?: LibraryEntry["drift"]
): SkillRow => ({
  agents: [],
  description: "",
  enabled: true,
  entry: {
    content_hash: name,
    ...(drift === undefined ? {} : { drift }),
    kind: "managed",
    name,
    placements: [],
    ...(id === undefined
      ? {}
      : { source: `https://github.com/${id}/skills`, subpath: name }),
  },
  group: "",
  hasUpdate: false,
  key: name,
  kind: id === undefined ? "machine" : "source",
  modified: true,
  name,
  sets: [],
  sightings: [],
  universal: false,
});

const rows = [
  row("pdf", "acme"),
  row("docx", "acme"),
  row("notes", "team"),
  row("lint", "vendor"),
  row("draft"),
  row("gone", "acme", ["upstream removed"]),
  { ...row("clean", "acme"), modified: false },
];

/** What `publishItems` lists: each skill, where it goes and whether it is checked. */
const listed = (
  from: Source[],
  choices: Parameters<typeof publishItems>[2] = {}
) =>
  publishItems(rows, from, choices).map((item) => [
    item.row.name,
    item.target?.id,
    item.checked,
  ]);

test("publishItems: the edited skills of writable sources, checked, and the new ones, which go to the Default", () => {
  assert.deepEqual(
    listed([
      ...sources.slice(0, 1),
      { ...source("team", "writable"), default: true },
    ]),
    [
      ["docx", "acme", true],
      ["draft", "team", false],
      ["notes", "team", true],
      ["pdf", "acme", true],
    ]
  );
});

test("publishItems: with no Default, a new skill goes to the only source, or waits for a pick", () => {
  assert.deepEqual(listed([source("acme", "writable")])[1], [
    "draft",
    "acme",
    false,
  ]);
  assert.deepEqual(listed(sources, { draft: { checked: true } })[1], [
    "draft",
    undefined,
    false,
  ]);
  assert.deepEqual(
    listed(sources, { draft: { checked: true, to: "team" } })[1],
    ["draft", "team", true]
  );
  assert.deepEqual(listed([source("vendor", "read-only")]), []);
});

test("moveTargets: the other writable sources, for a skill of a writable source", () => {
  assert.deepEqual(
    rows.map((r) => [r.name, moveTargets(r, sources).map((s) => s.id)]),
    [
      ["pdf", ["team"]],
      ["docx", ["team"]],
      ["notes", ["acme"]],
      ["lint", []],
      ["draft", []],
      ["gone", []],
      ["clean", ["team"]],
    ]
  );
});
