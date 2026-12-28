// The editor the app opens files in (ADR 0013): the one way a screen saves the Editor preference
// and opens a file or a folder, always through the Rust side's `editor_open`. It takes only the
// path, opens it with the editor the preferences hold, and runs no shell. It refuses a path outside
// agentx home, unless the CLI says that a skill or a plugin is there or, with an agent, that the
// file is one of that agent's. The preference is
// the app's own, in its config directory, never a machine setting: it comes with the app's
// settings (`app-settings.ts`), as the editors found on this machine do. A browser can open no
// editor and keeps no preferences, so there opening a path copies it, and saving the editor
// says it can't. Screens call this and never the command, and the tests' mocked CLI answers every
// call.
import { invoke } from "@tauri-apps/api/core";

import { notifyFailure } from "#/components/toast.tsx";
import { appSettings, savePreference } from "#/lib/app-settings.ts";
import { inApp } from "#/lib/platform.ts";
import { copyPathInstead, revealInFinder, showInLabel } from "#/lib/reveal.ts";

/** The editor files open in, as the app's preferences keep it. */
export type EditorChoice =
  | { kind: "system" }
  /** An editor the app found on this machine, by its id; `name` is shown when it is gone. */
  | { kind: "app"; id: string; name: string }
  /** A command line; the file's path is added as its last argument. */
  | { kind: "custom"; command: string };

/** An editor the app found on this machine. */
export interface DetectedEditor {
  id: string;
  name: string;
}

/** Saves the editor the user chose. False when it could not be saved, which a toast says. */
export const saveEditor = async (editor: EditorChoice): Promise<boolean> => {
  if (!inApp) {
    notifyFailure("Couldn't save the editor. A browser can't keep it");
    return false;
  }
  try {
    await savePreference("editor", editor);
    return true;
  } catch {
    notifyFailure("Couldn't save the editor");
    return false;
  }
};

/** Saves whether the editor opens a skill once the app creates it. False when it could not be saved, which a toast says. */
export const saveOpenAfterCreate = async (on: boolean): Promise<boolean> => {
  if (!inApp) {
    notifyFailure("Couldn't save the setting. A browser can't keep it");
    return false;
  }
  try {
    await savePreference("open_after_create", on);
    return true;
  } catch {
    notifyFailure("Couldn't save the setting");
    return false;
  }
};

const BLANKS = /\s+/u;

/** How a sentence names `editor`: the app's name, a command's program, or the default app. */
export const editorName = (editor: EditorChoice): string => {
  switch (editor.kind) {
    case "app": {
      return editor.name;
    }
    case "custom": {
      const [program = ""] = editor.command.trim().split(BLANKS);
      const name = program.split("/").at(-1) ?? "";
      return name === "" ? "your command" : name;
    }
    case "system": {
      return "the default app";
    }
    default: {
      return "the default app";
    }
  }
};

const fileName = (path: string) => path.split("/").at(-1) ?? path;

/**
 * Opens the file or folder at `absolutePath` in the editor the user chose: one of agentx home, of
 * a skill or of a plugin, or, with `agent`, a configuration id, a file that agent is set up with.
 * When it cannot be opened, a toast says so and offers to show it in Finder, or the file manager,
 * instead. In a browser,
 * copies the path instead.
 */
export const openInEditor = async (absolutePath: string, agent?: string) => {
  if (!inApp) {
    await copyPathInstead(absolutePath, "A browser can't open an editor");
    return;
  }
  const { preferences } = await appSettings();
  const { editor } = preferences;
  try {
    await invoke("editor_open", {
      path: absolutePath,
      ...(agent === undefined ? {} : { agent }),
    });
  } catch {
    notifyFailure(
      `Couldn't open ${fileName(absolutePath)} in ${editorName(editor)}`,
      {
        label: showInLabel(),
        onClick: () => {
          void revealInFinder(absolutePath);
        },
        track: "toast.show-in-finder",
      }
    );
  }
};
