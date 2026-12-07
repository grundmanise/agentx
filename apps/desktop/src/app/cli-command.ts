// The `agentx` command in a terminal, which Settings installs on demand on macOS: the Rust side
// links the CLI inside the app as `~/.local/bin/agentx`, puts that folder on the login shell's
// `PATH` when it is not there, and removes the link again (`src-tauri/src/cli_command.rs`).
// Settings reads where the command stands each time it shows, and again after Install or Remove.
// A browser has no app, so none of this runs there.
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
export const LINK = "~/.local/bin/agentx";

interface CliCommandState {
  command?: CliCommand;
  /** Install or Remove runs. */
  busy: boolean;
  /** Install put the link's folder on `PATH`, which only a new terminal window sees. */
  pathAdded: boolean;
}

const useStore = create<CliCommandState>()(() => ({
  busy: false,
  pathAdded: false,
}));

/** Where the command stands; undefined until read, and in a browser. */
export const useCliCommand = () => useStore((s) => s.command);

/** Whether Install or Remove runs. */
export const useCliCommandBusy = () => useStore((s) => s.busy);

/** Whether Install put the link's folder on `PATH`. */
export const useCliCommandPathAdded = () => useStore((s) => s.pathAdded);

// How many reads started, so an answer that arrives after a later read's keeps the later one.
let reads = 0;

/** Reads where the command stands into the store. */
export const readCliCommand = async () => {
  reads += 1;
  const read = reads;
  let command: CliCommand | undefined;
  try {
    command = await invoke<CliCommand>("cli_command");
  } catch {
    command = undefined;
  }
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
    const pathAdded = await invoke<boolean | null>(command);
    useStore.setState({ pathAdded: pathAdded === true });
  } catch {
    notifyFailure(failure);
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
