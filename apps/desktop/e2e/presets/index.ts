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

/** What scripts/bake-presets.ts keeps beside a preset: the HOME it was built in and its summary. */
export interface Baked {
  home: string;
  made: string[];
}

const isBaked = (value: unknown): value is Baked =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "home") === "string" &&
  Array.isArray(Reflect.get(value, "made"));

/** Points each symlink under `dir` that leads into `from` into `to` instead. */
const relink = (dir: string, from: string, to: string): void => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      const target = readlinkSync(file);
      if (target === from || target.startsWith(`${from}/`)) {
        rmSync(file);
        symlinkSync(to + target.slice(from.length), file);
      }
    } else if (entry.isDirectory() && entry.name !== ".agentx") {
      relink(file, from, to);
    }
  }
};

/**
 * Builds the preset into paths.home, running agentx in env, and returns the lines of its summary.
 * A preset built ahead into AGENTX_PRESETS is copied instead, its git URL rewrite and symlinks
 * moved to paths.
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
    const { home, made } = kept;
    const copy = { recursive: true, verbatimSymlinks: true };
    cpSync(path.join(ahead, "home"), paths.home, copy);
    cpSync(path.join(ahead, "remotes"), paths.remotes, copy);
    gitConfig(machine(paths, env));
    relink(paths.home, home, paths.home);
    return made;
  }
  const m = machine(paths, env);
  gitConfig(m);
  settle(m);
  presets[name](m);
  return m.made;
};
