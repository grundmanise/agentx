// The machine the Skills tests run against: an inventory with a skill of every kind the screen
// shows, the configurations that see them, and the history of a fork of this
// machine. Inline events with only the fields the tests check, typed by the generated event types.
import type {
  Adoptable,
  Configuration,
  DiffEvent,
  HistoryEvent,
  LibraryEntry,
  LibraryPlacement,
  Plugin,
  SkillFileEvent,
  SkillNode,
  SkillVersionEvent,
} from "#/cli/events.gen.ts";

import {
  configuration,
  libraryPath,
  occurrenceAt,
  skillNode,
  universalConfiguration,
  universalPath,
  universalPlacements,
} from "../harness/cli.ts";
import type { InlineEvent, MockCli } from "../harness/cli.ts";
import { reviewUpdateDiffs } from "./update-diffs.ts";

export const ACME = "https://github.com/acme/skills";
export const ZETA = "https://gitlab.com/zeta/tools.git";
/** The user's own source. */
export const MINE = "git@github.com:me/own-skills.git";
const LIBRARY = libraryPath;
const WORKTREES = "/home/me/.agentx/worktrees";

/**
 * Two configurations that place skills in their own directories, two that read Universal's, and
 * Universal.
 */
export const configurations: Configuration[] = [
  configuration("claude-code", {
    name: "Claude Code",
    plugin_dirs: ["/home/me/.claude/plugins/acme-tools"],
  }),
  configuration("codex", { name: "Codex", reads_universal: true }),
  configuration("cursor", { name: "Cursor" }),
  configuration("gemini-cli", { name: "Gemini CLI", reads_universal: true }),
  universalConfiguration(),
];

const placement = (
  configurationId: string,
  name: string,
  mode: LibraryPlacement["mode"] = "symlink",
  kind: LibraryPlacement["kind"] = mode
): LibraryPlacement => ({
  configuration: configurationId,
  kind,
  mode,
  path: `/home/me/.${configurationId}/skills/${name}`,
});

export const library: LibraryEntry[] = [
  {
    content_hash: "h-draft",
    drift: ["not published"],
    kind: "managed",
    name: "draft",
    placements: universalPlacements("draft"),
    state: "current",
  },
  {
    content_hash: "h-gone",
    drift: ["upstream removed"],
    kind: "managed",
    name: "gone",
    placements: [
      placement("claude-code", "gone"),
      ...universalPlacements("gone"),
    ],
    source: ZETA,
    state: "current",
    subpath: "gone",
  },
  {
    content_hash: "h-pdf",
    kind: "managed",
    name: "pdf",
    placements: [
      placement("claude-code", "pdf"),
      ...universalPlacements("pdf"),
    ],
    source: ACME,
    source_hash: "h-pdf",
    state: "current",
    subpath: "pdf",
  },
  {
    content_hash: "h-letters",
    kind: "managed",
    name: "pdf-letters",
    placements: [
      placement("claude-code", "pdf-letters"),
      ...universalPlacements("pdf-letters"),
    ],
    skill_folder: "/home/me/Code/skills/pdf-letters",
    source_hash: "h-pdf",
    state: "current",
    upstream: ACME,
    upstream_subpath: "pdf",
  },
  {
    content_hash: "h-rn",
    kind: "managed",
    name: "release-notes",
    placements: [
      placement("claude-code", "release-notes"),
      placement("cursor", "release-notes", "symlink", "directory"),
      ...universalPlacements("release-notes"),
    ],
    state: "modified",
  },
  {
    candidate: {
      content_hash: "h-review-next",
    },
    content_hash: "h-review",
    kind: "managed",
    name: "review",
    placements: [
      placement("cursor", "review"),
      ...universalPlacements("review"),
    ],
    source: ACME,
    source_hash: "h-review-base",
    state: "modified",
    subpath: "review",
  },
  {
    content_hash: "h-scratch",
    kind: "unmanaged",
    name: "scratch",
    placements: universalPlacements("scratch"),
  },
];

/**
 * The origin a library skill's node has, by its library entry: its source, or this machine, whose
 * managed skills the CLI gives the origin `own`.
 */
const originOf = (name: string): SkillNode["origin"] => {
  const entry = library.find((e) => e.name === name);
  if (entry?.kind === "unmanaged") {
    return { kind: "machine" };
  }
  return entry?.subpath === undefined
    ? { kind: "own" }
    : { kind: "source", source: entry.source ?? "" };
};

/**
 * The node of a library skill: the library entry, and a symlink to it in Universal's folder and in
 * each of `direct`.
 */
