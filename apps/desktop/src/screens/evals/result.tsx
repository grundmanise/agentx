import { cva } from "class-variance-authority";
import { useEffect } from "react";
import type { ReactNode } from "react";

import type { EvalEvent, EvalSide } from "#/cli/events.gen.ts";
import { InfoTip } from "#/components/info-tip.tsx";
import { MorphButton } from "#/components/morph-button.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table.tsx";
import { formatDate } from "#/lib/dates.ts";
import { plural } from "#/lib/plural.ts";
import { useShownPath } from "#/screens/agents/paths.ts";
import { effortLabel, useAgentOf } from "#/screens/evals/agents.ts";
import { Answers } from "#/screens/evals/answers.tsx";
import { EvalTitle } from "#/screens/evals/eval-title.tsx";
import { openNewEval } from "#/screens/evals/open.ts";
import {
  difference,
  dollars,
  duration,
  finished,
  mean,
  meanCost,
  passes,
  percent,
  points,
  signed,
  tokenCount,
  toneOf,
} from "#/screens/evals/scores.ts";
import type { Tone } from "#/screens/evals/scores.ts";
import {
  againDraft,
  loadEval,
  removeEval,
  removeLabel,
  useEvals,
} from "#/screens/evals/store.ts";
import { usePending } from "#/store/runner.ts";

const valueVariants = cva("type-dialog-title tabular-nums", {
  variants: {
    tone: {
      better: "text-tone-primary-fg",
      plain: "text-text-primary",
      unsure: "text-text-primary",
      worse: "text-tone-danger-fg",
    },
  },
});

const Figure = ({
  label,
  value,
  tone = "plain",
  tip,
}: {
  label: string;
  value: string;
  tone?: Tone | "plain";
  tip?: string;
}) => (
  <div className="group/info-row flex min-w-0 flex-1 flex-col gap-0.5">
    <dt className="type-secondary text-text-muted order-last flex items-center gap-1.5">
      {label}
      {tip !== undefined && (
        <InfoTip name={label} tip={tip} track="evals.about-confidence" />
      )}
    </dt>
    <dd className={valueVariants({ tone })}>{value}</dd>
  </div>
);

const score = ({ score: value }: EvalSide) =>
  value === null ? "–" : String(points(value));

/** The scores, what the skill adds to them, and how sure that is. */
const Scores = ({ result }: { result: EvalEvent }) => {
  const by = difference(result);
  return (
    <dl className="rounded-card border-card-border bg-card-bg m-0 flex gap-4 border px-6 py-5">
      <Figure label="With skill" value={score(result.with)} />
      <Figure label="Without skill" value={score(result.without)} />
      <Figure
        label="Difference"
        value={by === undefined ? "–" : signed(by)}
        tone={toneOf(result)}
      />
      <Figure
        label="Confidence"
        value={result.confidence === null ? "–" : percent(result.confidence)}
        tip="How likely the skill is to really change the score this way. 50% is a coin toss."
      />
    </dl>
  );
};

/** One line of the comparison, the better side in the stronger tone. */
interface Line {
  name: string;
  on: string;
  off: string;
  better?: "on" | "off";
}

const betterOf = (on: number, off: number, more: boolean): Line["better"] => {
  if (on === off) {
    return undefined;
  }
  return on > off === more ? "on" : "off";
};

const ofRuns = (n: number, side: EvalSide) =>
  `${n} of ${finished(side).length}`;

const checkLines = ({ checks, with: on, without: off }: EvalEvent): Line[] =>
  checks.map(({ text }, i) => ({
    better: betterOf(passes(on, i), passes(off, i), true),
    name: text,
    off: ofRuns(passes(off, i), off),
    on: ofRuns(passes(on, i), on),
  }));

/** A line of what the runs took, on average; less is better. */
const usageLine = (
  name: string,
  on: number | undefined,
  off: number | undefined,
  format: (n: number) => string
): Line[] =>
  on === undefined || off === undefined
    ? []
    : [
        {
          better:
            format(on) === format(off) ? undefined : betterOf(on, off, false),
          name,
          off: format(off),
          on: format(on),
        },
      ];

const meanOf = (side: EvalSide, key: "duration_ms" | "tokens") =>
  mean(finished(side).map((run) => run.usage[key]));

