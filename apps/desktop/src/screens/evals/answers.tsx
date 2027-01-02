import { useState } from "react";

import type { EvalCheck, EvalEvent, EvalRun } from "#/cli/events.gen.ts";
import { CodePane } from "#/components/code-pane.tsx";
import { CheckIcon } from "#/components/icons/check.tsx";
import { CloseIcon } from "#/components/icons/close.tsx";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group.tsx";
import { patchFiles } from "#/screens/evals/patch-files.ts";
import { points } from "#/screens/evals/scores.ts";

/** How a run did on each check, with what in the answer says so. */
const Checks = ({ checks, run }: { checks: EvalCheck[]; run: EvalRun }) => (
  <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
    {run.results.map(({ passed, evidence }, i) => (
      <li key={i} className="flex items-start gap-2.5">
        <span
          className={
            passed
              ? "text-tone-primary-fg flex h-5 items-center"
              : "text-tone-danger-fg flex h-5 items-center"
          }
        >
          {passed ? <CheckIcon size="xs" /> : <CloseIcon size="xs" />}
        </span>
        <span className="type-secondary flex min-w-0 flex-col">
          <span className="text-text-primary wrap-anywhere">
            <span className="sr-only">{passed ? "Passed: " : "Failed: "}</span>
            {checks[i]?.text ?? ""}
          </span>
          <span className="text-text-muted wrap-anywhere">{evidence}</span>
        </span>
      </li>
    ))}
  </ul>
);

const Answer = ({
  title,
  checks,
  run,
}: {
  title: string;
  checks: EvalCheck[];
  run: EvalRun | undefined;
}) => (
  <section
    aria-label={title}
    className="rounded-card border-card-border flex min-w-0 flex-1 flex-col overflow-hidden border"
  >
    <div className="type-caption text-text-primary flex justify-between gap-3 px-4 py-2.5">
      {title}
      {run?.score !== undefined && run.score !== null && (
        <span className="tabular-nums">{points(run.score)}</span>
      )}
    </div>
    {run?.error === undefined ? (
      <>
        <div className="bg-code-bg border-card-border type-secondary text-text-body max-h-code overflow-auto border-y px-4 py-3 wrap-anywhere whitespace-pre-wrap select-text">
          {run?.answer ?? ""}
        </div>
        {patchFiles(run?.diff ?? "").map(({ path, patch, note }) => (
          <div key={path} className="border-card-border flex flex-col border-b">
            <span className="type-technical-sm text-text-secondary px-4 py-2 wrap-anywhere">
              {path}
            </span>
            {note === undefined ? (
              <CodePane path={path} label={`${title}: ${path}`} patch={patch} />
            ) : (
              <span className="type-secondary text-text-muted px-4 pb-3">
                {note}
              </span>
            )}
          </div>
        ))}
      </>
    ) : (
      <p className="type-secondary text-tone-danger-fg border-card-border m-0 border-t px-4 py-3 wrap-anywhere select-text">
        {run.error}
      </p>
    )}
    {run !== undefined && run.results.length > 0 && (
      <div className="px-4 py-3.5">
        <Checks checks={checks} run={run} />
      </div>
    )}
  </section>
);

/** The answers of each run, the two sides beside each other. */
export const Answers = ({ result }: { result: EvalEvent }) => {
  const [run, setRun] = useState(1);
  return (
    <section aria-label="Answers" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h3 className="type-caption text-text-primary m-0">Answers</h3>
        {result.runs > 1 && (
          <ToggleGroup
            aria-label="Run"
            value={String(run)}
            onValueChange={(value) => {
              setRun(Number(value));
            }}
          >
            {Array.from({ length: result.runs }, (_, i) => String(i + 1)).map(
              (n) => (
                <ToggleGroupItem
                  key={n}
                  value={n}
                  aria-label={`Run ${n}`}
                  track="evals.answer-run"
                >
                  {n}
                </ToggleGroupItem>
              )
            )}
          </ToggleGroup>
        )}
      </div>
      <div className="gap-card flex items-start">
        <Answer
          title="With skill"
          checks={result.checks}
          run={result.with.runs[run - 1]}
        />
        <Answer
          title="Without skill"
          checks={result.checks}
          run={result.without.runs[run - 1]}
        />
      </div>
    </section>
  );
};
