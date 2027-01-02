import { FieldButton } from "#/components/field-button.tsx";
import { InfoTip } from "#/components/info-tip.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "#/components/ui/popover.tsx";
import { Slider } from "#/components/ui/slider.tsx";
import { plural } from "#/lib/plural.ts";
import { cn } from "#/lib/utils.ts";
import { estimate } from "#/screens/evals/estimate.ts";
import type { Setup } from "#/screens/evals/estimate.ts";
import { Field } from "#/screens/evals/option-menu.tsx";
import { RunsGraph } from "#/screens/evals/runs-graph.tsx";
import {
  dollars,
  percent,
  roughly,
  tokenCount,
} from "#/screens/evals/scores.ts";
import { useEvals } from "#/screens/evals/store.ts";

/** One thing the runs give or take: its value, and its unit if it has one, over its name. */
const Figure = ({
  label,
  value,
  unit,
  tone,
  tip,
}: {
  label: string;
  value: string;
  unit?: string;
  tone: "accent" | "plain";
  tip?: string;
}) => (
  <div className="group/info-row flex min-w-0 flex-1 flex-col">
    <span
      className={cn(
        "type-dialog-title tabular-nums",
        tone === "accent" ? "text-accent-primary" : "text-text-primary"
      )}
    >
      {value}
      {unit !== undefined && (
        <span className="type-secondary text-text-muted">{` ${unit}`}</span>
      )}
    </span>
    <span className="type-secondary text-text-muted flex items-center gap-1.5">
      {label}
      {tip !== undefined && (
        <InfoTip name={label} tip={tip} track="evals.about-confidence" />
      )}
    </span>
  </div>
);

/** The Runs popover: a slider, and what the number of runs picked gives and takes. */
const RunsPicker = ({
  runs,
  setup,
  onChange,
}: {
  runs: number;
  setup: Setup;
  onChange: (runs: number) => void;
}) => {
  const confidence = useEvals((s) => s.confidence);
  const evals = useEvals((s) => s.evals) ?? [];
  const counts = confidence.map((_, i) => i + 1);
  const estimates = counts.map((n) => estimate(evals, setup, n));
  const now = estimate(evals, setup, runs);
  const time = roughly(now.ms);
  return (
    <>
      <div className="flex gap-3">
        <Figure
          label="Confidence"
          value={percent(confidence[runs - 1] ?? 0)}
          tone="accent"
          tip="Expected when a skill lifts the score from 50 to 80"
        />
        <Figure
          label="Time"
          value={`~${time.value}`}
          unit={time.unit}
          tone="plain"
        />
        {now.cost === undefined ? (
          <Figure
            label="Tokens"
            value={`~${tokenCount(now.tokens)}`}
            tone="plain"
          />
        ) : (
          <Figure label="Cost" value={`~${dollars(now.cost)}`} tone="plain" />
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <Slider
          label="Runs"
          value={runs}
          valueText={plural(runs, "run")}
          min={1}
          max={confidence.length}
          onValueChange={onChange}
        >
          <RunsGraph
            runs={runs}
            confidence={confidence}
            costs={estimates.map((e) => e.cost ?? e.tokens)}
          />
        </Slider>
        <div
          aria-hidden
          className="type-technical-sm text-text-muted flex justify-between"
        >
          {counts.map((n) => (
            <span
              key={n}
              className={cn(
                "w-4 text-center",
                n === runs && "text-text-primary"
              )}
            >
              {n}
            </span>
          ))}
        </div>
      </div>
      <p className="type-secondary text-text-muted m-0">
        {`${plural(runs, "run")} with the skill and ${runs} without`}
      </p>
    </>
  );
};

/** Opens the popover on its slider, not on the tip before it. */
const focusSlider = (event: Event) => {
  const { currentTarget } = event;
  const slider =
    currentTarget instanceof HTMLElement
      ? currentTarget.querySelector<HTMLElement>("[role=slider]")
      : null;
  if (slider !== null) {
    event.preventDefault();
    slider.focus();
  }
};

/** The field for how many times the prompt runs on each side. */
export const RunsField = ({
  runs,
  setup,
  disabled,
  onChange,
}: {
  runs: number;
  setup: Setup;
  disabled: boolean;
  onChange: (runs: number) => void;
}) => (
  <Field label="Runs">
    <Popover>
      <PopoverTrigger asChild>
        <FieldButton label="Runs" disabled={disabled} track="evals.runs">
          {plural(runs, "run")}
        </FieldButton>
      </PopoverTrigger>
      <PopoverContent
        placement="below-end"
        aria-label="Runs"
        onOpenAutoFocus={focusSlider}
      >
        <RunsPicker runs={runs} setup={setup} onChange={onChange} />
      </PopoverContent>
    </Popover>
  </Field>
);