const libraryNode = (
  name: string,
  hash: string,
  description: string,
  direct: string[],
  resolved = `${LIBRARY}/${name}`
): SkillNode =>
  skillNode(`skill:${hash}`, name, originOf(name), description, [
    ...direct.map((id) =>
      occurrenceAt(`/home/me/.${id}/skills/${name}`, hash, "symlink", resolved)
    ),
    occurrenceAt(`${universalPath}/${name}`, hash, "symlink", resolved),
    occurrenceAt(`${LIBRARY}/${name}`, hash, "directory", resolved),
  ]);

export const skills: SkillNode[] = [
  libraryNode(
    "draft",
    "h-draft",
    "Turn a design doc into a task list",
    [],
    `${WORKTREES}/draft/draft`
  ),
  libraryNode("gone", "h-gone", "Lint SQL migrations before they run", [
    "claude-code",
  ]),
  libraryNode("pdf", "h-pdf", "Read and convert PDF files", ["claude-code"]),
  libraryNode(
    "pdf-letters",
    "h-letters",
    "Read PDFs and write letters from them",
    ["claude-code"],
    `${WORKTREES}/pdf-letters/pdf-letters`
  ),
  libraryNode(
    "release-notes",
    "h-rn",
    "Write release notes from merged changes",
    ["claude-code", "cursor"],
    `${WORKTREES}/release-notes/release-notes`
  ),
  libraryNode("review", "h-review", "Review a change before merging", [
    "cursor",
  ]),
  libraryNode("scratch", "h-scratch", "Summarise a long thread into notes", []),
  skillNode(
    "skill:h-commit",
    "commit-helper",
    { kind: "plugin", plugin: "plugin:acme-tools" },
    "Write commit messages the way the team does",
    [
      occurrenceAt(
        "/home/me/.claude/plugins/acme-tools/skills/commit-helper",
        "h-commit"
      ),
    ]
  ),
  skillNode(
    "skill:h-notes",
    "notes",
    { kind: "machine" },
    "Take meeting notes and list the action items",
    [occurrenceAt("/home/me/.cursor/skills/notes", "h-notes")]
  ),
];

export const plugins: Plugin[] = [
  {
    logical_id: "plugin:acme-tools",
    marketplace: "acme-marketplace",
    name: "acme-tools",
    occurrences: [
      {
        hooks: [],
        id: "occurrence:/home/me/.claude/plugins/acme-tools",
        path: "/home/me/.claude/plugins/acme-tools",
        version: "1.4.0",
      },
    ],
    physical_id: "plugin:acme-tools",
  },
];

/** What `skill import` can adopt: the unmanaged library skill the Skills CLI installed. */
export const adoptable: Adoptable[] = [
  {
    skills: ["scratch"],
    source: "https://github.com/vercel/skills",
    tool: "vercel",
  },
];

/** The serve child's first inventory on this machine. */
export const inventory = {
  adoptable,
  configurations,
  library,
  plugins,
  scan_counter: 1,
  skills,
  type: "inventory",
} satisfies InlineEvent;

const historyEvent = (
  commit: string,
  time: string,
  subject: string,
  files: HistoryEvent["files"],
  flags: Partial<Pick<HistoryEvent, "import" | "machine" | "origin">> = {}
): HistoryEvent => ({
  author: "Me <me@example.com>",
  commit,
  files,
  message: subject,
  name: "pdf-letters",
  parents: [],
  schema_version: 9,
  subject,
  time,
  type: "history",
  ...flags,
});

/**
 * The history of pdf-letters, newest first: a commit made with Git, three of agentx's, the last
 * of them the fork's creation with the skill of acme/skills it came from, then the import, which
 * History leaves out. One of agentx's commits was made on another machine.
 */
