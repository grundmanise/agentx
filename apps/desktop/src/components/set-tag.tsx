import { cva } from "class-variance-authority";

import type { SetColor } from "#/cli/events.gen.ts";
import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";

const dotVariants = cva("rounded-set-dot block flex-none", {
  defaultVariants: { size: "sm" },
  variants: {
    color: {
      amber: "bg-set-amber",
      blue: "bg-set-blue",
      green: "bg-set-green",
      lime: "bg-set-lime",
      orange: "bg-set-orange",
      pink: "bg-set-pink",
      red: "bg-set-red",
      sky: "bg-set-sky",
      teal: "bg-set-teal",
      violet: "bg-set-violet",
    } satisfies Record<SetColor, string>,
    size: { lg: "size-3", md: "size-2", sm: "size-1.5" },
  },
});

/** The dot in a set's colour that goes before its name wherever the name shows (DESIGN.md §6 "Sets"). */
export const SetDot = ({
  color,
  size,
}: {
  color: SetColor;
  /** 6px beside a row's text, 8 in the sidebar, a chip and a picker, 12 as a swatch or by a title. */
  size?: "sm" | "md" | "lg";
}) => <span aria-hidden className={dotVariants({ color, size })} />;

interface SetButtonProps extends Tracked {
  color: SetColor;
  name: string;
  onClick: () => void;
}

/**
 * A set of a row's skill, under its description: the dot and the name, in the description's
 * type, a long one cut short when it has others beside it. It opens the set, above the row's own hit
 * area.
 */
export const SetTag = ({ color, name, onClick, track }: SetButtonProps) => (
  <button
    type="button"
    {...trackAttribute(track)}
    aria-label={`Open set ${name}`}
    title={name}
    onClick={onClick}
    className="type-row-desc text-set-tag-text hover:text-text-primary max-w-row-tag relative flex min-w-0 items-center gap-1.5 only:max-w-full"
  >
    <SetDot color={color} />
    <span className="truncate">{name}</span>
  </button>
);

/** A set of the skill in the detail pane: a chip that opens it. */
export const SetChip = ({ color, name, onClick, track }: SetButtonProps) => (
  <button
    type="button"
    {...trackAttribute(track)}
    aria-label={`Open set ${name}`}
    title={name}
    onClick={onClick}
    className="rounded-set-chip bg-set-chip-bg hover:bg-set-chip-hover type-secondary text-set-chip-text flex h-7 max-w-full min-w-0 items-center gap-2 px-3"
  >
    <SetDot color={color} size="md" />
    <span className="truncate">{name}</span>
  </button>
);
