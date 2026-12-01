// shadcn/ui Select (`pnpm dlx shadcn@latest add select`), on our tokens: the trigger is a
// secondary `sm` button with a chevron that points down, and the list is a menu (DESIGN.md §6
// "Menu") below it, the chosen row with a check. Its parts keep shadcn's names and `data-slot`
// attributes and take no `className`; groups, labels, separators and scroll buttons are left out
// until a design needs them.
import { Select as SelectPrimitive } from "radix-ui";

import { CheckIcon } from "#/components/icons/check.tsx";
import { ChevronIcon } from "#/components/icons/chevron.tsx";
import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";
import type { OwnProps, PlacedProps } from "#/lib/utils.ts";

const Select = ({ ...props }: OwnProps<typeof SelectPrimitive.Root>) => (
  <SelectPrimitive.Root data-slot="select" {...props} />
);

const SelectValue = ({ ...props }: OwnProps<typeof SelectPrimitive.Value>) => (
  <SelectPrimitive.Value data-slot="select-value" {...props} />
);

/** A secondary `sm` button, its value at the left and a chevron pointing down at the right. */
const SelectTrigger = ({
  children,
  track,
  ...props
}: OwnProps<typeof SelectPrimitive.Trigger> & Tracked) => (
  <SelectPrimitive.Trigger
    {...trackAttribute(track)}
    data-slot="select-trigger"
    className="type-button-sm rounded-button bg-button-secondary-bg text-button-secondary-text hover:bg-button-secondary-hover flex h-8.5 cursor-default items-center justify-between gap-2 pr-2.5 pl-3.5 font-medium whitespace-nowrap disabled:pointer-events-none disabled:opacity-30"
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      <span className="text-text-muted rotate-90">
        <ChevronIcon size="sm" />
      </span>
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
);

/**
 * The menu's surface (`menu.radius`, `overlay.bg` with `overlay.border`, `menu.shadow`,
 * `menu.padding`), `menu.offset` below the trigger and aligned to its end.
 */
const SelectContent = ({
  children,
  ...props
}: PlacedProps<typeof SelectPrimitive.Content>) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      data-slot="select-content"
      position="popper"
      align="end"
      // menu.offset
      sideOffset={4}
      // popover.window-inset
      collisionPadding={10}
      className="rounded-menu border-overlay-border bg-overlay-bg shadow-menu p-menu min-w-menu z-50 overflow-hidden border outline-none"
      {...props}
    >
      <SelectPrimitive.Viewport className="flex flex-col">
        {children}
      </SelectPrimitive.Viewport>
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
);

/** A menu row, `menu.row-hover` when pointed at or focused; the chosen one has a check at its right. */
const SelectItem = ({
  children,
  track,
  ...props
}: OwnProps<typeof SelectPrimitive.Item> & Tracked) => (
  <SelectPrimitive.Item
    {...trackAttribute(track)}
    data-slot="select-item"
    className="rounded-menu-row focus:bg-menu-row-hover text-text-primary flex cursor-default items-center justify-between gap-4 px-2.5 py-2 outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-30"
    {...props}
  >
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    <SelectPrimitive.ItemIndicator>
      <CheckIcon size="sm" />
    </SelectPrimitive.ItemIndicator>
  </SelectPrimitive.Item>
);

export { Select, SelectContent, SelectItem, SelectTrigger, SelectValue };
