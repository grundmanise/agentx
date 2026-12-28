// The commands that change an agent's own files, one per change, each with an Undo on its toast
// that runs the opposite one. There is no Undo where the app does not know what was there: a
// credential, which the CLI never prints, and a file that did not exist.
import type {
  AgentEvent,
  AgentOptionValue,
  CliEvent,
  InstructionFile,
} from "#/cli/events.gen.ts";
import { notifyError } from "#/components/toast.tsx";
import type { ToastAction } from "#/components/toast.tsx";
import {
  draftKey,
  draftOf,
  dropDraft,
  setDraft,
} from "#/screens/agents/drafts.ts";
import type { Draft } from "#/screens/agents/drafts.ts";
import { isOpen } from "#/screens/agents/open.ts";
import { HIDDEN, parseText, sameValue } from "#/screens/agents/options.ts";
import { fileName, homeOf, shownPath } from "#/screens/agents/paths.ts";
import { loadAgent } from "#/store/loaders.ts";
import { agentx, problemOf } from "#/store/runner.ts";
import type { CommandOptions } from "#/store/runner.ts";
import { useAppStore } from "#/store/store.ts";
import type { Problem } from "#/store/store.ts";

/** The `base` of a file that is not there, and its text in the history. */
export const ABSENT = "absent";
/** What the history says a file was while it led to the universal instructions. */
export const AS_UNIVERSAL = "universal";

/** The label of the control that changes an option, for `usePending`. */
export const optionLabel = (agent: string, key: string) =>
  `agent ${agent} option ${key}`;
export const fileLabel = (agent: string, path: string) =>
  `agent ${agent} file ${path}`;
export const universalLabel = (agent: string) => `agent ${agent} universal`;

const savedTo = (path: string) =>
  `Saved to ${shownPath(path, homeOf(useAppStore.getState().inventory?.machine.universal))}`;

const agentIn = (events: CliEvent[]) => events.find((e) => e.type === "agent");

const undo = (run: () => Promise<unknown>): ToastAction => ({
  label: "Undo",
  onClick: () => {
    void run();
  },
  track: "agent-toast.undo",
});

/** Runs a change of an agent's files; returns why it failed. */
const change = async (
  args: string[],
  options: CommandOptions
): Promise<Problem | undefined> => {
  const outcome = await agentx(args, options);
  return outcome.exitCode === 0 ? undefined : problemOf(args, outcome);
};

interface Saving {
  /** Whether the toast offers Undo; not for what an Undo itself does. */
  undoable?: boolean;
  /** Whether the control shows a failure itself. */
  ownFailure?: boolean;
}

/** Sets `option` of `agent` to `value`, or takes it out for `undefined`. */
export const saveOption = async (
  agent: string,
  option: AgentOptionValue,
  value?: unknown,
  { undoable = true, ownFailure = false }: Saving = {}
): Promise<Problem | undefined> => {
  const { key, listed, hidden = false, value: old } = option;
  const args =
    value === undefined
      ? ["agent", "unset", agent, key]
      : ["agent", "set", agent, key, ...(listed ? [] : ["--unlisted"])];
  return await change(args, {
    action:
      undoable && !hidden
        ? undo(
            async () =>
              await saveOption(agent, option, old, { undoable: false })
          )
        : undefined,
    label: optionLabel(agent, key),
    ownFailure,
    ...(value === undefined ? {} : { stdin: JSON.stringify(value) }),
    success: (events) => savedTo(agentIn(events)?.config?.path ?? ""),
  });
};

/** Keeps a draft that could not be saved, and says so when its field is no longer there to. */
const keepUnsaved = (
  agent: string,
  name: string,
  { key, draft, problem }: { key: string; draft: Draft; problem: Problem }
) => {
  setDraft(key, { ...draft, problem });
  if (!isOpen(agent)) {
    notifyError({
      ...problem,
      keep: [name],
      message: `${name} was not saved: ${problem.message}`,
    });
  }
};

/**
 * Saves what the user typed for `option`, when it says another value than the file has. A
 * credential's field starts empty, so an empty one keeps the credential. What cannot be saved stays
 * in the field, with why.
 */
export const saveOptionDraft = async (
  agent: string,
  option: AgentOptionValue
) => {
  const key = draftKey(agent, "option", option.key);
  const draft = draftOf(key);
  if (
    draft === undefined ||
    Object.hasOwn(
      useAppStore.getState().pending,
      optionLabel(agent, option.key)
    )
  ) {
    return;
  }
  if (option.value === HIDDEN && draft.text === "") {
    dropDraft(key);
    return;
  }
  const parsed = parseText(option, draft.text);
  if (parsed.problem !== undefined) {
    const problem = { message: parsed.problem };
    keepUnsaved(agent, option.key, { draft, key, problem });
    return;
  }
  const { value } = parsed;
  if (sameValue(value, option.value)) {
    dropDraft(key);
    return;
  }
  const problem = await saveOption(agent, option, value, { ownFailure: true });
  if (problem === undefined) {
    dropDraft(key);
  } else {
    keepUnsaved(agent, option.key, { draft, key, problem });
  }
};

/** Writes `text` in place of the text of `file`, which `base` names. */
export const writeFile = async (
  agent: string,
  file: Pick<InstructionFile, "hash" | "path" | "text">,
  text: string,
  { undoable = true, ownFailure = false }: Saving = {}
): Promise<Problem | undefined> => {
  const { hash: base, path, text: old } = file;
  const args = ["agent", "write", agent, path, "--base", base];
  return await change(args, {
    action: (events) => {
      const written = agentIn(events)?.instructions.find(
        (f) => f.path === path
      );
      return undoable && base !== ABSENT && written !== undefined
        ? undo(
            async () =>
              await writeFile(agent, written, old, { undoable: false })
          )
        : undefined;
    },
    label: fileLabel(agent, path),
    ownFailure,
    stdin: text,
    success: savedTo(path),
  });
};

/**
 * Saves the user's text of `file`. When the file changed since the text was started, the CLI
 * refuses it; the agent is then read again, and the draft says so beside the file's new text.
 */
export const saveFileDraft = async (agent: string, file: InstructionFile) => {
  const key = draftKey(agent, "file", file.path);
  const draft = draftOf(key);
  if (draft === undefined) {
    return;
  }
  const problem = await writeFile(
    agent,
    { ...file, hash: draft.base ?? file.hash },
    draft.text,
    { ownFailure: true }
  );
  if (problem === undefined) {
    dropDraft(key);
    return;
  }
  keepUnsaved(agent, fileName(file.path), { draft, key, problem });
  await loadAgent(agent);
};

/** Makes `agent` read the universal instructions, or stop. */
export const setUniversal = async (
  agent: Pick<AgentEvent, "id" | "name">,
  on: boolean,
  { undoable = true }: Saving = {}
): Promise<Problem | undefined> =>
  await change(["agent", "universal", agent.id, on ? "on" : "off"], {
    action: undoable
      ? undo(async () => await setUniversal(agent, !on, { undoable: false }))
      : undefined,
    label: universalLabel(agent.id),
    success: on
      ? `${agent.name} now reads the universal instructions`
      : `${agent.name} no longer reads the universal instructions`,
  });
