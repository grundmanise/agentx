import { Progress as ProgressPrimitive } from "radix-ui";
import { useEffect, useRef } from "react";

import { cn } from "#/lib/utils.ts";

/** The CSS variable that `w-progress-value` reads, set on the bar. */
const VALUE = "--progress-value";
/** How much of the way to the next step the bar creeps while it waits for it. */
const CREEP_SHARE = 0.9;
/** How long the creep takes to cover most of its way, in seconds. */
const CREEP_SECONDS = 3;
/** How long the bar takes to catch up with a new value, in seconds. */
const EASE_SECONDS = 0.1;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

const setValue = (bar: HTMLElement, value: number) => {
  bar.style.setProperty(VALUE, String(clamp(value)));
};

/**
 * A thin bar for how far a run is (DESIGN.md §6 "Progress bar"). While the run goes, it fills in
 * `progress.fill` over `progress.track` as far as `value` says, then creeps toward the next step,
 * `step` further, and stops short of it: it never shows more than the run did. Once the run ended
 * (`succeeded`), it shows the share that succeeded in `progress.done` and the rest in
 * `progress.failed`, at once.
 */
export const Progress = ({
  value,
  step = 0,
  succeeded,
  label,
}: {
  /** The share of the run done, 0 to 1. */
  value: number;
  /** The share one more step of the run adds, which the bar creeps toward while it waits. */
  step?: number;
  /** Once the run ended: the share of its work that succeeded, 0 to 1. */
  succeeded?: number;
  label: string;
}) => {
  const bar = useRef<HTMLDivElement>(null);
  const target = useRef({ since: 0, step, value });
  const ended = succeeded !== undefined;
  useEffect(() => {
    target.current = { since: performance.now(), step, value };
  }, [step, value]);
  useEffect(() => {
    const element = bar.current;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let shown = target.current.value;
    let last = performance.now();
    let id = 0;
    const tick = (now: number) => {
      if (element === null) {
        return;
      }
      if (ended) {
        setValue(element, succeeded);
        return;
      }
      const { since, step: next, value: at } = target.current;
      const waited = (now - since) / 1000;
      const creep = still
        ? 0
        : next * CREEP_SHARE * (1 - Math.exp(-waited / CREEP_SECONDS));
      const goal = at + creep;
      shown = still
        ? goal
        : shown +
          (goal - shown) * (1 - Math.exp(-(now - last) / 1000 / EASE_SECONDS));
      last = now;
      setValue(element, shown);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(id);
    };
  }, [ended, succeeded]);
  return (
    <ProgressPrimitive.Root
      ref={bar}
      data-slot="progress"
      aria-label={label}
      value={Math.round(clamp(succeeded ?? value) * 100)}
      className={cn(
        "rounded-progress h-progress flex w-full overflow-hidden",
        ended ? "bg-progress-failed" : "bg-progress-track"
      )}
    >
      <ProgressPrimitive.Indicator
        className={cn(
          "w-progress-value h-full",
          ended ? "bg-progress-done" : "bg-progress-fill"
        )}
      />
    </ProgressPrimitive.Root>
  );
};
