// shadcn/ui Textarea (`pnpm dlx shadcn@latest add textarea`), on our tokens: DESIGN.md §6 "Inputs".
// It keeps shadcn's shape (`data-slot="textarea"`, every attribute of a native textarea) and takes
// no `className`. It holds a file's text or a value of several lines, so it is in the mono face and
// is as tall as its `rows`.
import type { OwnProps } from "#/lib/utils.ts";

const Textarea = ({ ...props }: OwnProps<"textarea">) => (
  <textarea
    data-slot="textarea"
    spellCheck={false}
    autoComplete="off"
    className="rounded-textarea border-input-border bg-input-bg text-input-text focus:border-input-border-focus aria-invalid:border-input-border-invalid type-code px-input block w-full min-w-0 resize-none border py-2.5 outline-none"
    {...props}
  />
);

export { Textarea };
