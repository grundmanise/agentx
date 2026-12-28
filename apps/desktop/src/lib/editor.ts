// The editor a skill opens in (ADR 0013): the one way a screen saves the Editor preference and
// opens a skill's file. The system's default application is the opener plugin's open, scoped to
// agentx home, which holds the library; an editor the app found and a command line the user typed
// are the Rust side's `editor_open`, which takes only the file, opens it with the editor the
// preferences hold, refuses a file outside agentx home, and runs no shell. A file an agent is set
// up with lies elsewhere: `editor_open` opens it in every editor, once the CLI says that the file
// is one of that agent's. The preference is
// the app's own, in its config directory, never a machine setting: it comes with the app's
// settings (`app-settings.ts`), as the editors found on this machine do. A browser can open no
// editor and keeps no preferences, so there opening a file copies its path, and saving the editor
// says it can't. Screens call this and never the plugin, and the tests' mocked CLI answers every
// call.
import { invoke } from "@tauri-apps/api/core";
import { openPath } from "@tauri-apps/plugin-opener";

import { notifyFailure } from "#/components/toast.tsx";
import { appSettings, savePreference } from "#/lib/app-settings.ts";
import { inApp } from "#/lib/platform.ts";
import { copyPathInstead, revealInFinder, showInLabel } from "#/lib/reveal.ts";

/** The editor a skill opens in, as the app's preferences keep it. */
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
 * Opens the file at `absolutePath` in the editor the user chose: a file of agentx home, or, with
 * `agent`, a configuration id, one that agent is set up with. When it cannot be opened, a toast
 * says so and offers to show the file in Finder, or the file manager, instead. In a browser,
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
    await (editor.kind === "system" && agent === undefined
      ? openPath(absolutePath)
      : invoke("editor_open", {
          path: absolutePath,
          ...(agent === undefined ? {} : { agent }),
        }));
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