const usageLines = ({ with: on, without: off }: EvalEvent): Line[] => [
  {
    name: "Skill used",
    off: "–",
    on: ofRuns(on.skill_used, on),
  },
  ...usageLine(
    "Time",
    meanOf(on, "duration_ms"),
    meanOf(off, "duration_ms"),
    duration
  ),
  ...usageLine(
    "Tokens",
    meanOf(on, "tokens"),
    meanOf(off, "tokens"),
    tokenCount
  ),
  ...usageLine(
    "Cost",
    meanCost(finished(on)),
    meanCost(finished(off)),
    dollars
  ),
];

const Side = ({
  strong,
  children,
}: {
  strong: boolean;
  children: ReactNode;
}) => (
  <span
    className={
      strong
        ? "text-text-primary font-medium tabular-nums"
        : "text-text-muted tabular-nums"
    }
  >
    {children}
  </span>
);

const Comparison = ({
  label,
  title,
  lines,
}: {
  label: string;
  title: string;
  lines: Line[];
}) => (
  <Table aria-label={label} layout="fixed">
    <colgroup>
      <col />
      <col className="w-eval-side" />
      <col className="w-eval-side" />
    </colgroup>
    <TableHeader>
      <TableRow tone="header">
        <TableHead>{title}</TableHead>
        <TableHead>With skill</TableHead>
        <TableHead>Without skill</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      {lines.map(({ name, on, off, better }) => (
        <TableRow key={name}>
          <TableCell scope="row">
            <span className="wrap-anywhere">{name}</span>
          </TableCell>
          <TableCell>
            <Side strong={better === "on"}>{on}</Side>
          </TableCell>
          <TableCell>
            <Side strong={better === "off"}>{off}</Side>
          </TableCell>
        </TableRow>
      ))}
    </TableBody>
  </Table>
);

const Details = ({ result }: { result: EvalEvent }) => {
  const agentOf = useAgentOf();
  const shown = useShownPath();
  const model = result.model_used === "" ? result.model : result.model_used;
  const rows = [
    ["Agent", agentOf(result.agent).name],
    ["Model", model === "" ? "Default" : model],
    ["Effort", effortLabel(result.effort)],
    ["Folder", result.folder === "" ? "Empty folder" : shown(result.folder)],
    [
      "Ran",
      `${formatDate(result.started_at)}, in ${duration(result.duration_ms)}`,
    ],
  ] as const;
  return (
    <section aria-label="Details" className="flex flex-col gap-2.5">
      <h3 className="type-caption text-text-primary m-0">Details</h3>
      <dl className="type-secondary gap-y-detail-kv m-0 flex flex-col">
        {rows.map(([name, value]) => (
          <div key={name} className="flex gap-4">
            <dt className="text-text-hint w-detail-key flex-none">{name}</dt>
            <dd className="text-text-secondary m-0 min-w-0 wrap-anywhere select-text">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
};

/** An eval that ran: its scores, how each check went, what it took, and the answers. */
export const Result = ({ listed }: { listed: EvalEvent }) => {
  const result = useEvals((s) => s.read[listed.id]) ?? listed;
  const agentOf = useAgentOf();
  const removing = usePending(removeLabel(listed.id));
  useEffect(() => {
    void loadEval(listed.id);
  }, [listed.id]);
  const failed = [...result.with.runs, ...result.without.runs].filter(
    (run) => run.state === "failed"
  ).length;
  return (
    <div className="max-w-detail gap-detail-section flex flex-col">
      <EvalTitle result={result}>
        <Button
          size="sm"
          track="evals.again"
          onClick={() => {
            againDraft(result);
            openNewEval();
          }}
        >
          Run again
        </Button>
        <MorphButton
          morph={removing}
          size="sm"
          variant="danger-quiet"
          track="evals.remove"
          aria-busy={removing}
          disabled={removing}
          onClick={() => {
            void removeEval(result.id);
          }}
        >
          {removing && <Spinner />}
          Remove
        </MorphButton>
      </EvalTitle>
      <div className="flex flex-col gap-3">
        <Scores result={result} />
        {result.with.skill_used === 0 && (
          <p className="type-secondary text-tone-attention-fg m-0">
            {`${agentOf(result.agent).name} never used the skill`}
          </p>
        )}
        {failed > 0 && (
          <p className="type-secondary text-tone-attention-fg m-0">
            {`${plural(failed, "run")} failed and ${failed === 1 ? "has" : "have"} no score`}
          </p>
        )}
      </div>
      <Comparison
        label="Checks"
        title="Checks passed"
        lines={checkLines(result)}
      />
      <Comparison label="Usage" title="Each run" lines={usageLines(result)} />
      <Answers key={result.id} result={result} />
      <Details result={result} />
    </div>
  );
};
