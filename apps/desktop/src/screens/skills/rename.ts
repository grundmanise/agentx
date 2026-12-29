// What renaming a skill of this machine or of a writable source takes, as pure functions over rows: whether Rename
// takes a skill, the command line, and a refusal's hint in the Rename dialog's own words
// (docs/spec/cli-contract.md, "Renaming a skill of this machine").
import type { ErrorEvent, Source } from "#/cli/events.gen.ts";
import { againRule, doctorRule, rewriteHint } from "#/lib/app-hint.ts";
import type { HintRule } from "#/lib/app-hint.ts";
import { folderMissing } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { inWritableSource } from "#/screens/skills/writable.ts";

/** Whether `skill rename` takes `row`: the user's own to name, on this machine or in a source they can write to. */
export const canRename = (row: SkillRow, sources: readonly Source[]) =>
  (row.kind === "machine" || inWritableSource(row, sources)) &&
  !folderMissing(row);

/** `skill rename <old> <new>`. */
export const renameArgs = (old: string, newName: string): string[] => [
  "skill",
  "rename",
  old,
  newName,
];

/** The hints of `skill rename` that name a command, matched whole. */
const renameHintRules: HintRule[] = [
  {
    app: () => "choose another name",
    cli: /^choose another name with '.+'$/u,
  },
  {
    app: ({ old }) => `remove ${old ?? "it"} to finish the rename`,
    cli: /^run 'agentx skill remove (?<old>\S+)' to finish the rename$/u,
  },
  doctorRule,
  againRule("rename again"),
];

/**
 * The hint the Rename dialog shows for `error`: the CLI's, in the dialog's words where it names a
 * command.
 */
export const renameHint = (error: ErrorEvent): string | undefined =>
  rewriteHint(error.hint, renameHintRules);
