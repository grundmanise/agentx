// Where a skill's files are, as the detail pane lists its places: from the inventory alone.
import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Configuration,
  InventoryEvent,
  LibraryEntry,
  SkillNode,
  SkillOccurrence,
  SkillOrigin,
  SkillSet,
} from "#/cli/events.gen.ts";
import { importOf } from "#/screens/skills/placements.ts";
import {
  filterRows,
  glyphOf,
  locationsOf,
  noFilters,
  projectRows,
  showArgsOf,
} from "#/screens/skills/projection.ts";
import type { Filters } from "#/screens/skills/projection.ts";
import { clashText, removableCopy, sightsOf } from "#/screens/skills/sights.ts";

const libraryPath = "/home/me/.agentx/skills";
const universalPath = "/home/me/.agents/skills";
const source = "https://github.com/acme/skills";

/**
 * An agent's configuration, named `name`, that reads its own skills folder and maybe Universal's,
 * and the plugin folders `pluginDirs`.
 */
const configuration = (
  id: string,
  name: string,
  readsUniversal = false,
  pluginDirs: string[] = []
): Configuration => ({
  client: id,
  enabled_plugins: {},
  files: null,
  id,
  name,
  path: `/home/me/.${id}`,
  placement: readsUniversal ? "universal" : "symlink",
  plugin_dirs: pluginDirs,
  reads_universal: readsUniversal,
  skill_dirs: [
    ...(readsUniversal ? [universalPath] : []),
    `/home/me/.${id}/skills`,
  ],
});

/** The Universal configuration, whose skills folder Codex reads. */
const universal: Configuration = {
  ...configuration("universal", "Universal"),
  path: universalPath,
  skill_dirs: [universalPath],
};

/** Universal's link to a library skill, and Codex's sight of it, at `path`. */
const universalPlacements = (path: string) => [
  {
    configuration: "codex",
    kind: "universal" as const,
    mode: "universal" as const,
    path,
  },
  {
    configuration: "universal",
    kind: "symlink" as const,
    mode: "symlink" as const,
    path,
  },
];

/** An occurrence of a skill at `path` of content `hash`, that leads to `resolved`. */
const occurrence = (
  path: string,
  kind: SkillOccurrence["kind"],
  hash: string,
  resolved = path
): SkillOccurrence => ({
  content_hash: hash,
  id: `occurrence:${path}`,
  kind,
  path,
  resolved_path: resolved,
});

/** A skill node named `name` from `origin`, with `occurrences`. */
const node = (
  name: string,
  origin: SkillOrigin,
  occurrences: SkillOccurrence[]
): SkillNode => ({
  logical_id: `skill:${origin.kind}:${name}`,
  name,
  occurrences,
  origin,
  physical_id: `skill:${origin.kind}:${name}:machine-1`,
  versions: [...new Set(occurrences.map((p) => p.content_hash))].map(
    (hash) => ({
      content_hash: hash,
      description: `version ${hash}`,
    })
  ),
});

/**
 * A library skill of content `hash`: in the library, linked from Universal's folder, which Codex
 * reads, and from Claude Code's own folder when `linkedTo` says where the links lead.
 */
const librarySkill = (
  name: string,
  hash: string,
  linkedTo?: string
): { entry: LibraryEntry; node: SkillNode } => {
  const link = `/home/me/.claude-code/skills/${name}`;
  const shared = `${universalPath}/${name}`;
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
        ...universalPlacements(shared),
      ],
      source,
      subpath: `skills/${name}`,
    },
    node: node(
      name,
      { kind: "source", source },
      linkedTo === undefined
        ? []
        : [
            occurrence(link, "symlink", hash, linkedTo),
            occurrence(shared, "symlink", hash, linkedTo),
          ]
    ),
  };
};

const pluginPath = "/home/me/.claude-code/plugins/acme-tools";

