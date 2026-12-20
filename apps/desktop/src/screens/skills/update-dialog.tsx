// The Update skills dialog, which the sidebar's update pill and a check by hand that found an
// update open: every skill the last update check found an update for, but those with a pending
// merge, all selected, grouped by source in sections that collapse. A row toggles its skill, the
// select-all row above the list every skill, and See changes opens the What's new sheet of its
// update above the dialog. A row is two lines at most: the name, then one note.
// Update runs in the dialog (`updates.ts`): the selected rows alone stay, the state of each in
// place of its checkbox before its name. Once the run ended, the title says whether every skill
// updated, each source counts its skills updated beside a mark (all, none or some), and a row that
// did not update, or updated with a warning, says why under its name. The footer counts the run,
// then sums it up. The dialog cannot be dismissed while the run goes, and Done closes it.
import { cva } from "class-variance-authority";
import { useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import { AlertTriangleIcon } from "#/components/icons/alert-triangle.tsx";
import { AlertIcon } from "#/components/icons/alert.tsx";
import { CheckIcon } from "#/components/icons/check.tsx";
import { CloseIcon } from "#/components/icons/close.tsx";
import { MorphButton } from "#/components/morph-button.tsx";
import { ProblemText } from "#/components/problem-text.tsx";
import { SectionToggle } from "#/components/section-toggle.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Checkbox } from "#/components/ui/checkbox.tsx";
import {
  Collapsible,
  CollapsibleContent,
} from "#/components/ui/collapsible.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogStatus,
  DialogTitle,
} from "#/components/ui/dialog.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { formatAgo, formatDate } from "#/lib/dates.ts";
import { useNow } from "#/lib/now.ts";
import { plural } from "#/lib/plural.ts";
import { problemSentence } from "#/lib/problem-text.ts";
import { cn } from "#/lib/utils.ts";
import {
  newerTime,
  shortSource,
  updateVersions,
} from "#/screens/skills/projection.ts";
import type { UpdateOffer } from "#/screens/skills/projection.ts";
import { UpdateSheet } from "#/screens/skills/update-sheet.tsx";
import {
  dismissUpdateRun,
  stopUpdateRun,
  runProgressText,
  runSummaryText,
  updateSkills,
  UPDATED,
  useOfferedUpdates,
  useRunInInventory,
  useUpdateDialog,
  UPDATE_PILL_ID,
} from "#/screens/skills/updates.ts";
import type {
  UpdateRun,
  UpdateRunRow,
  UpdateStatus,
} from "#/screens/skills/updates.ts";
import { SelectAllRow } from "#/screens/sources/select-all-row.tsx";
import { useAppStore } from "#/store/store.ts";

const DAY = 24 * 60 * 60 * 1000;

/**
 * When another machine published the update, as the update check dates it: how long ago within a
 * month, else its date. Undefined for a newer upstream version, which the CLI does not date.
 */
const publishedText = (update: UpdateOffer, now: number) => {
  const time = newerTime(update);
  const at = time === undefined ? Number.NaN : Date.parse(time);
  let when: string | undefined;
  if (time !== undefined && !Number.isNaN(at)) {
    when = now - at < 30 * DAY ? formatAgo(time, now) : formatDate(time);
  }
  return when;
};

/** The newer version's date and time in full, for the tooltip of its date. */
const publishedTitle = (time: string) =>
  new Date(time).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

/**
 * Where the update comes from: the upstream of a hub skill, else the skill's source, which is the
 * hub for what another machine published.
 */
const sourceOf = (update: UpdateOffer) => {
  const url =
    update.upstream === undefined
      ? update.entry.source
      : (update.entry.upstream ?? update.entry.source);
  return url === undefined || url === "" ? undefined : url;
};

/**
 * The skills of one source, under its short form; `url` is undefined for those the CLI gives none.
 * `key` is the URL, as two hosts can share a short form.
 */
interface SourceGroup {
  key: string;
  label: string;
  url: string | undefined;
  rows: UpdateRunRow[];
}

/** The label of the group of updates the CLI gives no source for. */
const NO_SOURCE = "No source";

/**
 * The rows by source, A to Z by the source's short form, the updates with no source last. Each
 * group keeps the rows' order: A to Z by name, as the app offers the updates.
 */
