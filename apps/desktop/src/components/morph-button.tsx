import { useMergedRef } from "@mantine/hooks";

import { Button } from "#/components/ui/button.tsx";
import type { ButtonProps } from "#/components/ui/button.tsx";
import { useMorph } from "#/lib/use-morph.ts";

/**
 * A Button that turns into another (DESIGN.md §6 "Morph button"): when `morph`, the state it
 * shows, changes, its width and colours ease from the old look to the new over `.2s` instead of
 * jumping. The new label shows at once, clipped while the width catches up; a change in the middle
 * of an ease starts from where it is. Reduced motion shows the new look at once. For a button whose
 * label, spinner or variant changes with a state, such as Check for updates turning into Update.
 */
export const MorphButton = ({
  morph,
  ref,
  ...props
}: ButtonProps & { morph: string | boolean }) => {
  const own = useMorph<HTMLButtonElement>(morph, true);
  const merged = useMergedRef(own, ref);
  return <Button ref={merged} {...props} />;
};
