// The first column of an agent's options: a name under the group it is in.
import type { ReactNode } from "react";

import type { AgentOptionValue } from "#/cli/events.gen.ts";
import { AlertTriangleIcon } from "#/components/icons/alert-triangle.tsx";
import { cn } from "#/lib/utils.ts";

/** What stands before a row in groups, which is positioned: for each, the line under its chevron. */
export const Indent = ({ group }: { group: readonly string[] }) =>
  group.map((name, i) => (
    <span
      key={`${i} ${name}`}
      className="before:bg-list-guide w-5 flex-none before:absolute before:inset-y-0 before:ml-1.5 before:w-px"
    />
  ));

/** What opens under an option's row, as far in as its name. */
export const UnderOption = ({
  option,
  children,
}: {
  option: AgentOptionValue;
  children: ReactNode;
}) => (
  <div className="col-span-full flex">
    <Indent group={option.path.slice(0, -1)} />
    <div className="flex min-w-0 flex-1 flex-col">{children}</div>
  </div>
);

/** An option's or a group's name, with a triangle when it warns, over what it does. */
export const OptionName = ({
  option,
  warns,
  chevron,
  children,
}: {
  option: AgentOptionValue;
  warns: boolean;
  /** Before a group's name, whether it is open. */
  chevron?: ReactNode;
  children: ReactNode;
}) => (
  <span className="flex min-w-0 self-stretch">
    <Indent group={option.path.slice(0, -1)} />
    <span className="flex min-w-0 flex-col justify-center gap-0.5">
      <span className="flex min-w-0 items-center gap-1.5">
        {chevron !== undefined && (
          <span className="-mr-1.5 flex w-5 flex-none">{chevron}</span>
        )}
        {children}
        {warns && (
          <span className="text-accent-attention flex flex-none">
            <AlertTriangleIcon size="2xs" />
            <span className="sr-only">
              {option.warning ?? "holds an option that is not in the schema"}
            </span>
          </span>
        )}
      </span>
      {option.description !== undefined && (
        <span
          title={option.description}
          className={cn(
            "type-row-desc text-row-desc truncate",
            chevron !== undefined && "pl-5"
          )}
        >
          {option.description}
        </span>
      )}
    </span>
  </span>
);
