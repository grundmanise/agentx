// The Agents page (DESIGN.md §6 "Agents table"): every agent configuration the scan detected, one
// row each, Universal first. A row opens the agent beside the table, where its options and its
// instructions are edited (`agent-sheet.tsx`); the route names the open agent, `/agents/<id>`. The
// tab it shows belongs to the page and not to the agent, so it stays while the user goes from one
// agent to the next.
import { useState } from "react";

import { useNow } from "#/lib/now.ts";
import { useRouteKey } from "#/lib/route-key.ts";
import { AgentRow } from "#/screens/agents/agent-row.tsx";
import { AgentSheet } from "#/screens/agents/agent-sheet.tsx";
import { countsOf } from "#/screens/agents/counts.ts";
import { inOrder, openAgent } from "#/screens/agents/open.ts";
import type { AgentTab } from "#/screens/agents/open.ts";
import { projectRows } from "#/screens/skills/projection.ts";
import { useAppStore } from "#/store/store.ts";

const columns = [
  "Agent",
  "Skills",
  "Servers",
  "Plugins",
  "Instructions",
  "Config",
  "Last change",
];

export const AgentsScreen = () => {
  const inventory = useAppStore((s) => s.inventory);
  const id = useRouteKey();
  const [tab, setTab] = useState<AgentTab>("skills");
  const now = useNow();
  const agents = inOrder(inventory?.configurations ?? []);
  const open = agents.find((c) => c.id === id);
  const skills = inventory === undefined ? [] : projectRows({ inventory });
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
                    key={column}
                    scope="col"
                    className="type-table-header text-table-header-text p-0 text-left"
                  >
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-shell-divider flex flex-col divide-y">
              {agents.map((c) => (
                <AgentRow
                  key={c.id}
                  c={c}
                  counts={countsOf(inventory, skills, c)}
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
        inventory={inventory}
        skills={skills}
        now={now}
        tab={tab}
        onTab={setTab}
      />
    </div>
  );
};
