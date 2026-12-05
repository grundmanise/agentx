// shadcn/ui Tabs (`pnpm dlx shadcn@latest add tabs`), on our tokens: DESIGN.md §6 "Tabs". It keeps
// shadcn's parts, their `data-slot` attributes and their default look (a filled track with the
// active tab raised on it), and takes no `className`. With `fill`, the tabs take the rest of a
// column's height and the content scrolls on its own. Variant `side` is vertical tabs: a list of
// rows beside the content, such as the merge dialog's files, each row `file-row.hover` under the
// pointer and while active.
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { Tabs as TabsPrimitive } from "radix-ui";

import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";
import type { OwnProps } from "#/lib/utils.ts";

const tabsVariants = cva("flex", {
  compoundVariants: [{ className: "min-h-0 flex-1", fill: true }],
  defaultVariants: { fill: false, variant: "default" },
  variants: {
    fill: { false: "", true: "" },
    variant: { default: "gap-tabs flex-col", side: "min-h-0 flex-1" },
  },
});

const Tabs = ({
  fill,
  variant,
  ...props
}: OwnProps<typeof TabsPrimitive.Root> & VariantProps<typeof tabsVariants>) => (
  <TabsPrimitive.Root
    data-slot="tabs"
    orientation={variant === "side" ? "vertical" : "horizontal"}
    className={tabsVariants({ fill, variant })}
    {...props}
  />
);

const tabsListVariants = cva("", {
  defaultVariants: { variant: "default" },
  variants: {
    variant: {
      default:
        "bg-tabs-list-bg text-tabs-text rounded-tabs-list h-tabs-list p-tabs-list inline-flex w-fit items-center justify-center",
      side: "flex flex-col gap-0.5",
    },
  },
});

const TabsList = ({
  variant,
  ...props
}: OwnProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) => (
  <TabsPrimitive.List
    data-slot="tabs-list"
    className={tabsListVariants({ variant })}
    {...props}
  />
);

const tabsTriggerVariants = cva(
  "focus-visible:outline-shell-focus-ring items-center whitespace-nowrap focus-visible:outline-2 disabled:pointer-events-none disabled:opacity-50",
  {
    defaultVariants: { variant: "default" },
    variants: {
      variant: {
        default:
          "rounded-tabs-trigger type-tab text-tabs-text hover:text-text-primary data-[state=active]:bg-tabs-active-bg data-[state=active]:border-tabs-active-border data-[state=active]:text-tabs-active-text inline-flex h-full flex-1 justify-center gap-1.5 border border-transparent px-2.5 py-1",
        side: "type-technical rounded-button text-file-row-path hover:bg-file-row-hover data-[state=active]:bg-file-row-hover data-[state=active]:text-file-row-path-open flex h-9 w-full gap-2.5 px-3 text-left",
      },
    },
  }
);

const TabsTrigger = ({
  track,
  variant,
  ...props
}: OwnProps<typeof TabsPrimitive.Trigger> &
  VariantProps<typeof tabsTriggerVariants> &
  Tracked) => (
  <TabsPrimitive.Trigger
    {...trackAttribute(track)}
    data-slot="tabs-trigger"
    className={tabsTriggerVariants({ variant })}
    {...props}
  />
);

const tabsContentVariants = cva("flex-1 outline-none", {
  defaultVariants: { fill: false },
  variants: { fill: { false: "", true: "flex min-h-0 min-w-0 flex-col" } },
});

const TabsContent = ({
  fill,
  ...props
}: OwnProps<typeof TabsPrimitive.Content> &
  VariantProps<typeof tabsContentVariants>) => (
  <TabsPrimitive.Content
    data-slot="tabs-content"
    className={tabsContentVariants({ fill })}
    {...props}
  />
);

export { Tabs, TabsContent, TabsList, TabsTrigger };
