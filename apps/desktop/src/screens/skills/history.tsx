import { useState } from "react";

import type { HistoryEvent } from "#/cli/events.gen.ts";
import { ChevronIcon } from "#/components/icons/chevron.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "#/components/ui/collapsible.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "#/components/ui/sheet.tsx";
import { openInBrowser } from "#/lib/open-url.ts";
import { trackAttribute } from "#/lib/track.ts";
import {
  isShown,
  metaOf,
  subjectSegments,
} from "#/screens/skills/history-entry.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { useAppStore } from "#/store/store.ts";
import type { SkillRead } from "#/store/store.ts";

/** How many entries the timeline shows before "Show all". */
const SHOWN = 3;

/** Whether an entry's subject holds a link, which cannot sit inside its button. */
const hasLink = (e: HistoryEvent) =>
  subjectSegments(e).some((s) => s.page !== undefined);

/** An entry's subject, its links underlined. */
const Subject = ({ entry }: { entry: HistoryEvent }) => (
  <span className="type-timeline-entry text-text-primary min-w-0 wrap-break-word">
    {subjectSegments(entry).map(({ text, page }, i) =>
      page === undefined ? (
        text
      ) : (
        <a
          // The runs of one subject never change order.
          key={i}
          href={page}
          title={page}
          {...trackAttribute("history.open-link")}
          className="underline underline-offset-2"
          onClick={(ev) => {
            ev.preventDefault();
            void openInBrowser(page);
          }}
        >
          {text}
        </a>
      )
    )}
  </span>
);

const Chevron = ({ open }: { open: boolean }) => (
  <span className="h-timeline-line flex flex-none items-center">
    <span className={open ? "flex rotate-90" : "flex"}>
      <ChevronIcon size="xs" />
    </span>
  </span>
);

const Entry = ({
  entry,
  last,
  shared,
  expandable = false,
}: {
  entry: HistoryEvent;
  last: boolean;
  /** The history is a source's: the entry names its author. */
  shared: boolean;
  /** Shows a chevron that opens the files the commit changed. */
  expandable?: boolean;
}) => {
  const [open, setOpen] = useState(false);
  const here = useAppStore((s) => s.inventory?.machine.id);
  const linked = hasLink(entry);
  const item = (
    <li
      className={
        last
          ? "relative flex min-w-0 flex-col"
          : "relative flex min-w-0 flex-col pb-4"
      }
    >
      {expandable && !last && (
        // The line from this entry's chevron down to the next one's, so the sheet reads as one
        // history.
        <span
          aria-hidden
          className="bg-timeline-connector absolute top-6 bottom-1 left-1.5 w-px"
        />
      )}
      {expandable && linked && (
        // A link cannot sit inside the button, so the button holds the chevron alone.
        <div className="flex items-start gap-2">
          <CollapsibleTrigger track="history.show-commit" asChild>
            <Button
              track="history.show-commit"
              variant="plain"
              size="inline"
              aria-label={`Show the files of ${entry.subject}`}
            >
              <Chevron open={open} />
            </Button>
          </CollapsibleTrigger>
          <Subject entry={entry} />
        </div>
      )}
      {expandable && !linked && (
        // A block, so the button shrinks to fit the list and its subject wraps inside it.
        <div>
          <CollapsibleTrigger track="history.show-commit" asChild>
            <Button track="history.show-commit" variant="plain" size="inline">
              <Chevron open={open} />
              <Subject entry={entry} />
            </Button>
          </CollapsibleTrigger>
        </div>
      )}
      {!expandable && <Subject entry={entry} />}
      {/* The meta line and the files sit under the subject, past the chevron, which hangs outside. */}
      <div
        className={
          expandable
            ? "pl-timeline-indent flex min-w-0 flex-col"
            : "flex min-w-0 flex-col"
        }
      >
        <span className="type-timeline-meta text-timeline-meta">
          {metaOf(entry, here, shared)}
        </span>
        {expandable && (
          <CollapsibleContent asChild>
            <ul
              aria-label={`Files of ${entry.subject}`}
              className="m-0 mt-2 flex list-none flex-col gap-1 p-0"
            >
              {entry.files.map((f) => (
                <li key={f.path} className="flex items-baseline gap-2">
                  <span className="type-technical-sm text-text-caption flex-none">
                    {f.status}
                  </span>
                  <span className="type-technical-sm text-text-secondary break-all">
                    {f.path}
                  </span>
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        )}
      </div>
    </li>
  );
  // An entry that expands is a Collapsible: its chevron opens the files its commit changed.
  return expandable ? (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      {item}
    </Collapsible>
  ) : (
    item
  );
};

/** The History sheet: every commit of the skill, each expandable to the files it changed. */
const HistorySheet = ({
  row,
  entries,
  open,
  onOpenChange,
}: {
  row: SkillRow;
  entries: HistoryEvent[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => (
  <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent name="history">
      <SheetHeader>
        <SheetTitle>History</SheetTitle>
        <SheetDescription>{row.name}</SheetDescription>
      </SheetHeader>
      {/* The entries scroll down only; a long subject wraps. */}
      <div className="min-h-0 flex-1 overflow-auto">
        <ol
          aria-label="All history"
          className="m-0 flex list-none flex-col p-0"
        >
          {entries.map((e, i) => (
            <Entry
              key={e.commit}
              entry={e}
              last={i === entries.length - 1}
              shared={row.kind === "source"}
              expandable
            />
          ))}
        </ol>
      </div>
    </SheetContent>
  </Sheet>
);

/**
 * HISTORY in the detail pane, for a skill whose commits `skill show` gives: the latest from the
 * pane's read, `read`, undefined until a first one is in; "Show all" opens the sheet. In the
 * subject of the commit that created a fork, the origin's name links to its page, when the CLI
 * knows one.
 */
export const HistorySection = ({
  row,
  read,
}: {
  row: SkillRow;
  read: SkillRead | undefined;
}) => {
  const [sheetOpen, setSheetOpen] = useState(false);

  if (read === undefined) {
    return (
      <p className="type-secondary text-text-hint m-0">Reading the history…</p>
    );
  }
  if (read.failed) {
    return (
      <p className="type-secondary text-text-hint m-0">
        The history could not be read
      </p>
    );
  }
  const entries = read.history.filter(isShown);
  if (entries.length === 0) {
    return <p className="type-secondary text-text-hint m-0">No history yet</p>;
  }
  const shown = entries.slice(0, SHOWN);
  const more = entries.length > SHOWN;
  return (
    <>
      <ol aria-label="History" className="m-0 flex list-none flex-col p-0">
        {shown.map((e, i) => (
          <Entry
            key={e.commit}
            entry={e}
            last={!more && i === shown.length - 1}
            shared={row.kind === "source"}
          />
        ))}
        {more && (
          <li className="-ml-3.5 flex">
            <Button
              track="history.show-all"
              variant="ghost"
              size="sm-wrap"
              onClick={() => {
                setSheetOpen(true);
              }}
            >
              {`Show all ${entries.length}`}
            </Button>
          </li>
        )}
      </ol>
      <HistorySheet
        row={row}
        entries={entries}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
      />
    </>
  );
};
