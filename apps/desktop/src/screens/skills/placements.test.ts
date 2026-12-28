// importOf, as a table: the `skill import` command line that takes over each unmanaged skill, or
// why `skill import` has no way to take it. Then what a row says of the tool that recorded it.
import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Adoptable,
  Configuration,
  InventoryEvent,
  LibraryEntry,
  SkillNode,
  SkillOccurrence,
} from "#/cli/events.gen.ts";
import { detailsOf } from "#/screens/skills/details.ts";
import {
  adoptArgs,
  convertedText,
  importOf,
} from "#/screens/skills/placements.ts";
import { originOf, projectRows } from "#/screens/skills/projection.ts";

/** What the inventory says of the skills the Skills CLI installed: `lists` of one of its entries. */
const recorded = (lists: Partial<Adoptable>): Adoptable[] => [
  { skills: [], tool: "vercel", ...lists },
];

/** A skill node of this machine with one occurrence in Cursor's folder: `fields` say its path and kind. */
const inCursor = (
  name: string,
  fields: Partial<SkillOccurrence> = {}
): SkillNode => ({
  logical_id: `skill:machine:${name}`,
  name,
  occurrences: [
    {
      content_hash: `h-own-${name}`,
      id: `occurrence:${name}`,
      kind: "directory",
      path: `/home/me/.cursor/skills/${name}`,
      resolved_path: `/home/me/.cursor/skills/${name}`,
      ...fields,
    },
  ],
  origin: { kind: "machine" },
  physical_id: `skill:machine:${name}`,
  versions: [{ content_hash: `h-own-${name}`, description: "" }],
});

/** The acme-tools plugin, installed in Cursor, and its skill commit-helper. */
const pluginPath = "/home/me/.cursor/plugins/acme-tools";
const commitHelper: SkillNode = {
  ...inCursor("commit-helper", {
    path: `${pluginPath}/skills/commit-helper`,
    resolved_path: `${pluginPath}/skills/commit-helper`,
  }),
  logical_id: "skill:plugin:commit-helper",
  origin: { kind: "plugin", plugin: "plugin:acme-tools" },
  physical_id: "skill:plugin:commit-helper",
};

/** A library skill: unmanaged, of a source when it names one, or of this machine. */
const libraryEntry = (
  name: string,
  source?: string,
  own = false
): LibraryEntry => ({
  content_hash: `h-${name}`,
  kind: source === undefined && !own ? "unmanaged" : "managed",
  name,
  placements: [],
  ...(source === undefined ? {} : { source, subpath: name }),
});

const configuration = (
  id: string,
  name: string,
  pluginDirs: string[] = []
): Configuration => ({
  client: id,
  enabled_plugins: {},
  files: null,
  id,
  name,
  path: `/home/me/.${id}`,
  placement: "symlink",
  plugin_dirs: pluginDirs,
  reads_universal: false,
  skill_dirs: [`/home/me/.${id}/skills`],
});

const universalPath = "/home/me/.agents/skills";

/**
 * The machine: a library with an unmanaged skill, one the Skills CLI's record refuses and pdf of a
 * source; a directory Cursor holds on its own and a plugin's skill.
 */
const inventory = {
  configurations: [
    configuration("claude-code", "Claude Code"),
    configuration("cursor", "Cursor", [pluginPath]),
    {
      ...configuration("universal", "Universal"),
      path: universalPath,
      skill_dirs: [universalPath],
    },
    {
      ...configuration("codex", "Codex"),
      placement: "universal",
      reads_universal: true,
      skill_dirs: [universalPath, "/home/me/.codex/skills"],
    },
  ],
  library: [
    libraryEntry("scratch"),
    libraryEntry("legacy"),
    libraryEntry("pdf", "https://github.com/acme/skills"),
    libraryEntry("journal", undefined, true),
  ],
  plugins: [
    {
      logical_id: "plugin:acme-tools",
      marketplace: "acme",
      name: "acme-tools",
      occurrences: [
        {
          hooks: [],
          id: "occurrence:acme-tools:cursor",
          path: pluginPath,
          version: "1.0.0",
        },
      ],
      physical_id: "plugin:acme-tools:machine-1",
    },
  ],
  skills: [inCursor("notes"), commitHelper],
} satisfies Pick<
  InventoryEvent,
  "configurations" | "library" | "plugins" | "skills"
