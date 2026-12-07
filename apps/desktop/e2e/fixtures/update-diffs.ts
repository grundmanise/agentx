// What `skill show <name>` emits of the updates of e2e/fixtures/updates.ts: one `diff` event that
// says `update` per file the update changes, sorted by path, each with the patch git wrote.
import type { InlineEvent } from "../harness/cli.ts";
import { draftConflict } from "./merge.ts";

/** The newer version of pdf from its source: SKILL.md edited, a script added. */
export const pdfUpdateDiffs: InlineEvent[] = [
  {
    name: "pdf",
    patch: [
      "diff --git a/SKILL.md b/SKILL.md",
      "index 3f2a9c1..8e7d6c5 100644",
      "--- a/SKILL.md",
      "+++ b/SKILL.md",
      "@@ -1,6 +1,7 @@",
      " ---",
      " name: pdf",
      "-description: Fill and merge PDF forms.",
      "+description: Fill, merge and convert PDF forms.",
      " ---",
      " ",
      " # PDF",
      "+Run scripts/convert.py to turn a form into text.",
      "",
    ].join("\n"),
    path: "SKILL.md",
    status: "modified",
    type: "diff",
    update: true,
  },
  {
    name: "pdf",
    patch: [
      "diff --git a/scripts/convert.py b/scripts/convert.py",
      "new file mode 100644",
      "index 0000000..5d1c0a2",
      "--- /dev/null",
      "+++ b/scripts/convert.py",
      "@@ -0,0 +1,2 @@",
      "+import sys",
      "+print(open(sys.argv[1]).read())",
      "",
    ].join("\n"),
    path: "scripts/convert.py",
    status: "added",
    type: "diff",
    update: true,
  },
];

/**
 * The new version of the original pdf-letters was forked from, the update's upstream step:
 * SKILL.md edited, examples gone.
 */
export const lettersUpdateDiffs: InlineEvent[] = [
  {
    name: "pdf-letters",
    patch: [
      "diff --git a/SKILL.md b/SKILL.md",
      "index 1a2b3c4..9b8c7d6 100644",
      "--- a/SKILL.md",
      "+++ b/SKILL.md",
      "@@ -3,1 +3,1 @@",
      "-See examples.md for letters.",
      "+Write letters from the form fields.",
      "",
    ].join("\n"),
    path: "SKILL.md",
    status: "modified",
    step: "upstream",
    type: "diff",
    update: true,
  },
  {
    name: "pdf-letters",
    patch: [
      "diff --git a/examples.md b/examples.md",
      "deleted file mode 100644",
      "index 4c3b2a1..0000000",
      "--- a/examples.md",
      "+++ /dev/null",
      "@@ -1,2 +0,0 @@",
      "-# Examples",
      "-Dear Sir or Madam,",
      "",
    ].join("\n"),
    path: "examples.md",
    status: "deleted",
    step: "upstream",
    type: "diff",
    update: true,
  },
];

/** The newer version of review from its source: SKILL.md edited. */
export const reviewUpdateDiffs: InlineEvent[] = [
  {
    name: "review",
    patch: [
      "diff --git a/SKILL.md b/SKILL.md",
      "index 1a2b3c4..9b8c7d6 100644",
      "--- a/SKILL.md",
      "+++ b/SKILL.md",
      "@@ -2,1 +2,1 @@",
      "-description: Review a pull request.",
      "+description: Review a pull request, file by file.",
      "",
    ].join("\n"),
    path: "SKILL.md",
    status: "modified",
    type: "diff",
    update: true,
  },
];

/** What another of your machines published to release-notes: a template added. */
export const releaseNotesUpdateDiffs: InlineEvent[] = [
  {
    name: "release-notes",
    patch: [
      "diff --git a/template.md b/template.md",
      "new file mode 100644",
      "index 0000000..77e1d0c",
      "--- /dev/null",
      "+++ b/template.md",
      "@@ -0,0 +1,2 @@",
      "+# Release notes",
      "+## What changed",
      "",
    ].join("\n"),
    path: "template.md",
    status: "added",
    step: "hub",
    type: "diff",
    update: true,
  },
];

/**
 * What another of your machines published to pdf-letters, when the hub holds it besides the newer
 * version from upstream: the hub step, which comes first, alone.
 */
export const lettersHubDiffs: InlineEvent[] = releaseNotesUpdateDiffs.map(
  (d) => ({ ...d, name: "pdf-letters" })
);

/**
 * What the read of each skill of e2e/fixtures/updates.ts says of its update, by name: the diffs, or
 * for draft, whose merge is pending, its conflict.
 */
export const updateDiffsOf: Record<string, InlineEvent[]> = {
  draft: [draftConflict],
  pdf: pdfUpdateDiffs,
  "pdf-letters": lettersUpdateDiffs,
  "release-notes": releaseNotesUpdateDiffs,
  review: reviewUpdateDiffs,
};
