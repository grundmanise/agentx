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

/**
 * Eases an element's width and colours from its old look to its new one over `.2s` when `state`,
 * the state it shows, changes (DESIGN.md §6 "Morph button"). With `clip`, its content is clipped
 * while the width catches up; without it, content that draws past its edge, such as a progress
 * rim, stays whole. A change in the middle of an ease starts from where it is; reduced motion
 * shows the new look at once.
 */
export const useMorph = <T extends HTMLElement>(
  state: string | boolean,
  clip: boolean
) => {
  const ref = useRef<T>(null);
  const last = useRef<{ state: string | boolean; look: Look } | null>(null);
  const morph = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }
    const before = last.current;
    const running = morph.current?.playState === "running";
    if (before !== null && before.state === state) {
      if (!running) {
        last.current = { look: lookOf(element), state };
      }
      return;
    }
    const from = running ? lookOf(element) : before?.look;
    morph.current?.cancel();
    const to = lookOf(element);
    last.current = { look: to, state };
    if (
      from === undefined ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    morph.current = element.animate(
      [
        {
          backgroundColor: from.background,
          color: from.color,
          ...(clip ? { overflow: "hidden" } : {}),
          width: `${from.width}px`,
        },
        {
          backgroundColor: to.background,
          color: to.color,
          ...(clip ? { overflow: "hidden" } : {}),
          width: `${to.width}px`,
        },
      ],
      { duration: 200, easing: "ease-out" }
    );
  });

  return ref;
};
