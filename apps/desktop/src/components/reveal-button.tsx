import { EyeOffIcon } from "#/components/icons/eye-off.tsx";
import { EyeIcon } from "#/components/icons/eye.tsx";
import { Button } from "#/components/ui/button.tsx";
import type { Reveal } from "#/lib/hide-sensitive.ts";

/**
 * The eye after a value that shows as dots (DESIGN.md §6 "Covered value"), which shows the value and
 * covers it again. It shows while the `group/covered` that holds both is pointed at or has the focus,
 * and leaves the focus in a field where it is.
 */
export const RevealButton = ({
  name,
  shown,
  onToggle,
}: Reveal & {
  /** What the value is of, such as an option's key. */
  name: string;
}) => (
  <span className="-my-1 flex flex-none opacity-0 group-focus-within/covered:opacity-100 group-hover/covered:opacity-100">
    <Button
      variant="plain"
      size="chip"
      track="value.reveal"
      aria-label={shown ? `Hide ${name}` : `Show ${name}`}
      title={shown ? "Hide" : "Show"}
      onMouseDown={(e) => {
        e.preventDefault();
      }}
      onClick={onToggle}
    >
      {shown ? <EyeOffIcon size="xs" /> : <EyeIcon size="xs" />}
    </Button>
  </span>
);