export const history: HistoryEvent[] = [
  historyEvent("9b41c07aaaa", "2026-10-02T14:03:00Z", "Tighten the examples", [
    { path: "examples.md", status: "modified" },
  ]),
  historyEvent(
    "4c2e9a1bbbb",
    "2026-10-02T11:20:00Z",
    "pdf-letters: edit SKILL.md and add examples.md (studio-mac)",
    [
      { path: "SKILL.md", status: "modified" },
      { path: "examples.md", status: "added" },
    ],
    { machine: "machine-1" }
  ),
  historyEvent(
    "e07d5b2cccc",
    "2026-10-01T09:12:00Z",
    "pdf-letters: edit SKILL.md",
    [{ path: "SKILL.md", status: "modified" }],
    { machine: "7c41e09b5a2d4f6e8b1c3d5e7f9a0b2c" }
  ),
  historyEvent(
    "51f3a8edddd",
    "2026-09-30T12:00:00Z",
    "Fork pdf-letters from https://github.com/acme/skills",
    [{ path: "SKILL.md", status: "modified" }],
    {
      machine: "machine-1",
      origin: {
        kind: "source",
        path: "pdf",
        skill: "pdf",
        skill_url: `${ACME}/tree/HEAD/pdf`,
        source: ACME,
        url: ACME,
      },
    }
  ),
  historyEvent(
    "3f2a9c1e8d7",
    "2026-09-14T12:00:00Z",
    "Import pdf from acme/skills",
    [
      { path: "SKILL.md", status: "added" },
      { path: "reference.md", status: "added" },
    ],
    { import: true }
  ),
];

// The files of each skill and the edits of the modified skills, as `skill show` emits them. Every skill has a SKILL.md, a nested file, a binary file and a file
// over the size limit; the modified skill of a source also has a file it added.

const skillFile = (
  name: string,
  path: string,
  fields: Partial<Omit<SkillFileEvent, "type" | "name" | "path">>
): SkillFileEvent => ({
  binary: false,
  name,
  path,
  schema_version: 9,
  size: 0,
  type: "skill_file",
  ...fields,
});

/** A text file's event, with the size and line count the CLI would report for `content`. */
const textFile = (name: string, path: string, content: string) =>
  skillFile(name, path, {
    content,
    lines: content
      .split("\n")
      .filter((l, i, all) => i < all.length - 1 || l !== "").length,
    size: new TextEncoder().encode(content).length,
  });

/** The SKILL.md of a fixture skill: front matter, a heading and a line of prose. */
const skillMd = (name: string, prose: string) =>
  `---\nname: ${name}\n---\n\n# ${name}\n${prose}\n`;

/**
 * The files of `name`, in a different order from the CLI's so that the app's own order shows:
 * SKILL.md first, then by path, where `reference.pdf` sorts before `reference/forms.md`.
 */
export const filesOf = (
  name: string,
  prose = `Use this skill to ${name}.`,
  extra: SkillFileEvent[] = []
): SkillFileEvent[] => [
  textFile(
    name,
    "reference/forms.md",
    "# Forms\n\n- Fill in every field.\n- Keep the original.\n"
  ),
  skillFile(name, "reference.pdf", { size: 310_400, truncated: true }),
  textFile(name, "SKILL.md", skillMd(name, prose)),
  skillFile(name, "assets/logo.png", { binary: true, size: 8192 }),
  ...extra,
];

const diffEvent = (
  name: string,
  path: string,
  status: DiffEvent["status"],
  patch: string
): DiffEvent => ({
  name,
  patch,
  path,
  schema_version: 9,
  status,
  type: "diff",
});

/** The prose of review's SKILL.md after its edit; the patch below adds the second line. */
export const reviewProse =
  "Use this skill to review a change before merging.\nAlways run the tests first.";

/** The edits of `review`, a modified skill of a source: one file edited, one added, one deleted. */
export const reviewDiffs: DiffEvent[] = [
  diffEvent(
    "review",
    "SKILL.md",
    "modified",
    [
      "diff --git a/SKILL.md b/SKILL.md",
      "index 5d1e2c4..8f0a3b1 100644",
      "--- a/SKILL.md",
      "+++ b/SKILL.md",
      "@@ -4,3 +4,4 @@ name: review",
      " ",
      " # review",
      "-Use this skill to review a change.",
      "+Use this skill to review a change before merging.",
      "+Always run the tests first.",
      "",
    ].join("\n")
  ),
  diffEvent(
    "review",
    "notes.md",
    "added",
    [
      "diff --git a/notes.md b/notes.md",
      "new file mode 100644",
      "index 0000000..2f1c9e0",
      "--- /dev/null",
      "+++ b/notes.md",
      "@@ -0,0 +1 @@",
      "+My own notes.",
      "",
    ].join("\n")
  ),
  diffEvent(
    "review",
    "old.md",
    "deleted",
    [
      "diff --git a/old.md b/old.md",
      "deleted file mode 100644",
      "index 9ab3f2e..0000000",
      "--- a/old.md",
      "+++ /dev/null",
      "@@ -1,2 +0,0 @@",
      "-An old note.",
      "-Nobody reads it.",
      "",
    ].join("\n")
  ),
];

