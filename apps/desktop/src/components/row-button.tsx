// The button that makes a whole row a control: it shows the row's name alone, is named by it, and
// its hit area covers the row, so a click anywhere on the row or Enter on the name runs it. A part
// of the row with a click or a tooltip of its own is positioned, so that it sits above the hit area.
import { cva } from "class-variance-authority";
import type { MouseEvent } from "react";

import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";

const rowButtonVariants = cva(
  "type-row-name text-row-name max-w-full truncate text-left outline-none after:absolute after:inset-0",
  {
    variants: {
      // Whether the button draws the focus ring round the row, or the row does.
      ring: {
        false: "",
        true: "focus-visible:after:outline-shell-focus-ring focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-solid",
      },
    },
  }
);

export const RowButton = ({
  name,
  current,
  describedBy,
  onClick,
  ring = false,
  track,
}: Tracked & {
  name: string;
  /** Whether the row is the one shown beside the list. */
  current: boolean;
  describedBy?: string;
  /** Called with the click, or with the one Enter makes on the name. */
  onClick: (event: MouseEvent) => void;
  ring?: boolean;
}) => (
  <button
    type="button"
    data-slot="row-button"
    {...trackAttribute(track)}
    aria-describedby={describedBy}
    aria-current={current ? "true" : undefined}
    onClick={onClick}
    className={rowButtonVariants({ ring })}
  >
    {name}
  </button>
);
