// detailsOf for a skill of a source: Added while the skill is at the version it was added at, Last
// updated once an update moved it, from the newest version this machine held; no date before the
// versions are read; Version is the short content hash, with its tip.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { LibraryEntry, SkillVersionEvent } from "#/cli/events.gen.ts";
import { detailsOf, VERSION_TIP } from "#/screens/skills/details.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";

const entry: LibraryEntry = {
  content_hash: "7c0cb44400ae1f0b81f9ac2d9d85e7d0",
  kind: "managed",
  name: "pdf",
  placements: [],
  source: "https://github.com/acme/skills",
  source_hash: "7c0cb44400ae1f0b81f9ac2d9d85e7d0",
  state: "current",
  subpath: "pdf",
  universal: [],
};

const row: SkillRow = {
  agents: [],
  description: "",
  enabled: true,
  entry,
  group: "",
  hasUpdate: false,
  key: "pdf",
  kind: "source",
  modified: false,
  name: "pdf",
  occurrences: [],
  pills: [],
  published: false,
  universal: false,
};

const version = (time?: string, first?: boolean): SkillVersionEvent => ({
  commit: "9d8e7f6a5b4c",
  name: "pdf",
  schema_version: 5,
  type: "skill_version",
  ...(time === undefined ? {} : { time }),
  ...(first === undefined ? {} : { first }),
});

const keys = (versions?: SkillVersionEvent[]) =>
  detailsOf(row, [], versions).map((d) => d.key);

test("a skill of a source: Added, then Last updated, from the newest version", () => {
  assert.deepEqual(keys(), ["Source", "Version", "State"]);
  assert.deepEqual(keys([version("2026-09-14T12:00:00Z", true)]), [
    "Source",
    "Added",
    "Version",
    "State",
  ]);
  assert.deepEqual(
    keys([
      version("2026-12-08T09:00:00Z"),
      version("2026-09-14T12:00:00Z", true),
    ]),
    ["Source", "Last updated", "Version", "State"]
  );
  assert.deepEqual(keys([version(undefined, true)]), [
    "Source",
    "Version",
    "State",
  ]);
  assert.deepEqual(
    detailsOf(row, []).find((d) => d.key === "Version"),
    { key: "Version", tip: VERSION_TIP, value: "7c0cb44" }
  );
});
