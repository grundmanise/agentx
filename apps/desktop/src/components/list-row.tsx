import { useId } from "react";
import type { MouseEvent, ReactNode } from "react";

import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";
import { cn } from "#/lib/utils.ts";

/**
 * A row of a split list (DESIGN.md §4 "Lists and rows"): `row.padding`, `row.radius`, `row.hover`;
 * the selected row has `row.selected-bg` and a `row.selected-bar` at its left edge, and its list
 * brings it into view. Selecting a row is a click anywhere on it, or Enter on its name: a button
 * that shows the name alone, is named by it, and whose hit area covers the row. What else the row
 * shows is read as its description. A part of the row with a tooltip or a click of its own is
 * positioned, so that it sits above the hit area; such a control draws its own focus outline, and
 * the row draws one for its name alone.
 */
export const ListRow = ({
  name,
  description,
  selected,
  onSelect,
  children,
  track,
}: Tracked & {
  /** The name of what the row shows: the button's text and accessible name. */
  name: string;
  /** The row's accessible description: its state, markers and description line, unseen. */
  description?: string;
  selected: boolean;
  /** Called with the click, or with the one Enter makes on the name. */
  onSelect: (event: MouseEvent) => void;
  /** Lays out the row around `button`, its name. */
  children: (button: ReactNode) => ReactNode;
}) => {
  const descriptionId = useId();
  return (
    <div
      className={cn(
        "rounded-row py-row pr-row-right pl-row-left group/list-row gap-row has-[[data-slot=list-row-name]:focus-visible]:outline-shell-focus-ring relative flex w-full items-start has-[[data-slot=list-row-name]:focus-visible]:outline-2 has-[[data-slot=list-row-name]:focus-visible]:outline-offset-2 has-[[data-slot=list-row-name]:focus-visible]:outline-solid",
        selected
          ? "bg-row-selected-bg before:bg-row-selected-bar before:rounded-pill before:absolute before:top-2.5 before:bottom-2.5 before:left-0 before:w-0.5"
          : "hover:bg-row-hover"
      )}
    >
      {children(
        <button
          type="button"
          data-slot="list-row-name"
          {...trackAttribute(track)}
          aria-describedby={
            description === undefined ? undefined : descriptionId
          }
          aria-current={selected ? "true" : undefined}
          onClick={onSelect}
          className="type-row-name text-row-name truncate text-left outline-none after:absolute after:inset-0"
        >
          {name}
        </button>
      )}
      {description !== undefined && (
        <span id={descriptionId} className="sr-only">
          {description}
        </span>
      )}
    </div>
  );
};
