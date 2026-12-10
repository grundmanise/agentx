// The folders dropped on the window, as the import dialog shows them (`previewFolders` and
// `addFolders` in `adopt.ts`): pure functions over paths and the CLI's events. The app reads no
// folder: what a path holds is what the CLI says of it.
import type { CliEvent, FolderImportEvent } from "#/cli/events.gen.ts";
import type {
  ImportPlan,
  ImportSkill,
  LeftOut,
} from "#/screens/skills/adopt.ts";
import { shortSource } from "#/screens/skills/projection.ts";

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

/** `path` with `~` for the home folder `home`, when it lies in it. Pure. */
export const tildePath = (path: string, home: string | undefined) => {
  if (home === undefined || home === "" || home === "/") {
    return path;
  }
  if (path === home) {
    return "~";
  }
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
};

/** The rows of dropped folders while the CLI reads them: each folder, by its name, in the one it is in. */
export const folderPlan = (folders: readonly string[]): ImportPlan => ({
  leftOut: [],
  skills: folders.map((folder) => ({
    from: parentFolder(folder),
    name: baseName(folder),
    origin: "folder",
  })),
});

/** Whether a clause of a refusal names a command, such as `run 'agentx skill list'`. */
const namesCommand = (clause: string) => clause.includes("'agentx ");

/** `reason` without the clauses that name a command, which the app never shows. Pure. */
const withoutCommands = (reason: string) =>
  reason
    .split("; ")
    .filter((part) => !namesCommand(part))
    .map((part) =>
      part
        .split(", ")
        .filter((clause) => !namesCommand(clause))
        .join(", ")
    )
    .join("; ");

/**
 * Why the CLI would not add a dropped skill folder, in the app's words: the row shows the folder,
 * so the words leave its path out. A refusal the app has no words of its own for shows as the
 * CLI wrote it, with `~` for the home folder and without the commands it names. Pure.
 */
export const refusalText = (reason: string, home: string | undefined) => {
  const rules: [RegExp, (m: RegExpExecArray) => string][] = [
    [/ is a file, and agentx imports folders only$/u, () => "Not a folder"],
    [/ does not exist$/u, () => "Not found"],
    [
      / has no SKILL\.md file and holds no skill folders/u,
      () => "No SKILL.md in it or in its folders",
    ],
    [/ is inside agentx home, /u, () => "Inside agentx's own folder"],
    [/ is inside the library, /u, () => "Already in the library"],
    [
      / is already the folder of (?<name>.+)$/u,
      (m) => `Already the folder of ${m.groups?.name}`,
    ],
    [
      / is inside (?<name>.+)'s folder, /u,
      (m) => `Inside ${m.groups?.name}'s folder`,
    ],
    [
      / holds (?<name>.+)'s folder, /u,
      (m) => `Holds ${m.groups?.name}'s folder`,
    ],
    [
      / holds .+, and one skill folder cannot hold another$/u,
      () => "Holds another folder you dropped",
    ],
    [
      / would both be imported as (?<name>.+)$/u,
      (m) => `Another folder is also named ${m.groups?.name}`,
    ],
    [
      /^agentx already manages a skill called (?<name>[^,]+)/u,
      (m) => `A skill called ${m.groups?.name} is already managed`,
    ],
    [
      /^you already published a skill called (?<name>.+?), so /u,
      (m) => `You already published a skill called ${m.groups?.name}`,
    ],
    [
      /^agentx already manages it$| is already managed by agentx$/u,
      () => "Already managed",
    ],
    [/ is already a hub skill$/u, () => "Already a hub skill"],
    [/ is a Git repository of its own/u, () => "A Git repository of its own"],
    [
      / holds a Git repository of its own at (?<dir>.+), which /u,
      (m) => `Holds a Git repository at ${m.groups?.dir}`,
    ],
    [
      / is not a name the (?:library|store) can hold/u,
      () => "Its name can't be used for a skill",
    ],
    [
      /^(?<path>.+) is in the way: /u,
      (m) => `${tildePath(m.groups?.path ?? "", home)} is in the way`,
    ],
  ];
  for (const [pattern, words] of rules) {
    const match = pattern.exec(reason);
    if (match !== null) {
      return words(match);
    }
  }
  return withoutCommands(reason).replaceAll(
    /(?<=^|[\s(,"'])\/[^\s,;"')]+/gu,
    (path) => tildePath(path, home)
  );
};

/** A skill folder the preview says Add would import, as a row of the dialog. */
const skillOf = (
  event: FolderImportEvent,
  home: string | undefined
): ImportSkill => {
  const skill: ImportSkill = {
    action: event.action ?? "keep",
    folder: event.folder,
    from: tildePath(parentFolder(event.folder), home),
    name: event.name,
    origin: "folder",
  };
  if (event.action === "move" && event.to !== undefined) {
    skill.how = `To ${tildePath(parentFolder(event.to), home)}`;
  } else if (event.action === "install" && event.source !== undefined) {
    skill.how = `From ${shortSource(event.source)}`;
  }
  return skill;
};

/**
 * What adding dropped folders would do, from the `folder_import` events of
 * `skill import --dry-run`: the skills Add imports, in the CLI's order, and the folders it would
 * not, each with why. `home` shortens the paths. Pure.
 */
export const previewPlan = (
  events: readonly CliEvent[],
  home: string | undefined
): ImportPlan => {
  const skills: ImportSkill[] = [];
  const leftOut: LeftOut[] = [];
  for (const event of events) {
    if (event.type !== "folder_import") {
      continue;
    }
    if (event.state === "candidate") {
      skills.push(skillOf(event, home));
    } else {
      leftOut.push({
        folder: event.folder,
        from: tildePath(parentFolder(event.folder), home),
        name: event.name,
        origin: "folder",
        why: refusalText(event.reason ?? "", home),
      });
    }
  }
  return { leftOut, skills };
};