const groupsOf = (rows: readonly UpdateRunRow[]): SourceGroup[] => {
  const groups = new Map<string, SourceGroup>();
  for (const row of rows) {
    const url = sourceOf(row.update);
    const key = url ?? "";
    const label = url === undefined ? NO_SOURCE : shortSource(url);
    const group = groups.get(key) ?? { key, label, rows: [], url };
    group.rows.push(row);
    groups.set(key, group);
  }
  const sorted = [...groups.values()];
  sorted.sort((a, b) =>
    (a.url === undefined) === (b.url === undefined)
      ? a.label.localeCompare(b.label) || a.key.localeCompare(b.key)
      : Number(a.url === undefined) - Number(b.url === undefined)
  );
  return sorted;
};

/** Whether `run` ended: the dialog shows what it did. */
const hasEnded = (run: UpdateRun | undefined) =>
  run !== undefined && run.phase !== "running";

/** Whether the dialog lists `row`: before the run, every skill; once it started, the selected ones. */
const listed = (row: UpdateRunRow, run: UpdateRun | undefined) =>
  run === undefined || row.status !== "skipped";

/**
 * The mark of a source once the run ended, before its name: all of its skills updated, none, or
 * some.
 */
const GroupMark = ({ updated, total }: { updated: number; total: number }) => {
  if (updated === total) {
    return (
      <span
        aria-label="All updated"
        title="All updated"
        className="text-tone-primary-fg flex"
      >
        <CheckIcon size="sm" />
      </span>
    );
  }
  return updated === 0 ? (
    <span
      aria-label="None updated"
      title="None updated"
      className="text-tone-danger-fg flex"
    >
      <CloseIcon size="sm" />
    </span>
  ) : (
    <span
      aria-label="Some not updated"
      title="Some not updated"
      className="text-tone-attention-fg flex"
    >
      <AlertTriangleIcon size="sm" />
    </span>
  );
};

/** What a screen reader hears for each state, before the name. */
const statusNames: Record<UpdateStatus, string> = {
  conflict: "Needs a merge",
  current: "Up to date",
  failed: "Not updated",
  merged: "Updated",
  running: "Updating",
  skipped: "Not selected",
  updated: "Updated",
  waiting: "Waiting",
};

/** Whether `row` updated, or was up to date, with a warning from the CLI: it asks for attention. */
const warned = (row: UpdateRunRow) =>
  UPDATED.has(row.status) && (row.warnings ?? []).length > 0;

/** What a screen reader hears for the row's state, before the name. */
const statusName = (row: UpdateRunRow) =>
  warned(row)
    ? `${statusNames[row.status]} with a warning`
    : statusNames[row.status];

/**
 * The row's state, in the slot its checkbox held before the run, so that the names keep their
 * place whether it shows or not: nothing while it waits, a spinner while it runs, a check once it updated cleanly, the alert
 * for a conflict or a warning, a cross when it did not update.
 */
const StatusMark = ({ row }: { row: UpdateRunRow }) => {
  if (warned(row)) {
    return (
      <span className="text-tone-attention-fg flex">
        <AlertIcon />
      </span>
    );
  }
  switch (row.status) {
    case "running": {
      return (
        <span className="text-text-muted flex">
          <Spinner />
        </span>
      );
    }
    case "updated":
    case "merged":
    case "current": {
      return (
        <span className="text-tone-primary-fg flex">
          <CheckIcon />
        </span>
      );
    }
    case "conflict": {
      return (
        <span className="text-tone-attention-fg flex">
          <AlertIcon />
        </span>
      );
    }
    case "failed": {
      return (
        <span className="text-tone-danger-fg flex">
          <CloseIcon />
        </span>
      );
    }
    case "waiting":
    case "skipped": {
      return <span className="size-4 flex-none" />;
    }
    default: {
      return null;
    }
  }
};

// The note starts under the name, past the checkbox or the state mark and its gap.
const noteVariants = cva("type-notice m-0 truncate pl-6", {
  variants: {
    tone: {
      attention: "text-tone-attention-fg",
      danger: "text-tone-danger-fg",
    },
  },
});

/** The one line under a row's name: its text, its full text as the tooltip, and its tone. */
interface Note {
  text: string;
  title: string;
  tone: "attention" | "danger";
}

/**
 * A warning the CLI logged for the skill `name`, as a sentence without the name the row already
 * shows, and without the command line a warning may end with.
 */
const rowWarning = (warning: string, name: string) => {
  const [line = ""] = warning.split("\n");
  return problemSentence(
    {
      message: line.startsWith(`${name}: `)
        ? line.slice(name.length + 2)
        : line,
    },
    { keep: [name] }
  );
};

