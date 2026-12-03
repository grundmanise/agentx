import { useMergedRef } from "@mantine/hooks";
import { useLayoutEffect, useRef } from "react";

import { Button } from "#/components/ui/button.tsx";
import type { ButtonProps } from "#/components/ui/button.tsx";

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

const useMorph = (state: string | boolean) => {
  const ref = useRef<HTMLButtonElement>(null);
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

/**
 * A Button that turns into another (DESIGN.md §6 "Morph button"): when `morph`, the state it
 * shows, changes, its width and colours ease from the old look to the new over `.2s` instead of
 * jumping. The new label shows at once, clipped while the width catches up; a change in the middle
 * of an ease starts from where it is. Reduced motion shows the new look at once. For a button whose
 * label, spinner or variant changes with a state, such as Check for updates turning into Update.
 */
export const MorphButton = ({
  morph,
  ref,
  ...props
}: ButtonProps & { morph: string | boolean }) => {
  const own = useMorph(morph);
  const merged = useMergedRef(own, ref);
  return <Button ref={merged} {...props} />;
};
