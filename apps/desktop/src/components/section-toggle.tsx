import { cva } from "class-variance-authority";
import type { ReactNode } from "react";

import { ChevronIcon } from "#/components/icons/chevron.tsx";
import { Badge } from "#/components/ui/badge.tsx";
import { CollapsibleTrigger } from "#/components/ui/collapsible.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";
import type { Tracked } from "#/lib/track.ts";

const toggleVariants = cva(
  "group/toggle rounded-row gap-group focus-visible:outline-shell-focus-ring flex min-w-0 items-center text-left focus-visible:outline-2",
  {
    variants: {
      // With an action, the row that holds the toggle and the action tints instead.
      action: {
        false: "hover:bg-subgroup-hover w-full",
        true: "flex-1",
      },
      level: {
        group: "pt-group-top px-group pb-group-bottom min-h-group-header",
        subgroup: "px-subgroup-x py-subgroup-y",
      },
    },
  }
);

const rowVariants = cva(
  "group/section-row rounded-row hover:bg-subgroup-hover flex w-full items-center",
  {
    variants: {
      level: {
        group: "pr-group",
        subgroup: "pr-subgroup-x",
      },
    },
  }
);

const labelVariants = cva("type-caption min-w-0 truncate", {
  variants: {
    level: { group: "text-group-label", subgroup: "text-subgroup-label" },
  },
});

// A control shown only while its row is pointed at or holds the focus keeps its space while hidden.
const actionVariants = cva("flex", {
  variants: {
    reveal: {
      false: "",
      true: "opacity-0 group-focus-within/section-row:opacity-100 group-hover/section-row:opacity-100",
    },
  },
});

const countVariants = cva("type-technical-sm whitespace-nowrap", {
  variants: {
    level: { group: "text-group-count", subgroup: "text-subgroup-count" },
  },
});

/**
 * The header of a section that collapses, within a list (DESIGN.md §6 "Group header (lists)"):
 * a flat, full-width row with no fill at rest, the section's caption, a mark such as Default, its count, a chevron that
 * points up while the section is open and, at the right end, a dim detail such as a plugin's
 * marketplace. It tints on hover. It is the `CollapsibleTrigger` of the shadcn `Collapsible`
 * that holds it, which holds the open state: a click collapses or expands the section, which
 * `aria-expanded` reports, and the chevron follows the trigger's `data-state`. It is named by its
 * caption, mark, count and detail. An action, such as a text button, sits at the row's right end,
 * beside the toggle, so that a click on it toggles nothing; it can show only while the row is
 * pointed at or holds the focus. A `group` header heads a top-level group of a list, with the
 * group's padding and colours; a `subgroup` header heads a section inside one, such as a plugin's
 * skills. The caption's tooltip waits, so a pointer on its way to a row or the action opens none.
 */
export const SectionToggle = ({
  label,
  icon,
  title,
  mark,
  count,
  detail,
  action,
  revealAction = false,
  level = "subgroup",
  track,
}: Tracked & {
  /** The section's caption. */
  label: string;
  /** A small mark before the caption, such as an agent's logo. */
  icon?: ReactNode;
  /** The caption's tooltip, such as a source's full URL. It opens after `tooltip.title-delay`. */
  title?: string;
  /** What sets this section apart, as a pill after the caption, such as Default. */
  mark?: string;
  /** How many rows the section holds, or a share such as "2 of 3"; left out, the header shows no count. */
  count?: number | string;
  /**
   * A dim note at the row's right end, such as a plugin's marketplace. It takes only the space
   * the caption and count leave, so it truncates first and disappears when none is left; its
   * tooltip shows it in full.
   */
  detail?: string;
  /** A control at the row's right end, outside the toggle. */
  action?: ReactNode;
  /** Shows the action only while the row is pointed at or holds the focus. */
  revealAction?: boolean;
  /** A top-level group's header, or a section's inside one. */
  level?: "group" | "subgroup";
}) => {
  const hasAction = action !== undefined && action !== null;
  const caption = <span className={labelVariants({ level })}>{label}</span>;
  const toggle = (
    <CollapsibleTrigger asChild track={track}>
      <button
        type="button"
        className={toggleVariants({
          action: hasAction,
          level,
        })}
      >
        {icon !== undefined && <span className="flex flex-none">{icon}</span>}
        {title === undefined ? (
          caption
        ) : (
          // tooltip.title-delay
          <Tooltip delayDuration={2000}>
            <TooltipTrigger asChild>{caption}</TooltipTrigger>
            <TooltipContent placement="above-start">{title}</TooltipContent>
          </Tooltip>
        )}
        {mark !== undefined && <Badge tone="neutral">{mark}</Badge>}
        {count !== undefined && (
          <span className={countVariants({ level })}>{count}</span>
        )}
        <span className="text-text-caption flex flex-none rotate-90 group-data-[state=open]/toggle:-rotate-90">
          <ChevronIcon size="2xs" />
        </span>
        {detail !== undefined && (
          <span
            title={detail}
            className="type-technical-sm text-subgroup-source min-w-0 flex-1 truncate text-right"
          >
            {detail}
          </span>
        )}
      </button>
    </CollapsibleTrigger>
  );
  if (!hasAction) {
    return toggle;
  }
  return (
    <div className={rowVariants({ level })}>
      {toggle}
      <span className={actionVariants({ reveal: revealAction })}>{action}</span>
    </div>
  );
};
