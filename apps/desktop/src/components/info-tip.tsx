import type { ReactNode } from "react";

import { InfoIcon } from "#/components/icons/info.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";
import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";
import { cn } from "#/lib/utils.ts";

/**
 * An info icon after a name that explains it (DESIGN.md §6 "Tooltip"): `tip` opens above it,
 * aligned to its start, on hover and on focus, so the icon is a button the keyboard reaches,
 * named "About <name>". It does nothing on a click. Inside a row (an Item, or an element with
 * the `group/info-row` class), it shows only while the row is pointed at or holds the focus,
 * unless `shown` is `always`.
 */
export const InfoTip = ({
  name,
  tip,
  track,
  shown = "row",
}: Tracked & { name: string; tip: ReactNode; shown?: "row" | "always" }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        type="button"
        aria-label={`About ${name}`}
        {...trackAttribute(track)}
        className={cn(
          "text-text-hint hover:text-text-secondary cursor-help",
          shown === "row" &&
            "opacity-0 group-focus-within/info-row:opacity-100 group-hover/info-row:opacity-100 focus-visible:opacity-100 [[data-slot=item]:focus-within_&]:opacity-100 [[data-slot=item]:hover_&]:opacity-100"
        )}
      >
        <InfoIcon size="sm" />
      </button>
    </TooltipTrigger>
    <TooltipContent placement="above-start" size="text">
      {tip}
    </TooltipContent>
  </Tooltip>
);