/**
 * The note under a row, one at most so that a row keeps to two lines: once its run ended, a
 * conflict or the CLI's reason, then the first warning the CLI logged for it, all of them in the
 * tooltip; else, before and during the run, that a skill with local edits merges with them.
 */
const noteOf = (
  row: UpdateRunRow,
  idle: boolean,
  ended: boolean
): Note | undefined => {
  if (!idle && row.status === "conflict") {
    const text = "Merge conflict. Open the skill to resolve it.";
    return { text, title: text, tone: "attention" };
  }
  if (!idle && row.status === "failed" && row.reason !== undefined) {
    const text = problemSentence(
      { message: row.reason },
      { keep: [row.update.name] }
    );
    return { text, title: text, tone: "danger" };
  }
  const warnings = (row.warnings ?? []).map((w) =>
    rowWarning(w, row.update.name)
  );
  const [warning] = warnings;
  if (!idle && warning !== undefined) {
    return { text: warning, title: warnings.join("\n"), tone: "attention" };
  }
  if (row.edited && !ended) {
    const text = "Skill has local changes; update merges with edits.";
    return { text, title: text, tone: "attention" };
  }
  return undefined;
};

/**
 * "2 days ago", with the date in full as its tooltip. Before the run it is a second
 * label of the row's checkbox, above the row's hit area so that its tooltip shows, and a click on
 * it still toggles the skill.
 */
const Published = ({
  text,
  title,
  checkbox,
}: {
  text: string;
  title: string;
  checkbox: string | undefined;
}) =>
  checkbox === undefined ? (
    <span
      title={title}
      className="type-secondary text-text-hint whitespace-nowrap"
    >
      {text}
    </span>
  ) : (
    <label
      htmlFor={checkbox}
      title={title}
      className="type-secondary text-text-hint relative cursor-pointer whitespace-nowrap"
    >
      {text}
    </label>
  );

const Dot = () => (
  <span aria-hidden className="type-secondary text-text-caption">
    ·
  </span>
);

/**
 * One skill, led by a slot before its name, on its line. Before the run the slot holds the round
 * checkbox, and the name is a label of it whose hit area covers the row, so a click anywhere on it
 * toggles the skill, but on See changes, which sits above it and opens the What's new sheet. In
 * the run the state mark takes the checkbox's place, so the name and the note stay where they are.
 */