/** The edits of `release-notes`, a skill of this machine: SKILL.md. */
export const releaseNotesDiffs: DiffEvent[] = [
  diffEvent(
    "release-notes",
    "SKILL.md",
    "modified",
    [
      "diff --git a/SKILL.md b/SKILL.md",
      "index 1111111..2222222 100644",
      "--- a/SKILL.md",
      "+++ b/SKILL.md",
      "@@ -5,2 +5,2 @@",
      " # release-notes",
      "-Use this skill to write release notes.",
      "+Use this skill to write release notes from merged changes.",
      "",
    ].join("\n")
  ),
];

/** The versions of pdf this machine held, newest first: added on Sep 14, updated on Oct 2. */
export const pdfVersions: SkillVersionEvent[] = [
  {
    commit: "9d8e7f6a5b4c",
    content_hash: "h-pdf",
    name: "pdf",
    schema_version: 9,
    time: "2026-10-02T09:00:00Z",
    type: "skill_version",
  },
  {
    commit: "1a2b3c4d5e6f",
    content_hash: "h-pdf-first",
    first: true,
    name: "pdf",
    schema_version: 9,
    time: "2026-09-14T12:00:00Z",
    type: "skill_version",
  },
];

/** One `skill show` read: the arguments after `skill show`, and the events it answers with. */
export interface ShowRead {
  args: string[];
  events: InlineEvent[];
}

/**
 * The `skill show` read of every skill of the inventory, as the app names each one: its files,
 * then the edits of a modified skill, what review's update changes, the versions of pdf and the
 * history of pdf-letters.
 */
export const showReads: ShowRead[] = [
  { args: ["draft"], events: filesOf("draft") },
  { args: ["gone"], events: filesOf("gone") },
  { args: ["pdf"], events: [...filesOf("pdf"), ...pdfVersions] },
  {
    args: ["pdf-letters"],
    events: [...filesOf("pdf-letters"), ...history],
  },
  {
    args: ["release-notes"],
    events: [
      ...filesOf(
        "release-notes",
        "Use this skill to write release notes from merged changes."
      ),
      ...releaseNotesDiffs,
    ],
  },
  {
    args: ["review"],
    events: [
      ...filesOf("review", reviewProse, [
        textFile("review", "notes.md", "My own notes.\n"),
      ]),
      ...reviewDiffs,
      ...reviewUpdateDiffs,
    ],
  },
  { args: ["scratch"], events: filesOf("scratch") },
  {
    args: ["acme-tools:commit-helper"],
    events: filesOf("commit-helper"),
  },
  {
    args: ["notes", "--configuration", "cursor"],
    events: filesOf("notes"),
  },
];

/** Answers the `skill show` read of every skill of the inventory with `reads`. */
export const registerShowReads = (cli: MockCli, reads = showReads) => {
  for (const read of reads) {
    cli.register(["skill", "show", ...read.args], { events: read.events });
  }
};

/**
 * A deleted Markdown file with front matter: its `---` lines read `----` in the patch, which a
 * count of the lines that start with `-` but not `---` would miss.
 */
export const deletedWithFrontMatter: DiffEvent = diffEvent(
  "review",
  "archive/OLD.md",
  "deleted",
  [
    "diff --git a/archive/OLD.md b/archive/OLD.md",
    "deleted file mode 100644",
    "index 7c1d2e3..0000000",
    "--- a/archive/OLD.md",
    "+++ /dev/null",
    "@@ -1,6 +0,0 @@",
    "----",
    "-name: old",
    "----",
    "-",
    "-# Old",
    "-Gone.",
    "",
  ].join("\n")
);

/**
 * A skill two clients each hold as a directory of their own, with the same content: the CLI
 * reads and the app shows the copy that comes first by configuration, named by its directory.
 */
export const meetingNotes: SkillNode = skillNode(
  "skill:h-meeting",
  "meeting-notes",
  { kind: "machine" },
  "Write up a meeting and its decisions",
  [
    occurrenceAt("/home/me/.cursor/skills/meeting-notes", "h-meeting"),
    occurrenceAt("/home/me/.claude-code/skills/meeting-notes", "h-meeting"),
  ]
);

/**
 * A skill a client's own skills directory holds as a symlink of the user's: there is no directory
 * of it for `skill import` to take.
 */
export const linked: SkillNode = skillNode(
  "skill:h-linked",
  "linked",
  { kind: "machine" },
  "Draft a weekly status update",
  [
    occurrenceAt(
      "/home/me/.cursor/skills/linked",
      "h-linked",
      "symlink",
      "/home/me/work/linked"
    ),
  ]
);
