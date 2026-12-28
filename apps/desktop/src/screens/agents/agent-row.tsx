import { useRef } from "react";
import type { ReactNode } from "react";

import type { Configuration, InventoryEvent } from "#/cli/events.gen.ts";
import { AgentLogo } from "#/components/agent-logo.tsx";
import { RowButton } from "#/components/row-button.tsx";
import { SelectableLink } from "#/components/selectable-link.tsx";
import { Button } from "#/components/ui/button.tsx";
import { openForAgent } from "#/lib/agent-route.ts";
import { useOnNewKey } from "#/lib/new-key.ts";
import { plural } from "#/lib/plural.ts";
import { cn } from "#/lib/utils.ts";
import {
  configCell,
  countsOf,
  instructionsCell,
} from "#/screens/agents/counts.ts";
import type { FilesCell } from "#/screens/agents/counts.ts";
import type { AgentTab } from "#/screens/agents/open.ts";
import { useShownPath } from "#/screens/agents/paths.ts";
import { RemoveButton } from "#/screens/agents/remove.tsx";
import { LastChange } from "#/screens/agents/who.tsx";
import { seesUniversal, UNIVERSAL } from "#/screens/skills/sightings.ts";

/** What the counts of an agent count, and the screen each opens. */
export const countKinds = [
  { kind: "skills", noun: "skill", path: "/skills" },
  { kind: "servers", noun: "server", path: "/servers" },
  { kind: "plugins", noun: "plugin", path: "/plugins" },
] as const;

/**
 * A count that opens its screen filtered to the agent, unless it is 0. The Skills screen has one
 * filter for the agents that read Universal's folder: Universal.
 */
export const CountLink = ({
  c,
  n,
  kind,
  words = false,
}: {
  c: Configuration;
  n: number;
  kind: (typeof countKinds)[number];
  /** Shows "3 skills" and not the number alone. */
  words?: boolean;
}) => {
  const full = plural(n, kind.noun);
  const text = words ? full : String(n);
  if (n === 0) {
    return <span>{text}</span>;
  }
  return (
    <SelectableLink
      track={`agents.open-${kind.kind}`}
      href={`#${kind.path}`}
      title={words ? undefined : full}
      tone="inherit"
      onOpen={() => {
        openForAgent(
          kind.path,
          kind.kind === "skills" && seesUniversal(c) ? UNIVERSAL : c.id
        );
      }}
    >
      {text}
    </SelectableLink>
  );
};

/** A cell that opens the agent at the tab with what it says. */
const OpenCell = ({
  label,
  title,
  onOpen,
  children,
  track,
}: {
  label: string;
  title?: string;
  onOpen: () => void;
  children: ReactNode;
  track: string;
}) => (
  <td className="relative flex min-w-0 p-0">
    <Button
      variant="link"
      size="cell"
      track={track}
      aria-label={label}
      title={title}
      onClick={onOpen}
    >
      {children}
    </Button>
  </td>
);

/** The Instructions or the Config of an agent: a control only where there is something to open. */
const FilesOf = ({
  cell,
  ...open
}: {
  cell: FilesCell;
  label: string;
  onOpen: () => void;
  track: string;
}) =>
  cell.own ? (
    <OpenCell
      {...open}
      label={`${open.label}: ${cell.title === undefined ? cell.text : `${cell.text} ${cell.title}`}`}
      title={cell.title}
    >
      <span className="type-secondary truncate font-normal">{cell.text}</span>
    </OpenCell>
  ) : (
    <td className="text-text-caption truncate p-0">{cell.text}</td>
  );

/**
 * One agent in the table (DESIGN.md §6 "Agents table"). A click anywhere on the row, or Enter on
 * the agent's name, opens the agent beside the table; the open agent's row is marked and in view.
 */
export const AgentRow = ({
  c,
  inventory,
  now,
  open,
  onOpen,
}: {
  c: Configuration;
  inventory: InventoryEvent;
  now: number;
  open: boolean;
  /** Opens the agent, at `tab` when the click names one. */
  onOpen: (tab?: AgentTab) => void;
}) => {
  const row = useRef<HTMLTableRowElement>(null);
  const shown = useShownPath();
  const counts = countsOf(inventory, c);
  const last = c.files?.last_change ?? undefined;
  useOnNewKey(open ? c.id : undefined, () => {
    row.current?.scrollIntoView({ block: "nearest" });
  });
  return (
    <tr
      ref={row}
      aria-label={c.name}
      data-agent={c.id}
      className={cn(
        "group/row grid-cols-agent px-table-row type-secondary text-text-hint hover:bg-table-row-hover relative grid cursor-pointer scroll-mt-10 items-center gap-x-4 py-3",
        open &&
          "bg-table-row-hover before:bg-row-selected-bar before:absolute before:inset-y-0 before:left-0 before:w-0.5"
      )}
    >
      <td className="flex min-w-0 items-center gap-3.5 p-0">
        <AgentLogo client={c} size={28} tooltip={false} decorative />
        <span className="flex min-w-0 flex-col items-start gap-0.5">
          <RowButton
            name={c.name}
            current={open}
            ring
            track="agents.open"
            onClick={() => {
              onOpen();
            }}
          />
          <span
            title={c.path}
            className="type-technical-sm text-text-caption max-w-full truncate"
          >
            {shown(c.path)}
          </span>
        </span>
      </td>
      {countKinds.map((kind) => {
        const n = counts[kind.kind];
        return (
          <td key={kind.kind} className="p-0">
            {n === undefined ? (
              <span className="text-text-caption">–</span>
            ) : (
              <span className="relative">
                <CountLink c={c} n={n} kind={kind} />
              </span>
            )}
          </td>
        );
      })}
      <FilesOf
        cell={instructionsCell(c)}
        label={`Instructions of ${c.name}`}
        track="agents.open-instructions"
        onOpen={() => {
          onOpen("instructions");
        }}
      />
      <FilesOf
        cell={configCell(c)}
        label={`Config of ${c.name}`}
        track="agents.open-config"
        onOpen={() => {
          onOpen("config");
        }}
      />
      {last === undefined ? (
        <td className="text-text-caption truncate p-0">
          {c.files ? "No changes yet" : "–"}
        </td>
      ) : (
        <OpenCell
          label={`History of ${c.name}`}
          track="agents.open-history"
          onOpen={() => {
            onOpen("history");
          }}
        >
          <LastChange change={last} now={now} />
        </OpenCell>
      )}
      <td className="relative flex justify-end p-0 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100">
        {c.id !== UNIVERSAL && <RemoveButton c={c} size="target" />}
      </td>
    </tr>
  );
};
