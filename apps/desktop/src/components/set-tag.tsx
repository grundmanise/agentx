import { cva } from "class-variance-authority";

import type { SetColor } from "#/cli/events.gen.ts";
import { CloseIcon } from "#/components/icons/close.tsx";
import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";
import { cn } from "#/lib/utils.ts";

const dotVariants = cva("rounded-set-dot block flex-none", {
  variants: {
    color: {
      amber: "text-set-amber",
      blue: "text-set-blue",
      green: "text-set-green",
      lime: "text-set-lime",
      orange: "text-set-orange",
      pink: "text-set-pink",
      red: "text-set-red",
      sky: "text-set-sky",
      teal: "text-set-teal",
      violet: "text-set-violet",
    } satisfies Record<SetColor, string>,
    off: { false: "bg-current", true: "border border-current" },
    size: { lg: "size-3", md: "size-2", sm: "size-1.5" },
  },
});

/** The dot in a set's colour that goes before its name wherever the name shows (DESIGN.md §6 "Sets"). */
export const SetDot = ({
  color,
  off = false,
  size,
}: {
  color: SetColor;
  /** Whether the set is disabled: only the ring of the dot is left. */
  off?: boolean;
  /** 6px in a pill, 8 in the sidebar and a picker, 12 as a swatch or by a title. */
  size: "sm" | "md" | "lg";
}) => <span aria-hidden className={dotVariants({ color, off, size })} />;

const pillVariants = cva(
  "rounded-pill bg-pill-neutral-bg type-row-desc text-pill-neutral-text flex min-w-0",
  {
    variants: {
      size: {
        detail:
          "hover:bg-pill-neutral-hover group/pill relative h-5.5 max-w-full",
        row: "max-w-row-tag h-5 items-center gap-1.5 px-2 only:max-w-full",
      },
    },
  }
);

interface PillSet {
  color: SetColor;
  name: string;
  /** Whether the set is disabled: its dot is a ring and its name is in `set.off-text`. */
  off?: boolean;
}

const PillText = ({ color, name, off = false }: PillSet) => (
  <>
    <SetDot color={color} off={off} size="sm" />
    <span className={cn("truncate", off && "text-set-off-text")}>{name}</span>
  </>
);

const titleOf = ({ name, off = false }: PillSet) =>
  off ? `${name}, disabled` : name;

/**
 * A set of a row's skill, as a pill: its dot and its name, cut short when it is too long. It lies
 * under the row's hit area, so a click on it selects the row.
 */
export const SetTag = (set: PillSet) => (
  <span title={titleOf(set)} className={pillVariants({ size: "row" })}>
    <PillText {...set} />
  </span>
);

/**
 * A set of the skill in the detail pane, as a pill that opens it: its dot and its name, cut short
 * when it is too long. A cross that takes the skill out of the set lies over the dot while the pill
 * is pointed at or the cross has the focus, and nothing in the pill moves.
 */
export const SetPill = ({
  name,
  onClick,
  onRemove,
  track,
  ...set
}: Tracked &
  PillSet & {
    onClick: () => void;
    onRemove: () => void;
  }) => (
  <span className={pillVariants({ size: "detail" })}>
    <button
      type="button"
      {...trackAttribute(track)}
      aria-label={`Open set ${name}`}
      title={titleOf({ name, ...set })}
      onClick={onClick}
      className="rounded-pill flex min-w-0 items-center gap-1.5 px-2"
    >
      <PillText name={name} {...set} />
    </button>
    <button
      type="button"
      {...trackAttribute("skill.remove-from-set")}
      aria-label={`Remove from ${name}`}
      title={`Remove from ${name}`}
      onClick={onRemove}
      className="rounded-pill hover:text-text-primary absolute inset-y-0 left-0 flex w-5 items-center justify-center bg-inherit pl-0.5 opacity-0 group-hover/pill:opacity-100 focus-visible:opacity-100"
    >
      <CloseIcon size="3xs" />
    </button>
  </span>
);
