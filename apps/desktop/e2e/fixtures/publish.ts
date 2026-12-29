// The machine the Publish tests run against: an edited skill of each of two sources this machine
// can write to, one of them the Default, a skill of this machine, an edited skill of a read-only
// source and a skill of a source as it was installed. Inline events with only the fields the tests
// check.
import type {
  DiffEvent,
  LibraryEntry,
  LibraryPlacement,
  Source,
} from "#/cli/events.gen.ts";

import { universalPlacements } from "../harness/cli.ts";
import type { InlineEvent } from "../harness/cli.ts";
import { ACME, configurations, filesOf, MINE, ZETA } from "./skills.ts";

/** Placed in Claude Code and in Universal, and seen by the two clients that read it. */
const placements = (name: string): LibraryPlacement[] => [
  {
    configuration: "claude-code",
    kind: "symlink",
    mode: "symlink",
    path: `/home/me/.claude-code/skills/${name}`,
  },
  ...universalPlacements(name),
];

const ofSource = (
  name: string,
  source: string,
  state: LibraryEntry["state"]
): LibraryEntry => ({
  content_hash: state === "modified" ? `h-${name}` : `h-${name}-base`,
  kind: "managed",
  name,
  placements: placements(name),
  source,
  source_hash: `h-${name}-base`,
  state,
  subpath: name,
});

export const library: LibraryEntry[] = [
  ofSource("changelog", MINE, "modified"),
  {
    content_hash: "h-draft",
    drift: ["not published"],
    kind: "managed",
    name: "draft",
    placements: placements("draft"),
    state: "current",
  },
  ofSource("lint", ZETA, "modified"),
  ofSource("pdf", ACME, "current"),
  ofSource("review", ACME, "modified"),
];

export const MINE_ID = "2222222222222222";
export const ACME_ID = "1111111111111111";

const mine: Source = { access: "writable", id: MINE_ID, url: MINE };
const acme: Source = { access: "writable", id: ACME_ID, url: ACME };
const zeta: Source = {
  access: "read-only",
  id: "3333333333333333",
  url: ZETA,
};

/** The sources the inventory lists: two to publish to, the user's own the Default, and one not. */
export const sources: Source[] = [{ ...mine, default: true }, acme, zeta];

/** The same sources, none of them the Default. */
export const sourcesWithoutDefault: Source[] = [mine, acme, zeta];

/** The sources of a machine that can publish to none. */
export const readOnlySources: Source[] = [zeta];

/** The serve child's first inventory on this machine, which lists `listed` as its sources. */
export const inventoryWith = (listed = sources) =>
  ({
    configurations,
    library,
    scan_counter: 1,
    sources: listed,
    type: "inventory",
  }) satisfies InlineEvent;

/** The serve child's first inventory on this machine. */
export const inventory = inventoryWith();

const diff = (
  name: string,
  path: string,
  status: DiffEvent["status"]
): DiffEvent => ({
  name,
  patch: `diff --git a/${path} b/${path}\n`,
  path,
  schema_version: 9,
  status,
  type: "diff",
});

/** The edits of each skill: the files changed since its base. */
export const diffs: Record<string, DiffEvent[]> = {
  changelog: [
    diff("changelog", "SKILL.md", "modified"),
    diff("changelog", "examples.md", "added"),
  ],
  draft: [diff("draft", "SKILL.md", "added")],
  lint: [diff("lint", "SKILL.md", "modified")],
  review: [
    diff("review", ".agentx-origin.json", "modified"),
    diff("review", "SKILL.md", "modified"),
    diff("review", "notes.md", "added"),
    diff("review", "old.md", "deleted"),
  ],
};

/** The `skill show` read of every skill: its files, then its edits. */
export const showReads = library.map((entry) => ({
  args: [entry.name],
  events: [...filesOf(entry.name), ...(diffs[entry.name] ?? [])],
}));
