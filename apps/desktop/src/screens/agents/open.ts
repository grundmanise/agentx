// Which agent the Agents page has open: the one its route names, `/agents/<id>`.
import type { Configuration } from "#/cli/events.gen.ts";
import { byPopularity } from "#/lib/agent-popularity.ts";
import { navigateTo } from "#/lib/navigate.ts";
import { UNIVERSAL } from "#/screens/skills/sightings.ts";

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

/** The agents in the order of the table until it is sorted: Universal, then the most used first. */
export const inOrder = (configurations: readonly Configuration[]) => {
  const others = configurations.filter((c) => c.id !== UNIVERSAL);
  others.sort(byPopularity);
  return [...configurations.filter((c) => c.id === UNIVERSAL), ...others];
};

/** The agent `by` rows from `id` in the table, `order` by their ids; undefined past either end. */
export const besideAgent = (
  order: readonly string[],
  id: string | undefined,
  by: -1 | 1
) => {
  const at = id === undefined ? -1 : order.indexOf(id);
  return at === -1 ? undefined : order[at + by];
};

/** Whether the page has `id` open now. */
export const isOpen = (id: string) =>
  location.hash === `#${PATH}/${encodeURIComponent(id)}`;

/** Opens the agent `by` rows from the one that is open when this is called. */
export const stepAgent = (order: readonly string[], by: -1 | 1) => {
  const to = besideAgent(order, order.find(isOpen), by);
  if (to !== undefined) {
    openAgent(to);
  }
};