>;

/** A directory of one name that two clients each hold. */
const meetingNotes: SkillNode = {
  ...inCursor("meeting-notes"),
  occurrences: ["cursor", "claude-code"].map((id) => ({
    content_hash: "h-meeting",
    id: `${id}:meeting-notes`,
    kind: "directory" as const,
    path: `/home/me/.${id}/skills/meeting-notes`,
    resolved_path: `/home/me/.${id}/skills/meeting-notes`,
  })),
};

/** A symlink of the user's in Cursor's own skills directory. */
const linked = inCursor("linked", {
  kind: "symlink",
  resolved_path: "/home/me/work/linked",
});

/** Cursor's own directory called pdf, beside the library's skill of that name. */
const ownPdf = inCursor("pdf");
/** Cursor's own directory called journal, beside the library's skill. */
const ownJournal = inCursor("journal");
/** Cursor's own directory called scratch, beside the library's skill of that name. */
const ownScratch = inCursor("scratch");
/** Cursor's own directory whose name reads as a flag. */
const dashed = inCursor("--all");
/** A directory in Codex's own skills directory: Codex reads Universal and places nothing. */
const inCodex = inCursor("codex-notes", {
  path: "/home/me/.codex/skills/codex-notes",
  resolved_path: "/home/me/.codex/skills/codex-notes",
});
/** A directory in Universal's folder, which Codex sees too. */
const inUniversal = inCursor("shared-notes", {
  path: `${universalPath}/shared-notes`,
  resolved_path: `${universalPath}/shared-notes`,
});

/** The row `key` names on the machine with `more` skills, where the inventory lists `adoptable`. */
const rowOf = (key: string, adoptable: Adoptable[], more: SkillNode[] = []) => {
  const whole: InventoryEvent = {
    arrivals: [],
    edges: [
      { from: "plugin:acme-tools:cursor", to: "skill:plugin:commit-helper" },
    ],
    installs: [],
    instance_id: "instance-1",
    machine: {
      derivation: "random",
      home: "/home/me/.agentx",
      id: "machine-1",
      label: "studio-mac",
      library: "/home/me/.agentx/skills",
      settings_file: "/home/me/.agentx/settings.json",
      universal: "/home/me/.agents/skills",
    },
    mcp_servers: [],
    scan_counter: 1,
    schema_version: 8,
    sets: [],
    settings: { ignore_system_files: true },
    sources: [],
    type: "inventory",
    warnings: [],
    ...inventory,
    adoptable,
    skills: [...inventory.skills, ...more],
  };
  const rows = projectRows({ inventory: whole });
  const row = rows.find((r) => r.key === key);
  if (row === undefined) {
    throw new Error(`no row ${key}`);
  }
  return row;
};

