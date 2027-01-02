// Picking rows by going over them with the button held (src/lib/multi-select.ts): the row nearest
// the pointer is the end of the sweep, and the list scrolls while the pointer is at its edge or past
// it. A press that stays on its row is a click.
import { eatClick, movedFrom, scrollNearEdge } from "#/lib/pointer-drag.ts";
import type { Press } from "#/lib/pointer-drag.ts";

/** A row that is drawn, and where. */
export interface DrawnRow {
  key: string;
  box: DOMRect;
}

const distance = ({ top, bottom }: DOMRect, y: number) =>
  Math.max(top - y, y - bottom, 0);

/** The drawn row nearest to `y`, within what `list` shows. */
const nearest = (list: Element, rows: DrawnRow[], y: number) => {
  const { top, bottom } = list.getBoundingClientRect();
  const at = Math.min(Math.max(y, top), bottom);
  let found: DrawnRow | undefined;
  for (const row of rows) {
    if (
      found === undefined ||
      distance(row.box, at) < distance(found.box, at)
    ) {
      found = row;
    }
  }
  return found?.key;
};

/**
 * Watches a press on the row `from` of `list`: each time the pointer reaches another row, `onSweep`
 * takes it, with whether it is the first one, until the button is let go. `list` holds the pointer
 * from the first one on, so nothing the pointer passes over is hovered.
 */
export const startSweep = (
  press: Press,
  {
    from,
    list,
    rows,
    onSweep,
  }: {
    from: string;
    list: Element;
    /** The rows drawn now. */
    rows: () => DrawnRow[];
    onSweep: (to: string, first: boolean) => void;
  }
) => {
  const listening = new AbortController();
  const { signal } = listening;
  const start = { x: press.clientX, y: press.clientY };
  let { y } = start;
  let over = from;
  let swept = false;
  let frame = 0;

  const end = () => {
    listening.abort();
    cancelAnimationFrame(frame);
  };
  const follow = () => {
    const key = nearest(list, rows(), y);
    if (key !== undefined && key !== over) {
      over = key;
      if (!swept) {
        list.setPointerCapture(press.pointerId);
      }
      onSweep(key, !swept);
      swept = true;
    }
  };
  const scroll = () => {
    if (scrollNearEdge(list, y, true)) {
      follow();
    }
    frame = requestAnimationFrame(scroll);
  };

  globalThis.addEventListener(
    "pointermove",
    (e) => {
      if (e.buttons === 0) {
        end();
        return;
      }
      ({ clientY: y } = e);
      if (frame === 0) {
        if (!movedFrom(start, { x: e.clientX, y })) {
          return;
        }
        frame = requestAnimationFrame(scroll);
      }
      follow();
    },
    { signal }
  );
  globalThis.addEventListener(
    "pointerup",
    () => {
      end();
      if (swept) {
        eatClick();
      }
    },
    { signal }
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
