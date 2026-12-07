// The `agentx` command in a terminal, which Settings installs on demand on macOS: the Rust side
// links the CLI inside the app as `/usr/local/bin/agentx`, after macOS's administrator prompt when
// that folder needs it, and removes the link again (`src-tauri/src/cli_command.rs`). Settings
// reads where the command stands each time it shows, and again after Install or Remove; the
// startup checks read it too, to warn about another agentx that comes first on `PATH`. A
// cancelled prompt changes nothing and says nothing. A browser has no app, so none of this runs
// there.
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";

import { notifyFailure } from "#/components/toast.tsx";

/** The first `agentx` on the login shell's `PATH`. */
export interface OnPath {
  /** Its path, with `~` for the home folder. */
  path: string;
  /** Whether it runs the app's own CLI. */
  ours: boolean;
}

/** What the Rust side's `cli_command` answers. */
export interface CliCommand {
  /** Whether the app can install the command: on macOS, once it found its CLI. */
  supported: boolean;
  first: OnPath | null;
  /** Whether the app's link is there, which Remove removes. */
  linked: boolean;
}

/** Where Install puts the link. */
export const LINK = "/usr/local/bin/agentx";

interface CliCommandState {
  command?: CliCommand;
  /** Install or Remove runs. */
  busy: boolean;
}

const useStore = create<CliCommandState>()(() => ({ busy: false }));

/** Where the command stands; undefined until read, and in a browser. */
export const useCliCommand = () => useStore((s) => s.command);

/** Whether Install or Remove runs. */
export const useCliCommandBusy = () => useStore((s) => s.busy);

// How many reads started, so an answer that arrives after a later read's keeps the later one.
let reads = 0;

/** Where the command stands; undefined when the app could not tell, and in a browser. */
export const cliCommand = async (): Promise<CliCommand | undefined> => {
  try {
    return await invoke<CliCommand>("cli_command");
  } catch {
    return undefined;
  }
};

/**
 * The path of another agentx that comes first on `PATH`, where the app can install its own: a
 * terminal runs that one, which the app's updates leave as it is.
 */
export const otherAgentx = (command: CliCommand | undefined) =>
  command?.supported === true && command.first !== null && !command.first.ours
    ? command.first.path
    : undefined;

/** Reads where the command stands into the store. */
export const readCliCommand = async () => {
  reads += 1;
  const read = reads;
  const command = await cliCommand();
  if (read === reads) {
    useStore.setState({ command });
  }
};

const run = async (command: string, failure: string) => {
  if (useStore.getState().busy) {
    return;
  }
  useStore.setState({ busy: true });
  try {
    await invoke(command);
  } catch (error) {
    if (error !== "canceled") {
      notifyFailure(failure);
    }
  }
  await readCliCommand();
  useStore.setState({ busy: false });
};

/** Links the app's CLI as the `agentx` command. */
export const installCliCommand = async () => {
  await run("cli_command_install", "Couldn't install the agentx command");
};

/** Removes the app's link. */
export const removeCliCommand = async () => {
  await run("cli_command_remove", "Couldn't remove the agentx command");
};
