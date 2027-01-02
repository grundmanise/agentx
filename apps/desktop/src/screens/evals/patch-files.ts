/** One file of a diff of several: its path, and its part of the diff. */
export interface PatchFile {
  path: string;
  patch: string;
}

const FILE_START = /^diff --git /mu;
const NEW_PATH = /^\+\+\+ b\/(?<path>.+)$/mu;
const OLD_PATH = /^--- a\/(?<path>.+)$/mu;
const HEADER_PATH = /^a\/.+ b\/(?<path>.+)$/mu;

/** The files of the diff git wrote, in its order. */
export const patchFiles = (diff: string): PatchFile[] =>
  diff
    .split(FILE_START)
    .slice(1)
    .map((patch) => ({
      patch,
      path:
        (
          NEW_PATH.exec(patch) ??
          OLD_PATH.exec(patch) ??
          HEADER_PATH.exec(patch)
        )?.groups?.path ?? "",
    }));
