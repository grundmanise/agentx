// shadcn/ui Context Menu (`pnpm dlx shadcn@latest add context-menu`), on our tokens: the menu of
// DESIGN.md §6 "Menu", opened by a right-click where the pointer is. Its parts keep shadcn's names
// and `data-slot` attributes and take no `className`, and only those a design needs are here.
import { ContextMenu as ContextMenuPrimitive } from "radix-ui";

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
import type { OwnProps } from "#/lib/utils.ts";

/** Not modal, as the menu of a button is not. */
const ContextMenu = ({
  ...props
}: OwnProps<typeof ContextMenuPrimitive.Root>) => (
  <ContextMenuPrimitive.Root
    data-slot="context-menu"
    modal={false}
    {...props}
  />
);

const ContextMenuTrigger = ({
  ...props
}: OwnProps<typeof ContextMenuPrimitive.Trigger>) => (
  <ContextMenuPrimitive.Trigger data-slot="context-menu-trigger" {...props} />
);

const ContextMenuContent = ({
  ...props
}: OwnProps<typeof ContextMenuPrimitive.Content>) => (
  <ContextMenuPrimitive.Portal>
    <ContextMenuPrimitive.Content
      data-slot="context-menu-content"
      // popover.window-inset
      collisionPadding={10}
      className={MENU_CONTENT}
      {...props}
    />
  </ContextMenuPrimitive.Portal>
);

const ContextMenuItem = ({
  track,
  ...props
}: OwnProps<typeof ContextMenuPrimitive.Item> & Tracked) => (
  <ContextMenuPrimitive.Item
    {...trackAttribute(track)}
    data-slot="context-menu-item"
    className={MENU_ITEM}
    {...props}
  />
);

const ContextMenuRadioGroup = ({
  ...props
}: OwnProps<typeof ContextMenuPrimitive.RadioGroup>) => (
  <ContextMenuPrimitive.RadioGroup
    data-slot="context-menu-radio-group"
    className={MENU_RADIO_GROUP}
    {...props}
  />
);

const ContextMenuRadioItem = ({
  track,
  children,
  ...props
}: OwnProps<typeof ContextMenuPrimitive.RadioItem> & Tracked) => (
  <ContextMenuPrimitive.RadioItem
    {...trackAttribute(track)}
    data-slot="context-menu-radio-item"
    className={MENU_RADIO_ITEM}
    {...props}
  >
    <span className={MENU_SWATCH}>{children}</span>
  </ContextMenuPrimitive.RadioItem>
);

const ContextMenuSeparator = ({
  ...props
}: OwnProps<typeof ContextMenuPrimitive.Separator>) => (
  <ContextMenuPrimitive.Separator
    data-slot="context-menu-separator"
    className={MENU_SEPARATOR}
    {...props}
  />
);

export {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
};
