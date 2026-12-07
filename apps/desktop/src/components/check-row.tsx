import { cva } from "class-variance-authority";

import { AlertTriangleIcon } from "#/components/icons/alert-triangle.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";
import { reservedLines } from "#/startup/checks.ts";
import type { Check, CheckStatus } from "#/startup/checks.ts";

const statusNames: Record<CheckStatus, string> = {
  fail: "Failed",
  pass: "Passed",
  running: "Running",
  waiting: "Waiting",
  warn: "Passed with a warning",
};

const markVariants = cva("size-check-mark block flex-none", {
  variants: {
    status: {
      fail: "fill-check-fail-bg stroke-check-fail-mark",
      pass: "fill-check-pass-bg stroke-check-pass-mark",
      running: "animate-check-spin",
      waiting: "fill-check-wait-bg",
      warn: "fill-check-pass-bg stroke-check-pass-mark",
    },
  },
});

/**
 * The status circle, one SVG: ✓ for pass and warn, "!" for fail, a dot while waiting, and a ring
 * that turns while running. Screen readers hear the status in words, before the label.
 */
const StatusMark = ({ status }: { status: CheckStatus }) => (
  <svg
    viewBox="0 0 20 20"
    aria-hidden
    focusable="false"
    className={markVariants({ status })}
  >
    {status === "running" ? (
      <>
        <circle
          cx="10"
          cy="10"
          r="9"
          fill="none"
          strokeWidth="1.5"
          className="stroke-check-wait-bg"
        />
        <path
          d="M10 1a9 9 0 0 1 9 9"
          fill="none"
          strokeWidth="1.5"
          strokeLinecap="round"
          className="stroke-check-pass-mark"
        />
      </>
    ) : (
      <circle cx="10" cy="10" r="10" stroke="none" />
    )}
    {(status === "pass" || status === "warn") && (
      <path
        d="M6.5 10.25l2.5 2.5 4.5-5"
        fill="none"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    )}
    {status === "fail" && (
      <path
        d="M10 5.75v5M10 14.25v.01"
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
      />
    )}
    {status === "waiting" && (
      <circle cx="10" cy="10" r="2" className="fill-check-wait-mark" />
    )}
  </svg>
);

// The room a check keeps under its label: one or two detail lines (`type.check-detail`, 2px apart).
const detailsVariants = cva("flex flex-col", {
  variants: {
    reserved: {
      0: "",
      1: "min-h-check-details-1",
      2: "min-h-check-details-2",
    },
  },
});

const hintVariants = cva(
  "rounded-check-hint type-check-hint text-text-secondary mt-1.5 border px-3 py-2 wrap-break-word",
  {
    variants: {
      status: {
        fail: "border-tone-danger-border bg-tone-danger-bg",
        warn: "border-tone-attention-border bg-tone-attention-bg",
      },
    },
  }
);

/** The CLI's hint for a failed or warning check, exactly as it wrote it, in a callout. */
const Hint = ({ hint, status }: { hint: string; status: "fail" | "warn" }) => (
  <p className={hintVariants({ status })}>
    <span className="sr-only">Fix: </span>
    {hint}
  </p>
);

/** A warning icon beside a check's label, its notice in a Tooltip on hover and on focus. */
const Notice = ({ notice }: { notice: string }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        type="button"
        aria-label={notice}
        className="text-tone-attention-fg flex flex-none cursor-help"
      >
        <AlertTriangleIcon size="xs" />
      </button>
    </TooltipTrigger>
    <TooltipContent>{notice}</TooltipContent>
  </Tooltip>
);

/**
 * One startup check: its status circle, label with its notice, detail lines and the CLI's fix for
 * each, with room for `reserved` detail lines however many it has yet.
 */
export const CheckRow = ({
  check,
  reserved,
}: {
  check: Check;
  reserved: 0 | 1 | 2;
}) => {
  const settled = check.status !== "waiting" && check.status !== "running";
  return (
    <li className="gap-check-mark flex">
      <StatusMark status={check.status} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="gap-row-inline flex items-center">
          <span
            className={
              settled
                ? "type-row-name text-check-label"
                : "type-row-name text-check-label-pending"
            }
          >
            <span className="sr-only">{statusNames[check.status]}: </span>
            {check.label}
          </span>
          {check.notice !== undefined && <Notice notice={check.notice} />}
        </span>
        <div className={detailsVariants({ reserved })}>
          {check.lines.map((line) => (
            <div key={line.text} className="mt-0.5 flex flex-col">
              <span
                className={
                  check.status === "warn"
                    ? "type-check-detail text-tone-attention-fg wrap-break-word"
                    : "type-check-detail text-check-detail wrap-break-word"
                }
              >
                {line.text}
              </span>
              {line.hint !== undefined &&
                (check.status === "fail" || check.status === "warn") && (
                  <Hint hint={line.hint} status={check.status} />
                )}
            </div>
          ))}
        </div>
      </div>
    </li>
  );
};

/** The startup checks in order, as the startup layer and the Run checks dialog list them. */
export const CheckList = ({ checks }: { checks: Check[] }) => (
  <ul
    aria-label="Checks"
    className="gap-check-row m-0 flex list-none flex-col p-0"
  >
    {checks.map((check, i) => (
      <CheckRow
        key={check.label}
        check={check}
        reserved={reservedLines[i] ?? 0}
      />
    ))}
  </ul>
);
