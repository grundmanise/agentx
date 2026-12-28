// The folders dropped on the window, as the import dialog shows them: their rows while the CLI
// reads them, then what adding them would do, in the app's words.
import assert from "node:assert/strict";
import { test } from "node:test";

import { SCHEMA_VERSION } from "#/cli/events.gen.ts";
import type { CliEvent, FolderImportEvent } from "#/cli/events.gen.ts";
import {
  baseName,
  folderPlan,
  parentFolder,
  previewPlan,
  refusalText,
  tildePath,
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

test("the rows while the CLI reads the folders dropped: each by name, in the folder it is in, with its path", () => {
  assert.deepEqual(
    folderPlan(["/home/me/Code/skills/pdf", "/home/me/Desktop/pdf"]),
    {
      leftOut: [],
      skills: [
        {
          folder: "/home/me/Code/skills/pdf",
          from: "/home/me/Code/skills",
          name: "pdf",
          origin: "folder",
        },
        {
          folder: "/home/me/Desktop/pdf",
          from: "/home/me/Desktop",
          name: "pdf",
          origin: "folder",
        },
      ],
    }
  );
});

/** A `folder_import` event of the dry run. */
const preview = (
  fields: Omit<FolderImportEvent, "type" | "schema_version">
): CliEvent => ({
  ...fields,
  schema_version: SCHEMA_VERSION,
  type: "folder_import",
});

test("a path in the home folder shows with ~", () => {
  for (const [path, home, shown] of [
    ["/home/me/Code/skills", "/home/me", "~/Code/skills"],
    ["/home/me", "/home/me", "~"],
    ["/home/meg/skills", "/home/me", "/home/meg/skills"],
    ["/srv/skills", undefined, "/srv/skills"],
  ] as const) {
    assert.equal(tildePath(path, home), shown, path);
  }
});

test("the preview of dropped folders: what Add adds, by what becomes of each folder and under which name, and what it cannot", () => {
  assert.deepEqual(
    previewPlan(
      [
        preview({
          action: "move",
          folder: "/home/me/.claude/skills/jot",
          name: "jot",
          state: "candidate",
          to: "/home/me/.agentx/skills/jot",
        }),
        preview({
          action: "keep",
          as: "pdf-tools",
          folder: "/home/me/Code/skills/pdf",
          name: "pdf",
          state: "candidate",
        }),
        preview({
          action: "install",
          folder: "/home/me/.claude/skills/xlsx",
          name: "xlsx",
          source: "https://github.com/acme/skills",
          state: "candidate",
        }),
        preview({
          folder: "/home/me/notes.txt",
          name: "notes.txt",
          reason: "/home/me/notes.txt is a file; use a skill folder",
          state: "refused",
        }),
      ],
      "/home/me"
    ),
    {
      leftOut: [
        {
          folder: "/home/me/notes.txt",
          from: "~",
          name: "notes.txt",
          origin: "folder",
          why: "Not a folder",
        },
      ],
      skills: [
        {
          action: "move",
          folder: "/home/me/.claude/skills/jot",
          from: "~/.claude/skills",
          movesTo: "~/.agentx/skills",
          name: "jot",
          origin: "folder",
        },
        {
          action: "keep",
          as: "pdf-tools",
          folder: "/home/me/Code/skills/pdf",
          from: "~/Code/skills",
          name: "pdf",
          origin: "folder",
        },
        {
          action: "install",
          folder: "/home/me/.claude/skills/xlsx",
          from: "~/.claude/skills",
          how: "From acme/skills",
          name: "xlsx",
          origin: "folder",
        },
      ],
    }
  );
});

test("why a folder cannot be added, in the app's words, without the commands the CLI names", () => {
  for (const [reason, why] of [
    [
      "/home/me/a and /home/me/b/a would both be imported as a",
      "Duplicate skill name",
    ],
    ["/home/me/x is inside the library", "Already in the library"],
    ["/home/me/x is already pdf's skill folder", "Already linked to pdf skill"],
    ["/home/me/x holds pdf's skill folder", "Holds pdf's skill folder"],
    ["x holds a Git repository", "Holds a Git repository"],
    [
      "x is a Git repository, which agentx cannot import",
      "Is a Git repository",
    ],
    [
      "a skill called pdf is already published",
      "pdf skill is already present in the hub",
    ],
    [
      "agentx already manages a skill called pdf, so /home/me/x/pdf cannot be imported under that name",
      "pdf skill is already managed",
    ],
    ["agentx already manages it", "Already managed"],
    [
      "/home/me/.agentx/skills/pdf already exists",
      "~/.agentx/skills/pdf already exists",
    ],
    [
      "something else at /home/me/x; run 'agentx doctor' to see it",
      "something else at ~/x",
    ],
  ] as const) {
    assert.equal(refusalText(reason, "/home/me"), why, reason);
  }
});
