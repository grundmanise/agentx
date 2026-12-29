import { ChevronIcon } from "#/components/icons/chevron.tsx";
import { CollapsibleTrigger } from "#/components/ui/collapsible.tsx";
import type { Tracked } from "#/lib/track.ts";

/**
 * The heading of a detail pane section that collapses (DESIGN.md §6 "Caption toggle"): the section's
 * caption, its count and a chevron that points up while the section is open, as one
 * `CollapsibleTrigger` of the shadcn `Collapsible` that holds it. It fits its content, and its
 * padding hangs out on the left, so the caption lines up with the pane's other captions.
 */
export const CaptionToggle = ({
  label,
  count,
  track,
}: Tracked & {
  /** The section's caption. */
  label: string;
  /** A share such as "2 of 3". */
  count: string;
}) => (
  <h2 className="m-0 flex flex-none">
    <CollapsibleTrigger asChild track={track}>
      <button
        type="button"
        className="group/toggle rounded-row hover:bg-subgroup-hover gap-group focus-visible:outline-shell-focus-ring -ml-2 flex items-center px-2 py-1 text-left focus-visible:outline-2"
      >
        <span className="type-caption text-text-primary">{label}</span>
        <span className="type-technical-sm text-text-hint whitespace-nowrap">
          {count}
        </span>
        <span className="text-text-caption flex flex-none rotate-90 group-data-[state=open]/toggle:-rotate-90">
          <ChevronIcon size="2xs" />
        </span>
      </button>
    </CollapsibleTrigger>
  </h2>
);
