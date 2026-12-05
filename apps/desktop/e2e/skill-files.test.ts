// Where a skill's files are, as the detail pane lists its places: from the inventory alone.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { InventoryEvent } from "#/cli/events.gen.ts";
import { locationsOf, projectRows } from "#/screens/skills/projection.ts";

import { inventory } from "./fixtures/skills.ts";
import { libraryPath, thisMachine } from "./harness/cli.ts";

test("the places of a skill come from the inventory, the library first", () => {
  // The fixture inventory with the fields serve adds to it.
  const whole: InventoryEvent = {
    edges: [],
    installs: [],
    instance_id: "instance-1",
    machine: thisMachine,
    mcp_servers: [],
    schema_version: 5,
    settings: { ignore_system_files: true },
    sources: [],
    warnings: [],
    ...inventory,
  };
  const rows = projectRows({ inventory: whole });
  // `library` is where agentx keeps the library, or null while that is not known.
  const places = (name: string, library: string | null) =>
    locationsOf(
      rows.find((r) => r.name === name) ?? rows[0],
      inventory.configurations,
      library ?? undefined
    ).map((l) => [l.label, l.path, l.directory, l.symlink]);
  // A library skill: the library entry, then each placement in a client's own directory, which
  // opens where it resolves; a hub skill resolves into its worktree.
  assert.deepEqual(places("pdf", libraryPath), [
    ["Library", `${libraryPath}/pdf`, `${libraryPath}/pdf`, false],
    [
      "Claude Code",
      "/home/me/.claude-code/skills/pdf",
      `${libraryPath}/pdf`,
      true,
    ],
  ]);
  assert.deepEqual(places("pdf-letters", libraryPath), [
    [
      "Library",
      `${libraryPath}/pdf-letters`,
      `${libraryPath}/pdf-letters`,
      false,
    ],
    [
      "Claude Code",
      "/home/me/.claude-code/skills/pdf-letters",
      "/home/me/.agentx/worktrees/pdf-letters/pdf-letters",
      true,
    ],
  ]);
  // A symlink into the library is called the library; one into a worktree is not.
  const intoLibrary = (name: string) =>
    locationsOf(
      rows.find((r) => r.name === name) ?? rows[0],
      inventory.configurations,
      libraryPath
    ).map((l) => l.intoLibrary);
  assert.deepEqual(intoLibrary("pdf"), [false, true]);
  assert.deepEqual(intoLibrary("pdf-letters"), [false, false]);
  // Symlinks that lead to one place are one place, each agent once.
  const pdf = rows.find((r) => r.name === "pdf") ?? rows[0];
  const cursorLinks = [
    "/home/me/.claude-code/skills/pdf",
    "/home/me/.cursor/skills/pdf",
  ];
  const linkedTwice = {
    ...pdf,
    entry:
      pdf.entry === undefined
        ? undefined
        : {
            ...pdf.entry,
            placements: [
              ...pdf.entry.placements,
              ...cursorLinks.map((path) => ({
                configuration: "cursor",
                kind: "symlink" as const,
                mode: "symlink" as const,
                path,
              })),
            ],
          },
    occurrences: [
      ...pdf.occurrences,
      ...cursorLinks.map((path) => ({
        configuration: "cursor",
        id: `occurrence:cursor:${path}`,
        kind: "symlink" as const,
        path,
        resolved_path: `${libraryPath}/pdf`,
        scope: "user" as const,
      })),
    ],
  };
  assert.deepEqual(
    locationsOf(linkedTwice, inventory.configurations, libraryPath).map((l) => [
      l.label,
      l.path,
    ]),
    [
      ["Library", `${libraryPath}/pdf`],
      ["Claude Code, Cursor", "/home/me/.claude-code/skills/pdf"],
    ]
  );
  // A plugin's skill and a skill a client holds on its own: each occurrence, named by its agent.
  assert.deepEqual(places("commit-helper", libraryPath), [
    [
      "Claude Code (acme-tools plugin)",
      "/home/me/.claude-code/plugins/acme-tools/skills/commit-helper",
      "/home/me/.claude/plugins/acme-tools/skills/commit-helper",
      false,
    ],
  ]);
  assert.deepEqual(places("notes", libraryPath), [
    [
      "Cursor",
      "/home/me/.cursor/skills/notes",
      "/home/me/.cursor/skills/notes",
      false,
    ],
  ]);
  // While the library's path is unknown, a library skill's placements are all it has.
  assert.deepEqual(places("pdf", null), [
    [
      "Claude Code",
      "/home/me/.claude-code/skills/pdf",
      `${libraryPath}/pdf`,
      true,
    ],
  ]);
  assert.deepEqual(places("draft", null), []);
});
