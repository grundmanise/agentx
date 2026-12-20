// What each agent sees, in the detail pane's AGENTS: when some agent sees more than one skill of
// the name, a notice that ends with Details, a word with a dashed underline. Hover
// on it opens a hover card: a table with a column for each place that holds a skill of the name
// and a row for each agent that sees more than one, highlighted, then a row for the agents that
// see the same one (`sightsTable`). The notice is an Alert, as the detail pane's banner is; its one
// button, Remove copy, shows when a copy agentx does not manage is in the way of a skill it does.
import { useId, useState } from "react";

import type { Configuration } from "#/cli/events.gen.ts";
import { CheckIcon } from "#/components/icons/check.tsx";
import {
  Alert,
  AlertAction,
  AlertContent,
  AlertDescription,
  AlertTile,
  AlertTitle,
} from "#/components/ui/alert.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "#/components/ui/hover-card.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table.tsx";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { RemoveDialog } from "#/screens/skills/remove-dialog.tsx";
import {
  clashText,
  removableCopy,
  sightsOf,
  sightsTable,
} from "#/screens/skills/sights.ts";
import type { SightsTable } from "#/screens/skills/sights.ts";

/** ✓ or –, with the words a screen reader says for each. */
const Sees = ({ sees }: { sees: boolean }) =>
  sees ? (
    <span className="text-tone-primary-fg inline-flex align-middle">
      <CheckIcon size="xs" />
      <span className="sr-only">Sees it</span>
    </span>
  ) : (
    <span className="text-text-hint">
      <span aria-hidden>–</span>
      <span className="sr-only">Does not see it</span>
    </span>
  );

/** The hover card's body: its title, the table, then what the highlighted rows mean. */
const SightsBody = ({ table }: { table: SightsTable }) => {
  const titleId = useId();
  return (
    <>
      <h2
        id={titleId}
        className="type-secondary text-text-primary m-0 font-medium"
      >
        {table.title}
      </h2>
      <Table aria-labelledby={titleId}>
        <TableHeader>
          <TableRow tone="header">
            <TableHead>Agent</TableHead>
            {table.columns.map((column) => (
              <TableHead key={column.key} align="center">
                {column.heading}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {table.rows.map((row) => (
            <TableRow key={row.key} tone={row.clash ? "attention" : "default"}>
              <TableCell scope="row">
                {row.agents.map((a) => a.name).join(", ")}
              </TableCell>
              {row.sees.map((sees, i) => (
                <TableCell key={table.columns[i]?.key} align="center">
                  <Sees sees={sees} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {table.footer !== undefined && (
        <p className="type-secondary text-text-muted m-0">{table.footer}</p>
      )}
    </>
  );
};

/**
 * The notice while some agent sees more than one skill of the name, an alert: how
 * many skills of the name there are, then Details, which opens the table on hover. When one of
 * them is a copy agentx does not manage beside a skill it does, Remove copy opens the Remove
 * dialog of that copy, and on the copy itself Remove this copy opens the pane's own.
 */
export const SightsNotice = ({
  row,
  sameName,
  configurations,
  onRemoveSelf,
}: {
  row: SkillRow;
  /** The other skills an agent knows by this skill's name. */
  sameName: SkillRow[];
  configurations: Configuration[];
  /** Opens the pane's Remove dialog, for Remove this copy. */
  onRemoveSelf: () => void;
}) => {
  const [copyOpen, setCopyOpen] = useState(false);
  const sights = sightsOf(row, sameName, configurations);
  const clash = clashText(sights);
  if (clash === undefined) {
    return null;
  }
  const table = sightsTable(sights);
  const copy = removableCopy(row, sameName);
  return (
    <Alert tone="attention" aria-label="Skills of the same name">
      <AlertTile tone="attention" />
      <AlertContent>
        <AlertTitle>{clash.title}</AlertTitle>
        <AlertDescription>
          {clash.text}{" "}
          <HoverCard>
            <HoverCardTrigger asChild>
              <span className="underline decoration-dashed underline-offset-2">
                Details
              </span>
            </HoverCardTrigger>
            <HoverCardContent>
              <SightsBody table={table} />
            </HoverCardContent>
          </HoverCard>
        </AlertDescription>
      </AlertContent>
      {copy !== undefined && (
        <AlertAction>
          <Button
            track="skill-notice.remove-copy"
            variant="ghost"
            size="sm"
            onClick={
              copy === row
                ? onRemoveSelf
                : () => {
                    setCopyOpen(true);
                  }
            }
          >
            {copy === row ? "Remove this copy" : "Remove copy"}
          </Button>
          {copy !== row && (
            <RemoveDialog
              row={copy}
              configurations={configurations}
              open={copyOpen}
              onClose={() => {
                setCopyOpen(false);
              }}
            />
          )}
        </AlertAction>
      )}
    </Alert>
  );
};
