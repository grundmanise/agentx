// The user's home folder, which the app shows as `~` in a path, from Tauri's path API
// (`homeDir()`). It is read once. In a browser, or when it cannot be read, it is undefined and
// paths show whole.
import { homeDir } from "@tauri-apps/api/path";

import { inApp } from "#/lib/platform.ts";

/** Reads the home folder, without a trailing slash; undefined when it cannot. */
const readHome = async () => {
  let home = "";
  if (inApp) {
    try {
      home = await homeDir();
    } catch {
      home = "";
    }
  }
  const trimmed = home.replace(/\/+$/u, "");
  return trimmed === "" ? undefined : trimmed;
};

let read: Promise<string | undefined> | undefined;

/** The home folder, without a trailing slash; undefined when the app cannot read it. */
export const homeFolder = async () => {
  read ??= readHome();
  return await read;
};
