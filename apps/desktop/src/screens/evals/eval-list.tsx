import { cva } from "class-variance-authority";

import type { EvalEvent } from "#/cli/events.gen.ts";
import { AgentLogo } from "#/components/agent-logo.tsx";
import { AddIcon } from "#/components/icons/add.tsx";
import { ListRow } from "#/components/list-row.tsx";
import { Button } from "#/components/ui/button.tsx";
import { plural } from "#/lib/plural.ts";
import { useAgentOf } from "#/screens/evals/agents.ts";
import { openEval, openNewEval } from "#/screens/evals/open.ts";
import { difference, signed, toneOf } from "#/screens/evals/scores.ts";

const differenceVariants = cva("type-secondary font-medium tabular-nums", {
  variants: {
    tone: {
      better: "text-tone-primary-fg",
      unsure: "text-text-muted",
      worse: "text-tone-danger-fg",
    },
  },
});

const EvalRow = ({
  result,
  running,
  selected,
}: {
  result: EvalEvent;
  running: boolean;
  selected: boolean;
}) => {
  const agent = useAgentOf()(result.agent);
  const by = difference(result);
  const state = by === undefined ? "" : signed(by);
  return (
    <ListRow
      name={result.skill}
      description={[running ? "Running" : state, result.prompt, agent.name]
        .filter((part) => part !== "")
        .join(". ")}
      selected={selected}
      track="evals.row-open"
      onSelect={() => {
        openEval(result.id);
      }}
    >
      {(name) => (
        <span className="gap-row-line flex min-w-0 flex-1 flex-col">
          <span className="flex h-5 items-center justify-between gap-3">
            {name}
            {running ? (
              <span className="type-secondary text-text-muted">Running…</span>
            ) : (
              <span className={differenceVariants({ tone: toneOf(result) })}>
                {state}
              </span>
            )}
          </span>
          <span className="flex items-center gap-2">
            <span className="type-row-desc text-row-desc flex-1 truncate">
              {result.prompt}
            </span>
            <AgentLogo client={agent} size={16} decorative />
          </span>
        </span>
      )}
    </ListRow>
  );
};

/** The Evals list column: the title and count, New eval, then the evals, the newest first. */
export const EvalList = ({
  evals,
  runningId,
  selectedId,
}: {
  evals: EvalEvent[];
  runningId: string | undefined;
  selectedId: string | undefined;
}) => (
  <section
    aria-label="Evals list"
    className="w-split-list bg-shell-content-bg border-shell-divider flex flex-none flex-col border-r"
  >
    <div className="pt-split-header-top px-split-header pb-split-toolbar-bottom flex items-end justify-between gap-3">
      <div className="flex items-baseline gap-3">
        <h1 className="type-page-title text-text-primary m-0">Evals</h1>
        {evals.length > 0 && (
          <span
            aria-label={plural(evals.length, "eval")}
            className="type-technical text-text-caption"
          >
            {evals.length}
          </span>
        )}
      </div>
      <Button
        size="sm"
        variant="ghost"
        track="evals.new"
        onClick={() => {
          openNewEval();
        }}
      >
        <AddIcon size="xs" />
        New eval
      </Button>
    </div>
    <ul className="pr-split-list-right pb-split-list-bottom pl-split-list-left gap-rows m-0 flex min-h-0 flex-1 list-none flex-col overflow-auto pt-3">
      {evals.map((result) => (
        <li key={result.id}>
          <EvalRow
            result={result}
            running={result.id === runningId}
            selected={result.id === selectedId}
          />
        </li>
      ))}
    </ul>
  </section>
);
