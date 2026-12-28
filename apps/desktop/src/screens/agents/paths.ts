import { useAppStore } from "#/store/store.ts";

const UNIVERSAL_SKILLS = "/.agents/skills";

/** The name of the file at `path`. */
export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** `path` with the home folder as `~`. */
export const shownPath = (path: string, home: string | undefined) =>
  home !== undefined && path.startsWith(`${home}/`)
    ? `~${path.slice(home.length)}`
    : path;

/** The home folder, from the skills folder that the CLI says is below it. */
export const homeOf = (universal: string | undefined) =>
  universal?.endsWith(UNIVERSAL_SKILLS) === true
    ? universal.slice(0, -UNIVERSAL_SKILLS.length)
    : undefined;

/** Shows a path with the home folder as `~`. */
export const useShownPath = () => {
  const home = useAppStore((s) => homeOf(s.inventory?.machine.universal));
  return (path: string) => shownPath(path, home);
};
