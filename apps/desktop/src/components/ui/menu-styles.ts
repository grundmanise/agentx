// The look of a menu (DESIGN.md §6 "Menu"), which the menu of a button and the one of a right-click share.

/** The surface. Each menu adds its own largest size, from the room Radix finds for it. */
export const MENU_CONTENT =
  "rounded-menu border-overlay-border bg-overlay-bg shadow-menu min-w-menu max-h-menu max-w-menu p-menu z-50 flex flex-col overflow-y-auto border outline-none";

/** A row: `menu.row-radius`, `menu.row-hover` when pointed at or focused; its lines stack. */
export const MENU_ITEM =
  "rounded-menu-row focus:bg-menu-row-hover flex cursor-default flex-col items-start gap-0.5 px-2.5 py-2 outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-30";

/** A row of swatches. */
export const MENU_RADIO_GROUP = "flex justify-between px-1.5 py-1";

/** A swatch of the row. */
export const MENU_RADIO_ITEM =
  "rounded-menu-row focus:bg-menu-row-hover group/swatch flex size-6 cursor-default items-center justify-center outline-none select-none";

/** What a swatch shows, ringed while it is the choice. */
export const MENU_SWATCH =
  "rounded-set-dot group-data-[state=checked]/swatch:outline-text-primary flex group-data-[state=checked]/swatch:outline-2 group-data-[state=checked]/swatch:outline-offset-2 group-data-[state=checked]/swatch:outline-solid";

/** The line between two groups of rows. */
export const MENU_SEPARATOR = "bg-overlay-border my-1 h-px";
