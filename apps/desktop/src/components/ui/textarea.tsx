// shadcn/ui Textarea (`pnpm dlx shadcn@latest add textarea`), on our tokens: DESIGN.md §6 "Inputs".
// It keeps shadcn's shape (`data-slot="textarea"`, every attribute of a native textarea) and takes
// no `className`. It holds a file's text or a value of several lines, so it is in the mono face and
// is as tall as its `rows`. With `covered` it shows dots in place of the text, and with `kind="prose"`
// it is in the sans face, for words a person writes.
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";

import type { OwnProps } from "#/lib/utils.ts";

const textareaVariants = cva(
  "rounded-textarea border-input-border bg-input-bg text-input-text placeholder:text-input-placeholder focus:border-input-border-focus aria-invalid:border-input-border-invalid px-input block w-full min-w-0 resize-none border py-2.5 outline-none",
  {
    defaultVariants: { covered: false, kind: "code" },
    variants: {
      covered: { false: "", true: "text-covered" },
      kind: { code: "type-code", prose: "type-input" },
    },
  }
);

const Textarea = ({
  covered,
  kind,
  ...props
}: OwnProps<"textarea"> & VariantProps<typeof textareaVariants>) => (
  <textarea
    data-slot="textarea"
    spellCheck={false}
    autoComplete="off"
    className={textareaVariants({ covered, kind })}
    {...props}
  />
);

export { Textarea };
