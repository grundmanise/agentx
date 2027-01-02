import type { EvalAgentEvent } from "#/cli/events.gen.ts";
import { AgentLogo } from "#/components/agent-logo.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { Textarea } from "#/components/ui/textarea.tsx";
import { effortLabel, setupOf, useAgentOf } from "#/screens/evals/agents.ts";
import type { AgentSetup } from "#/screens/evals/agents.ts";
import { FolderField } from "#/screens/evals/folder-field.tsx";
import { Field, OptionMenu } from "#/screens/evals/option-menu.tsx";
import { RunsField } from "#/screens/evals/runs-field.tsx";
import { SkillPicker } from "#/screens/evals/skill-picker.tsx";
import {
  changeDraft,
  RUN_LABEL,
  runArgs,
  startEval,
  useEvals,
} from "#/screens/evals/store.ts";
import { usePending } from "#/store/runner.ts";

/** The ids `eval run` takes. */
const idsOf = (setup: AgentSetup | undefined) => ({
  agent: setup?.agent.agent ?? "",
  effort: setup?.effort ?? "",
  model: setup?.model.id ?? "",
});

/** What stands beside Run eval: what it starts, or why it cannot. */
const note = (
  agents: unknown[] | undefined,
  agent: string | undefined,
  busy: boolean
) => {
  if (agents === undefined) {
    return "";
  }
  if (agent === undefined) {
    return "Install the command line tool of Claude Code or Codex to run an eval";
  }
  return busy
    ? "Another eval is running"
    : `Uses the account ${agent} is signed in to`;
};

/** What runs the eval: the agent, its model and effort, and how many times. */
const SetupFields = ({
  agents,
  setup,
  runs,
}: {
  agents: EvalAgentEvent[];
  /** Undefined while no agent can run. */
  setup: AgentSetup | undefined;
  runs: number;
}) => {
  const agentOf = useAgentOf();
  const ids = idsOf(setup);
  const models = setup?.agent.models ?? [];
  const efforts = setup?.model.efforts ?? [];
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-6">
      <OptionMenu
        label="Agent"
        track="evals.agent"
        value={ids.agent}
        disabled={agents.length === 0}
        options={agents.map(({ agent, models: known }) => ({
          icon: <AgentLogo client={agentOf(agent)} size={20} decorative />,
          label: agentOf(agent).name,
          value: agent,
          ...(known.length === 0
            ? { reason: "Command line tool not installed" }
            : {}),
        }))}
        onPick={(agent) => {
          changeDraft({ agent, effort: "", model: undefined });
        }}
      />
      <OptionMenu
        label="Model"
        track="evals.model"
        value={ids.model}
        disabled={setup === undefined}
        options={models.map(({ id, label }) => ({
          label,
          value: id,
        }))}
        onPick={(model) => {
          changeDraft({ model });
        }}
      />
      <OptionMenu
        label="Effort"
        track="evals.effort"
        value={ids.effort}
        disabled={efforts.length === 0}
        options={["", ...efforts].map((effort) => ({
          label: effortLabel(effort),
          value: effort,
        }))}
        onPick={(effort) => {
          changeDraft({ effort });
        }}
      />
      <RunsField
        runs={runs}
        setup={ids}
        disabled={setup === undefined}
        onChange={(picked) => {
          changeDraft({ runs: picked });
        }}
      />
    </div>
  );
};

/** The form of a new eval. What it holds stays while another eval or screen shows. */
export const NewEval = () => {
  const draft = useEvals((s) => s.draft);
  const agents = useEvals((s) => s.agents);
  const busy = usePending(RUN_LABEL);
  const starting = useEvals((s) => s.running) === undefined && busy;
  const agentOf = useAgentOf();
  const setup = setupOf(agents ?? [], draft);
  const { skill } = draft;
  const ids = idsOf(setup);
  return (
    <div className="max-w-eval-form flex flex-col gap-6">
      <h2 className="type-skill-name text-text-primary m-0">New eval</h2>
      <Field label="Skill">
        <SkillPicker
          value={skill}
          onPick={(picked) => {
            changeDraft({ skill: picked });
          }}
        />
      </Field>
      <Field label="Prompt">
        <Textarea
          kind="prose"
          aria-label="Prompt"
          rows={3}
          placeholder="A task this skill should help with"
          value={draft.prompt}
          onChange={(e) => {
            changeDraft({ prompt: e.target.value });
          }}
        />
      </Field>
      <Field label="Checks" aside="(optional)">
        <Textarea
          kind="prose"
          aria-label="Checks"
          rows={4}
          placeholder="What a good answer has, one per line"
          value={draft.checks}
          onChange={(e) => {
            changeDraft({ checks: e.target.value });
          }}
        />
      </Field>
      <SetupFields agents={agents ?? []} setup={setup} runs={draft.runs} />
      <FolderField
        folder={draft.folder}
        onChange={(folder) => {
          changeDraft({ folder });
        }}
      />
      <div className="flex items-center gap-4">
        <Button
          variant="primary"
          track="evals.run"
          aria-busy={starting}
          disabled={
            busy ||
            setup === undefined ||
            skill === undefined ||
            draft.prompt.trim() === ""
          }
          onClick={() => {
            if (skill !== undefined) {
              void startEval(runArgs({ ...draft, skill }, ids), skill.name);
            }
          }}
        >
          {starting && <Spinner />}
          Run eval
        </Button>
        <span className="type-secondary text-text-muted">
          {note(
            agents,
            setup === undefined ? undefined : agentOf(ids.agent).name,
            busy && !starting
          )}
        </span>
      </div>
    </div>
  );
};
