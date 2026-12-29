// Which skills Publish all publishes and where a skill can move to, from the sources this machine
// can write to.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { LibraryEntry, Source } from "#/cli/events.gen.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { moveTargets, toPublish } from "#/screens/skills/writable.ts";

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

test("toPublish: the edited skills of each writable source, never one of this machine", () => {
  assert.deepEqual(
    toPublish(rows, sources).map((to) => [to.source.id, to.names]),
    [
      ["acme", ["docx", "pdf"]],
      ["team", ["notes"]],
    ]
  );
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
