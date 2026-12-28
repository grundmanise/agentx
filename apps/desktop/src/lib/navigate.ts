// Navigation from outside React, as the command runner needs on exit code 4. The app shell hands
// its navigate function here when it mounts.
import type { NavigateFunction, NavigateOptions } from "react-router";

let navigate: NavigateFunction | undefined;

export const setNavigate = (fn: NavigateFunction) => {
  navigate = fn;
};

/**
 * Goes to `path`, with the route's `state` when given, once the app shell has mounted. With
 * `replace`, the route takes the current one's place in the history.
 */
export const navigateTo = (
  path: string,
  options?: Pick<NavigateOptions, "replace" | "state">
) => {
  void navigate?.(path, options);
};

/** The route the app shows, from its address. */
export const currentRoute = () => {
  const [pathname = "", query] = globalThis.location.hash.slice(1).split("?");
  return { pathname, search: query === undefined ? "" : `?${query}` };
};
