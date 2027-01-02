// The agents an eval can run, as the form and the results name them.
import type {
  Configuration,
  EvalAgentEvent,
  EvalModel,
} from "#/cli/events.gen.ts";
import { useAppStore } from "#/store/store.ts";

/** The names of the agents an eval can run that the inventory may not hold. */
const NAMES: Record<string, string> = {
  "claude-code": "Claude Code",
  codex: "Codex",
};

const noConfigurations: Configuration[] = [];

/** Gives an agent, by its id, as its logo and its name take it. */
export const useAgentOf = () => {
  const configurations = useAppStore(
    (s) => s.inventory?.configurations ?? noConfigurations
  );
  return (id: string) => ({
    client: id,
    name: NAMES[id] ?? configurations.find((c) => c.client === id)?.name ?? id,
  });
};

/** The agent, model and effort of an eval that is not run yet. */
export interface AgentSetup {
  agent: EvalAgentEvent;
  effort: string;
  model: EvalModel;
}

/** What an eval of `agent` is set to: what was picked, else the agent's first model. */
export const setupOf = (
  agents: EvalAgentEvent[],
  picked: { agent?: string; model?: string; effort: string }
): AgentSetup | undefined => {
  const ready = agents.filter((a) => a.models.length > 0);
  const agent = ready.find((a) => a.agent === picked.agent) ?? ready[0];
  const model =
    agent?.models.find((m) => m.id === picked.model) ?? agent?.models[0];
  if (agent === undefined || model === undefined) {
    return undefined;
  }
  return {
    agent,
    effort: model.efforts.includes(picked.effort) ? picked.effort : "",
    model,
  };
};

/** An effort as the app words it: "" is the model's own. */
export const effortLabel = (effort: string) =>
  effort === ""
    ? "Default"
    : `${effort.charAt(0).toUpperCase()}${effort.slice(1)}`;
