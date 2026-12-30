// Dragging skills onto a set in the sidebar: a row of the list, the picked rows with one of
// them, or a header with every skill listed under it. It uses pointer events, since a browser
// drag cannot start on a button everywhere, and a plain click still clicks. What a drag ends on is the
// element under the pointer with a `data-drop`. Moving the pointer changes the store only when the
// target changes, so a move draws no row again: the label follows the pointer on its own.
import { create } from "zustand";

import { plural } from "#/lib/plural.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import {
  addToSet,
  setLabel,
  settable,
  startNaming,
} from "#/screens/skills/sets.ts";

/** How far the pointer moves, in px, before a press is a drag. */
const THRESHOLD = 6;
/** How near the sets list's top or bottom edge, in px, the pointer scrolls it. */
const EDGE = 20;
/** How far the sets list scrolls in a frame, in px. */
const SCROLL_STEP = 5;

/** What a drop on New set is onto. */
export const DROP_NEW_SET = "new set";

/** What a drop on the set called `name` is onto. */
export const dropOnSet = (name: string) => setLabel(name);

export interface Point {
  x: number;
  y: number;
}

/** The drag that runs: what its label says, where it started, and what it is over. */
export const useDrag = create<{
  label?: string;
  from?: Point;
  over?: string;
}>()(() => ({}));

const targetAt = ({ x, y }: Point) =>
  document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]")?.dataset
    .drop;

const eat = (e: Event) => {
  e.preventDefault();
  e.stopPropagation();
};

/** Drops the click the browser makes of the press that ends now, so a drag selects nothing. */
const eatClick = () => {
  globalThis.addEventListener("click", eat, { capture: true, once: true });
  setTimeout(() => {
    globalThis.removeEventListener("click", eat, { capture: true });
  }, 0);
};

/** Scrolls the sets list while the pointer is near its top or bottom edge. */
const scrollAt = ({ x, y }: Point) => {
  const list = document.querySelector("[data-drop-list]");
  const box = list?.getBoundingClientRect();
  if (!list || !box || x < box.left || x > box.right) {
    return false;
  }
  const top = list.scrollTop;
  if (Math.abs(y - box.top) < EDGE) {
    list.scrollTop -= SCROLL_STEP;
  } else if (Math.abs(y - box.bottom) < EDGE) {
    list.scrollTop += SCROLL_STEP;
  }
  return list.scrollTop !== top;
};

const drop = (target: string, rows: SkillRow[]) => {
  if (target === DROP_NEW_SET) {
    startNaming({ kind: "new", rows });
    return;
  }
  void addToSet(target.slice(dropOnSet("").length), rows);
};

/**
 * Watches a press on something that stands for skills: once the pointer moves, `rowsOf` says
 * which, and they are dragged until the button is let go or Escape cancels. `currentTarget` holds
 * the pointer from then on, so nothing the pointer passes over is hovered.
 */
export const startDrag = (
  down: {
    button: number;
    clientX: number;
    clientY: number;
    pointerId: number;
    pointerType: string;
    currentTarget: Element;
  },
  rowsOf: () => SkillRow[]
) => {
  if (down.button !== 0 || down.pointerType === "touch") {
    return;
  }
  const listening = new AbortController();
  const { signal } = listening;
  const { currentTarget: source, pointerId } = down;
  const from = { x: down.clientX, y: down.clientY };
  let rows: SkillRow[] | undefined;
  let at = from;
  let frame = 0;

  const end = () => {
    listening.abort();
    cancelAnimationFrame(frame);
    delete document.documentElement.dataset.dragging;
    useDrag.setState({}, true);
  };
  const follow = () => {
    const over = targetAt(at);
    if (over !== useDrag.getState().over) {
      useDrag.setState({ over });
    }
  };
  const scroll = () => {
    if (scrollAt(at)) {
      follow();
    }
    frame = requestAnimationFrame(scroll);
  };

  globalThis.addEventListener(
    "pointermove",
    (e) => {
      // The button was let go where no event told, such as in a native menu.
      if (e.buttons === 0) {
        end();
        return;
      }
      at = { x: e.clientX, y: e.clientY };
      if (rows === undefined) {
        if (Math.hypot(at.x - from.x, at.y - from.y) < THRESHOLD) {
          return;
        }
        const held = settable(rowsOf());
        const [first] = held;
        if (first === undefined) {
          listening.abort();
          return;
        }
        rows = held;
        source.setPointerCapture(pointerId);
        document.documentElement.dataset.dragging = "";
        useDrag.setState({
          from: at,
          label: held.length === 1 ? first.name : plural(held.length, "skill"),
        });
        frame = requestAnimationFrame(scroll);
      }
      follow();
    },
    { signal }
  );
  globalThis.addEventListener(
    "pointerup",
    (e) => {
      const target = targetAt({ x: e.clientX, y: e.clientY });
      const dragged = rows;
      end();
      if (dragged !== undefined) {
        eatClick();
        if (target !== undefined) {
          drop(target, dragged);
        }
      }
    },
    { signal }
  );
  globalThis.addEventListener(
    "keydown",
    (e) => {
      if (rows !== undefined && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        end();
        globalThis.addEventListener("pointerup", eatClick, { once: true });
      }
    },
    { capture: true, signal }
  );
  globalThis.addEventListener(
    "dragstart",
    (e) => {
      e.preventDefault();
    },
    { signal }
  );
  globalThis.addEventListener("pointercancel", end, { signal });
  globalThis.addEventListener("blur", end, { signal });
};
