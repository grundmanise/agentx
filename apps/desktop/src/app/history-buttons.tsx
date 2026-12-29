// Back and Forward through the screens and items shown, as in a browser: every route the app goes
// to is an entry of the webview's own history. The mouse's back and forward buttons need nothing
// here: the webview steps by itself.
import { useWindowEvent } from "@mantine/hooks";
import { useState, useSyncExternalStore } from "react";
import {
  NavigationType,
  useLocation,
  useNavigate,
  useNavigationType,
} from "react-router";

import { ArrowLeftIcon } from "#/components/icons/arrow-left.tsx";
import { ArrowRightIcon } from "#/components/icons/arrow-right.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";
import { historyStepOf } from "#/lib/history-step.ts";
import { inApp, isMac } from "#/lib/platform.ts";

/** The place of the shown route in the history, which React Router keeps in its entry: 0 first. */
const place = () => {
  const state: unknown = window.history.state;
  return typeof state === "object" &&
    state !== null &&
    "idx" in state &&
    typeof state.idx === "number"
    ? state.idx
    : 0;
};

const unsubscribed = () => () => {
  // The location renders the place again.
};

/** Whether a route is ahead, where the webview tells: it does after a reload too. */
const ahead = (): boolean | undefined => window.navigation?.canGoForward;

/** Whether there is a route to go back to, and one to go forward to. */
const useHistoryEnds = () => {
  useLocation();
  const at = useSyncExternalStore(unsubscribed, place);
  const forward = useSyncExternalStore(unsubscribed, ahead);
  const pushed = useNavigationType() === NavigationType.Push;
  // An older webview does not tell, so the last place is noted: a new route is the last.
  const [last, setLast] = useState(at);
  const end = pushed ? at : Math.max(at, last);
  if (end !== last) {
    setLast(end);
  }
  return { back: at > 0, forward: forward ?? at < end };
};

const FIELDS = "input, textarea, [contenteditable=true]";

/** What keeps the keyboard while it is open: a menu, a popover, or a dialog or sheet over the page. */
const ON_TOP = "[role=menu], [data-slot=popover-content], [data-slot$=overlay]";

/** Steps with the keyboard while `reachable`. A browser does this itself. */
export const useHistoryKeys = (reachable: boolean) => {
  const navigate = useNavigate();
  useWindowEvent("keydown", (e) => {
    if (!inApp) {
      return;
    }
    const step = historyStepOf(
      e,
      e.target instanceof Element && e.target.closest(FIELDS) !== null
    );
    if (step === undefined) {
      return;
    }
    e.preventDefault();
    if (reachable && document.querySelector(ON_TOP) === null) {
      void navigate(step);
    }
  });
};

export const HistoryButtons = () => {
  const navigate = useNavigate();
  const ends = useHistoryEnds();
  return (
    <div data-history className="flex flex-none gap-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            track="top-bar.back"
            aria-label="Back"
            disabled={!ends.back}
            onClick={() => {
              void navigate(-1);
            }}
          >
            <ArrowLeftIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{isMac ? "Back ⌘[" : "Back Alt ←"}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            track="top-bar.forward"
            aria-label="Forward"
            disabled={!ends.forward}
            onClick={() => {
              void navigate(1);
            }}
          >
            <ArrowRightIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {isMac ? "Forward ⌘]" : "Forward Alt →"}
        </TooltipContent>
      </Tooltip>
    </div>
  );
};
