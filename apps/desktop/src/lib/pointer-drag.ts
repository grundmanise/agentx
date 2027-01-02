// What the drags that follow the pointer share: src/screens/skills/drag.ts and src/lib/sweep.ts.

/** How far the pointer moves, in px, before a press is a drag. */
export const DRAG_THRESHOLD = 6;
/** How near a list's top or bottom edge, in px, the pointer scrolls it. */
const EDGE = 20;
/** How far a list scrolls in a frame, in px. */
const SCROLL_STEP = 5;

export interface Point {
  x: number;
  y: number;
}

/** What a press that may become a drag gives. */
export interface Press {
  button: number;
  clientX: number;
  clientY: number;
  ctrlKey: boolean;
  currentTarget: Element;
  pointerId: number;
  pointerType: string;
}

/** Whether the pointer is far enough from where it was pressed for a drag. */
export const movedFrom = (from: Point, at: Point) =>
  Math.hypot(at.x - from.x, at.y - from.y) >= DRAG_THRESHOLD;

const eat = (e: Event) => {
  e.preventDefault();
  e.stopPropagation();
};

/** Drops the click the browser makes of the press that ends now, so a drag selects nothing. */
export const eatClick = () => {
  globalThis.addEventListener("click", eat, { capture: true, once: true });
  setTimeout(() => {
    globalThis.removeEventListener("click", eat, { capture: true });
  }, 0);
};

/**
 * Scrolls `list` one step while `y` is near its top or bottom edge, or with `past` beyond it too,
 * and says whether it moved.
 */
export const scrollNearEdge = (list: Element, y: number, past = false) => {
  const { top, bottom } = list.getBoundingClientRect();
  const was = list.scrollTop;
  if (y < top + EDGE && (past || y > top - EDGE)) {
    list.scrollTop -= SCROLL_STEP;
  } else if (y > bottom - EDGE && (past || y < bottom + EDGE)) {
    list.scrollTop += SCROLL_STEP;
  }
  return list.scrollTop !== was;
};
