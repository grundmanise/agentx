// Which agent the Agents page has open: the one its route names, `/agents/<id>`.
import type { NavigateOptions } from "react-router";

import { navigateTo } from "#/lib/navigate.ts";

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

/** Shows the table alone; with `replace`, in place of an agent that is gone. */
export const closeAgent = (options?: Pick<NavigateOptions, "replace">) => {
  navigateTo(PATH, options);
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
