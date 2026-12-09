// Where a skill's files are, as the detail pane lists its places: from the inventory alone.
import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Configuration,
  InventoryEvent,
  LibraryEntry,
  Occurrence,
  SkillNode,
} from "#/cli/events.gen.ts";
import {
  locationsOf,
  projectRows,
  showArgsOf,
} from "#/screens/skills/projection.ts";

const libraryPath = "/home/me/.agents/skills";

/** An agent's configuration, named `name`; one that reads the library places through it. */
const configuration = (
  id: string,
  name: string,
  readsLibrary = false
): Configuration => ({
  client: id,
  enabled: true,
  id,
  logical_id: id,
  name,
  path: `/home/me/.${id}`,
  physical_id: id,
  placement: readsLibrary ? "library" : "symlink",
  reads_library: readsLibrary,
});

/** An occurrence of a skill at `path` in `configurationId`'s folder, that leads to `resolved`. */
const occurrence = (
  configurationId: string,
  path: string,
  kind: Occurrence["kind"],
  resolved = path,
  plugin?: string
): Occurrence => ({
  configuration: configurationId,
  id: `${configurationId}:${path}`,
  kind,
  path,
  resolved_path: resolved,
  scope: "user",
  ...(plugin === undefined ? {} : { plugin }),
});

/** A skill node of content `hash` with `occurrences`. */
const node = (
  name: string,
  hash: string,
  occurrences: Occurrence[]
): SkillNode => ({
  content_hash: hash,
  description: "",
  logical_id: `skill:${hash}`,
  name,
  occurrences,
  physical_id: `skill:${hash}`,
});

/**
 * A library skill of content `hash`: in the library, which Codex reads, and linked from Claude
 * Code's own folder when `linkedTo` says where the link leads.
 */
const librarySkill = (
  name: string,
  hash: string,
  linkedTo?: string
): { entry: LibraryEntry; node: SkillNode } => {
  const link = `/home/me/.claude-code/skills/${name}`;
  return {
    entry: {
      content_hash: hash,
      kind: "managed",
      name,
      placements: [
        ...(linkedTo === undefined
          ? []
          : [
              {
                configuration: "claude-code",
                kind: "symlink" as const,
                mode: "symlink" as const,
                path: link,
              },
            ]),
        {
          configuration: "codex",
          kind: "library",
          mode: "library",
          path: `${libraryPath}/${name}`,
        },
      ],
      universal: ["codex"],
    },
    node: node(
      name,
      hash,
      linkedTo === undefined
        ? []
        : [occurrence("claude-code", link, "symlink", linkedTo)]
    ),
  };
};

const configurations = [
  configuration("claude-code", "Claude Code"),
  configuration("codex", "Codex", true),
  configuration("cursor", "Cursor"),
];

const inLibrary = [
  librarySkill("pdf", "h-pdf", `${libraryPath}/pdf`),
  librarySkill(
    "pdf-letters",
    "h-letters",
    "/home/me/.agentx/worktrees/pdf-letters/pdf-letters"
  ),
  librarySkill("draft", "h-draft"),
];

const inventory: InventoryEvent = {
  adoptable: [],
  configurations,
  edges: [],
  installs: [],
  instance_id: "instance-1",
  library: inLibrary.map((s) => s.entry),
  machine: {
    derivation: "random",
    home: "/home/me/.agentx",
    id: "machine-1",
    label: "studio-mac",
    library: libraryPath,
    settings_file: "/home/me/.agentx/settings.json",
  },
  mcp_servers: [],
  plugins: [],
  scan_counter: 1,
  schema_version: 5,
  settings: { ignore_system_files: true },
  skills: [
    ...inLibrary.map((s) => s.node),
    node("commit-helper", "h-commit", [
      occurrence(
        "claude-code",
        "/home/me/.claude-code/plugins/acme-tools/skills/commit-helper",
        "directory",
        "/home/me/.claude/plugins/acme-tools/skills/commit-helper",
        "acme-tools"
      ),
    ]),
    node("notes", "h-notes", [
      occurrence("cursor", "/home/me/.cursor/skills/notes", "directory"),
    ]),
  ],
  sources: [],
  type: "inventory",
  warnings: [],
};

test("the places of a skill come from the inventory, the library first", () => {
  const rows = projectRows({ inventory });
  // `library` is where agentx keeps the library, or null while that is not known.
  const places = (name: string, library: string | null) =>
    locationsOf(
      rows.find((r) => r.name === name) ?? rows[0],
      inventory.configurations,
      library ?? undefined
    ).map((l) => [l.label, l.path, l.directory, l.symlink]);
  // A library skill: the library entry, then each placement in a client's own directory, which
  // opens where it resolves; a hub skill resolves into its skill folder.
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
  // A symlink into the library is called the library; one into a skill folder elsewhere is not.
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

test("a hub skill whose folder is missing: listed with its pill, and read for nothing", () => {
  const missing: LibraryEntry = {
    content_hash: "",
    folder_missing: true,
    fork_id: "f0f0f0f0f0f0",
    kind: "managed",
    name: "letters",
    placements: [],
    skill_folder: "/home/me/Code/skills/letters",
    universal: [],
  };
  const rows = projectRows({
    inventory: { ...inventory, library: [...inventory.library, missing] },
  });
  const row = rows.find((r) => r.name === "letters");
  assert.equal(row?.kind, "hub");
  assert.deepEqual(row?.pills, [
    { kind: "folder-missing", label: "Folder missing" },
  ]);
  assert.equal(row === undefined ? "" : showArgsOf(row), undefined);
});
