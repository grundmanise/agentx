import { cva } from "class-variance-authority";

import type { SetColor } from "#/cli/events.gen.ts";
import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";

const dotVariants = cva("rounded-set-dot block flex-none", {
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
  /** 6px in a pill, 8 in the sidebar and a picker, 12 as a swatch or by a title. */
  size: "sm" | "md" | "lg";
}) => <span aria-hidden className={dotVariants({ color, size })} />;

const pillVariants = cva(
  "rounded-pill bg-pill-neutral-bg hover:bg-pill-neutral-hover type-row-desc text-pill-neutral-text relative flex min-w-0 items-center gap-1.5 px-2",
  {
    variants: {
      size: {
        detail: "h-5.5 max-w-full",
        row: "max-w-row-tag h-5 only:max-w-full",
      },
    },
  }
);

/**
 * A set of a skill, as a pill that opens it: its dot and its name, cut short when it is too long.
 * On a row it sits above the row's own hit area.
 */
export const SetPill = ({
  color,
  name,
  size,
  onClick,
  track,
}: Tracked & {
  color: SetColor;
  name: string;
  /** 20px high on a row, 22 in the detail header, as every pill. */
  size: "row" | "detail";
  onClick: () => void;
}) => (
  <button
    type="button"
    {...trackAttribute(track)}
    aria-label={`Open set ${name}`}
    title={name}
    onClick={onClick}
    className={pillVariants({ size })}
  >
    <SetDot color={color} size="sm" />
    <span className="truncate">{name}</span>
  </button>
);
