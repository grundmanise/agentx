// The sources a skill can be published to, from the sources the inventory lists: those git lets
// this machine write to, the Default, where a first publish goes unless another is picked, and the
// skills there is something to publish of.
import type { Source } from "#/cli/events.gen.ts";
import { folderMissing } from "#/screens/skills/projection.ts";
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

/** A skill of a writable source edited since it was published. */
export const hasEditsToPublish = (row: SkillRow, sources: readonly Source[]) =>
  row.modified && inWritableSource(row, sources);

/** The source a first publish goes to unless another is picked: the Default, or the only one. */
export const firstTarget = (sources: readonly Source[]) => {
  const writable = writableSources(sources);
  return (
    defaultSource(writable) ?? (writable.length === 1 ? writable[0] : undefined)
  );
};

/** What the user set for one skill in the title bar's publish popover. */
export interface PublishChoice {
  checked?: boolean;
  /** What changed, from the skill's dialog. */
  message?: string;
  /** The id of the source a first publish goes to. */
  to?: string;
}

/** A skill there is something to publish of. */
export interface PublishItem {
  row: SkillRow;
  /** Whether it was never published: it is a skill of this machine. */
  fresh: boolean;
  /** Where it goes; undefined for a new skill until the user picks one. */
  target: Source | undefined;
  checked: boolean;
  message: string;
}

/**
 * Every skill there is something to publish of, in name order: the skills of writable sources with
 * edits, and the skills of this machine whose folder is there. A publish of several takes the checked ones: at first
 * those with edits, since a new skill is shared only once the user checks it.
 */
export const publishItems = (
  rows: SkillRow[],
  sources: readonly Source[],
  choices: Readonly<Record<string, PublishChoice>>
): PublishItem[] => {
  const writable = writableSources(sources);
  const items = rows.flatMap((row): PublishItem[] => {
    const fresh = row.kind === "machine";
    const listed = fresh
      ? !folderMissing(row)
      : hasEditsToPublish(row, sources);
    if (writable.length === 0 || !listed) {
      return [];
    }
    const choice = choices[row.name];
    const target = fresh
      ? (writable.find((s) => s.id === choice?.to) ?? firstTarget(sources))
      : writable.find((s) => s.url === row.entry?.source);
    return [
      {
        checked: target !== undefined && (choice?.checked ?? !fresh),
        fresh,
        message: choice?.message ?? "",
        row,
        target,
      },
    ];
  });
  items.sort((a, b) => a.row.name.localeCompare(b.row.name));
  return items;
};
