// The unified diff of two texts as git writes one, from the changes a line diff found. The Code pane
// (src/components/code-pane.tsx) finds them and shows the patch.

/** How many kept lines a hunk shows on each side of a change, as git does. */
const CONTEXT = 3;

/** A run of changed lines, 0-based, the ends exclusive. */
export interface Change {
  from: number;
  to: number;
  newFrom: number;
  newTo: number;
}

/** The changes in groups whose context meets, each of which is one hunk. */
const hunksOf = (changes: readonly Change[]): Change[][] => {
  const hunks: Change[][] = [];
  for (const change of changes) {
    const last = hunks.at(-1);
    const previous = last?.at(-1);
    if (
      last !== undefined &&
      previous !== undefined &&
      change.from - previous.to <= 2 * CONTEXT
    ) {
      last.push(change);
    } else {
      hunks.push([change]);
    }
  }
  return hunks;
};

/** The hunks that turn the lines `old` into `now` by `changes`; "" when there are none. */
export const patchOf = (
  old: readonly string[],
  now: readonly string[],
  changes: readonly Change[]
): string =>
  hunksOf(changes)
    .map((hunk) => {
      const [first] = hunk;
      const last = hunk.at(-1);
      if (first === undefined || last === undefined) {
        return "";
      }
      const start = Math.max(0, first.from - CONTEXT);
      const end = Math.min(old.length, last.to + CONTEXT);
      const newStart = first.newFrom - (first.from - start);
      const lines: string[] = [];
      let at = start;
      for (const change of hunk) {
        lines.push(
          ...old.slice(at, change.from).map((line) => ` ${line}`),
          ...old.slice(change.from, change.to).map((line) => `-${line}`),
          ...now.slice(change.newFrom, change.newTo).map((line) => `+${line}`)
        );
        at = change.to;
      }
      lines.push(...old.slice(at, end).map((line) => ` ${line}`));
      const added = lines.filter((line) => !line.startsWith("-")).length;
      return `@@ -${start + 1},${end - start} +${newStart + 1},${added} @@\n${lines.join("\n")}\n`;
    })
    .join("");
