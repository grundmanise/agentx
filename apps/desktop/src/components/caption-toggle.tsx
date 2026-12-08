import { ChevronIcon } from "#/components/icons/chevron.tsx";
import { CollapsibleTrigger } from "#/components/ui/collapsible.tsx";
import type { Tracked } from "#/lib/track.ts";

/**
 * The heading of a detail pane section that collapses (DESIGN.md §6 "Caption toggle"): a chevron
 * that turns down while the section is open, the section's caption and its count, as one
 * `CollapsibleTrigger` of the shadcn `Collapsible` that holds it. It fits its content, so what
 * the section shows while collapsed can follow it on the same line. Its chevron hangs left of the
 * caption, under which the guide line of the open section's list runs (`LIST_GUIDE`): the parent
 * pulls it out by `caption-toggle.hang`, so the caption lines up with the pane's other captions.
 */
export const CaptionToggle = ({
  label,
  count,
  track,
}: Tracked & {
  /** The section's caption, uppercase like every caption. */
  label: string;
  /** A share such as "2 of 3". */
  count: string;
}) => (
  <h2 className="m-0 flex flex-none">
    <CollapsibleTrigger asChild track={track}>
      <button
        type="button"
        className="group/toggle rounded-row hover:bg-subgroup-hover gap-group pl-group focus-visible:outline-shell-focus-ring flex items-center py-1 pr-2 text-left focus-visible:outline-2"
      >
        <span className="text-text-caption flex group-data-[state=open]/toggle:rotate-90">
          <ChevronIcon size="xs" />
        </span>
        <span className="type-caption text-text-caption">{label}</span>
        <span className="type-technical-sm text-text-hint whitespace-nowrap">
          {count}
        </span>
      </button>
    </CollapsibleTrigger>
  </h2>
);
