// The folders dropped on the window, as the import dialog shows their run: their rows while it
// goes, the file the CLI refused among them, and the skills it imported.
import assert from "node:assert/strict";
import { test } from "node:test";

import { SCHEMA_VERSION } from "#/cli/events.gen.ts";
import type { CliEvent } from "#/cli/events.gen.ts";
import {
  baseName,
  folderPlan,
  folderResults,
  parentFolder,
  refusedFile,
} from "#/screens/skills/dropped-folders.ts";

test("a path's own name and the folder that holds it", () => {
  for (const [path, name, parent] of [
    ["/home/me/Code/skills/pdf", "pdf", "/home/me/Code/skills"],
    ["/home/me/Code/skills/pdf/", "pdf", "/home/me/Code/skills"],
    ["/pdf", "pdf", "/"],
    ["pdf", "pdf", ""],
  ] as const) {
    assert.equal(baseName(path), name, path);
    assert.equal(parentFolder(path), parent, path);
  }
});

test("a run's rows are the folders dropped, by name, in the folder each is in", () => {
  assert.deepEqual(
    folderPlan(["/home/me/Code/skills/pdf", "/home/me/Desktop/docx"]),
    {
      leftOut: [],
      skills: [
        { from: "/home/me/Code/skills", name: "pdf", origin: "folder" },
        { from: "/home/me/Desktop", name: "docx", origin: "folder" },
      ],
    }
  );
});

const error = (message: string): CliEvent => ({
  code: "refused",
  message,
  schema_version: SCHEMA_VERSION,
  type: "error",
});

test("the dropped path the CLI refused as a file, and none for any other outcome", () => {
  const paths = ["/home/me/Code/skills/pdf", "/home/me/notes.txt"];
  const file = "/home/me/notes.txt is a file, and agentx imports folders only";
  assert.equal(
    refusedFile({ events: [error(file)], exitCode: 6 }, paths),
    "/home/me/notes.txt"
  );
  assert.equal(
    refusedFile(
      {
        events: [
          error("/home/me/Code/skills/pdf is already the folder of pdf"),
        ],
        exitCode: 6,
      },
      paths
    ),
    undefined
  );
  assert.equal(
    refusedFile({ events: [error(file)], exitCode: 5 }, paths),
    undefined
  );
});

/** A `library_skill` event of `name`, whose skill folder is `folder`. */
const landed = (name: string, folder: string): CliEvent => ({
  content_hash: "h",
  kind: "managed",
  name,
  placements: [],
  schema_version: SCHEMA_VERSION,
  skill_folder: folder,
  type: "library_skill",
  universal: [],
});

test("the skills a run imported, each once, in the folder that holds its skill folder", () => {
  assert.deepEqual(
    folderResults([
      landed("docx", "/home/me/Code/skills/docx"),
      landed("pdf", "/home/me/Code/skills/pdf"),
      landed("pdf", "/home/me/Code/skills/pdf"),
    ]),
    [
      { from: "/home/me/Code/skills", name: "docx", origin: "folder" },
      { from: "/home/me/Code/skills", name: "pdf", origin: "folder" },
    ]
  );
});
