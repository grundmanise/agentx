// Dragging skills onto a set in the sidebar: a row of the list, the picked rows with one of
// them, or a header with every skill listed under it. It uses pointer events, since a browser
// drag cannot start on a button everywhere, and a plain click still clicks. What a drag ends on is the
// element under the pointer with a `data-drop`. Moving the pointer changes the store only when the
// target changes, so a move draws no row again: the stack of cards (src/screens/skills/drag-stack.tsx)
// follows the pointer on its own.
import { create } from "zustand";

import { isMac } from "#/lib/platform.ts";
import { eatClick, movedFrom, scrollNearEdge } from "#/lib/pointer-drag.ts";
import type { Point, Press } from "#/lib/pointer-drag.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import {
  addToSet,
  setLabel,
  settable,
  startNaming,
} from "#/screens/skills/sets.ts";

/** How many cards fly to the pointer; the count says how many skills there are. */
const MAX_CARDS = 8;

/** What a drop on New set is onto. */
export const DROP_NEW_SET = "new set";

/** What a drop on the set called `name` is onto. */
export const dropOnSet = (name: string) => setLabel(name);

/** A dragged skill's card: its name, and where its row was as the drag started. */
export interface DragCard {
  key: string;
  name: string;
  at: Point;
}

/** What a drag shows: its cards, the last on top. */
export interface Dragged {
  id: number;
  cards: DragCard[];
  /** The rows it takes, by their keys. */
  keys: ReadonlySet<string>;
  /** Where it started. */
  from: Point;
}

/** How a drag ended: its skills went into a set, or nowhere. */
export type DragEnd = "dropped" | "given up";

/** The drag that runs, or ended and still leaves the screen, and what it is over. */
export const useDrag = create<{
  dragged?: Dragged;
  over?: string;
  ended?: DragEnd;
}>()(() => ({}));

/** Whether the row `key` is in the hand. */
export const useDragged = (key: string) =>
  useDrag((s) => s.ended === undefined && s.dragged?.keys.has(key) === true);

/** Takes the cards of the drag `id` off the screen, once they left. */
export const clearDrag = (id: number) => {
  if (useDrag.getState().dragged?.id === id) {
    useDrag.setState({}, true);
  }
};

let drags = 0;

/** What a press takes once it is a drag. */
interface Held {
  rows: SkillRow[];
  /** The key of the row that was pressed, if it was one. */
  pressed?: string;
  /** Where the row of a skill starts on the screen, when it shows. */
  placeOf: (row: SkillRow) => Point | undefined;
}

/** The cards of `rows`, bottom to top: the pressed one on top, over those nearest to it in the list. */
const cardsOf = (
  rows: SkillRow[],
  from: Point,
  { pressed, placeOf }: Pick<Held, "pressed" | "placeOf">
) => {
  const cards = rows.map((row) => {
    const at = placeOf(row);
    const far = at === undefined ? Infinity : Math.abs(at.y - from.y);
    return {
      card: { at: at ?? from, key: row.key, name: row.name },
      far: row.key === pressed ? -1 : far,
    };
  });
  cards.sort((a, b) => (a.far === b.far ? 0 : b.far - a.far));
  return cards.slice(-MAX_CARDS).map(({ card }) => card);
};

const targetAt = ({ x, y }: Point) =>
  document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]")?.dataset
    .drop;

/** Scrolls the sets list while the pointer is near its top or bottom edge. */
const scrollAt = ({ x, y }: Point) => {
  const list = document.querySelector("[data-drop-list]");
  const box = list?.getBoundingClientRect();
  return (
    list !== null &&
    box !== undefined &&
    x >= box.left &&
    x <= box.right &&
    scrollNearEdge(list, y)
  );
};

const drop = (target: string, rows: SkillRow[]) => {
  if (target === DROP_NEW_SET) {
    startNaming({ kind: "new", rows });
    return;
  }
  void addToSet(target.slice(dropOnSet("").length), rows);
};

/**
 * Watches a press on something that stands for skills: once the pointer moves, `holds` says
 * which, and they are dragged until the button is let go or Escape cancels. `currentTarget` holds
 * the pointer from then on, so nothing the pointer passes over is hovered.
 */
export const startDrag = (down: Press, holds: () => Held) => {
  if (down.button !== 0 || down.pointerType === "touch") {
    return;
  }
  // Control with a click is a right-click there.
  if (isMac && down.ctrlKey) {
    return;
  }
  const listening = new AbortController();
  const { signal } = listening;
  const { currentTarget: source, pointerId } = down;
  const from = { x: down.clientX, y: down.clientY };
  let rows: SkillRow[] | undefined;
  let at = from;
  let frame = 0;

  const end = (ended: DragEnd) => {
    listening.abort();
    cancelAnimationFrame(frame);
    delete document.documentElement.dataset.dragging;
    if (rows !== undefined) {
      useDrag.setState({ ended, over: undefined });
    }
  };
  const giveUp = () => {
    end("given up");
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
        giveUp();
        return;
      }
      at = { x: e.clientX, y: e.clientY };
      if (rows === undefined) {
        if (!movedFrom(from, at)) {
          return;
        }
        const held = holds();
        const taken = settable(held.rows);
        if (taken.length === 0) {
          listening.abort();
          return;
        }
        rows = taken;
        source.setPointerCapture(pointerId);
        document.documentElement.dataset.dragging = "";
        drags += 1;
        useDrag.setState(
          {
            dragged: {
              cards: cardsOf(rows, from, held),
              from: at,
              id: drags,
              keys: new Set(rows.map((row) => row.key)),
            },
          },
          true
        );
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
      end(target === undefined ? "given up" : "dropped");
      if (rows !== undefined) {
        eatClick();
        if (target !== undefined) {
          drop(target, rows);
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
        giveUp();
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
  globalThis.addEventListener("pointercancel", giveUp, { signal });
  globalThis.addEventListener("blur", giveUp, { signal });
};
