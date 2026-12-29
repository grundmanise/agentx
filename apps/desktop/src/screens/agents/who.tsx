// Who changed an agent's option, the user in agentx or somebody outside it, and when a change was
// made. A change of an instructions file names nobody.
import type { AgentChange, AgentFileChange } from "#/cli/events.gen.ts";
import { RevealButton } from "#/components/reveal-button.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";
import { formatAgo } from "#/lib/dates.ts";
import { useCovered } from "#/lib/hide-sensitive.ts";
import { cn } from "#/lib/utils.ts";
import { changeText, nameOf } from "#/screens/agents/options.ts";

const names = { outside: "Outside agentx", you: "You" };

/** Who made a change, in words; undefined for a change of an instructions file. */
export const byText = ({ by }: Pick<AgentChange, "by">) =>
  by === undefined ? undefined : names[by];

export const Who = ({ change }: { change: Pick<AgentChange, "by"> }) => {
  if (change.by === undefined) {
    return <span className="text-text-caption">–</span>;
  }
  return change.by === "you" ? (
    <span className="text-text-secondary">{byText(change)}</span>
  ) : (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="text-text-hint truncate">{byText(change)}</span>
      </TooltipTrigger>
      <TooltipContent size="text">
        You in an editor, an agent, or a menu of the agent itself.
      </TooltipContent>
    </Tooltip>
  );
};

/** When a change was made, such as "2 hours ago", and the whole date on hover. */
export const When = ({ at, now }: { at: string; now: number }) => (
  <time
    dateTime={at}
    title={new Date(at).toLocaleString()}
    className="text-text-caption"
  >
    {formatAgo(at, now) ?? at}
  </time>
);

/** The last change of an agent or an option: who made it, if it says, over when. */
export const LastChange = ({
  change,
  now,
}: {
  change: AgentChange;
  now: number;
}) => (
  <span className="type-secondary flex min-w-0 flex-col gap-0.5">
    {change.by !== undefined && (
      <span className="flex min-w-0">
        <Who change={change} />
      </span>
    )}
    <When at={change.at} now={now} />
  </span>
);

/** What a change of an option did, on one line: what went struck through, then what came. */
export const ChangedValue = ({ change }: { change: AgentFileChange }) => {
  const { covered, reveal } = useCovered(change.secret === true);
  const { gone, came } = changeText(change);
  const whole = [
    gone === undefined ? [] : `− ${gone}`,
    came === undefined ? [] : `+ ${came}`,
  ].flat();
  return (
    <span className="group/covered flex min-w-0 items-center gap-1">
      <span
        title={covered ? undefined : whole.join("\n")}
        className="type-technical-sm min-w-0 truncate"
      >
        {gone !== undefined && (
          <del
            className={cn("text-text-caption mr-2", covered && "text-covered")}
          >
            {gone}
          </del>
        )}
        {came !== undefined && (
          <span
            className={cn(
              "text-text-primary",
              covered && change.new !== undefined && "text-covered"
            )}
          >
            {came}
          </span>
        )}
      </span>
      {reveal !== undefined && (
        <RevealButton name={nameOf(change.option ?? [])} {...reveal} />
      )}
    </span>
  );
};
