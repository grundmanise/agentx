import type { ReactNode } from "react";

import type { EvalEvent } from "#/cli/events.gen.ts";
import { shortSource } from "#/screens/skills/projection.ts";

/** The head of an eval's page: its skill, its prompt, and its buttons at the right. */
export const EvalTitle = ({
  result,
  children,
}: {
  result: EvalEvent;
  /** The buttons. */
  children: ReactNode;
}) => (
  <div className="flex items-start justify-between gap-4">
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 items-baseline gap-3">
        <h2 className="type-skill-name text-text-primary m-0 min-w-0 truncate select-text">
          {result.skill}
        </h2>
        {result.source !== undefined && (
          <span className="type-technical text-text-caption flex-none">
            {shortSource(result.source)}
          </span>
        )}
      </div>
      <p className="type-body text-text-muted m-0 wrap-anywhere whitespace-pre-wrap select-text">
        {result.prompt}
      </p>
    </div>
    <div className="gap-button flex flex-none">{children}</div>
  </div>
);
