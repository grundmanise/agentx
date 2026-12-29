// The sources a skill can be published to, from the sources the inventory lists: those git lets
// this machine write to, the Default, where a first publish goes unless another is picked, and the
// skills Publish all publishes.
import type { Source } from "#/cli/events.gen.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";

/** The sources a skill can be published to, in the order the inventory lists them. */
export const writableSources = (sources: readonly Source[]) =>
  sources.filter((s) => s.access === "writable");

/** The Default, when the user picked one. */
export const defaultSource = (sources: readonly Source[]) =>
  sources.find((s) => s.default === true);

/** Whether `row` is a skill of a source this machine can write to, and that still holds it. */
export const inWritableSource = (row: SkillRow, sources: readonly Source[]) =>
  row.kind === "source" &&
  row.entry?.drift?.includes("upstream removed") !== true &&
  writableSources(sources).some((s) => s.url === row.entry?.source);

/** The writable sources `row` can move to: every one but its own, when it is a writable source's. */
export const moveTargets = (row: SkillRow, sources: readonly Source[]) =>
  inWritableSource(row, sources)
    ? writableSources(sources).filter((s) => s.url !== row.entry?.source)
    : [];

/** A skill of a writable source edited since it was published, which Publish all publishes. */
export const hasEditsToPublish = (row: SkillRow, sources: readonly Source[]) =>
  row.modified && inWritableSource(row, sources);

/** The skills to publish to one source, in name order. */
export interface ToPublish {
  source: Source;
  names: string[];
}

/** What Publish all publishes, by source: each skill of a writable source with edits. */
export const toPublish = (
  rows: SkillRow[],
  sources: readonly Source[]
): ToPublish[] =>
  writableSources(sources).flatMap((source) => {
    const names = rows
      .filter(
        (row) =>
          row.entry?.source === source.url && hasEditsToPublish(row, sources)
      )
      .map((row) => row.name);
    names.sort((a, b) => a.localeCompare(b));
    return names.length === 0 ? [] : [{ names, source }];
  });
