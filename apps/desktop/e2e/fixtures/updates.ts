// The machine the Updates tests run against: the Skills fixture with one skill of each kind of
// update, as the inventory's library entries carry it (`candidate`), and the
// `update_available` events `skill check-updates` emits for them. Inline events with only the
// fields the tests check, typed by the generated event types.
import { SCHEMA_VERSION } from "#/cli/events.gen.ts";
import type { LibraryEntry, UpdateAvailableEvent } from "#/cli/events.gen.ts";

import type { InlineEvent } from "../harness/cli.ts";
import { ACME, inventory, library, MINE } from "./skills.ts";

export { ACME, ZETA } from "./skills.ts";

/** What the library entry of each skill with an update carries, by name. */
const offers: Record<string, Partial<LibraryEntry>> = {
  // An update of draft, whose pending merge comes first: it is not offered.
  draft: {
    candidate: {
      content_hash: "h-draft-next",
    },
  },
  // A newer version of pdf from its source.
  pdf: {
    candidate: {
      content_hash: "h-pdf-next",
    },
  },
  // A newer version of the original pdf-letters was forked from.
  "pdf-letters": {
    candidate: {
      content_hash: "h-letters-next",
    },
  },
  // A newer version of release-notes from the user's own source.
  "release-notes": {
    candidate: {
      content_hash: "h-release-notes-next",
    },
  },
  // A newer version of review, which holds edits, from its source.
  review: {
    candidate: {
      content_hash: "h-review-next",
    },
  },
};

/**
 * The Skills library with an update for each skill of `names`, and none for the others:
 * release-notes is a skill of the user's own source, pdf-letters, a fork of this machine, holds
 * edits, and draft has a pending merge. No placement is displaced, so each update's banner shows.
 */
export const libraryWith = (names: readonly string[]): LibraryEntry[] =>
  library.map((entry) => {
    const { candidate: _, ...current } = entry;
    return {
      ...current,
      placements: entry.placements.filter((p) => p.kind === p.mode),
      ...(entry.name === "pdf-letters" ? { state: "modified" as const } : {}),
      ...(entry.name === "release-notes"
        ? {
            source: MINE,
            source_hash: "h-rn",
            state: "current" as const,
            subpath: "release-notes",
          }
        : {}),
      ...(entry.name === "draft" ? { pending_merge: true } : {}),
      ...(names.includes(entry.name) ? offers[entry.name] : {}),
    };
  });

/** Every skill of the fixture with an update. */
export const updated = Object.keys(offers);

/** The Skills library with every update, as the inventory carries it once a check found them. */
export const updatesLibrary = libraryWith(updated);

/** The inventory of the Skills fixture with `entries` as its library. */
export const inventoryOf = (entries: LibraryEntry[]) =>
  ({
    ...inventory,
    library: entries,
    skills: inventory.skills.map((node) =>
      node.name === "release-notes"
        ? { ...node, origin: { kind: "source" as const, source: MINE } }
        : node
    ),
  }) satisfies InlineEvent;

/** The serve child's first inventory on this machine, with every update. */
export const updatesInventory = inventoryOf(updatesLibrary);

const event = (
  fields: Partial<UpdateAvailableEvent> & { name: string }
): UpdateAvailableEvent => ({
  candidate: `c0ffee${fields.name}`,
  candidate_hash: `h-${fields.name}-next`,
  files: [],
  kind: "managed",
  schema_version: SCHEMA_VERSION,
  source_hash: `h-${fields.name}-base`,
  type: "update_available",
  ...fields,
});

/** What `skill check-updates` emits for pdf's update. */
export const pdfUpdate = event({
  files: [
    { path: "SKILL.md", status: "modified" },
    { path: "scripts/convert.py", status: "added" },
  ],
  name: "pdf",
  source: ACME,
  subpath: "pdf",
});

/** What `skill check-updates` emits for review's update. */
export const reviewUpdate = event({
  files: [{ path: "SKILL.md", status: "modified" }],
  name: "review",
  source: ACME,
  subpath: "review",
});

/** What `skill check-updates` emits for pdf-letters' update from its upstream. */
const lettersUpdate = event({
  files: [
    { path: "SKILL.md", status: "modified" },
    { path: "examples.md", status: "deleted" },
  ],
  name: "pdf-letters",
  upstream: ACME,
  upstream_subpath: "pdf",
});

/** What `skill check-updates` emits for release-notes' update. */
const releaseNotesUpdate = event({
  files: [{ path: "template.md", status: "added" }],
  name: "release-notes",
  source: MINE,
  subpath: "release-notes",
});

/** What `skill check-updates` emits for draft's update. */
const draftUpdate = event({
  files: [{ path: "SKILL.md", status: "modified" }],
  name: "draft",
});

/** Every update `skill check-updates` finds, sorted by name, as the CLI emits them. */
export const allUpdates: UpdateAvailableEvent[] = [
  draftUpdate,
  pdfUpdate,
  lettersUpdate,
  releaseNotesUpdate,
  reviewUpdate,
];
