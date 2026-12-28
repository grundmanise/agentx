// Opening the Sources screen on one source, as a source group's View source does. The route's
// state names the source's URL; the screen opens its pill once for each such navigation.
import { useState } from "react";
import { useLocation } from "react-router";

import { SOURCES_PATH } from "#/app/screens.ts";
import { navigateTo } from "#/lib/navigate.ts";

interface SourceState {
  source: string;
}

/** The source URL the route's state names, or undefined. */
const sourceOf = (state: unknown): string | undefined =>
  typeof state === "object" &&
  state !== null &&
  "source" in state &&
  typeof state.source === "string"
    ? state.source
    : undefined;

/** Shows the Sources screen with the source at `url` open. */
export const openSource = (url: string) => {
  navigateTo(SOURCES_PATH, { state: { source: url } satisfies SourceState });
};

/** Calls `apply` with the source URL the route names, once for each navigation that names one. */
export const useRouteSource = (apply: (url: string) => void) => {
  const location = useLocation();
  const [seen, setSeen] = useState<string>();
  if (location.key !== seen) {
    setSeen(location.key);
    const url = sourceOf(location.state);
    if (url !== undefined) {
      apply(url);
    }
  }
};
