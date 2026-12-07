// Machine presets: named recipes that build a home folder that looks like a real user's machine,
// for tests against the real `agentx serve`. Each starts from an empty HOME and runs offline:
// sources and the hub are bare repos under `remotes`.
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { big } from "./big.ts";
import { heavy } from "./heavy.ts";
import { hostile } from "./hostile.ts";
import { gitConfig, machine, settle } from "./kit.ts";
import type { Machine, PresetPaths } from "./kit.ts";
import { typical } from "./typical.ts";

export { baseEnv } from "./kit.ts";
export type { PresetPaths } from "./kit.ts";

/** First launch: no agent detected and nothing installed. */
const empty = (m: Machine): void => {
  m.made.push("no agents, no skills");
};

const presets = { big, empty, heavy, hostile, typical } as const;

export type PresetName = keyof typeof presets;

export const isPresetName = (name: string): name is PresetName =>
  Object.hasOwn(presets, name);

export const presetNames: PresetName[] =
  Object.keys(presets).filter(isPresetName);

/** The folder of presets built ahead by scripts/bake-presets.ts; "" for none. */
const baked = process.env.AGENTX_PRESETS ?? "";

/** What scripts/bake-presets.ts keeps beside a preset: the folders it was built in and its summary. */
export interface Baked {
  home: string;
  remotes: string;
  made: string[];
}

const isBaked = (value: unknown): value is Baked =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "home") === "string" &&
  typeof Reflect.get(value, "remotes") === "string" &&
  Array.isArray(Reflect.get(value, "made"));

/**
 * Rewrites each symlink and text file under `dir` that names a folder in `moves` to name the
 * folder it moved to. Git's objects hold no paths and are left as they are.
 */
const repoint = (dir: string, moves: [string, string][]): void => {
  const moved = (text: string): string => {
    let out = text;
    for (const [from, to] of moves) {
      out = out.replaceAll(from, to);
    }
    return out;
  };
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      const target = readlinkSync(file);
      if (moved(target) !== target) {
        rmSync(file);
        symlinkSync(moved(target), file);
      }
    } else if (entry.isDirectory()) {
      if (entry.name !== "objects") {
        repoint(file, moves);
      }
    } else {
      const bytes = readFileSync(file);
      if (!bytes.includes(0) && moves.some(([from]) => bytes.includes(from))) {
        writeFileSync(file, moved(bytes.toString("utf-8")));
      }
    }
  }
};

/**
 * Builds the preset into paths.home, running agentx in env, and returns the lines of its summary.
 * A preset built ahead into AGENTX_PRESETS is copied instead, with the paths in it moved to paths.
 */
export const buildPreset = (
  name: PresetName,
  paths: PresetPaths,
  env: NodeJS.ProcessEnv
): string[] => {
  const ahead = path.join(baked, name);
  if (baked !== "" && existsSync(path.join(ahead, "made.json"))) {
    const kept: unknown = JSON.parse(
      readFileSync(path.join(ahead, "made.json"), "utf-8")
    );
    if (!isBaked(kept)) {
      throw new Error(`${ahead}/made.json is not a preset built ahead`);
    }
    const copy = { recursive: true, verbatimSymlinks: true };
    cpSync(path.join(ahead, "home"), paths.home, copy);
    cpSync(path.join(ahead, "remotes"), paths.remotes, copy);
    const moves: [string, string][] = [
      [kept.home, paths.home],
      [kept.remotes, paths.remotes],
    ];
    repoint(paths.home, moves);
    repoint(paths.remotes, moves);
    return kept.made;
  }
  const m = machine(paths, env);
  gitConfig(m);
  settle(m);
  presets[name](m);
  return m.made;
};
