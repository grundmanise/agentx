/** One file of a diff of several: its path, and its part of the diff. */
export interface PatchFile {
  path: string;
  patch: string;
  /** What changed, for a change that has no lines to show. */
  note?: string;
}

const FILE_START = /^diff --git /mu;
// Git ends a path that has a space with a tab.
const NEW_PATH = /^\+\+\+ b\/(?<path>[^\t\n]+)\t?$/mu;
const OLD_PATH = /^--- a\/(?<path>[^\t\n]+)\t?$/mu;
const HEADER_PATH = /^a\/.+ b\/(?<path>.+)$/mu;

const noteOf = (patch: string) => {
  if (/^Binary files .+ differ$/mu.test(patch) && !/^@@ /mu.test(patch)) {
    return "Binary file";
  }
  return /^new mode /mu.test(patch) && !/^@@ /mu.test(patch)
    ? "Only the file mode changed"
    : undefined;
};

/** The files of the diff git wrote, in its order. */
export const patchFiles = (diff: string): PatchFile[] =>
  diff
    .split(FILE_START)
    .slice(1)
    .map((patch) => ({
      note: noteOf(patch),
      patch,
      path:
        (
          NEW_PATH.exec(patch) ??
          OLD_PATH.exec(patch) ??
          HEADER_PATH.exec(patch)
        )?.groups?.path ?? "",
    }));
