// shadcn/ui Toggle Group (`pnpm dlx shadcn@latest add toggle-group`), on our tokens: DESIGN.md §6
// "Segmented control". It keeps shadcn's parts (Radix Toggle Group, `data-slot="toggle-group"` and
// `"toggle-group-item"`) and takes no `className`. It is always one of
// (Radix `type="single"`), so its items are radios (`role="radio"`, `aria-checked`) with roving
// focus: Tab reaches the chosen one, the arrow keys move between them, Space or Enter chooses. One
// is always chosen: Radix lets a click on the chosen item clear the choice, and the group ignores
// that. Disabled is 50% opacity on the whole group; `busy` is disabled too, and says so with
// `aria-busy`, for a control whose command runs.
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";

import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";
import { cn } from "#/lib/utils.ts";
import type { OwnProps } from "#/lib/utils.ts";

export type ToggleGroupProps = Omit<
  OwnProps<typeof ToggleGroupPrimitive.Root>,
  "type" | "value" | "defaultValue" | "onValueChange"
> & {
  /** Always set: the caller holds the choice. */
  value: string;
  /** Called with the item chosen; never with no item. */
  onValueChange: (value: string) => void;
  /** Its command runs: disabled, and `aria-busy`. */
  busy?: boolean;
};

/** The track of equal segments. ToggleGroup takes no `className` or `style`. */
const ToggleGroup = ({
  value,
  onValueChange,
  disabled = false,
  busy = false,
  ...props
}: ToggleGroupProps) => (
  <ToggleGroupPrimitive.Root
    data-slot="toggle-group"
    type="single"
    value={value}
    onValueChange={(next) => {
      if (next !== "") {
        onValueChange(next);
      }
    }}
    disabled={disabled || busy}
    aria-disabled={disabled || busy ? true : undefined}
    aria-busy={busy ? true : undefined}
    className={cn(
      "rounded-segmented border-segmented-track-border bg-segmented-track-bg gap-segmented flex border p-0.5",
      (disabled || busy) && "opacity-50"
    )}
    {...props}
  />
);

export type ToggleGroupItemProps = OwnProps<typeof ToggleGroupPrimitive.Item> &
  Tracked;

/**
 * A segment: transparent in `segmented.text`, the chosen one `segmented.neutral-selected`. Its
 * label is trimmed to its letters (`text-box-cap`), so they sit in the middle.
 */
const ToggleGroupItem = ({
  track,
  children,
  ...props
}: ToggleGroupItemProps) => (
  <ToggleGroupPrimitive.Item
    {...trackAttribute(track)}
    data-slot="toggle-group-item"
    className="focus-visible:outline-shell-focus-ring rounded-segmented type-segment data-[state=off]:text-segmented-text data-[state=off]:enabled:hover:text-text-primary data-[state=on]:bg-segmented-neutral-selected data-[state=on]:text-text-primary inline-flex h-6 flex-1 cursor-pointer items-center justify-center px-2.5 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid disabled:cursor-default"
    {...props}
  >
    <span className="text-box-cap">{children}</span>
  </ToggleGroupPrimitive.Item>
);

export { ToggleGroup, ToggleGroupItem };
