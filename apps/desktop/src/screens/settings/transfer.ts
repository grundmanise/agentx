// What the Save snapshot and Apply snapshot sections of Settings read from a name, a path and
// the Sources slice: pure functions, so that the sections show only what the CLI reports.
import type { Source } from "#/cli/events.gen.ts";

/** The name Save starts with: the snapshot is written to the library as agentx-snapshot.json. */
export const DEFAULT_SNAPSHOT_NAME = "agentx-snapshot";

/**
 * Whether `snapshot save <name>` takes `name`, by the CLI's rule for a snapshot name: a file
 * name with no extension and no slash, which also rules out a hidden one, since its leading dot
 * starts an extension. A leading `-` would be read as a flag.
 */
export const isSnapshotName = (name: string) =>
  name !== "" && !/[./\\]/u.test(name) && !name.startsWith("-");

/** The last part of a path the open dialog returned: "agentx-snapshot.json". */
export const fileName = (path: string) =>
  /[^/\\]+(?=[/\\]*$)/u.exec(path)?.[0] ?? path;

/**
 * The sources of the settings this machine has not fetched, as `source list` reports them: a
 * source whose event carries no `commit` (the store holds no ref for it). Applying a snapshot
 * restores the settings entry of such a source and nothing of the source itself.
 */
export const notFetched = (sources: readonly Source[]) =>
  sources.filter((s) => s.commit === undefined);

/**
 * The `source add` that adds `source` again as the settings hold it: its address, over SSH or HTTPS,
 * with `#<pin>` when it is pinned.
 */
export const sourceAddArgs = (source: Source): string[] => {
  const url = source.address ?? source.url;
  const pin = source.pin ?? "";
  return ["source", "add", pin === "" ? url : `${url}#${pin}`];
};
