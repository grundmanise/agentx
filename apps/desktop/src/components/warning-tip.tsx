import { AlertTriangleIcon } from "#/components/icons/alert-triangle.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";

/**
 * A warning icon after a name, its short notice in a Tooltip on hover and on focus, so the icon
 * is a button the keyboard reaches, named by the notice. It does nothing on a click.
 */
export const WarningTip = ({ notice }: { notice: string }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        type="button"
        aria-label={notice}
        className="text-tone-attention-fg flex cursor-help"
      >
        <AlertTriangleIcon size="xs" />
      </button>
    </TooltipTrigger>
    <TooltipContent>{notice}</TooltipContent>
  </Tooltip>
);
