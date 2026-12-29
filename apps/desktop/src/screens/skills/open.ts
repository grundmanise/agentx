// Opening a skill or a set from anywhere: the sidebar, the palette, the Plugins screen, or the
// command runner on exit code 4 all come here. The Skills screen selects the skill its route names
// and scrolls to it, and shows the skills of the set the route names, or every skill when it names
// none: `/skills/<key>?set=<name>`.
import type { NavigateOptions } from "react-router";

import { currentRoute, navigateTo } from "#/lib/navigate.ts";
import { currentRows } from "#/screens/skills/rows.ts";

const SKILLS_PATH = "/skills";

const search = (set: string | undefined) =>
  set === undefined ? "" : `?${new URLSearchParams({ set }).toString()}`;

/** The route of a skill, a library skill by its name, any other by its row's key, in a set or among every skill. */
export const skillPath = (key: string, set?: string) =>
  `${SKILLS_PATH}/${encodeURIComponent(key)}${search(set)}`;

/** The route of a set, which selects its first skill. */
export const setPath = (set: string) => `${SKILLS_PATH}${search(set)}`;

/** Whether a route is the Skills screen's, and the set it names. */
export const skillsRoute = (pathname: string, query: string) => {
  const showing =
    pathname === SKILLS_PATH || pathname.startsWith(`${SKILLS_PATH}/`);
  return {
    set: showing
      ? (new URLSearchParams(query).get("set") ?? undefined)
      : undefined,
    showing,
  };
};

/** Shows a set; with `key`, one of its skills stays selected in it. */
export const openSet = (set: string, key?: string) => {
  navigateTo(key === undefined ? setPath(set) : skillPath(key, set));
};

/** Names the set the route shows `to` once it is called so: the same route otherwise, in its place. */
export const followRename = (from: string, to: string) => {
  const { pathname, search: query } = currentRoute();
  if (skillsRoute(pathname, query).set === from) {
    navigateTo(`${pathname}${search(to)}`, { replace: true });
  }
};

/**
 * Shows the Skills screen with `key` selected: within the set it shows when the skill is in it.
 * With `replace`, the skill the route names is gone, and nothing goes back to it.
 */
export const openSkill = (
  key: string,
  options?: Pick<NavigateOptions, "replace">
) => {
  const { pathname, search: query } = currentRoute();
  const { set } = skillsRoute(pathname, query);
  const row = currentRows().find((r) => r.key === key);
  navigateTo(
    skillPath(
      key,
      row?.sets.some((s) => s.name === set) === true ? set : undefined
    ),
    options
  );
};
