// What an edit of a Markdown file touched, however large it is: how many lines came and went, and
// the headings they stand under.
import type { Change } from "#/lib/text-patch.ts";

export interface FileEdit {
  added: number;
  removed: number;
  /** The headings of the sections with a changed line, in the file's order. */
  sections: string[];
}

const HEADING = /^#{1,6}\s+(?<title>.+?)\s*#*$/u;
const FENCE = /^\s*(?:```|~~~)/u;

/** For each line, the heading it stands under, or is; undefined for a blank one or above the first. */
const headingsOf = (lines: readonly string[]) => {
  let heading: string | undefined;
  let fenced = false;
  return lines.map((line) => {
    if (FENCE.test(line)) {
      fenced = !fenced;
    } else if (!fenced) {
      heading = HEADING.exec(line)?.groups?.title ?? heading;
    }
    return line.trim() === "" ? undefined : heading;
  });
};

/** What `changes` did, which turn the lines `old` into `now`. */
export const fileEdit = (
  old: readonly string[],
  now: readonly string[],
  changes: readonly Change[]
): FileEdit => {
  const oldHeadings = headingsOf(old);
  const headings = headingsOf(now);
  const sum = (count: (change: Change) => number) =>
    changes.reduce((total, change) => total + count(change), 0);
  const touched = changes.flatMap((c) => [
    ...oldHeadings.slice(c.from, c.to),
    ...headings.slice(c.newFrom, c.newTo),
  ]);
  return {
    added: sum((c) => c.newTo - c.newFrom),
    removed: sum((c) => c.to - c.from),
    sections: [...new Set(touched.filter((h) => h !== undefined))],
  };
};
