// shadcn/ui Dropdown Menu (`pnpm dlx shadcn@latest add dropdown-menu`), on our tokens: DESIGN.md
// §6 "Menu". Its parts keep shadcn's names and `data-slot` attributes and take no `className`;
// its animation classes are dropped (DESIGN.md §8). The radio group is a row of swatches, the colours of
// a set. The design has no checkbox or nested menus and no shortcuts, so those parts are left out
// until a design needs them.
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";
import type { ReactNode } from "react";

import {
  MENU_CONTENT,
  MENU_ITEM,
  MENU_RADIO_GROUP,
  MENU_RADIO_ITEM,
  MENU_SEPARATOR,
  MENU_SWATCH,
} from "#/components/ui/menu-styles.ts";
import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";
import type { OwnProps, PlacedProps } from "#/lib/utils.ts";

/**
 * Not modal (DESIGN.md §6 "Menu"): the page under the menu stays live, so opening and closing it
 * costs the same on a page of any size. Radix's modal menu makes the rest of the page inert, which
 * restyles every element when it opens and again when it closes.
 */
const DropdownMenu = ({
  ...props
}: OwnProps<typeof DropdownMenuPrimitive.Root>) => (
  <DropdownMenuPrimitive.Root
    data-slot="dropdown-menu"
    modal={false}
    {...props}
  />
);

const DropdownMenuPortal = ({
  ...props
}: OwnProps<typeof DropdownMenuPrimitive.Portal>) => (
  <DropdownMenuPrimitive.Portal data-slot="dropdown-menu-portal" {...props} />
);

const DropdownMenuTrigger = ({
  ...props
}: OwnProps<typeof DropdownMenuPrimitive.Trigger>) => (
  <DropdownMenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />
);

// Where the menu opens: below its trigger, aligned to its start or its end.
const menuPlacements = {
  "below-end": { align: "end", side: "bottom" },
  "below-start": { align: "start", side: "bottom" },
} as const;

/**
 * `menu.min-width`, `menu.radius`, `overlay.bg` with `overlay.border`, `menu.shadow` and
 * `menu.padding`, `menu.offset` below its trigger and aligned to its end or its start
 * (`placement`), `popover.window-inset` from the window's edges. No taller or wider than
 * `menu.max-height` and `menu.max-width`, the room the window has for it: past that it scrolls.
 */
const DropdownMenuContent = ({
  placement = "below-end",
  ...props
}: PlacedProps<typeof DropdownMenuPrimitive.Content> & {
  placement?: keyof typeof menuPlacements;
}) => (
  <DropdownMenuPrimitive.Portal>
    <DropdownMenuPrimitive.Content
      data-slot="dropdown-menu-content"
      {...menuPlacements[placement]}
      // menu.offset
      sideOffset={4}
      // popover.window-inset
      collisionPadding={10}
      className={MENU_CONTENT}
      {...props}
    />
  </DropdownMenuPrimitive.Portal>
);

const DropdownMenuGroup = ({
  ...props
}: OwnProps<typeof DropdownMenuPrimitive.Group>) => (
  <DropdownMenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />
);

/** A row of `menu.row-radius`, `menu.row-hover` when pointed at or focused; its lines stack. */
const DropdownMenuItem = ({
  track,
  ...props
}: OwnProps<typeof DropdownMenuPrimitive.Item> & Tracked) => (
  <DropdownMenuPrimitive.Item
    {...trackAttribute(track)}
    data-slot="dropdown-menu-item"
    className={MENU_ITEM}
    {...props}
  />
);

/** One of a few choices, side by side: the colours of a set. */
const DropdownMenuRadioGroup = ({
  ...props
}: OwnProps<typeof DropdownMenuPrimitive.RadioGroup>) => (
  <DropdownMenuPrimitive.RadioGroup
    data-slot="dropdown-menu-radio-group"
    className={MENU_RADIO_GROUP}
    {...props}
  />
);

/** A swatch of the row, ringed while it is the choice, on `menu.row-hover` when pointed at or focused. */
const DropdownMenuRadioItem = ({
  track,
  children,
  ...props
}: OwnProps<typeof DropdownMenuPrimitive.RadioItem> & Tracked) => (
  <DropdownMenuPrimitive.RadioItem
    {...trackAttribute(track)}
    data-slot="dropdown-menu-radio-item"
    className={MENU_RADIO_ITEM}
    {...props}
  >
    <span className={MENU_SWATCH}>{children}</span>
  </DropdownMenuPrimitive.RadioItem>
);

/** A caption over a group of rows, `type.caption` in `text.caption`. */
const DropdownMenuLabel = ({ children }: { children: ReactNode }) => (
  <DropdownMenuPrimitive.Label
    data-slot="dropdown-menu-label"
    className="type-caption text-text-primary px-2.5 pt-1.5 pb-1"
  >
    {children}
  </DropdownMenuPrimitive.Label>
);

const DropdownMenuSeparator = ({
  ...props
}: OwnProps<typeof DropdownMenuPrimitive.Separator>) => (
  <DropdownMenuPrimitive.Separator
    data-slot="dropdown-menu-separator"
    className={MENU_SEPARATOR}
    {...props}
  />
);

export {
  DropdownMenu,
  DropdownMenuPortal,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
};
