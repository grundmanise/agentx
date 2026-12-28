// What the store holds of each agent's own files: the `agent` event of the last command that read or
// changed them. A read that started before a change was applied may be older than the change, so it
// is dropped: the inventory that follows a change reads the open agent again.
import type { AgentEvent, CliEvent } from "#/cli/events.gen.ts";
import { useAppStore } from "#/store/store.ts";
import type { AgentRead, AppState, Problem } from "#/store/store.ts";

let clock = 0;
/** When a change of each agent was last applied, by configuration id. */
const changed = new Map<string, number>();

/** When a command started, for `keepAgents`. */
export const agentClock = () => {
  clock += 1;
  return clock;
};

/** `reads` with `event`'s own reading of the universal instructions in each list of readers. */
const withReader = (
  reads: AppState["agentReads"],
  { id, universal }: AgentEvent
): AppState["agentReads"] =>
  universal === null
    ? reads
    : Object.fromEntries(
        Object.entries(reads).map(([key, read]) => [
          key,
          read.event?.readers.some((r) => r.id === id) === true
            ? {
                ...read,
                event: {
                  ...read.event,
                  readers: read.event.readers.map((r) =>
                    r.id === id ? { ...r, universal } : r
                  ),
                },
              }
            : read,
        ])
      );

/** Puts the `agent` events of a command that started at `startedAt` in the store. */
export const keepAgents = (
  events: readonly CliEvent[],
  { startedAt, read }: { startedAt: number; read: boolean }
) => {
  for (const event of events) {
    if (event.type !== "agent") {
      continue;
    }
    if (!read) {
      changed.set(event.id, agentClock());
    } else if ((changed.get(event.id) ?? 0) > startedAt) {
      continue;
    }
    useAppStore.setState(({ agentReads }) => {
      const held = agentReads[event.id];
      if (
        held?.problem === undefined &&
        JSON.stringify(held?.event) === JSON.stringify(event)
      ) {
        return {};
      }
      const next = { ...agentReads, [event.id]: { event } };
      return { agentReads: read ? next : withReader(next, event) };
    });
  }
};

/** Keeps why the last read of `id` failed, with what the one before it said. */
export const keepAgentProblem = (id: string, problem: Problem) => {
  useAppStore.setState(({ agentReads }) => {
    const held: AgentRead = { ...agentReads[id], problem };
    return { agentReads: { ...agentReads, [id]: held } };
  });
};