// [what the skill is, its row, the command line, or a distinctive part of why there is none]
const table: [
  string,
  ReturnType<typeof rowOf>,
  string[] | string | undefined,
][] = [
  [
    "a library skill another tool recorded",
    rowOf("scratch", recorded({ skills: ["scratch"] })),
    ["skill", "import", "scratch"],
  ],
  [
    "a library skill no tool recorded",
    rowOf("scratch", []),
    ["skill", "import", "scratch"],
  ],
  [
    "a library skill whose record the CLI refuses",
    rowOf(
      "legacy",
      recorded({
        refused: [
          { name: "legacy", path: "/home/me/work/legacy", reason: "symlink" },
        ],
      })
    ),
    "A symlink to /home/me/work/legacy",
  ],
  [
    "a library skill whose record says agentx manages it",
    rowOf("scratch", recorded({ managed: ["scratch"] })),
    "agentx already manages it",
  ],
  [
    "a directory in a client's own skills directory",
    rowOf("skill:machine:notes", []),
    ["skill", "import", "notes"],
  ],
  [
    "a directory two clients hold",
    rowOf("skill:machine:meeting-notes", [], [meetingNotes]),
    ["skill", "import", "meeting-notes"],
  ],
  [
    "a directory whose name starts with a dash, after --",
    rowOf("skill:machine:--all", [], [dashed]),
    ["skill", "import", "--", "--all"],
  ],
  [
    "a directory under the name of a skill agentx installed from a source",
    rowOf("skill:machine:pdf", [], [ownPdf]),
    ["skill", "import", "pdf"],
  ],
  [
    "a directory under the name of a skill of this machine",
    rowOf("skill:machine:journal", [], [ownJournal]),
    "Rename this skill to import it",
  ],
  [
    "a directory under the name of another unmanaged library skill",
    rowOf("skill:machine:scratch", [], [ownScratch]),
    "Your library already has a skill named scratch",
  ],
  [
    "a directory under the name of a library skill another tool installed from a source",
    rowOf(
      "skill:machine:scratch",
      recorded({
        skills: ["scratch"],
        source: "https://github.com/acme/skills",
      }),
      [ownScratch]
    ),
    ["skill", "import", "scratch"],
  ],
  [
    "a directory in Universal's folder, which an agent that reads it sees too",
    rowOf("skill:machine:shared-notes", [], [inUniversal]),
    ["skill", "import", "shared-notes"],
  ],
  [
    "a directory in the own folder of an agent that reads Universal",
    rowOf("skill:machine:codex-notes", [], [inCodex]),
    ["skill", "import", "codex-notes"],
  ],
  [
    "a symlink in a client's own skills directory",
    rowOf("skill:machine:linked", [], [linked]),
    "It's a link",
  ],
  ["a plugin's skill", rowOf("skill:plugin:commit-helper", []), undefined],
  ["a skill of a source", rowOf("pdf", []), undefined],
];

for (const [what, row, want] of table) {
  test(`importOf(${what})`, () => {
    const result = importOf(row);
    if (typeof want === "string") {
      const why = result !== undefined && "why" in result ? result.why : "";
      assert.ok(why.includes(want));
    } else {
      assert.deepEqual(adoptArgs(row), want);
    }
  });
}

test("importOf names the library skill in the way of a folder", () => {
  assert.deepEqual(importOf(rowOf("skill:machine:journal", [], [ownJournal])), {
    inTheWay: "journal",
    why: "Your library already has a skill named journal. Rename this skill to import it",
  });
});

test("a client's own folder named as a managed skill another tool recorded names that tool", () => {
  const source = "https://github.com/acme/skills";
  const row = rowOf(
    "skill:machine:pdf",
    recorded({ managed: ["pdf"], source }),
    [ownPdf]
  );
  assert.equal(originOf(row), "Skills CLI");
  assert.deepEqual(detailsOf(row, inventory.configurations).at(-1), {
    key: "Installed by",
    value: `Skills CLI · ${source}`,
  });
});

/** The toast after Junie was set to copies, from the summary of the command. */
const copiesToast = (summary: string) =>
  convertedText(
    [{ ok: true, schema_version: 1, summary, type: "result" }],
    "Junie",
    "copy"
  );

test("the toast of a placement change says what was converted, or what the agent gets from now on", () => {
  assert.equal(
    copiesToast("junie now places copies, 1 skill converted, 2 skipped"),
    "Converted 1 skill in Junie to copies. Kept 2 edited copies"
  );
  assert.equal(
    copiesToast("junie now places copies, 0 skills converted"),
    "Junie now gets copies"
  );
});
