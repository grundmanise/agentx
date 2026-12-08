import { Progress as ProgressPrimitive } from "radix-ui";
import { useLayoutEffect, useRef } from "react";

import { cn } from "#/lib/utils.ts";

/** The CSS variable that `w-progress-value` reads, set on the bar. */
const VALUE = "--progress-value";

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/**
 * A thin bar for how far a run is (DESIGN.md §6 "Progress bar"). While the run goes, it fills in
 * `progress.fill` over `progress.track` exactly as far as `value` says, easing from one value to
 * the next. Once the run ended (`succeeded`), it shows the share that succeeded in `progress.done`
 * and the rest in `progress.failed`, at once.
 */
export const Progress = ({
  value,
  succeeded,
  label,
}: {
  /** The share of the run done, 0 to 1. */
  value: number;
  /** Once the run ended: the share of its work that succeeded, 0 to 1. */
  succeeded?: number;
  label: string;
}) => {
  const bar = useRef<HTMLDivElement>(null);
  const ended = succeeded !== undefined;
  const shown = clamp(succeeded ?? value);
  useLayoutEffect(() => {
    bar.current?.style.setProperty(VALUE, String(shown));
  }, [shown]);
  return (
    <ProgressPrimitive.Root
      ref={bar}
      data-slot="progress"
      aria-label={label}
      value={Math.round(shown * 100)}
      className={cn(
        "rounded-pill h-progress flex w-full overflow-hidden",
        ended ? "bg-progress-failed" : "bg-progress-track"
      )}
    >
      <ProgressPrimitive.Indicator
        className={cn(
          "w-progress-value h-full",
          ended
            ? "bg-progress-done"
            : "bg-progress-fill transition-all duration-300 ease-in-out"
        )}
      />
    </ProgressPrimitive.Root>
  );
};
