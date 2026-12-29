// The machine the Fork and Rename tests run against: the Agents fixture's machine, the inventories
// serve reports after each fork and a rename, a second plugin that provides a skill of the same
// name, and the events `skill fork` answers with.
import type { LibraryEntry, Plugin, SkillNode } from "#/cli/events.gen.ts";

import {
  occurrenceAt,
  skillNode,
  universalPath,
  universalPlacements,
} from "../harness/cli.ts";
import type { InlineEvent } from "../harness/cli.ts";
import { inventory, LIBRARY } from "./agents.ts";
import { ACME } from "./skills.ts";

export { inventory } from "./agents.ts";

const WORKTREES = "/home/me/.agentx/worktrees";

/** A skill of this machine with its skill folder outside the library, in Claude Code and Universal. */
const ownEntry = (
  name: string,
  hash: string,
  from: Partial<LibraryEntry> = {}
): LibraryEntry => ({
  content_hash: hash,
  drift: ["not published"],
  kind: "managed",
  name,
  placements: [
    {
      configuration: "claude-code",
      kind: "symlink",
      mode: "symlink",
      path: `/home/me/.claude-code/skills/${name}`,
    },
    ...universalPlacements(name),
  ],
  state: "current",
  ...from,
});

const ownNode = (name: string, hash: string, description: string) => {
  const resolved = `${WORKTREES}/${name}/${name}`;
  return skillNode(`skill:${hash}`, name, { kind: "own" }, description, [
    occurrenceAt(
      `/home/me/.claude-code/skills/${name}`,
      hash,
      "symlink",
      resolved
    ),
    occurrenceAt(`${universalPath}/${name}`, hash, "symlink", resolved),
    occurrenceAt(`${LIBRARY}/${name}`, hash, "directory", resolved),
  ]);
};

/** The upstream a fork of pdf keeps. */
const fromPdf: Partial<LibraryEntry> = {
  upstream: ACME,
  upstream_subpath: "pdf",
};

/** After `skill fork pdf`: pdf is a skill of this machine, in its place. */
export const pdfForkedInPlace = {
  ...inventory,
  library: inventory.library.map((e) =>
    e.name === "pdf"
      ? ownEntry("pdf", "h-pdf", { ...fromPdf, placements: e.placements })
      : e
  ),
  scan_counter: 2,
  skills: inventory.skills.map((n): SkillNode =>
    n.name === "pdf" ? { ...n, origin: { kind: "own" } } : n
  ),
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
    ownEntry("my-commit-helper", "h-commit-renamed"),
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
  logical_id: "plugin:team-tools",
  marketplace: "team-marketplace",
  name: "team-tools",
  occurrences: [
    {
      hooks: [],
      id: "occurrence:/home/me/.claude/plugins/team-tools",
      path: "/home/me/.claude/plugins/team-tools",
      version: "0.3.0",
    },
  ],
  physical_id: "plugin:team-tools",
};

/** A second plugin, team-tools, provides a commit-helper of its own, in a folder Claude Code reads. */
export const twoPluginsInventory = {
  ...inventory,
  configurations: inventory.configurations.map((c) =>
    c.id === "claude-code"
      ? {
          ...c,
          plugin_dirs: [
            ...c.plugin_dirs,
            "/home/me/.claude/plugins/team-tools",
          ],
        }
      : c
  ),
  plugins: [...inventory.plugins, teamTools],
  skills: [
    ...inventory.skills,
    skillNode(
      "skill:h-team-commit",
      "commit-helper",
      { kind: "plugin", plugin: "plugin:team-tools" },
      "The team's commit messages",
      [
        occurrenceAt(
          "/home/me/.claude/plugins/team-tools/skills/commit-helper",
          "h-team-commit"
        ),
      ]
    ),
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
    "/home/me/.agentx/skills/pdf is a symlink to /home/me/Code/pdf; forking pdf keeps the skill in the library, which needs the library entry to be the directory itself",
  type: "error",
};
