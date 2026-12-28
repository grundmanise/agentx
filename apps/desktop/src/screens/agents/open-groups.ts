// The groups of options that are open on the Config tab, per agent. They are kept in memory, so
// that a group is still open after another tab, agent or screen.
import { create } from "zustand";

const useOpen = create<Record<string, string[]>>(() => ({}));

const none: string[] = [];

/** The open groups of `agent`, by `pathKey`. */
export const useOpenGroups = (agent: string) =>
  useOpen((open) => open[agent] ?? none);

export const setGroupOpen = (agent: string, group: string, on: boolean) => {
  useOpen.setState((open) => {
    const others = (open[agent] ?? none).filter((key) => key !== group);
    return { [agent]: on ? [...others, group] : others };
  });
};
