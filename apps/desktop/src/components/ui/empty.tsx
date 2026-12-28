// shadcn/ui Empty (`pnpm dlx shadcn@latest add empty`), on our tokens: DESIGN.md §6 "Empty". It
// keeps shadcn's parts and their `data-slot` attributes and takes no `className`. Only the parts
// the app uses: the block, centred in the room it is given; the icon in its tile; and the title.
import type { OwnProps } from "#/lib/utils.ts";

const Empty = (props: OwnProps<"div">) => (
  <div
    data-slot="empty"
    className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
    {...props}
  />
);

const EmptyMedia = (props: OwnProps<"div">) => (
  <div
    data-slot="empty-icon"
    className="border-card-border bg-card-bg rounded-card text-text-hint flex flex-none items-center justify-center border p-4"
    {...props}
  />
);

const EmptyTitle = (props: OwnProps<"p">) => (
  <p
    data-slot="empty-title"
    className="type-row-name text-text-primary m-0"
    {...props}
  />
);

export { Empty, EmptyMedia, EmptyTitle };
