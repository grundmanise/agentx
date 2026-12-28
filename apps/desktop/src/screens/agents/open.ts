// Which agent the Agents page has open: the one its route names, `/agents/<id>`.
import type { Configuration } from "#/cli/events.gen.ts";
import { byPopularity } from "#/lib/agent-popularity.ts";
import { navigateTo } from "#/lib/navigate.ts";
import { UNIVERSAL } from "#/screens/skills/sightings.ts";
import { useAppStore } from "#/store/store.ts";

const PATH = "/agents";

export type AgentTab =
  | "config"
  | "history"
  | "instructions"
  | "plugins"
  | "servers"
  | "skills";

export const openAgent = (id: string) => {
  navigateTo(`${PATH}/${encodeURIComponent(id)}`);
};

export const closeAgent = () => {
  navigateTo(PATH);
};

/** The agents in the order of the table: Universal, then the most used first. */
export const inOrder = (configurations: readonly Configuration[]) => {
  const others = configurations.filter((c) => c.id !== UNIVERSAL);
  others.sort(byPopularity);
  return [...configurations.filter((c) => c.id === UNIVERSAL), ...others];
};

/** The agent `by` rows from `id` in the table; undefined past either end. */
export const besideAgent = (
  configurations: readonly Configuration[],
  id: string,
  by: -1 | 1
) => {
  const order = inOrder(configurations);
  const at = order.findIndex((c) => c.id === id);
  return at === -1 ? undefined : order[at + by]?.id;
};

/** Whether the page has `id` open now. */
export const isOpen = (id: string) =>
  location.hash === `#${PATH}/${encodeURIComponent(id)}`;

/** Opens the agent `by` rows from the open one, as both are when this is called. */
export const stepAgent = (by: -1 | 1) => {
  const configurations = useAppStore.getState().inventory?.configurations;
  const open = configurations?.find((c) => isOpen(c.id));
  if (configurations === undefined || open === undefined) {
    return;
  }
  const to = besideAgent(configurations, open.id, by);
  if (to !== undefined) {
    openAgent(to);
  }
};
