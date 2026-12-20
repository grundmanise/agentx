// The Skills fixture's machine with two more library skills, one whose source was removed and one
// the CLI refuses to adopt: what the banners that settle a skill and a refused skill are tested
// against.
import type { LibraryEntry, SkillNode } from "#/cli/events.gen.ts";

import {
  libraryPath,
  occurrenceAt,
  skillNode,
  universalPath,
  universalPlacements,
} from "../harness/cli.ts";
import type { InlineEvent } from "../harness/cli.ts";
import { inventory as skillsInventory } from "./skills.ts";

export const OLD = "https://github.com/old/skills";
const LIBRARY = libraryPath;

/**
 * A skill of a source that was removed from this machine, and an unmanaged skill the CLI refuses
 * to adopt: the library holds a symlink of it, and its record names nowhere to install it from.
 */
const more: LibraryEntry[] = [
  {
    content_hash: "h-lint",
    drift: ["source removed"],
    kind: "managed",
    name: "lint",
    placements: [
      {
        configuration: "claude-code",
        kind: "symlink",
        mode: "symlink",
        path: "/home/me/.claude-code/skills/lint",
      },
      ...universalPlacements("lint"),
    ],
    source: OLD,
    source_hash: "h-lint",
    state: "current",
    subpath: "lint",
  },
  {
    content_hash: "h-legacy",
    kind: "unmanaged",
    name: "legacy",
    placements: universalPlacements("legacy"),
  },
];

/**
 * A library skill from `origin`: a folder in the library, or a symlink to `linkedTo`, and
 * Universal's link to it.
 */
const node = (
  name: string,
  hash: string,
  description: string,
  origin: SkillNode["origin"],
  linkedTo?: string
): SkillNode =>
  skillNode(`skill:${hash}`, name, origin, description, [
    occurrenceAt(
      `${universalPath}/${name}`,
      hash,
      "symlink",
      linkedTo ?? `${LIBRARY}/${name}`
    ),
    occurrenceAt(
      `${LIBRARY}/${name}`,
      hash,
      linkedTo === undefined ? "directory" : "symlink",
      linkedTo ?? `${LIBRARY}/${name}`
    ),
  ]);

/**
 * The serve child's first inventory on this machine. What `skill import` can adopt is the skill
 * of the Skills fixture, and it refuses the symlink.
 */
export const inventory = {
  ...skillsInventory,
  adoptable: [
    {
      refused: [
        { name: "legacy", path: "/home/me/work/legacy", reason: "symlink" },
      ],
      skills: [],
      tool: "vercel",
    },
    ...skillsInventory.adoptable,
  ],
  library: [...skillsInventory.library, ...more],
  skills: [
    ...skillsInventory.skills,
    node("lint", "h-lint", "Lint a change before it lands", {
      kind: "source",
      source: OLD,
    }),
    node(
      "legacy",
      "h-legacy",
      "Format a changelog from release tags",
      { kind: "machine" },
      "/home/me/work/legacy"
    ),
  ],
} satisfies InlineEvent;