const configurations = [
  configuration("claude-code", "Claude Code", false, [pluginPath]),
  configuration("codex", "Codex", true),
  configuration("cursor", "Cursor"),
  universal,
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
  arrivals: [],
  configurations,
  edges: [
    {
      from: "plugin:acme-tools:claude-code",
      to: "skill:plugin:commit-helper:machine-1",
    },
  ],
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
    universal: universalPath,
  },
  mcp_servers: [],
  plugins: [
    {
      logical_id: "plugin:acme-tools",
      marketplace: "acme",
      name: "acme-tools",
      occurrences: [
        {
          hooks: [],
          id: "occurrence:acme-tools:claude-code",
          path: pluginPath,
          version: "1.0.0",
        },
      ],
      physical_id: "plugin:acme-tools:machine-1",
    },
  ],
  scan_counter: 1,
  schema_version: 8,
  sets: [],
  settings: { ignore_system_files: true },
  skills: [
    ...inLibrary.map((s) => s.node),
    node("commit-helper", { kind: "plugin", plugin: "plugin:acme-tools" }, [
      occurrence(
        `${pluginPath}/skills/commit-helper`,
        "directory",
        "h-commit",
        "/home/me/.claude/plugins/acme-tools/skills/commit-helper"
      ),
    ]),
    node("notes", { kind: "machine" }, [
      occurrence("/home/me/.cursor/skills/notes", "directory", "h-notes"),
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
  // A library skill: the library entry, then each placement in a skills folder, which opens
  // where it resolves, Universal's for the agents that read it; a hub skill resolves into its
  // skill folder.
  assert.deepEqual(places("pdf", libraryPath), [
    ["Library", `${libraryPath}/pdf`, `${libraryPath}/pdf`, false],
    [
      "Codex, Claude Code",
      "/home/me/.agents/skills/pdf",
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
      "Codex, Claude Code",
      "/home/me/.agents/skills/pdf-letters",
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
    sightings: [
      ...pdf.sightings,
      ...cursorLinks.map((path) => ({
        ...occurrence(path, "symlink", "h-pdf", `${libraryPath}/pdf`),
        configuration: "cursor",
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
      ["Codex, Claude Code, Cursor", "/home/me/.agents/skills/pdf"],
    ]
  );
  // A link of the user's opens the folder it leads to.
  const linkedElsewhere = {
    ...pdf,
    entry:
      pdf.entry === undefined
        ? undefined
        : {
            ...pdf.entry,
            placements: [
              {
                configuration: "cursor",
                kind: "symlink" as const,
                linksTo: "/home/me/work/pdf",
                mode: "symlink" as const,
                path: "/home/me/.cursor/skills/pdf",
              },
            ],
          },
  };
  assert.deepEqual(
    locationsOf(linkedElsewhere, inventory.configurations, libraryPath).map(
      (l) => [l.path, l.directory]
    ),
    [
      [`${libraryPath}/pdf`, `${libraryPath}/pdf`],
      ["/home/me/.cursor/skills/pdf", "/home/me/work/pdf"],
    ]
  );
  // A plugin's skill and a skill a client holds on its own: each sighting, named by its agent.
  assert.deepEqual(places("commit-helper", libraryPath), [
    [
      "Claude Code (acme-tools plugin)",
      `${pluginPath}/skills/commit-helper`,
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
      "Codex, Claude Code",
      "/home/me/.agents/skills/pdf",
      `${libraryPath}/pdf`,
      true,
    ],
  ]);
  assert.deepEqual(places("draft", null), [
    ["Codex", `${universalPath}/draft`, `${universalPath}/draft`, true],
  ]);
  // Universal stands under its own name while no agent reads it.
  const draft = rows.find((r) => r.name === "draft") ?? rows[0];
  assert.deepEqual(
    locationsOf(
      draft,
      inventory.configurations.filter((c) => c.id !== "codex"),
      libraryPath
    ).map((l) => l.label),
    ["Library", "Universal"]
  );
  // A skill in Universal's folder that is not in the library is one place, whoever reads it.
  const seen = occurrence(`${universalPath}/draft`, "directory", "h-draft");
  assert.deepEqual(
    locationsOf(
      {
        ...draft,
        entry: undefined,
        sightings: [
          { ...seen, configuration: "codex" },
          { ...seen, configuration: "universal" },
        ],
      },
      inventory.configurations,
      libraryPath
    ).map((l) => [l.label, l.path]),
    [["Codex", `${universalPath}/draft`]]
  );
  // The copy whose files are read comes first, before Universal's.
  const own = occurrence(
    "/home/me/.claude-code/skills/draft",
    "directory",
    "h-draft-mine"
  );
  assert.deepEqual(
    locationsOf(
      {
        ...draft,
        entry: undefined,
        kind: "disk",
        sightings: [
          { ...own, configuration: "claude-code" },
          { ...seen, configuration: "codex" },
          { ...seen, configuration: "universal" },
        ],
      },
      inventory.configurations,
      libraryPath
    ).map((l) => [l.label, l.path]),
    [
      ["Claude Code", own.path],
      ["Codex", seen.path],
    ]
  );
});

test("a library skill is its node by origin and name, whatever version an occurrence holds", () => {
  const edited = occurrence(
    "/home/me/.claude-code/skills/pdf",
    "copy",
    "h-pdf-edited"
  );
  const displaced = occurrence(
    "/home/me/.cursor/skills/notes",
    "directory",
    "h-notes-mine"
  );
  const notes: LibraryEntry = {
    content_hash: "h-notes",
    kind: "unmanaged",
    name: "notes",
    placements: universalPlacements(`${universalPath}/notes`),
  };
  const [pdf] = inLibrary;
  const rows = projectRows({
    inventory: {
      ...inventory,
      library: [
        {
          ...pdf.entry,
          placements: [
            ...pdf.entry.placements,
            {
              configuration: "claude-code",
              kind: "copy",
              mode: "copy",
              path: edited.path,
            },
          ],
        },
        notes,
      ],
      skills: [
        node("pdf", { kind: "source", source }, [edited]),
        node("notes", { kind: "machine" }, [
          occurrence(`${libraryPath}/notes`, "directory", "h-notes"),
          occurrence(
            `${universalPath}/notes`,
            "symlink",
            "h-notes",
            `${libraryPath}/notes`
          ),
          displaced,
        ]),
      ],
    },
  });
  // The edited copy is the library skill's, by its origin; the folder of an unmanaged skill's
  // name in an agent's own folder is a row of its own, as it was found.
  assert.deepEqual(
    rows.map((r) => [
      r.key,
      r.description,
      r.sightings.map((o) => `${o.configuration} ${o.path}`),
    ]),
    [
      ["pdf", "version h-pdf-edited", [`claude-code ${edited.path}`]],
      [
        "notes",
        "version h-notes",
        [`codex ${universalPath}/notes`, `universal ${universalPath}/notes`],
      ],
      [
        "skill:machine:notes:machine-1",
        "version h-notes-mine",
        [`cursor ${displaced.path}`],
      ],
    ]
  );
});

test("a folder of an agent's own under a library skill's name that holds its version shows on the library skill", () => {
  const [pdf] = inLibrary;
  const own = occurrence("/home/me/.cursor/skills/pdf", "directory", "h-pdf");
  const other = occurrence(
    "/home/me/.codex/skills/pdf",
    "directory",
    "h-pdf-mine"
  );
  const rows = projectRows({
    inventory: {
      ...inventory,
      library: [pdf.entry],
      skills: [pdf.node, node("pdf", { kind: "machine" }, [own, other])],
    },
  });
  // The folder that holds another version is a row of its own, as it was found.
  assert.deepEqual(
    rows.map((r) => [
      r.key,
      r.sightings.map((o) => `${o.configuration} ${o.path}`),
    ]),
    [
      [
        "pdf",
        [
          `claude-code /home/me/.claude-code/skills/pdf`,
          `codex ${universalPath}/pdf`,
          `cursor ${own.path}`,
          `universal ${universalPath}/pdf`,
        ],
      ],
      ["skill:machine:pdf:machine-1", [`codex ${other.path}`]],
    ]
  );
});

test("a hub skill whose folder is missing: listed with its pill, and read for nothing", () => {
  const missing: LibraryEntry = {
    content_hash: "",
    folder_missing: true,
    kind: "managed",
    name: "letters",
    placements: [],
    skill_folder: "/home/me/Code/skills/letters",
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

test("a hub skill shows the fork glyph only when it was forked from a skill of a source", () => {
  const hub = (upstream?: string): LibraryEntry => ({
    content_hash: "h",
    kind: "managed",
    name: "notes",
    placements: [],
    source,
    ...(upstream === undefined ? {} : { upstream }),
  });
  assert.equal(
    glyphOf({ entry: hub(source), kind: "hub", modified: false }),
    "fork"
  );
  assert.equal(glyphOf({ entry: hub(), kind: "hub", modified: false }), "dot");
  assert.equal(
    glyphOf({ entry: hub(source), kind: "hub", modified: true }),
    "pencil"
  );
});

test("a folder under another name whose SKILL.md gives a library skill's name is a copy to remove", () => {
  const [pdf] = inLibrary;
  const copy = occurrence(
    "/home/me/.claude-code/skills/acme__pdf",
    "directory",
    "h-pdf-old"
  );
  const old = node("acme__pdf", { kind: "machine" }, [copy]);
  const rows = projectRows({
    inventory: {
      ...inventory,
      library: [pdf.entry],
      skills: [
        pdf.node,
        {
          ...old,
          versions: old.versions.map((v) => ({ ...v, name: "pdf" })),
        },
      ],
    },
  });
  const [library, folder] = rows;
  assert.deepEqual(
    rows.map((r) => [r.key, (r.sameName ?? []).map((o) => o.key)]),
    [
      ["pdf", [old.physical_id]],
      [old.physical_id, ["pdf"]],
    ]
  );
  assert.ok(library !== undefined && folder !== undefined);
  assert.equal(
    clashText(sightsOf(library, library.sameName ?? [], configurations))?.title,
    "Found 2 skills named pdf"
  );
  assert.equal(removableCopy(library, library.sameName ?? []), folder);
  assert.equal(removableCopy(folder, folder.sameName ?? []), folder);
  assert.deepEqual(importOf(folder), {
    copyOf: "pdf",
    why: 'There is already a "pdf" skill in your library',
  });
});

test("the skills of a set are found by the set's name among every skill, and by their own in the open set", () => {
  const idOf = (name: string) =>
    inventory.skills.find((s) => s.name === name)?.logical_id ?? "";
  const reports: SkillSet = {
    color: "blue",
    name: "Reports",
    skills: [idOf("commit-helper"), idOf("pdf"), "skill:gone"],
  };
  const taxes: SkillSet = {
    color: "red",
    name: "Taxes",
    skills: [idOf("pdf")],
  };
  const rows = projectRows({
    inventory: { ...inventory, sets: [reports, taxes] },
  });
  const setsOf = (name: string) =>
    rows.find((r) => r.name === name)?.sets.map((s) => s.name);
  assert.deepEqual(setsOf("pdf"), ["Reports", "Taxes"]);
  assert.deepEqual(setsOf("commit-helper"), ["Reports"]);

  const found = (filters: Partial<Filters>, inSet?: boolean) =>
    filterRows(rows, { ...noFilters, ...filters }, inSet).map((r) => r.name);
  assert.deepEqual(found({ name: "report" }), ["pdf", "commit-helper"]);
  assert.deepEqual(found({ name: "report" }, true), []);
  assert.deepEqual(
    found({ show: ["no-set"] }),
    rows
      .map((r) => r.name)
      .filter((name) => !["commit-helper", "pdf"].includes(name))
  );
});
