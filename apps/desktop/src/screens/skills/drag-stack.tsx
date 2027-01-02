import { useLayoutEffect, useRef } from "react";

import { Badge } from "#/components/ui/badge.tsx";
import { escapeControls } from "#/lib/control-chars.ts";
import type { Point } from "#/lib/pointer-drag.ts";
import { clearDrag, useDrag } from "#/screens/skills/drag.ts";
import type { DragEnd, Dragged } from "#/screens/skills/drag.ts";

/** How far the stack sits from the pointer, in px, so that it covers no target. */
const OFFSET = 14;

/** Where the cards of the stack lie, the top one first; every card after them lies under the last. */
const LYING = [
  "translate(0px, 0px) rotate(0deg)",
  "translate(4px, 4px) rotate(2deg)",
  "translate(-2px, 7px) rotate(-1.5deg)",
];

const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const GATHER_MS = 340;
/** How much later than the one above it a card sets off. */
const STAGGER_MS = 22;
const RETURN_MS = 240;
const DROP_MS = 180;

const at = ({ x, y }: Point) => `translate(${x + OFFSET}px, ${y + OFFSET}px)`;

const still = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Lays the cards in the stack; each flies there from its row unless the system asks for less motion. */
const gather = (stack: HTMLElement, { cards, from }: Dragged) =>
  cards.flatMap((card, index) => {
    const i = cards.length - 1 - index;
    const element = stack.children[index];
    if (!(element instanceof HTMLElement)) {
      return [];
    }
    const lies = LYING[i] ?? LYING.at(-1) ?? "";
    const covered = i >= LYING.length;
    element.style.transform = lies;
    element.style.opacity = covered ? "0" : "1";
    if (still()) {
      return [];
    }
    const x = card.at.x - from.x - OFFSET;
    const y = card.at.y - from.y - OFFSET;
    return element.animate(
      [
        { opacity: 0, transform: `translate(${x}px, ${y}px)` },
        { offset: 0.15, opacity: 1 },
        { offset: 0.7, opacity: 1 },
        { opacity: covered ? 0 : 1, transform: lies },
      ],
      {
        delay: i * STAGGER_MS,
        duration: GATHER_MS,
        easing: EASE_OUT,
        fill: "both",
      }
    );
  });

/**
 * Plays the end of a drag, `here` being where the stack is: dropped, it shrinks into the target;
 * given up, each card of `flights` goes back to its row.
 */
const leave = (
  stack: HTMLElement,
  { from, id }: Dragged,
  {
    ended,
    flights,
    here,
  }: { ended: DragEnd; flights: Animation[]; here: Point }
) => {
  const dropped = ended === "dropped";
  if (!dropped) {
    for (const flight of flights) {
      flight.updatePlaybackRate(-GATHER_MS / RETURN_MS);
      flight.play();
    }
  }
  const leaving = stack.animate(
    dropped
      ? [
          { opacity: 1, transform: at(here) },
          { opacity: 0, transform: `${at(here)} scale(0.4)` },
        ]
      : [
          { opacity: 1, transform: at(here) },
          { offset: 0.7, opacity: 1 },
          { opacity: 0, transform: at(from) },
        ],
    {
      duration: dropped ? DROP_MS : RETURN_MS,
      easing: dropped ? "ease-in" : EASE_OUT,
      fill: "forwards",
    }
  );
  leaving.addEventListener("finish", () => {
    clearDrag(id);
  });
};

const Stack = ({
  dragged,
  ended,
}: {
  dragged: Dragged;
  ended: DragEnd | undefined;
}) => {
  const { cards, keys } = dragged;
  const ref = useRef<HTMLDivElement>(null);
  const pointer = useRef(dragged.from);
  const flights = useRef<Animation[]>([]);
  // The stack places itself, so that a move of the pointer renders nothing.
  useLayoutEffect(() => {
    const listening = new AbortController();
    const stack = ref.current;
    if (stack !== null) {
      stack.style.transform = at(pointer.current);
      flights.current = gather(stack, dragged);
      globalThis.addEventListener(
        "pointermove",
        (e) => {
          if (useDrag.getState().ended === undefined) {
            pointer.current = { x: e.clientX, y: e.clientY };
            stack.style.transform = at(pointer.current);
          }
        },
        { signal: listening.signal }
      );
    }
    return () => {
      listening.abort();
      for (const flight of flights.current) {
        flight.cancel();
      }
    };
  }, [dragged]);
  useLayoutEffect(() => {
    if (ref.current === null || ended === undefined) {
      return;
    }
    if (still()) {
      clearDrag(dragged.id);
    } else {
      leave(ref.current, dragged, {
        ended,
        flights: flights.current,
        here: pointer.current,
      });
    }
  }, [dragged, ended]);
  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none fixed top-0 left-0 z-50 origin-top-left"
    >
      {cards.map((card, i) => (
        <div
          key={card.key}
          className={
            keys.size === 1
              ? "rounded-drag-card border-overlay-border bg-overlay-bg shadow-menu max-w-drag-card absolute top-0 left-0 w-max border px-3 py-1.5"
              : "rounded-drag-card border-overlay-border bg-overlay-bg shadow-menu w-drag-card absolute top-0 left-0 border px-3 py-1.5"
          }
        >
          <span className="type-secondary text-text-primary block truncate">
            {escapeControls(card.name)}
          </span>
          {keys.size > 1 && i === cards.length - 1 && (
            <span className="animate-fade-in absolute -top-2.5 -right-2.5 flex">
              <Badge tone="update">{keys.size}</Badge>
            </span>
          )}
        </div>
      ))}
    </div>
  );
};

/** What is dragged, as a stack of cards at the pointer, while skills are dragged onto a set (DESIGN.md §6 "Sets"). */
export const DragStack = () => {
  const dragged = useDrag((s) => s.dragged);
  const ended = useDrag((s) => s.ended);
  return dragged === undefined ? null : (
    <Stack key={dragged.id} dragged={dragged} ended={ended} />
  );
};