const Row = ({
  row,
  idle,
  ended,
  now,
  onToggle,
  onSeeChanges,
}: {
  row: UpdateRunRow;
  idle: boolean;
  ended: boolean;
  now: number;
  onToggle: () => void;
  /** Opens the What's new sheet; `opener` is See changes, which gets the focus back. */
  onSeeChanges: (opener: HTMLElement) => void;
}) => {
  const id = useId();
  const { update } = row;
  const published = publishedText(update, now);
  const note = noteOf(row, idle, ended);
  const selected = row.status !== "skipped";
  return (
    <li
      className={cn(
        "relative flex items-start gap-3 px-3 py-2",
        // Before the run: the whole row toggles its skill.
        idle && "rounded-update-skills-row hover:bg-update-skills-row-hover"
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-baseline gap-2">
          {/* Above the name's hit area, which comes after it. */}
          <span className="relative z-10 flex flex-none self-center">
            {idle ? (
              <Checkbox
                track="update-dialog.toggle-skill"
                id={id}
                aria-label={update.name}
                checked={selected}
                onCheckedChange={onToggle}
              />
            ) : (
              <StatusMark row={row} />
            )}
          </span>
          {idle ? (
            // The label's hit area covers the row; the controls above it are positioned.
            <label
              htmlFor={id}
              className="type-body text-text-primary min-w-0 cursor-pointer truncate after:absolute after:inset-0"
            >
              {update.name}
            </label>
          ) : (
            <span className="type-body text-text-primary min-w-0 truncate">
              <span className="sr-only">{`${statusName(row)}: `}</span>
              {update.name}
            </span>
          )}
          {published !== undefined && (
            <>
              <Dot />
              <Published
                text={published}
                title={publishedTitle(newerTime(update) ?? "")}
                checkbox={idle ? id : undefined}
              />
            </>
          )}
          {idle && (
            <>
              <Dot />
              <span className="relative flex">
                <Button
                  track="update-dialog.see-changes"
                  variant="link"
                  size="inline"
                  onClick={(e) => {
                    onSeeChanges(e.currentTarget);
                  }}
                >
                  <span className="type-secondary whitespace-nowrap">
                    See changes
                  </span>
                </Button>
              </span>
            </>
          )}
        </div>
        {note !== undefined && (
          <p title={note.title} className={noteVariants({ tone: note.tone })}>
            {note.text}
          </p>
        )}
      </div>
    </li>
  );
};

/**
 * A source's header: its short form, then, once the run ended, its mark and, when a skill of it did
 * not update, "acme/skills, 2 skipped".
 */
const groupHeader = (group: SourceGroup, ended: boolean) => {
  if (!ended) {
    return { label: group.label };
  }
  const total = group.rows.length;
  const updated = group.rows.filter((r) => UPDATED.has(r.status)).length;
  const icon = <GroupMark updated={updated} total={total} />;
  return updated === total
    ? { icon, label: group.label }
    : { count: `${total - updated} skipped`, icon, label: `${group.label},` };
};

/**
 * The dialog's title and description: what it offers until the run ended, then whether every
 * selected skill updated.
 */
const Heading = ({
  rows,
  ended,
}: {
  rows: readonly UpdateRunRow[];
  ended: boolean;
}) => {
  if (!ended) {
    return (
      <>
        <DialogTitle>Updates available</DialogTitle>
        <DialogDescription>
          Update the selected skills to their latest version.
        </DialogDescription>
      </>
    );
  }
  const allUpdated = rows.every(
    (r) => r.status === "skipped" || UPDATED.has(r.status)
  );
  return (
    <DialogTitle>
      {allUpdated ? "Skills updated" : "Some skills not updated"}
    </DialogTitle>
  );
};

/** The confirm's label for `selected` of `total` skills. */
const confirmLabel = (selected: number, total: number) => {
  if (selected === 0) {
    return "Update";
  }
  return selected === total && total > 1
    ? `Update all ${total}`
    : `Update ${plural(selected, "skill")}`;
};

/** Whether Enter in the dialog confirms: anywhere but on a button, which Enter presses itself. */
const enterConfirms = (event: KeyboardEvent) =>
  event.key === "Enter" &&
  !(
    event.target instanceof HTMLButtonElement &&
    event.target.getAttribute("role") !== "checkbox"
  );

/** The dialog's body, mounted while it is open, so that the selection starts whole each time. */
const UpdateForm = ({ onClose }: { onClose: () => void }) => {
  const offers = useOfferedUpdates();
  const library = useAppStore((s) => s.inventory?.library);
  const lastChecked = useAppStore((s) => s.inventory?.updates_checked);
  const run = useRunInInventory();
  const now = useNow();
  const confirm = useRef<HTMLButtonElement>(null);
  // The skills the user left out: a skill an update check adds while the dialog is open is selected.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  // The keys of the collapsed sources: every one is open when the dialog opens.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  // The update whose What's new sheet is open, and the See changes that opened it.
  const [seeing, setSeeing] = useState<
    { update: UpdateOffer; opener: HTMLElement } | undefined
  >();

  // Once Update is pressed, the dialog shows the run: its rows as they were then. The run goes
  // in the dialog's order, group by group.
  const groups = groupsOf(
    run?.rows ??
      offers.map((update) => ({
        edited:
          library?.find((entry) => entry.name === update.name)?.state ===
          "modified",
        status: excluded.has(update.name) ? "skipped" : "waiting",
        update,
      }))
  );
  const rows = groups.flatMap((g) => g.rows);
  const idle = run === undefined;
  const running = run?.phase === "running";
  const ended = hasEnded(run);
  const total = rows.length;
  const selected = rows.filter((r) => r.status !== "skipped").length;
  // The groups as the dialog lists them: a group with no row left to list goes.
  const shown = groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) => listed(row, run)),
    }))
    .filter((group) => group.rows.length > 0);

  const toggleSection = (key: string) => {
    setCollapsed((before) => {
      const next = new Set(before);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };
  const toggle = (name: string) => {
    setExcluded((before) => {
      const next = new Set(before);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  };

  const start = () => {
    if (idle && selected > 0) {
      // The run shows every selected row: a section collapsed before it opens again.
      setCollapsed(new Set());
      void updateSkills(rows);
    }
  };
  const close = () => {
    if (running) {
      return;
    }
    dismissUpdateRun();
    onClose();
  };

  let status = "";
  if (run !== undefined) {
    status = running ? runProgressText(run) : runSummaryText(run);
  } else if (lastChecked !== undefined) {
    const ago = formatAgo(lastChecked, now);
    status = ago === undefined ? "" : `Checked ${ago}`;
  }

  return (
    <>
      <DialogContent
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          confirm.current?.focus();
        }}
        onCloseAutoFocus={(e) => {
          // The pill that opened the dialog is gone once no update is left: focus Skills then.
          e.preventDefault();
          (
            document.querySelector<HTMLElement>(`#${UPDATE_PILL_ID}`) ??
            document.querySelector<HTMLElement>(
              'nav[aria-label="Main"] a[href="/skills"]'
            )
          )?.focus();
        }}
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
        onKeyDown={(e) => {
          if (!enterConfirms(e)) {
            return;
          }
          e.preventDefault();
          if (idle) {
            start();
          } else {
            close();
          }
        }}
      >
        <DialogHeader showCloseButton={false}>
          <Heading rows={rows} ended={ended} />
        </DialogHeader>
        {idle && total > 1 && (
          <SelectAllRow
            track="update-dialog.select-all"
            selected={selected}
            total={total}
            onSelectAll={() => {
              setExcluded(new Set());
            }}
            onClear={() => {
              setExcluded(new Set(rows.map((r) => r.update.name)));
            }}
          />
        )}
        {total === 0 && (
          <p className="type-secondary text-text-hint m-0">
            All skills are up to date
          </p>
        )}
        {shown.length > 0 && (
          <div className="max-h-update-skills-list -mx-3 flex flex-col gap-3 overflow-auto">
            {shown.map((group) => (
              <Collapsible
                key={group.key}
                asChild
                open={!collapsed.has(group.key)}
                onOpenChange={() => {
                  toggleSection(group.key);
                }}
              >
                <section
                  aria-label={group.label}
                  className="flex flex-col gap-0.5"
                >
                  <SectionToggle
                    track="update-dialog.toggle-group"
                    title={group.url}
                    {...groupHeader(group, ended)}
                  />
                  <CollapsibleContent asChild>
                    <ul className="pl-subgroup-indent m-0 flex list-none flex-col gap-0.5 py-0 pr-0">
                      {group.rows.map((row) => (
                        <Row
                          key={row.update.name}
                          row={row}
                          idle={idle}
                          ended={ended}
                          now={now}
                          onToggle={() => {
                            toggle(row.update.name);
                          }}
                          onSeeChanges={(opener) => {
                            setSeeing({ opener, update: row.update });
                          }}
                        />
                      ))}
                    </ul>
                  </CollapsibleContent>
                </section>
              </Collapsible>
            ))}
          </div>
        )}
        {run?.failure !== undefined && <ProblemText problem={run.failure} />}
        <DialogFooter>
          <DialogStatus>{status}</DialogStatus>
          {run === undefined || running ? (
            <>
              <DialogClose asChild>
                <Button track="update-dialog.cancel" variant="ghost">
                  Cancel
                </Button>
              </DialogClose>
              <MorphButton
                morph={running}
                track="update-dialog.confirm"
                ref={confirm}
                variant="primary"
                disabled={running || selected === 0}
                aria-busy={running ? true : undefined}
                onClick={start}
              >
                {running && <Spinner />}
                {confirmLabel(selected, total)}
              </MorphButton>
            </>
          ) : (
            <Button
              track="update-dialog.done"
              variant="primary"
              onClick={close}
            >
              Done
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
      {/* Outside the dialog's content, so that no key or click in the sheet reaches the dialog. */}
      {seeing !== undefined && (
        <UpdateSheet
          update={seeing.update}
          versions={updateVersions(seeing.update)}
          open
          over="dialog"
          onOpenChange={(open) => {
            if (!open) {
              setSeeing(undefined);
            }
          }}
          onCloseAutoFocus={(e) => {
            // The sheet has no trigger: the focus goes back to See changes, or to the confirm.
            e.preventDefault();
            (seeing.opener.isConnected
              ? seeing.opener
              : confirm.current
            )?.focus();
          }}
        />
      )}
    </>
  );
};

/**
 * The Update skills dialog. The sidebar's update pill opens it, and so does a check by hand that
 * found an update; while its run goes, Cancel stops it, and Done closes it after.
 */
const closeDialog = () => {
  dismissUpdateRun();
  useUpdateDialog.setState({ open: false });
};

export const UpdateSkillsDialog = () => {
  const open = useUpdateDialog((s) => s.open);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          stopUpdateRun();
          closeDialog();
        }
      }}
    >
      {open && <UpdateForm onClose={closeDialog} />}
    </Dialog>
  );
};
