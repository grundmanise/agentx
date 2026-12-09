// The folders dropped on the window, as the import dialog shows their run (`importFolders` in
// `adopt.ts`): pure functions over paths and the run's outcome. The app reads no folder: what a
// path holds is what the CLI says of it.
import { EXIT_CODES } from "#/cli/events.gen.ts";
import type { CliEvent } from "#/cli/events.gen.ts";
import type { ImportPlan, ImportSkill } from "#/screens/skills/adopt.ts";
import type { Outcome } from "#/store/runner.ts";

/** The last component of `path`: the folder's own name. Pure. */
export const baseName = (path: string) =>
  path.replace(/\/+$/u, "").split("/").at(-1) ?? path;

/** The folder that holds `path`. Pure. */
export const parentFolder = (path: string) => {
  const trimmed = path.replace(/\/+$/u, "");
  const at = trimmed.lastIndexOf("/");
  if (at <= 0) {
    return at === 0 ? "/" : "";
  }
  return trimmed.slice(0, at);
};

/** The rows of a run of `folders` while it goes: each folder, by its name, in the one it is in. */
export const folderPlan = (folders: readonly string[]): ImportPlan => ({
  leftOut: [],
  skills: folders.map((folder) => ({
    from: parentFolder(folder),
    name: baseName(folder),
    origin: "folder",
  })),
});

/**
 * The one of `paths` the CLI refused for being a file, by its message
 * `<path> is a file, and agentx imports folders only`; undefined for any other outcome. Pure.
 */
export const refusedFile = (
  outcome: Pick<Outcome, "exitCode" | "events">,
  paths: readonly string[]
): string | undefined => {
  if (outcome.exitCode !== EXIT_CODES.refused) {
    return undefined;
  }
  const error = outcome.events.find((e) => e.type === "error");
  return paths.find(
    (path) =>
      error?.message === `${path} is a file, and agentx imports folders only`
  );
};

/**
 * The skills a run of folders imported, as it reported them: one per `library_skill` event, in
 * the folder that holds its skill folder. Pure.
 */
export const folderResults = (events: readonly CliEvent[]): ImportSkill[] => {
  const skills: ImportSkill[] = [];
  for (const event of events) {
    if (
      event.type === "library_skill" &&
      !skills.some((s) => s.name === event.name)
    ) {
      skills.push({
        from: parentFolder(event.skill_folder ?? ""),
        name: event.name,
        origin: "folder",
      });
    }
  }
  return skills;
};
