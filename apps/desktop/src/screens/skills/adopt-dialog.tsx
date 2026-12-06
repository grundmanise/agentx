// The import dialog: the unmanaged skills one run imports, then how the run went (`adopt.ts`). It
// changes only between three phases, over one list: the skills grouped by where they come from,
// open, then the ones `skill import` cannot take. While the run goes, the list stays as it is and
// the footer's left side counts the skills over a bar. Once it ended, each group counts what it
// imported and its mark says whether all, none or some of its skills were imported; each skill
// is marked imported or not, with why under the ones that failed. A group keeps the open state it
// had. The dialog keeps its size through the three phases, and its one button its width. Nothing
// closes it while the run goes; Done closes it after.
import { useState } from "react";
import type { ReactNode } from "react";

import { AlertTriangleIcon } from "#/components/icons/alert-triangle.tsx";
import { CheckIcon } from "#/components/icons/check.tsx";
import { CloseIcon } from "#/components/icons/close.tsx";
import { InfoIcon } from "#/components/icons/info.tsx";
import { LIST_GUIDE } from "#/components/list-guide.ts";
import { ProblemText } from "#/components/problem-text.tsx";
import { SectionToggle } from "#/components/section-toggle.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
} from "#/components/ui/collapsible.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogStatus,
  DialogTitle,
} from "#/components/ui/dialog.tsx";
import { Progress } from "#/components/ui/progress.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { escapeControls } from "#/lib/control-chars.ts";
import { plural } from "#/lib/plural.ts";
import { problemSentence } from "#/lib/problem-text.ts";
import {
  ORIGINS,
  dismissAdoptRun,
  doneShare,
  importAll,
  importPlan,
  originName,
  progressText,
  stopAdoptRun,
  summaryText,
  useAdoptRun,
} from "#/screens/skills/adopt.ts";
import type {
  Failed,
  ImportPlan,
  ImportRun,
  ImportScope,
  ImportSkill,
} from "#/screens/skills/adopt.ts";
import { useSkillRows } from "#/screens/skills/rows.ts";
import { useAppStore } from "#/store/store.ts";

const ROW = `pl-subgroup-indent relative flex min-w-0 py-1.5 pr-2 ${LIST_GUIDE}`;

const Imported = ({ label = "Imported" }: { label?: string }) => (
  <span aria-label={label} title={label} className="text-tone-primary-fg flex">
    <CheckIcon size="sm" />
  </span>
);

const NotImported = ({ label = "Not imported" }: { label?: string }) => (
  <span aria-label={label} title={label} className="text-tone-danger-fg flex">
    <CloseIcon size="sm" />
  </span>
);

const SomeImported = () => (
  <span
    aria-label="Some not imported"
    title="Some not imported"
    className="text-tone-attention-fg flex"
  >
    <AlertTriangleIcon size="sm" />
  </span>
);

/** Why a skill was not imported. The row shows its source, so the words leave it out. */
const whyOf = (failed: Failed) => {
  if (failed.kind === "removed") {
    return "No longer in source";
  }
  if (failed.kind === "source") {
    return "Couldn't reach source";
  }
  return failed.reason;
};

/**
 * One skill: its mark once the run ended, its name, where it is from at the right end, and why
 * under them when it failed.
 */
