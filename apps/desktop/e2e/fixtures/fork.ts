// The machine the Fork and Rename tests run against: the Agents fixture's machine, the inventories
// serve reports after each fork and a rename, a second plugin that provides a skill of the same
// name, and the events `skill fork` answers with.
import type { LibraryEntry, Plugin, SkillNode } from "#/cli/events.gen.ts";

import type { InlineEvent } from "../harness/cli.ts";
import { inventory, LIBRARY } from "./agents.ts";
import { HUB, ACME } from "./skills.ts";

export { inventory } from "./agents.ts";

const WORKTREES = "/home/me/.agentx/worktrees";
const universal = ["codex", "gemini-cli"];

const libraryPlacement = (configurationId: string, name: string) => ({
  configuration: configurationId,
  kind: "library" as const,
  mode: "library" as const,
  path: `${LIBRARY}/${name}`,
});

/** A hub skill with its skill folder outside the library, in Claude Code too. */
const ownEntry = (
  name: string,
  hash: string,
  from: Partial<LibraryEntry> = {}
): LibraryEntry => ({
  content_hash: hash,
  drift: ["not published"],
  fork_id: `f-${name}`,
  kind: "managed",
  name,
  placements: [
    {
      configuration: "claude-code",
      kind: "symlink",
      mode: "symlink",
      path: `/home/me/.claude-code/skills/${name}`,
    },
    ...universal.map((id) => libraryPlacement(id, name)),
  ],
  source: HUB,
  state: "current",
  universal,
  ...from,
});

const ownNode = (name: string, hash: string, description: string) => {
  const resolved = `${WORKTREES}/${name}/${name}`;
  return {
    content_hash: hash,
    description,
    logical_id: `skill:${hash}`,
    name,
    occurrences: [
      {
        configuration: "claude-code",
        id: `claude-code:/home/me/.claude-code/skills/${name}`,
        kind: "symlink" as const,
        path: `/home/me/.claude-code/skills/${name}`,
        resolved_path: resolved,
        scope: "user" as const,
      },
      ...universal.map((id) => ({
        configuration: id,
        id: `${id}:${LIBRARY}/${name}`,
        kind: "directory" as const,
        path: `${LIBRARY}/${name}`,
        resolved_path: resolved,
        scope: "user" as const,
      })),
    ],
    physical_id: `skill:${hash}`,
  } satisfies SkillNode;
};

/** The upstream a fork of pdf keeps. */
const fromPdf: Partial<LibraryEntry> = {
  upstream: ACME,
  upstream_subpath: "pdf",
};

/** After `skill fork pdf`: pdf is a hub skill, in its place. */
export const pdfForkedInPlace = {
  ...inventory,
  library: inventory.library.map((e) =>
    e.name === "pdf"
      ? ownEntry("pdf", "h-pdf", { ...fromPdf, placements: e.placements })
      : e
  ),
  scan_counter: 2,
} satisfies InlineEvent;

/** After `skill fork pdf --name my-pdf`: my-pdf beside pdf, which stays as it was. */
export const pdfForkedBeside = {
  ...inventory,
  library: [...inventory.library, ownEntry("my-pdf", "h-my-pdf", fromPdf)],
  scan_counter: 2,
  skills: [
    ...inventory.skills,
    ownNode("my-pdf", "h-my-pdf", "Read and convert PDF files"),
  ],
} satisfies InlineEvent;

/** After `skill fork commit-helper`: the fork in the library, the plugin's copy where it was. */
export const commitHelperForked = {
  ...inventory,
  library: [...inventory.library, ownEntry("commit-helper", "h-commit-fork")],
  scan_counter: 2,
  skills: [
    ...inventory.skills,
    ownNode(
      "commit-helper",
      "h-commit-fork",
      "Write commit messages the way the team does"
    ),
  ],
} satisfies InlineEvent;

/** After `skill rename commit-helper my-commit-helper`: the fork under its new name. */
export const commitHelperRenamed = {
  ...inventory,
  library: [
    ...inventory.library,
    // A rename keeps the skill's fork id.
    ownEntry("my-commit-helper", "h-commit-renamed", {
      fork_id: "f-commit-helper",
    }),
  ],
  scan_counter: 3,
  skills: [
    ...inventory.skills,
    ownNode(
      "my-commit-helper",
      "h-commit-renamed",
      "Write commit messages the way the team does"
    ),
  ],
} satisfies InlineEvent;

const teamTools: Plugin = {
  configuration: "claude-code",
  hooks: [],
  logical_id: "plugin:team-tools",
  marketplace: "team-marketplace",
  name: "team-tools",
  path: "/home/me/.claude/plugins/team-tools",
  physical_id: "plugin:team-tools",
  version: "0.3.0",
};

/** A second plugin, team-tools, provides a commit-helper of its own. */
export const twoPluginsInventory = {
  ...inventory,
  plugins: [...inventory.plugins, teamTools],
  skills: [
    ...inventory.skills,
    {
      content_hash: "h-team-commit",
      description: "The team's commit messages",
      logical_id: "skill:h-team-commit",
      name: "commit-helper",
      occurrences: [
        {
          configuration: "claude-code",
          id: "claude-code:/home/me/.claude-code/plugins/team-tools/skills/commit-helper",
          kind: "directory",
          path: "/home/me/.claude-code/plugins/team-tools/skills/commit-helper",
          plugin: "team-tools",
          resolved_path:
            "/home/me/.claude/plugins/team-tools/skills/commit-helper",
          scope: "user",
        },
      ],
      physical_id: "skill:h-team-commit",
    },
  ],
} satisfies InlineEvent;

/** The library_skill event `skill fork` writes for the fork it made. */
export const forked = (name: string): InlineEvent => ({
  name,
  type: "library_skill",
});

/** The refusal of an in-place fork of a skill whose library entry is a symlink. */
export const refusedInPlace: InlineEvent = {
  code: "refused",
  hint: "replace the link with the directory it points to, then run 'agentx skill fork pdf' again, or fork it under a new name with 'agentx skill fork pdf --name <new>'",
  message:
    "/home/me/.agents/skills/pdf is a symlink to /home/me/Code/pdf; forking pdf in its place keeps the skill in the library, which needs the library entry to be the directory itself",
  type: "error",
};
