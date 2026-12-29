// The Agents page (DESIGN.md §6 "Agents table"): every agent configuration the scan detected, one
// row each. A row opens the agent beside the table, where its options and its instructions are
// edited (`agent-sheet.tsx`); the route names the open agent, `/agents/<id>`. The tab it shows
// belongs to the page and not to the agent, so it stays while the user goes from one agent to the
// next.
import { useState } from "react";

import type { Configuration } from "#/cli/events.gen.ts";
import { SortHead } from "#/components/sort-head.tsx";
import { byPopularity } from "#/lib/agent-popularity.ts";
import { useNow } from "#/lib/now.ts";
import { useRouteKey } from "#/lib/route-key.ts";
import { sortRows, useTableSort } from "#/lib/table-sort.ts";
import type { Column, Sort } from "#/lib/table-sort.ts";
import { AgentRow } from "#/screens/agents/agent-row.tsx";
import { AgentSheet } from "#/screens/agents/agent-sheet.tsx";
import {
  countsOf,
  instructionsCell,
  totalOf,
} from "#/screens/agents/counts.ts";
import type { Counts } from "#/screens/agents/counts.ts";
import { openAgent } from "#/screens/agents/open.ts";
import type { AgentTab } from "#/screens/agents/open.ts";
import { projectRows } from "#/screens/skills/projection.ts";
import { UNIVERSAL } from "#/screens/skills/sightings.ts";
import { useAppStore } from "#/store/store.ts";

interface Row {
  c: Configuration;
  counts: Counts;
}

/** What a dash sorts as: less than none. */
const DASH = -1;

const columns: Column<Row>[] = [
  { by: ({ c }) => c.name, title: "Agent" },
  { by: ({ counts }) => counts.skills, down: true, title: "Skills" },
  { by: ({ counts }) => counts.servers ?? DASH, down: true, title: "MCPs" },
  { by: ({ counts }) => counts.plugins ?? DASH, down: true, title: "Plugins" },
  {
    by: ({ c }) => {
      const { text } = instructionsCell(c);
      return text === "–" ? undefined : text;
    },
    title: "Instructions",
  },
  {
    by: ({ c: { files } }) => {
      if (!files) {
        return DASH;
      }
      return files.last_change ? Date.parse(files.last_change.at) : 0;
    },
    down: true,
    title: "Last change",
  },
];

/** The rows sorted, the most used agent first until they are; Universal leads the ones it ties with. */
const arranged = (rows: Row[], sort: Sort | undefined) => {
  const byUse = [...rows];
  byUse.sort(
    (a, b) =>
      totalOf(b.counts) - totalOf(a.counts) ||
      Number(b.c.id === UNIVERSAL) - Number(a.c.id === UNIVERSAL) ||
      byPopularity(a.c, b.c)
  );
  return sortRows(byUse, columns, sort);
};

export const AgentsScreen = () => {
  const inventory = useAppStore((s) => s.inventory);
  const id = useRouteKey();
  const [tab, setTab] = useState<AgentTab>("skills");
  const now = useNow();
  const { sort, onSort } = useTableSort("agents");
  const skills = inventory === undefined ? [] : projectRows({ inventory });
  const agents =
    inventory === undefined
      ? []
      : arranged(
          inventory.configurations.map((c) => ({
            c,
            counts: countsOf(inventory, skills, c),
          })),
          sort
        );
  const open = agents.find(({ c }) => c.id === id)?.c;
  return (
    <div className="px-page pb-page gap-page-title flex h-full min-h-0 flex-col overflow-auto">
      <div className="pt-page-top flex items-baseline gap-3">
        <h1 className="type-page-title text-text-primary m-0">Agents</h1>
        {agents.length > 0 && (
          <span className="type-technical text-text-caption">
            {agents.length}
          </span>
        )}
      </div>
      {inventory !== undefined &&
        (agents.length === 0 ? (
          <p className="type-secondary text-text-hint m-0">
            No agent configurations detected on this machine
          </p>
        ) : (
          <table
            aria-label="Agents"
            className="-mx-4 flex border-separate border-spacing-0 flex-col"
          >
            <thead className="bg-shell-content-bg sticky top-0 z-10 flex flex-col">
              <tr className="grid-cols-agent h-table-header px-table-row border-shell-divider grid items-center gap-x-4 border-b">
                {columns.map((column) => (
                  <th
                    key={column.title}
                    scope="col"
                    className="flex min-w-0 p-0"
                  >
                    <SortHead
                      column={column}
                      sort={sort}
                      onSort={onSort}
                      track="agents.sort"
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-shell-divider flex flex-col divide-y">
              {agents.map(({ c, counts }) => (
                <AgentRow
                  key={c.id}
                  c={c}
                  counts={counts}
                  now={now}
                  open={c === open}
                  onOpen={(at) => {
                    if (at !== undefined) {
                      setTab(at);
                    }
                    openAgent(c.id);
                  }}
                />
              ))}
            </tbody>
          </table>
        ))}
      <AgentSheet
        c={open}
        order={agents.map(({ c }) => c.id)}
        inventory={inventory}
        skills={skills}
        now={now}
        tab={tab}
        onTab={setTab}
      />
    </div>
  );
};
