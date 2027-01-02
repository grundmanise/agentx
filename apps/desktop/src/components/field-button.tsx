import type { ReactNode } from "react";

import { ChevronIcon } from "#/components/icons/chevron.tsx";
import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";
import type { OwnProps } from "#/lib/utils.ts";

/**
 * A field whose value is picked and not typed (DESIGN.md §6 "Inputs"): an input's box, with the
 * value and a chevron, that opens a menu or a popover. It is the trigger's child, and takes the
 * trigger's props.
 */
export const FieldButton = ({
  label,
  icon,
  children,
  track,
  ...props
}: Omit<OwnProps<"button">, "type"> &
  Tracked & {
    /** The field's name; the value is read after it. */
    label: string;
    icon?: ReactNode;
    children: ReactNode;
  }) => (
  <button
    {...props}
    type="button"
    {...trackAttribute(track)}
    data-slot="field-button"
    className="rounded-input border-input-border bg-input-bg text-input-text type-input h-input px-input focus-visible:border-input-border-focus data-[state=open]:border-input-border-focus flex w-full min-w-0 cursor-pointer items-center gap-2.5 border text-left outline-none disabled:cursor-default disabled:opacity-50"
  >
    <span className="sr-only">{`${label}:`}</span>
    {icon}
    <span className="min-w-0 flex-1 truncate">{children}</span>
    <span className="text-text-caption flex rotate-90">
      <ChevronIcon size="2xs" />
    </span>
  </button>
);
