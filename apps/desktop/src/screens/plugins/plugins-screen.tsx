import { useState } from "react";

import type { Configuration } from "#/cli/events.gen.ts";
import { useRouteAgent } from "#/lib/agent-route.ts";
import { useOpenedItem } from "#/lib/opened-item.ts";
import { useRouteKey } from "#/lib/route-key.ts";
import { openPlugin } from "#/screens/plugins/open.ts";
import { PluginDetail } from "#/screens/plugins/plugin-detail.tsx";
import { PluginList } from "#/screens/plugins/plugin-list.tsx";
import {
  groupPlugins,
  noPluginFilters,
  projectPlugins,
  twinsOf,
} from "#/screens/plugins/projection.ts";
import type {
  PluginFilters,
  PluginOrder,
  PluginRow,
} from "#/screens/plugins/projection.ts";
import { useAppStore } from "#/store/store.ts";

const noRows: PluginRow[] = [];
const noConfigurations: Configuration[] = [];

/**
 * The Plugins screen: every plugin the agent clients installed, one row per plugin in one agent
 * configuration in one version, grouped by agent in the list on the left, and the open plugin, the
 * one its route names, on the right. Read-only: nothing here installs, removes, enables or disables a plugin, and no
 * control runs a command.
 */
export const PluginsScreen = () => {
  const inventory = useAppStore((s) => s.inventory);
  const rows = inventory === undefined ? noRows : projectPlugins(inventory);
  const all = inventory?.configurations ?? noConfigurations;
  // Only the agent configurations that hold a plugin are groups and filter choices.
  const configurations = all.filter((c) =>
    rows.some((r) => r.configuration === c.id)
  );
  const [filters, setFilters] = useState<PluginFilters>(noPluginFilters);
  useRouteAgent((agent) => {
    setFilters({ ...noPluginFilters, agents: [agent] });
  });
  const [order, setOrder] = useState<PluginOrder>("asc");
  const routeKey = useRouteKey();
  // The agent configurations whose groups are collapsed; every group is open at first.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => new Set<string>()
  );
  const toggleGroup = (id: string) => {
    setCollapsed((was) => {
      const next = new Set(was);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  };
  const groups = groupPlugins(rows, configurations, filters, order);
  // Collapse all collapses every group the filters list; Expand all opens every group.
  const anyOpen = groups.some((g) => !collapsed.has(g.configuration.id));
  const toggleAll = () => {
    setCollapsed(
      anyOpen ? new Set(groups.map((g) => g.configuration.id)) : new Set()
    );
  };
  const shown = groups.flatMap((g) => g.rows);
  // The plugin opened last while the filters show it, else the first one shown.
  const selected = shown.find((r) => r.key === routeKey) ?? shown[0];
  // A plugin the filters hide shows once they are cleared, and one in a collapsed group once its
  // group is open.
  useOpenedItem((key) => {
    const opened = rows.find((r) => r.key === key);
    if (opened === undefined) {
      return;
    }
    if (!shown.includes(opened)) {
      setFilters(noPluginFilters);
    }
    if (collapsed.has(opened.configuration)) {
      toggleGroup(opened.configuration);
    }
  });
  const configuration = configurations.find(
    (c) => c.id === selected?.configuration
  );
  return (
    <div className="flex min-h-0 flex-1">
      <PluginList
        rows={rows}
        groups={groups}
        configurations={configurations}
        filters={filters}
        onFilters={setFilters}
        order={order}
        onOrder={setOrder}
        selectedKey={selected?.key}
        onSelect={(row) => {
          openPlugin(row.key);
        }}
        collapsed={collapsed}
        onToggleGroup={toggleGroup}
        anyOpen={anyOpen}
        onToggleAll={toggleAll}
      />
      <section
        aria-label="Plugin details"
        className="bg-shell-content-bg flex min-w-0 flex-1 flex-col overflow-hidden"
      >
        {selected !== undefined && configuration !== undefined && (
          <PluginDetail
            key={selected.key}
            row={selected}
            configuration={configuration}
            twins={twinsOf(selected, rows)}
            configurations={configurations}
            onSelect={(row) => {
              openPlugin(row.key);
            }}
          />
        )}
      </section>
    </div>
  );
};
