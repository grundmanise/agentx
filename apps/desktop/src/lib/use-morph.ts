// A control that turns into another, as the app update's button does (Check for updates, Update,
// Installing, Restart to update): when `state` changes, its width and colours ease from the old
// look to the new over `.2s`, instead of jumping. The label is the new one from the start and is
// clipped while the width catches up. Reduced motion shows the new look at once.
import { useLayoutEffect, useRef } from "react";

interface Look {
  width: number;
  background: string;
  color: string;
}

const lookOf = (element: HTMLElement): Look => {
  const style = getComputedStyle(element);
  return {
    background: style.backgroundColor,
    color: style.color,
    width: element.getBoundingClientRect().width,
  };
};

/** A ref for the element whose width and colours ease when `state` changes. */
export const useMorph = <T extends HTMLElement>(state: string) => {
  const ref = useRef<T>(null);
  const last = useRef<{ state: string; look: Look } | null>(null);
  const morph = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }
    const before = last.current;
    if (before !== null && before.state === state) {
      if (morph.current?.playState !== "running") {
        last.current = { look: lookOf(element), state };
      }
      return;
    }
    morph.current?.cancel();
    const to = lookOf(element);
    last.current = { look: to, state };
    if (
      before === null ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const from = before.look;
    morph.current = element.animate(
      [
        {
          backgroundColor: from.background,
          color: from.color,
          overflow: "hidden",
          width: `${from.width}px`,
        },
        {
          backgroundColor: to.background,
          color: to.color,
          overflow: "hidden",
          width: `${to.width}px`,
        },
      ],
      { duration: 200, easing: "ease-out" }
    );
  });

  return ref;
};
