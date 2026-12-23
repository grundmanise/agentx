import type { ReactNode } from "react";

import { AlertTriangleIcon } from "#/components/icons/alert-triangle.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";
import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";
import { cn } from "#/lib/utils.ts";

/** Whether an agent client sees the skill: on, off, or on through a placement that was displaced. */
export type AgentToggleState = "on" | "off" | "displaced";

/** The row's compact switch, drawn only: the row is the control. */
const RowSwitch = ({ on, inert }: { on: boolean; inert: boolean }) => (
  <span
    aria-hidden
    className={cn(
      "rounded-switch w-switch-compact h-switch-compact p-switch flex flex-none items-center",
      on
        ? "bg-switch-on-track justify-end"
        : "bg-switch-off-track justify-start",
      inert && "opacity-50"
    )}
  >
    <span
      className={cn(
        "rounded-switch size-switch-compact-knob block",
        on ? "bg-switch-on-knob" : "bg-switch-off-knob"
      )}
    />
  </span>
);

/**
 * An agent client row of the detail pane's AGENTS list (DESIGN.md §6): logo, name and a compact
 * switch, one button. It shows the state the inventory reports, and nothing else: while its command
 * runs and until the next inventory arrives it is pending, with a spinner in place of the switch. A
 * locked row is dimmed and its `title` says why; it stays a button, since a click toasts the reason,
 * which is the caller's to answer. An inert row, a displaced one, keeps its on look with a
 * disabled switch: a click changes nothing, and the Tooltip says why. It stays focusable, so the
 * keyboard reaches the Tooltip too.
 */
export const AgentToggle = ({
  logo,
  name,
  state,
  title,
  inert,
  locked = false,
  pending = false,
  onClick,
  track,
}: Tracked & {
  /** The 16px logo, or stacked logos for Universal. */
  logo: ReactNode;
  name: string;
  state: AgentToggleState;
  /** What a click does, or why it does nothing. */
  title: string;
  /** Why a click changes nothing: the row's Tooltip, with its switch disabled. */
  inert?: string;
  locked?: boolean;
  pending?: boolean;
  onClick: () => void;
}) => {
  const on = state !== "off";
  const disabled = inert !== undefined && !locked;
  const row = (
    <button
      type="button"
      role="switch"
      {...trackAttribute(track)}
      aria-checked={on}
      aria-label={
        state === "displaced" ? `${name}, not using your library skill` : name
      }
      aria-busy={pending ? true : undefined}
      aria-disabled={disabled ? true : undefined}
      title={disabled ? undefined : title}
      onClick={disabled ? undefined : onClick}
      className={cn(
        "rounded-row h-agent-toggle px-agent-toggle gap-agent-toggle flex w-full min-w-0 items-center text-left",
        disabled && "cursor-default",
        locked && "cursor-not-allowed opacity-45",
        pending && "cursor-wait",
        !(disabled || locked) && "hover:bg-subgroup-hover"
      )}
    >
      <span className="flex flex-none">{logo}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span
          className={cn(
            "type-secondary min-w-0 truncate",
            on ? "text-text-primary" : "text-text-muted"
          )}
        >
          {name}
        </span>
        {state === "displaced" && (
          <span className="text-tone-attention-fg flex-none">
            <AlertTriangleIcon size="xs" />
          </span>
        )}
      </span>
      {pending ? (
        <span
          aria-hidden
          className="w-switch-compact text-text-hint flex flex-none justify-center"
        >
          <Spinner />
        </span>
      ) : (
        <RowSwitch on={on} inert={disabled} />
      )}
    </button>
  );
  if (!disabled) {
    return row;
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>{row}</TooltipTrigger>
      <TooltipContent>{inert}</TooltipContent>
    </Tooltip>
  );
};
