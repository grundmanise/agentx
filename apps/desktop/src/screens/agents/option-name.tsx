// The first column of an agent's options: a name under the group it is in.
import type { ReactNode } from "react";

import type { AgentOptionValue } from "#/cli/events.gen.ts";
import { AlertTriangleIcon } from "#/components/icons/alert-triangle.tsx";

/** What stands before a row in groups: a step in for each. */
export const Indent = ({ group }: { group: readonly string[] }) =>
  group.map((name, i) => (
    <span key={`${i} ${name}`} className="w-5 flex-none" />
  ));

/** The line over a row: only what is in no group has one, so an open group reads as one block. */
export const rowLine = (path: readonly string[]) =>
  path.length === 1 && "border-shell-divider border-t first:border-t-0";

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
  children,
}: {
  option: AgentOptionValue;
  warns: boolean;
  children: ReactNode;
}) => (
  <span className="flex min-w-0 self-stretch">
    <Indent group={option.path.slice(0, -1)} />
    <span className="flex min-w-0 flex-col justify-center gap-0.5">
      <span className="flex min-w-0 items-center gap-1.5">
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
          className="type-row-desc text-row-desc truncate"
        >
          {option.description}
        </span>
      )}
    </span>
  </span>
);
