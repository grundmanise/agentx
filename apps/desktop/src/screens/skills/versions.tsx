import { useState } from "react";

import type { SkillVersionEvent } from "#/cli/events.gen.ts";
import { Button } from "#/components/ui/button.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "#/components/ui/sheet.tsx";
import { formatDate } from "#/lib/dates.ts";
import { shortId } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import type { SkillRead } from "#/store/store.ts";

/** How many versions HISTORY shows before "Show all". */
const SHOWN = 3;

/** One version: Added or Updated, then its date and its id, as DETAILS names the version. */
const Version = ({
  version,
  last,
}: {
  version: SkillVersionEvent;
  last: boolean;
}) => (
  <li className={last ? "flex flex-col" : "flex flex-col pb-4"}>
    <span className="type-timeline-entry text-text-primary">
      {version.first === true ? "Added" : "Updated"}
    </span>
    <span className="type-timeline-meta text-timeline-meta">
      {[
        version.time === undefined ? undefined : formatDate(version.time),
        shortId(version.content_hash ?? version.commit),
      ]
        .filter((part) => part !== undefined)
        .join(" · ")}
    </span>
  </li>
);

const VersionList = ({
  label,
  versions,
}: {
  label: string;
  versions: SkillVersionEvent[];
}) => (
  <ol aria-label={label} className="m-0 flex list-none flex-col p-0">
    {versions.map((v, i) => (
      <Version
        key={`${v.commit}-${i}`}
        version={v}
        last={i === versions.length - 1}
      />
    ))}
  </ol>
);

/**
 * HISTORY in the detail pane, for a skill of a source: the versions this machine held of it,
 * newest first, from the pane's read, `read`, undefined until a first one is in; "Show all" opens
 * every version in a sheet.
 */
export const VersionsSection = ({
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
  const { versions } = read;
  if (versions.length === 0) {
    return <p className="type-secondary text-text-hint m-0">No history yet</p>;
  }
  const more = versions.length > SHOWN;
  return (
    <>
      <VersionList label="History" versions={versions.slice(0, SHOWN)} />
      {more && (
        <div className="-ml-3.5 flex">
          <Button
            track="history.show-all"
            variant="ghost"
            size="sm-wrap"
            onClick={() => {
              setSheetOpen(true);
            }}
          >
            {`Show all ${versions.length}`}
          </Button>
        </div>
      )}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent name="history">
          <SheetHeader>
            <SheetTitle>History</SheetTitle>
            <SheetDescription>{row.name}</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-auto">
            <VersionList label="All history" versions={versions} />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
};
