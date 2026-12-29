// The screens stay as the user left them: each screen visited stays mounted, hidden while
// another one shows, with its state, its selection and where each of its panes is scrolled: the
// browser keeps a hidden pane's scroll, WebKit as Chromium. A
// hidden screen keeps the route it last showed, so its selection stays, and the sidebar and the
// palette go back to that route.
import { Activity, useLayoutEffect } from "react";
import type { ReactNode } from "react";
import { Route, Routes, useLocation } from "react-router";
import type { Location } from "react-router";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";

import { allScreens } from "#/app/screens.ts";
import { currentRoute } from "#/lib/navigate.ts";

/** The screen whose path `pathname` is, or is under. */
export const screenOf = (pathname: string) =>
  allScreens.find(
    (s) => pathname === s.path || pathname.startsWith(`${s.path}/`)
  );

/** The location each screen last showed, by the screen's path: what a hidden screen keeps
 * showing, and what going back to it opens. */
const useLastLocations = create<Record<string, Location>>()(() => ({}));

/**
 * The route that opens the screen at `path` from `pathname`: as the user left it, its own path
 * until it shows. From the screen itself it leaves out the query, such as the set Skills shows.
 */
const routeOf = (path: string, pathname: string, at: Location | undefined) => {
  if (at === undefined) {
    return path;
  }
  return screenOf(pathname)?.path === path
    ? at.pathname
    : `${at.pathname}${at.search}`;
};

export const useLastRoute = (path: string) => {
  const { pathname } = useLocation();
  return useLastLocations((locations) =>
    routeOf(path, pathname, locations[path])
  );
};

/** The same, read outside React, as the palette does when an item runs. */
export const lastRoute = (path: string) =>
  routeOf(path, currentRoute().pathname, useLastLocations.getState()[path]);

/**
 * Ends the entrances that the browser plays again on a screen that shows again, such as an open
 * sheet's slide. What closes meanwhile, such as the palette, still goes its way out.
 */
const settleEntrances = () => {
  for (const animation of document.getAnimations()) {
    const { effect } = animation;
    if (
      animation instanceof CSSAnimation &&
      effect instanceof KeyframeEffect &&
      effect.getTiming().iterations !== Infinity &&
      effect.target?.matches("[data-state=closed]") !== true
    ) {
      animation.finish();
    }
  }
};

/** Every screen visited so far, the current route's shown and the others hidden. */
export const KeptScreens = ({
  elementOf,
}: {
  /** The element of the screen at a path. */
  elementOf: (path: string) => ReactNode;
}) => {
  const location = useLocation();
  const current = screenOf(location.pathname);
  // The current screen shows the current location; the others, the one each last showed. Noting
  // the current screen's location changes none of these, so it renders nothing again.
  const kept = useLastLocations(
    useShallow((locations) =>
      allScreens.map((s) =>
        s.path === current?.path ? location : locations[s.path]
      )
    )
  );
  const path = current?.path;
  // Before the effect that notes the location: a screen's first visit is no return.
  useLayoutEffect(() => {
    if (path !== undefined && path in useLastLocations.getState()) {
      settleEntrances();
    }
  }, [path]);
  useLayoutEffect(() => {
    if (current !== undefined) {
      useLastLocations.setState({ [current.path]: location });
    }
    // A control on a screen that just hid gives up the focus, so Tab starts again from the top
    // of the window, as it does after the focused control is removed.
    const focused = document.activeElement;
    if (
      focused instanceof HTMLElement &&
      focused.getClientRects().length === 0
    ) {
      focused.blur();
    }
  }, [current, location]);

  if (current === undefined) {
    return null;
  }
  return allScreens.map((s, i) => {
    const at = kept[i];
    return at === undefined ? null : (
      <Activity key={s.path} mode={s === current ? "visible" : "hidden"}>
        <Routes location={at}>
          <Route path={`${s.path}/*`} element={elementOf(s.path)} />
        </Routes>
      </Activity>
    );
  });
};
