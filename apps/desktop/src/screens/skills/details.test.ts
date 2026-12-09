// detailsOf for a skill of a source: Added while the skill is at the version it was added at, Last
// updated once an update moved it, from the newest version this machine held; no date before the
// versions are read; Version is the short content hash, with its tip. A hub skill shows its Folder.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { LibraryEntry, SkillVersionEvent } from "#/cli/events.gen.ts";
import {
  detailsOf,
  FOLDER_TIP,
  VERSION_TIP,
} from "#/screens/skills/details.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";

const entry: LibraryEntry = {
  base_hash: "7c0cb44400ae1f0b81f9ac2d9d85e7d0",
  content_hash: "7c0cb44400ae1f0b81f9ac2d9d85e7d0",
  kind: "managed",
  name: "pdf",
  placements: [],
  source: "https://github.com/acme/skills",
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

/** The Folder of a hub skill whose library entry is `e`. */
const folderOf = (e: LibraryEntry) =>
  detailsOf({ ...row, entry: e, kind: "hub" }, []).find(
    (d) => d.key === "Folder"
  );

test("a hub skill: its Folder, shown in Finder while it is there", () => {
  const hub: LibraryEntry = {
    content_hash: "h-pdf",
    fork_id: "f0f0f0f0f0f0",
    kind: "managed",
    name: "pdf",
    placements: [],
    skill_folder: "/home/me/Code/skills/pdf",
    universal: [],
  };
  assert.deepEqual(folderOf(hub), {
    key: "Folder",
    link: { kind: "path", path: "/home/me/Code/skills/pdf" },
    tip: FOLDER_TIP,
    value: "/home/me/Code/skills/pdf",
  });
  assert.deepEqual(
    folderOf({ ...hub, content_hash: "", folder_missing: true }),
    {
      key: "Folder",
      tip: FOLDER_TIP,
      value: "/home/me/Code/skills/pdf",
    }
  );
});
