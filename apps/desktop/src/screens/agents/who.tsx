// Who changed an agent's file, and when: the user in the app, an agent whose session log shows the
// change, or somebody outside agentx, when no log does. The app never guesses more than that.
import type { ReactNode } from "react";

import type {
  AgentChange,
  AgentChangeAuthor,
  AgentFileChange,
} from "#/cli/events.gen.ts";
import { AgentLogo } from "#/components/agent-logo.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";
import { formatAgo } from "#/lib/dates.ts";
import { useHideSecrets } from "#/lib/hide-secrets.ts";
import { cn } from "#/lib/utils.ts";
import { changeText } from "#/screens/agents/options.ts";
import { useAppStore } from "#/store/store.ts";

const Explained = ({
  children,
  text,
}: {
  children: ReactNode;
  text: string;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent size="text">{text}</TooltipContent>
  </Tooltip>
);

const Agent = ({ id }: { id: string }) => {
  const known = useAppStore((s) =>
    s.inventory?.configurations.find((c) => c.id === id)
  );
  const client = known ?? { client: id, name: id };
  return (
    <>
      <AgentLogo client={client} size={16} tooltip={false} decorative />
      <span className="truncate">{client.name}</span>
    </>
  );
};

export const Who = ({ change }: { change: AgentChangeAuthor }) => {
  if (change.by === "you") {
    return <span className="text-text-primary">You</span>;
  }
  if (change.by === "outside" || change.agent === undefined) {
    return (
      <Explained text="No agent log mentions this change. It was you in an editor, or a menu of the agent itself.">
        <span className="text-text-hint truncate">Outside agentx</span>
      </Explained>
    );
  }
  const agent = (
    <span className="text-text-primary flex min-w-0 items-center gap-1.5">
      <Agent id={change.agent} />
    </span>
  );
  return change.title === undefined ? (
    agent
  ) : (
    <Explained text={`In the session "${change.title}"`}>{agent}</Explained>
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

/** The last change of an agent or an option: who made it, over when. */
export const LastChange = ({
  change,
  now,
}: {
  change: AgentChange;
  now: number;
}) => (
  <span className="type-secondary flex min-w-0 flex-col gap-0.5">
    <span className="flex min-w-0">
      <Who change={change} />
    </span>
    <When at={change.at} now={now} />
  </span>
);

/** What a change of an option did: what went struck through, then what came. */
export const ChangedValue = ({ change }: { change: AgentFileChange }) => {
  const [hideSecrets] = useHideSecrets();
  const covered = hideSecrets && change.secret === true;
  const { gone, came } = changeText(change);
  return (
    <span className="type-technical-sm line-clamp-2 min-w-0 wrap-anywhere">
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
  );
};
