import { Progress as ProgressPrimitive } from "radix-ui";
import { useEffect, useRef } from "react";

import { RIM_START, stepRim } from "#/components/progress-rim/rim-progress.ts";
import type { RimFrame } from "#/components/progress-rim/rim-progress.ts";
import { cn } from "#/lib/utils.ts";

/** The CSS variable that `w-progress-value` reads, set on the bar. */
const VALUE = "--progress-value";

const setValue = (bar: HTMLElement, value: number) => {
  bar.style.setProperty(VALUE, String(Math.min(1, Math.max(0, value))));
};

/**
 * A thin bar for how far a run is (DESIGN.md §6 "Progress bar"). While the run goes, it fills in
 * `progress.fill` over `progress.track` and moves as a progress rim does (§8): it creeps on its
 * own and `value`, the share of the run's steps that ended, only raises the floor it eases
 * toward, so steps that come in bursts never make it jump. Once the run ended (`succeeded`), it
 * shows the share that succeeded in `progress.done` and the rest in `progress.failed`, at once.
 */
export const Progress = ({
  value,
  succeeded,
  label,
}: {
  /** The share of the run's steps that ended, 0 to 1. */
  value: number;
  /** Once the run ended: the share of its work that succeeded, 0 to 1. */
  succeeded?: number;
  label: string;
}) => {
  const bar = useRef<HTMLDivElement>(null);
  const target = useRef(value);
  const ended = succeeded !== undefined;
  useEffect(() => {
    target.current = value;
  }, [value]);
  useEffect(() => {
    if (ended && bar.current !== null) {
      setValue(bar.current, succeeded);
    }
  }, [ended, succeeded]);
  useEffect(() => {
    const element = bar.current;
    let id = 0;
    if (!ended && element !== null) {
      let frame: RimFrame = RIM_START;
      let last = performance.now();
      const tick = (now: number) => {
        frame = stepRim(
          frame,
          { fraction: target.current, state: "running" },
          (now - last) / 1000
        );
        last = now;
        setValue(element, frame.progress);
        id = requestAnimationFrame(tick);
      };
      id = requestAnimationFrame(tick);
    }
    return () => {
      cancelAnimationFrame(id);
    };
  }, [ended]);
  return (
    <ProgressPrimitive.Root
      ref={bar}
      data-slot="progress"
      aria-label={label}
      value={Math.round((succeeded ?? value) * 100)}
      className={cn(
        "rounded-pill h-progress flex w-full overflow-hidden",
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
