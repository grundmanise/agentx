// The rows of the merge dialog (DESIGN.md §6 "Merge dialog"): two versions of a file lined up
// with VS Code's diff, as its side-by-side diff editor lines them up.
import { changeSegments } from "#/components/code-pane.tsx";
import type { Segment } from "#/components/code-pane.tsx";
import { DefaultLinesDiffComputer } from "#/vendor/vscode-diff/index.ts";

/** One side of a row: a line of the file with its number, or nothing where the other side has more. */
export interface Cell {
  number: number;
  text: string;
  changed: boolean;
  segments?: Segment[];
}

/** One row of the two versions side by side: the local line on the left, the remote on the right. */
export interface SideRow {
  local?: Cell;
  remote?: Cell;
}

const differ = new DefaultLinesDiffComputer();
const MAX_COMPUTATION_MS = 200;

const linesOf = (text: string) => {
  const lines = text.split("\n");
  if (lines.at(-1) === "") {
    lines.pop();
  }
  return lines;
};

const plain = (lines: readonly string[], index: number): Cell => ({
  changed: false,
  number: index + 1,
  text: lines[index] ?? "",
});

/** The lines of a file shown alone, as the one side of a file the other side deleted. */
export const alone = (text: string): Cell[] =>
  linesOf(text).map((_, i, lines) => plain(lines, i));

/**
 * The two versions of a file as aligned rows: lines both hold sit on one row, and each change has
 * as many rows as its longer side, the shorter side left empty under its lines.
 */
export const sideBySide = (local: string, remote: string): SideRow[] => {
  const left = linesOf(local);
  const right = linesOf(remote);
  if (left.length === 0 || right.length === 0) {
    return left.length === right.length
      ? []
      : Array.from({ length: Math.max(left.length, right.length) }, (_, i) => ({
          local:
            left.length > 0 ? { ...plain(left, i), changed: true } : undefined,
          remote:
            right.length > 0
              ? { ...plain(right, i), changed: true }
              : undefined,
        }));
  }
  const { changes } = differ.computeDiff(left, right, {
    computeMoves: false,
    ignoreTrimWhitespace: false,
    maxComputationTimeMs: MAX_COMPUTATION_MS,
  });
  const rows: SideRow[] = [];
  let l = 0;
  let r = 0;
  for (const change of changes) {
    const lFrom = change.original.startLineNumber - 1;
    const rFrom = change.modified.startLineNumber - 1;
    while (l < lFrom && r < rFrom) {
      rows.push({ local: plain(left, l), remote: plain(right, r) });
      l += 1;
      r += 1;
    }
    const lTo = change.original.endLineNumberExclusive - 1;
    const rTo = change.modified.endLineNumberExclusive - 1;
    const removed = left.slice(lFrom, lTo);
    const added = right.slice(rFrom, rTo);
    const segments =
      removed.length > 0 && added.length > 0
        ? changeSegments(removed, added)
        : undefined;
    for (let k = 0; k < Math.max(removed.length, added.length); k += 1) {
      rows.push({
        local:
          k < removed.length
            ? {
                changed: true,
                number: lFrom + k + 1,
                segments: segments?.[0][k],
                text: removed[k] ?? "",
              }
            : undefined,
        remote:
          k < added.length
            ? {
                changed: true,
                number: rFrom + k + 1,
                segments: segments?.[1][k],
                text: added[k] ?? "",
              }
            : undefined,
      });
    }
    l = lTo;
    r = rTo;
  }
  while (l < left.length || r < right.length) {
    rows.push({
      local: l < left.length ? plain(left, l) : undefined,
      remote: r < right.length ? plain(right, r) : undefined,
    });
    l += 1;
    r += 1;
  }
  return rows;
};
