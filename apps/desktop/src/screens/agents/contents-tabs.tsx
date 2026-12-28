// The Skills, MCP servers and Plugins tabs: what the agent has of each, as it alone has it, in a
// table. Read-only: a row opens the skill, the server or the plugin on its own screen.
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ReactNode } from "react";

import type { Configuration, InventoryEvent } from "#/cli/events.gen.ts";
import { InlineMarkdown } from "#/components/inline-markdown.tsx";
import { RowButton } from "#/components/row-button.tsx";
import { SortHead } from "#/components/sort-head.tsx";
import { Badge } from "#/components/ui/badge.tsx";
import { escapeControls } from "#/lib/control-chars.ts";
import { sortRows, useTableSort } from "#/lib/table-sort.ts";
import type { Column } from "#/lib/table-sort.ts";
import { noneText, serversOf, skillsOf } from "#/screens/agents/counts.ts";
import { EmptyTab } from "#/screens/agents/empty-tab.tsx";
import { Pane } from "#/screens/agents/pane.tsx";
import { PlacementControl } from "#/screens/agents/placement-control.tsx";
import { openPlugin } from "#/screens/plugins/open.ts";
import { PluginTile } from "#/screens/plugins/plugin-tile.tsx";
import {
  contentsOf,
  projectPlugins,
  shortVersion,
} from "#/screens/plugins/projection.ts";
import type { PluginRow } from "#/screens/plugins/projection.ts";
import { openServer } from "#/screens/servers/open.ts";
import type { ServerRow } from "#/screens/servers/projection.ts";
import { ServerCells, Tools } from "#/screens/servers/server-row.tsx";
import { openSkill } from "#/screens/skills/open.ts";
import { groupName } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { seesUniversal } from "#/screens/skills/sightings.ts";

const gridVariants = cva("grid items-center gap-x-5 px-3", {
  variants: {
    of: {
      plugins: "grid-cols-agent-plugin",
      servers: "grid-cols-agent-server",
      skills: "grid-cols-agent-skill",
    },
  },
});

interface Kind {
  of: NonNullable<VariantProps<typeof gridVariants>["of"]>;
}

/**
 * The table of a tab, its captions over the rows, which scroll, sorted by its first column until
 * another is picked; or that there is nothing.
 */
