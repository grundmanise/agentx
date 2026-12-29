// Editing a skill in the editor the user chose (Settings, Editor): which skills offer Edit, and
// the file that opens. The app opens the file and nothing else; the inventory that follows an edit
// shows what changed, as it does for an edit made anywhere else.
import type { Source } from "#/cli/events.gen.ts";
import { folderMissing } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { inWritableSource } from "#/screens/skills/writable.ts";

/**
 * Whether the detail pane offers Edit: for a skill the user may write to without losing the edit
 * or diverging silently. That is a skill of this machine, a skill of a source the user can write
 * to, which takes the edits back with Publish, and a skill of a read-only source that is already
 * edited (`state` `modified`), whose edits an update keeps and the "Edited locally" banner shows.
 * Not an unmodified skill of a read-only source, whose first edit would quietly turn it into one
 * the update merges; not a plugin's skill, which the plugin overwrites; and not an unmanaged skill
 * or one a client holds on its own, which agentx does not track. Nor a skill whose folder is
 * missing.
 */
export const canEdit = (row: SkillRow, sources: readonly Source[]) =>
  row.entry !== undefined &&
  !folderMissing(row) &&
  (row.kind === "machine" ||
    (row.kind === "source" && row.modified) ||
    inWritableSource(row, sources));

/** The `SKILL.md` of the library skill `name`, `library` being where agentx keeps the library. */
export const skillFile = (library: string, name: string) =>
  `${library}/${name}/SKILL.md`;
