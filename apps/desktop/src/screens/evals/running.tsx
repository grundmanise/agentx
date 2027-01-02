import type { EvalRunEvent } from "#/cli/events.gen.ts";
import { Button } from "#/components/ui/button.tsx";
import { Progress } from "#/components/ui/progress.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table.tsx";
import { EvalTitle } from "#/screens/evals/eval-title.tsx";
import { duration, points } from "#/screens/evals/scores.ts";
import { runKey, stopEval } from "#/screens/evals/store.ts";
import type { RunningEval } from "#/screens/evals/store.ts";

const RunState = ({ run }: { run: EvalRunEvent | undefined }) => {
  if (run === undefined) {
    return <span className="text-text-disabled">Waiting</span>;
  }
  switch (run.state) {
    case "running": {
      return <span className="text-text-primary">Running…</span>;
    }
    case "grading": {
      return <span className="text-text-primary">Grading…</span>;
    }
    case "failed": {
      return <span className="text-tone-danger-fg">Failed</span>;
    }
    case "done": {
      return (
        <span className="flex items-baseline gap-2.5 tabular-nums">
          <span className="text-text-primary font-medium">
            {run.score === null ? "" : points(run.score)}
          </span>
          <span className="text-text-muted">{duration(run.duration_ms)}</span>
        </span>
      );
    }
    default: {
      return null;
    }
  }
};

/** An eval while it runs: how far it is, and each run's state, then its score. */
export const Running = ({ running }: { running: RunningEval }) => {
  const { eval: asked, runs } = running;
  const all = Object.values(runs).flatMap((run) => run ?? []);
  const graded = all.filter(
    ({ state }) => state === "done" || state === "failed"
  ).length;
  const answered =
    graded + all.filter(({ state }) => state === "grading").length;
  const total = asked.runs * 2;
  return (
    <div className="max-w-eval-form flex flex-col gap-6">
      <EvalTitle result={asked}>
        <Button
          variant="danger"
          size="sm"
          track="evals.stop"
          onClick={() => {
            void stopEval();
          }}
        >
          Stop
        </Button>
      </EvalTitle>
      <div className="flex flex-col gap-2.5">
        {/* A run has two steps: its answer, then its grading. */}
        <Progress
          label="Eval"
          value={(answered + graded) / (total * 2)}
          step={1 / (total * 2)}
        />
        <span className="type-secondary text-text-muted">
          {answered < total
            ? `${answered} of ${total} runs done`
            : "Grading the answers"}
        </span>
      </div>
      <Table aria-label="Runs" layout="fixed">
        <colgroup>
          <col />
          <col className="w-eval-side" />
          <col className="w-eval-side" />
        </colgroup>
        <TableHeader>
          <TableRow tone="header">
            <TableHead>Run</TableHead>
            <TableHead>With skill</TableHead>
            <TableHead>Without skill</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: asked.runs }, (_, i) => i + 1).map((n) => (
            <TableRow key={n}>
              <TableCell scope="row">{n}</TableCell>
              <TableCell>
                <RunState run={runs[runKey("with", n)]} />
              </TableCell>
              <TableCell>
                <RunState run={runs[runKey("without", n)]} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
};
