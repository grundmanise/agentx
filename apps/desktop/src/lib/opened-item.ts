// Opening one item of a screen from another screen, such as a server from the agent that has it.
// The route's path names the item and its state says that it was opened, so that the screen drops
// what hides it, such as a filter, once for each such navigation.
import { useState } from "react";
import { useLocation } from "react-router";

import { navigateTo } from "#/lib/navigate.ts";
import { useRouteKey } from "#/lib/route-key.ts";

/** Shows the item at `path`, whatever its screen hides. */
export const openItem = (path: string) => {
  navigateTo(path, { state: { opened: true } });
};

const wasOpened = (state: unknown) =>
  typeof state === "object" &&
  state !== null &&
  "opened" in state &&
  state.opened === true;

/** Calls `reveal` with the key of the item the route opens, once for each navigation that does. */
export const useOpenedItem = (reveal: (key: string) => void) => {
  const location = useLocation();
  const key = useRouteKey();
  const [seen, setSeen] = useState<string>();
  if (location.key !== seen) {
    setSeen(location.key);
    if (key !== undefined && wasOpened(location.state)) {
      reveal(key);
    }
  }
};
