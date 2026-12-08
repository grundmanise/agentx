import type { ReactElement } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";
import { shortVersion } from "#/screens/plugins/projection.ts";

/** Wraps what shows a plugin's version: a shortened one shows the whole version in a tooltip. */
export const VersionTooltip = ({
  version,
  children,
}: {
  version: string;
  children: ReactElement;
}) =>
  shortVersion(version) === version ? (
    children
  ) : (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{version}</TooltipContent>
    </Tooltip>
  );
