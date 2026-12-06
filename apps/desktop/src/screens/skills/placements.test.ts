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
} from "#/cli/events.gen.ts";
import { detailsOf } from "#/screens/skills/details.ts";
import { adoptArgs, importOf } from "#/screens/skills/placements.ts";
import { originOf, projectRows } from "#/screens/skills/projection.ts";

/** What the inventory says of the skills the Skills CLI installed: `lists` of one of its entries. */
const recorded = (lists: Partial<Adoptable>): Adoptable[] => [
  { skills: [], tool: "vercel", ...lists },
];

/** A skill node with one occurrence in Cursor: `fields` say its path, kind and scope. */
const inCursor = (
  name: string,
  fields: Partial<SkillNode["occurrences"][number]>,
  hash = `h-own-${name}`
): SkillNode => ({
  content_hash: hash,
  description: "",
  logical_id: `skill:${hash}`,
  name,
  occurrences: [
    {
      configuration: "cursor",
      id: `cursor:${name}`,
      kind: "directory",
      path: `/home/me/.cursor/skills/${name}`,
      resolved_path: `/home/me/.cursor/skills/${name}`,
      scope: "user",
      ...fields,
    },
  ],
  physical_id: `skill:${hash}`,
});

/** A library skill: unmanaged, of a source when it names one, or a hub skill. */
const libraryEntry = (
  name: string,
  source?: string,
  hub = false
): LibraryEntry => ({
  content_hash: `h-${name}`,
  kind: source === undefined && !hub ? "unmanaged" : "managed",
  ...(hub ? { fork_id: `${name}-fork-id` } : {}),
  name,
  placements: [],
  universal: [],
  ...(source === undefined ? {} : { source, subpath: name }),
});

const configuration = (id: string, name: string): Configuration => ({
  client: id,
  enabled: true,
  id,
  logical_id: id,
  name,
  path: `/home/me/.${id}`,
  physical_id: id,
  placement: "symlink",
  reads_library: false,
});

/**
 * The machine: a library with an unmanaged skill, one the Skills CLI's record refuses and pdf of a
 * source; a directory Cursor holds on its own and a plugin's skill.
 */
const inventory = {
  configurations: [
    configuration("claude-code", "Claude Code"),
    configuration("cursor", "Cursor"),
  ],
  library: [
    libraryEntry("scratch"),
    libraryEntry("legacy"),
    libraryEntry("pdf", "https://github.com/acme/skills"),
    libraryEntry("journal", undefined, true),
  ],
  plugins: [],
  skills: [
    inCursor("notes", {}, "h-notes"),
    inCursor("commit-helper", { plugin: "acme-tools" }, "h-commit"),
  ],
} satisfies Pick<
  InventoryEvent,
  "configurations" | "library" | "plugins" | "skills"
>;

/**
 * A directory two clients each hold, with the same content, whose frontmatter name is not the
 * directory's name.
 */
const meetingNotes: SkillNode = {
  content_hash: "h-meeting",
  description: "",
  logical_id: "skill:h-meeting",
  name: "Meeting Notes",
  occurrences: ["cursor", "claude-code"].map((id) => ({
    configuration: id,
    id: `${id}:meeting-notes`,
    kind: "directory" as const,
    path: `/home/me/.${id}/skills/meeting-notes`,
    resolved_path: `/home/me/.${id}/skills/meeting-notes`,
    scope: "user" as const,
  })),
  physical_id: "skill:h-meeting",
};

/** A symlink of the user's in Cursor's own skills directory. */
const linked = inCursor(
  "linked",
  { kind: "symlink", resolved_path: "/home/me/work/linked" },
  "h-linked"
);

/** Cursor's own directory called pdf, with other content than the library's skill of that name. */
const ownPdf = inCursor("pdf", {});
/** Cursor's own directory called journal, with other content than the library's hub skill. */
const ownJournal = inCursor("journal", {});
/** Cursor's own directory called scratch, with other content than the library's skill of that name. */
const ownScratch = inCursor("scratch", {});
/** A skill of a project Cursor is opened in. */
const inProject = inCursor("project-notes", {
  path: "/home/me/work/app/.cursor/skills/project-notes",
  resolved_path: "/home/me/work/app/.cursor/skills/project-notes",
  scope: "project",
});
/** Cursor's own directory whose name reads as a flag. */
const dashed = inCursor("--all", {});

/** The row `key` names on the machine with `more` skills, where the inventory lists `adoptable`. */
const rowOf = (key: string, adoptable: Adoptable[], more: SkillNode[] = []) => {
  const whole: InventoryEvent = {
    edges: [],
    installs: [],
    instance_id: "instance-1",
    machine: {
      derivation: "random",
      home: "/home/me/.agentx",
      id: "machine-1",
      label: "studio-mac",
      library: "/home/me/.agents/skills",
      settings_file: "/home/me/.agentx/settings.json",
    },
    mcp_servers: [],
    scan_counter: 1,
    schema_version: 5,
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
    rowOf("skill:h-notes", []),
    ["skill", "import", "notes"],
  ],
  [
    "a directory whose name is not the skill's frontmatter name",
    rowOf("skill:h-meeting", [], [meetingNotes]),
    ["skill", "import", "meeting-notes"],
  ],
  [
    "a directory whose name starts with a dash, after --",
    rowOf("skill:h-own---all", [], [dashed]),
    ["skill", "import", "--", "--all"],
  ],
  [
    "a directory under the name of a skill agentx installed from a source",
    rowOf("skill:h-own-pdf", [], [ownPdf]),
    ["skill", "import", "pdf"],
  ],
  [
    "a directory under the name of a hub skill",
    rowOf("skill:h-own-journal", [], [ownJournal]),
    "Rename this folder to import it",
  ],
  [
    "a directory under the name of another unmanaged library skill",
    rowOf("skill:h-own-scratch", [], [ownScratch]),
    "Your library already has a skill named scratch",
  ],
  [
    "a directory under the name of a library skill another tool installed from a source",
    rowOf(
      "skill:h-own-scratch",
      recorded({
        skills: ["scratch"],
        source: "https://github.com/acme/skills",
      }),
      [ownScratch]
    ),
    ["skill", "import", "scratch"],
  ],
  [
    "a symlink in a client's own skills directory",
    rowOf("skill:h-linked", [], [linked]),
    "It's a link",
  ],
  [
    "a skill of a project",
    rowOf("skill:h-own-project-notes", [], [inProject]),
    "It's in a project's folder",
  ],
  ["a plugin's skill", rowOf("skill:h-commit", []), undefined],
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
  assert.deepEqual(importOf(rowOf("skill:h-own-journal", [], [ownJournal])), {
    inTheWay: "journal",
    why: "Your library already has a skill named journal. Rename this folder to import it",
  });
});

test("a client's own folder named as a managed skill another tool recorded names that tool", () => {
  const source = "https://github.com/acme/skills";
  const row = rowOf("skill:h-own-pdf", recorded({ managed: ["pdf"], source }), [
    ownPdf,
  ]);
  assert.equal(originOf(row), "Skills CLI");
  assert.deepEqual(detailsOf(row, inventory.configurations).at(-1), {
    key: "Installed by",
    value: `Skills CLI · ${source}`,
  });
});