const Contents = <Row,>({
  of,
  label,
  columns,
  rows,
  empty,
  children,
}: Kind & {
  label: string;
  columns: [Column<Row>, ...Column<Row>[]];
  rows: Row[];
  /** What it says with no rows. */
  empty: string;
  children: (row: Row) => ReactNode;
}) => {
  const { sort, onSort } = useTableSort(`agent ${of}`, {
    column: columns[0].title,
    down: false,
  });
  if (rows.length === 0) {
    return <EmptyTab tab={of} title={empty} />;
  }
  return (
    <Pane>
      <table
        aria-label={label}
        className="flex border-separate border-spacing-0 flex-col"
      >
        <thead className="bg-sheet-bg sticky top-0 z-10 flex flex-col">
          <tr
            className={`border-shell-divider border-b py-2 ${gridVariants({ of })}`}
          >
            {columns.map((column) => (
              <th key={column.title} scope="col" className="flex min-w-0 p-0">
                <SortHead
                  column={column}
                  sort={sort}
                  onSort={onSort}
                  track={`agents.sort-${of}`}
                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-shell-divider flex flex-col divide-y">
          {sortRows(rows, columns, sort).map(children)}
        </tbody>
      </table>
    </Pane>
  );
};

/** A row that opens what it shows: `name` is the button whose hit area covers the row. */
const ContentsRow = ({
  of,
  name,
  track,
  onOpen,
  children,
}: Kind & {
  name: string;
  track: string;
  onOpen: () => void;
  children: (name: ReactNode) => ReactNode;
}) => (
  <tr
    aria-label={name}
    className={`type-secondary text-text-hint hover:bg-table-row-hover relative py-2.5 ${gridVariants({ of })}`}
  >
    {children(
      <RowButton
        name={name}
        current={false}
        ring
        track={track}
        onClick={onOpen}
      />
    )}
  </tr>
);

/** Where a skill comes from: its plugin, or its group on the Skills screen. */
const originOf = (row: SkillRow) =>
  row.plugin === undefined ? groupName(row.group) : `${row.plugin.name} plugin`;

const skillColumns: [Column<SkillRow>, ...Column<SkillRow>[]] = [
  { by: (row) => row.name, title: "Skill" },
  { by: (row) => row.description, title: "Description" },
  { by: originOf, title: "From" },
];

export const SkillsTab = ({
  c,
  skills,
}: {
  c: Configuration;
  skills: SkillRow[];
}) => (
  <div className="flex min-h-0 flex-1 flex-col gap-3">
    {!seesUniversal(c) && <PlacementControl c={c} />}
    <Contents
      of="skills"
      label="Skills"
      columns={skillColumns}
      rows={skillsOf(skills, c)}
      empty="No skills"
    >
      {(row) => (
        <ContentsRow
          key={row.key}
          of="skills"
          name={escapeControls(row.name)}
          track="agents.skill-open"
          onOpen={() => {
            openSkill(row.key);
          }}
        >
          {(name) => (
            <>
              <td className="flex min-w-0 p-0">{name}</td>
              <td className="truncate p-0">
                <InlineMarkdown text={row.description} />
              </td>
              <td className="truncate p-0">{originOf(row)}</td>
            </>
          )}
        </ContentsRow>
      )}
    </Contents>
  </div>
);

const serverColumns: [Column<ServerRow>, ...Column<ServerRow>[]] = [
  { by: (row) => row.name, title: "Server" },
  { by: (row) => row.transports.join(" "), title: "Transport" },
  {
    by: (row) => (row.turnedOff ? undefined : row.tools),
    down: true,
    title: "Tools",
  },
];

export const ServersTab = ({
  c,
  inventory,
}: {
  c: Configuration;
  inventory: InventoryEvent;
}) => (
  <Contents
    of="servers"
    label="MCP servers"
    columns={serverColumns}
    rows={serversOf(inventory, c)}
    empty={noneText(c, "servers")}
  >
    {(row) => (
      <ContentsRow
        key={row.key}
        of="servers"
        name={row.name}
        track="agents.server-open"
        onOpen={() => {
          openServer(row.key);
        }}
      >
        {(name) => (
          <>
            <ServerCells row={row} name={name} />
            {row.turnedOff ? (
              <td className="text-text-muted p-0">Turned off</td>
            ) : (
              <Tools row={row} />
            )}
          </>
        )}
      </ContentsRow>
    )}
  </Contents>
);

const pluginColumns: [Column<PluginRow>, ...Column<PluginRow>[]] = [
  { by: (row) => row.name, title: "Plugin" },
  { by: contentsOf, title: "Contents" },
  { by: (row) => shortVersion(row.version), title: "Version" },
];

export const PluginsTab = ({
  c,
  inventory,
}: {
  c: Configuration;
  inventory: InventoryEvent;
}) => (
  <Contents
    of="plugins"
    label="Plugins"
    columns={pluginColumns}
    rows={projectPlugins(inventory).filter((row) => row.configuration === c.id)}
    empty={noneText(c, "plugins")}
  >
    {(row) => (
      <ContentsRow
        key={row.key}
        of="plugins"
        name={row.name}
        track="agents.plugin-open"
        onOpen={() => {
          openPlugin(row.key);
        }}
      >
        {(name) => (
          <>
            <td className="flex min-w-0 items-center gap-3 p-0">
              <PluginTile name={row.name} icon={row.icon} size="row" />
              {name}
              {row.disabled && <Badge tone="disabled">Disabled</Badge>}
            </td>
            <td className="truncate p-0">{contentsOf(row)}</td>
            <td className="type-technical-sm truncate p-0">
              {shortVersion(row.version)}
            </td>
          </>
        )}
      </ContentsRow>
    )}
  </Contents>
);
