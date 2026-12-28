import { useLayoutEffect, useRef } from "react";

import { escapeControls } from "#/lib/control-chars.ts";
import { useDrag } from "#/screens/skills/drag.ts";
import type { Point } from "#/screens/skills/drag.ts";

/** How far the label sits from the pointer, in px, so that it covers no target. */
const OFFSET = 14;

/** Places the label itself, so that a move of the pointer renders nothing. */
const place = (label: HTMLElement | null, { x, y }: Point) => {
  if (label !== null) {
    label.style.transform = `translate(${x + OFFSET}px, ${y + OFFSET}px)`;
  }
};

const Label = ({ label, from }: { label: string; from: Point }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    place(ref.current, from);
    const move = (e: PointerEvent) => {
      place(ref.current, { x: e.clientX, y: e.clientY });
    };
    globalThis.addEventListener("pointermove", move);
    return () => {
      globalThis.removeEventListener("pointermove", move);
    };
  }, [from]);
  return (
    <div
      ref={ref}
      aria-hidden
      className="rounded-drag-label border-overlay-border bg-overlay-bg shadow-menu type-secondary text-text-primary max-w-drag-label pointer-events-none fixed top-0 left-0 z-50 truncate border px-3 py-1.5"
    >
      {escapeControls(label)}
    </div>
  );
};

/** What is dragged, beside the pointer, while skills are dragged onto a set (DESIGN.md §6 "Sets"). */
export const DragLabel = () => {
  const label = useDrag((s) => s.label);
  const from = useDrag((s) => s.from);
  return label === undefined || from === undefined ? null : (
    <Label label={label} from={from} />
  );
};
