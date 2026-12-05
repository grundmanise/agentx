// shadcn/ui Item (`pnpm dlx shadcn@latest add item`), on our tokens: DESIGN.md §6 "Settings". It
// keeps shadcn's parts and their `data-slot` attributes and takes no `className`. Only the parts a
// Settings row uses: the item, a wrapping flex row; its content, the title over the description;
// its actions at the right; and its footer, what shows under the row on a line of its own. With
// `asChild`, the item renders its child, such as a `label` or a `button`, with the item's look.
// Size `sm` is a row of a list of items (`ItemGroup`), such as the merge dialog's files (DESIGN.md
// §6 "Merge dialog"): one line, `file-row.hover` under the pointer and on the current item
// (`aria-current`).
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";

import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";
import type { OwnProps } from "#/lib/utils.ts";

const itemVariants = cva("flex items-center", {
  defaultVariants: { size: "default" },
  variants: {
    size: {
      default: "py-settings-row gap-y-settings-row flex-wrap gap-x-6",
      sm: "type-technical rounded-button text-file-row-path hover:bg-file-row-hover aria-current:bg-file-row-hover aria-current:text-file-row-path-open h-9 w-full gap-2.5 px-3 text-left whitespace-nowrap",
    },
  },
});

const Item = ({
  asChild = false,
  size,
  ...props
}: OwnProps<"div"> &
  VariantProps<typeof itemVariants> & { asChild?: boolean }) => {
  const Comp = asChild ? Slot.Root : "div";
  return (
    <Comp
      data-slot="item"
      data-size={size ?? "default"}
      className={itemVariants({ size })}
      {...props}
    />
  );
};

/**
 * An item that is a button, as shadcn's `<Item asChild><button>` renders it: a row of a list a click
 * opens, such as a file. Its click is sent under `track`.
 */
const ItemButton = ({
  size = "sm",
  track,
  ...props
}: Omit<OwnProps<"button">, "type"> &
  VariantProps<typeof itemVariants> &
  Tracked) => (
  <button
    type="button"
    {...trackAttribute(track)}
    data-slot="item"
    data-size={size}
    className={itemVariants({ size })}
    {...props}
  />
);

/** A list of items, one `li` each. */
const ItemGroup = (props: OwnProps<"ul">) => (
  <ul
    data-slot="item-group"
    className="m-0 flex list-none flex-col gap-0.5 p-0"
    {...props}
  />
);

const ItemContent = (props: OwnProps<"div">) => (
  <div
    data-slot="item-content"
    className="flex min-w-0 flex-1 flex-col gap-1"
    {...props}
  />
);

const ItemTitle = (props: OwnProps<"div">) => (
  <div
    data-slot="item-title"
    className="type-body text-text-primary"
    {...props}
  />
);

const ItemDescription = (props: OwnProps<"p">) => (
  <p
    data-slot="item-description"
    className="type-secondary text-text-muted m-0"
    {...props}
  />
);

/** The controls at the right, up to three fifths of the row. */
const ItemActions = (props: OwnProps<"div">) => (
  <div
    data-slot="item-actions"
    className="flex max-w-3/5 flex-none flex-wrap items-center justify-end gap-2"
    {...props}
  />
);

/** What shows under the row; hidden while it holds nothing, such as a closed dialog. */
const ItemFooter = (props: OwnProps<"div">) => (
  <div
    data-slot="item-footer"
    className="flex basis-full flex-col empty:hidden"
    {...props}
  />
);

export {
  Item,
  ItemActions,
  ItemButton,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemTitle,
};
