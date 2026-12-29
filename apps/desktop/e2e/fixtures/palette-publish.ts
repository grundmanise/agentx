// The machine the title bar's publish status and the palette tests run against: two edited skills of
// the user's own source and one of a source shared with others, which this machine can write to,
// one skill of this machine, and one of a read-only source with an update the inventory offers.
// Variants: nothing to publish, and no source to publish to. Inline events with only the fields the
// tests check.
import type {
  LibraryEntry,
  LibraryPlacement,
  Source,
} from "#/cli/events.gen.ts";

import { universalPlacements } from "../harness/cli.ts";
import type { InlineEvent, MockCli } from "../harness/cli.ts";
import { ACME, configurations, filesOf, MINE, ZETA } from "./skills.ts";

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
  state: LibraryEntry["state"] = "current"
): LibraryEntry => ({
  content_hash: `h-${name}`,
  kind: "managed",
  name,
  placements: placements(name),
  source,
  source_hash: `h-${name}`,
  state,
  subpath: name,
});

/** changelog, notes and review hold edits not published; draft is only on this machine. */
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
  ofSource("notes", MINE, "modified"),
  ofSource("pdf", ZETA),
  ofSource("review", ACME, "modified"),
];

/** The same skills of the sources, with nothing to publish. */
export const syncedLibrary: LibraryEntry[] = library
  .filter((entry) => entry.source !== undefined)
  .map((entry) => ({ ...entry, state: "current" }));

/** The inventory of `entries` and the sources `listed`, with when the last update check ended if one did. */
export const inventoryOf = (
  entries: LibraryEntry[],
  listed: Source[],
  checked?: string
) =>
  ({
    configurations,
    library: entries,
    scan_counter: 1,
    sources: listed,
    type: "inventory",
    ...(checked === undefined ? {} : { updates_checked: checked }),
  }) satisfies InlineEvent;

/** A newer version of pdf from its source, as pdf's library entry carries it. */
const pdfUpdate: Partial<LibraryEntry> = {
  candidate: { content_hash: "h-pdf-next" },
};

/** The sources the inventory lists: two this machine can write to, and one it cannot. */
export const sources: Source[] = [
  { access: "writable", default: true, id: "2222222222222222", url: MINE },
  { access: "writable", id: "1111111111111111", url: ACME },
  { access: "read-only", id: "3333333333333333", url: ZETA },
];

export type Variant = "edited" | "synced" | "read-only";

export interface LaunchOptions {
  /** Whether the inventory offers the update of pdf; it does unless a test says otherwise. */
  update?: boolean;
  /** When the last update check ended, as the inventory says it; no check ended by default. */
  checked?: string;
}

/**
 * Starts the app on the fixture machine: serve writes the inventory of `variant`, with the updates
 * it offers, and every read the Skills screen runs for a selected skill is registered.
 */
export const launch = (
  cli: MockCli,
  variant: Variant = "edited",
  { update = true, checked }: LaunchOptions = {}
) => {
  const entries = (variant === "synced" ? syncedLibrary : library).map(
    (entry) => ({
      ...entry,
      ...(update && entry.name === "pdf" ? pdfUpdate : {}),
    })
  );
  const listed =
    variant === "read-only"
      ? sources.filter((s) => s.access === "read-only")
      : sources;
  cli.onServeStart({
    events: [inventoryOf(entries, listed, checked)],
  });
  for (const entry of entries) {
    cli.register(["skill", "show", entry.name], {
      events: filesOf(entry.name),
    });
  }
  // What the Sources screen reads when it opens: the first source's skills.
  cli.serveListing(MINE, []);
};