const Row = ({
  skill,
  mark,
  why,
}: {
  skill: ImportSkill;
  mark?: ReactNode;
  why?: string;
}) => (
  <li className={ROW}>
    <span className="pl-row-left flex min-w-0 flex-1 items-start gap-2">
      {mark !== undefined && (
        <span className="flex h-6 flex-none items-center">{mark}</span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        {/* As tall as the mark, so a row keeps its height when the run marks it. */}
        <span className="flex min-h-6 min-w-0 items-center gap-3">
          <span className="type-body text-text-primary min-w-0 flex-1 truncate">
            {escapeControls(skill.name)}
          </span>
          <span className="type-technical-sm text-text-caption flex-none truncate">
            {skill.from}
          </span>
        </span>
        {why !== undefined && (
          <span className="type-secondary text-text-hint">
            {problemSentence({ message: why }, { keep: [skill.name] })}
          </span>
        )}
      </span>
    </span>
  </li>
);

/** A group of the list, open as it starts, with a mark before its caption. */
const Group = ({
  label,
  count,
  icon,
  children,
}: {
  label: string;
  count: number | string;
  icon?: ReactNode;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(true);
  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <section aria-label={label} className="flex flex-col">
        <SectionToggle
          track="adopt-dialog.toggle-group"
          label={label}
          count={count}
          icon={icon}
        />
        <CollapsibleContent asChild>
          <ul className="m-0 flex list-none flex-col p-0">{children}</ul>
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
};

/** The mark of a group once the run ended: all of its skills imported, none, or some. */
const groupMark = (imported: number, total: number) => {
  if (imported === total) {
    return <Imported label="All imported" />;
  }
  return imported === 0 ? (
    <NotImported label="None imported" />
  ) : (
    <SomeImported />
  );
};

/**
 * The skills by where they come from, then the ones `skill import` cannot take, each with why.
 * Once the run ended, each skill and group is marked, and every skill left out failed.
 */
const Skills = ({ plan, run }: { plan: ImportPlan; run?: ImportRun }) => {
  const results = run?.phase === "ended" ? run.results : undefined;
  return (
    <>
      {ORIGINS.map((origin) => {
        const skills = plan.skills.filter((s) => s.origin === origin);
        if (skills.length === 0) {
          return null;
        }
        if (results === undefined) {
          return (
            <Group
              key={origin}
              label={originName(origin)}
              count={skills.length}
            >
              {origin !== "other" && (
                <li className={ROW}>
                  <span className="type-secondary text-text-hint pl-row-left flex items-center gap-2">
                    <InfoIcon size="sm" />
                    Custom edits to these skills will be lost.
                  </span>
                </li>
              )}
              {skills.map((skill) => (
                <Row key={skill.name} skill={skill} />
              ))}
            </Group>
          );
        }
        const imported = new Set(results.imported.map((s) => s.name));
        const failed = new Map(results.failed.map((f) => [f.name, f]));
        const done = skills.filter((s) => imported.has(s.name)).length;
        return (
          <Group
            key={origin}
            label={originName(origin)}
            count={`${done} of ${skills.length}`}
            icon={groupMark(done, skills.length)}
          >
            {skills.map((skill) => {
              const failure = failed.get(skill.name);
              if (failure !== undefined) {
                return (
                  <Row
                    key={skill.name}
                    skill={skill}
                    mark={<NotImported />}
                    why={whyOf(failure)}
                  />
                );
              }
              return (
                <Row
                  key={skill.name}
                  skill={skill}
                  mark={imported.has(skill.name) ? <Imported /> : undefined}
                />
              );
            })}
          </Group>
        );
      })}
      {plan.leftOut.length > 0 && (
        <Group
          label="Can't be imported"
          count={plan.leftOut.length}
          icon={
            results === undefined ? undefined : (
              <NotImported label="None imported" />
            )
          }
        >
          {plan.leftOut.map((skill) => (
            <Row
              key={skill.name}
              skill={skill}
              mark={results === undefined ? undefined : <NotImported />}
              why={skill.why}
            />
          ))}
        </Group>
      )}
    </>
  );
};

/** The footer's left side once Import is pressed: the count, over the bar. */
const RunStatus = ({ run }: { run: ImportRun }) => {
  const ended = run.phase === "ended";
  const total = run.plan.skills.length;
  const text = ended ? summaryText(run) : progressText(run);
  return (
    <DialogStatus>
      <span className="flex min-w-0 flex-1 flex-col gap-2 pr-2">
        <span className="tabular-nums">{text}</span>
        <Progress
          label={text}
          value={doneShare(run)}
          {...(ended
            ? { succeeded: (run.results?.imported.length ?? 0) / total }
            : {})}
        />
      </span>
    </DialogStatus>
  );
};

/**
 * The import dialog over `scope`: every unmanaged skill, or the ones one tool recorded. Before the
 * run it shows the inventory's skills; from Import on, the run's, as they were then.
 */
export const AdoptDialog = ({
  scope,
  open,
  onOpenChange,
}: {
  scope: ImportScope;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const inventory = useAppStore((s) => s.inventory);
  const rows = useSkillRows();
  const run = useAdoptRun((s) => s.run);
  const plan = run?.plan ?? importPlan(rows, inventory, scope);
  const running = run?.phase === "running";
  const total = plan.skills.length;
  const close = () => {
    if (running) {
      return;
    }
    dismissAdoptRun();
    onOpenChange(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          stopAdoptRun();
          dismissAdoptRun();
          onOpenChange(false);
        }
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        onEscapeKeyDown={(e) => {
          if (running) {
            e.preventDefault();
          }
        }}
        onInteractOutside={(e) => {
          if (running) {
            e.preventDefault();
          }
        }}
      >
        <DialogHeader showCloseButton={false}>
          <DialogTitle>{`Import ${plural(total, "skill")}`}</DialogTitle>
        </DialogHeader>
        <section
          aria-label="Skills"
          className="max-h-adopt-list -mx-3 flex min-h-0 flex-col gap-2 overflow-auto"
        >
          <Skills plan={plan} run={run} />
        </section>
        {run?.failure !== undefined && <ProblemText problem={run.failure} />}
        {run?.phase === "ended" &&
          run.warnings.map((warning) => (
            <p key={warning} className="type-notice text-tone-attention-fg m-0">
              {warning}
            </p>
          ))}
        <DialogFooter>
          {run !== undefined && run.phase !== "failed" && (
            <RunStatus run={run} />
          )}
          <Button
            track={
              run === undefined || running
                ? "adopt-dialog.import"
                : "adopt-dialog.done"
            }
            variant="primary"
            size="dialog-cta"
            disabled={running || total === 0}
            aria-busy={running ? true : undefined}
            onClick={() => {
              if (run === undefined) {
                void importAll(scope, plan);
              } else {
                close();
              }
            }}
          >
            {running && <Spinner />}
            {run === undefined || running ? "Import" : "Done"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
