// shadcn/ui Input (`pnpm dlx shadcn@latest add input`), on our tokens: DESIGN.md §6 "Inputs".
// It keeps shadcn's shape (`data-slot="input"`, every attribute of a native input) and takes no
// `className`: every kind has the `input.radius` pill, its size and type come from its `kind`, its
// border is the danger color while `aria-invalid`. A field's icon, label or hint is laid out by the
// element that holds it.
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";

import type { OwnProps } from "#/lib/utils.ts";

const inputVariants = cva(
  "rounded-input text-input-text focus:border-input-border-focus aria-invalid:border-input-border-invalid w-full min-w-0 border outline-none",
  {
    defaultVariants: { covered: false, kind: "default" },
    variants: {
      // Dots in place of the text.
      covered: { false: "", true: "text-covered" },
      kind: {
        // `input.height`, `input.padding-x`.
        default: "border-input-border bg-input-bg h-input px-input type-input",
        // An option's value in a row of the Config tab (DESIGN.md §6 "Sheet (agent)"): text alone
        // until it is pointed at or holds the focus.
        inline:
          "hover:border-input-border focus:bg-input-bg type-technical-sm h-7.5 border-transparent bg-transparent px-2",
        // The search field at the top of a list: `input.search-height` in
        // `type.secondary`, with room at its left for the magnifier of its `InputGroupAddon`.
        "list-search":
          "border-input-border bg-input-bg h-input-search pr-input-search-right pl-input-search-left type-secondary",
        // The default, in the mono face: a URL or a command.
        mono: "border-input-border bg-input-bg h-input px-input type-input-mono",
        // The name of a set in its place in the sidebar: a nested nav item's height, radius and
        // type, with room at its left for the item's icon.
        nav: "border-input-border bg-input-bg rounded-shell-nav pl-nav-field type-nav h-8 pr-2.5",
        // The Sources search: `add-search.height`, with room at its left for the
        // magnifier of its `InputGroupAddon`.
        search:
          "border-input-border bg-input-bg h-add-search pr-input-search-right pl-input-search-left type-input",
      },
    },
  }
);

export type InputProps = OwnProps<"input"> & VariantProps<typeof inputVariants>;

/** Style comes only from `kind` and `covered`: Input takes no `className` or `style`. */
const Input = ({ covered, kind, type = "text", ...props }: InputProps) => (
  <input
    data-slot="input"
    type={type}
    spellCheck={false}
    autoComplete="off"
    className={inputVariants({ covered, kind })}
    {...props}
  />
);

export { Input, inputVariants };
