// A git on the machine's PATH that can be made to wait: a git of one subcommand, started by an
// agentx running one command, waits before it starts until the test lets it go. So a test holds a
// command at a known point of its work, as a slow network or disk would, and stops it, kills its
// serve or lets it end there. A git that waits is a process of its own, in the session agentx
// started it in, as the real git is.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import type { Machine } from "./serve.ts";

/** A git that waited: its process, and the agentx that started it. */
export interface Held {
  git: number;
  agentx: number;
}

export interface SlowGit {
  /** Makes every later git `subcommand` of an agentx running `command`, such as "source add", wait. */
  hold: (command: string, subcommand: string) => void;
  /** Lets every git that waits go on, and the next ones start at once. */
  letGo: () => void;
  /** The gits that waited, oldest first. */
  held: () => Held[];
}

/** Whether a process runs: it exists and is no zombie its parent has not reaped yet. */
export const alive = (pid: number): boolean => {
  const ps = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], {
    encoding: "utf-8",
  });
  const state = ps.stdout.trim();
  return state !== "" && !state.startsWith("Z");
};

/** The processes `pid` started that still run. */
export const children = (pid: number): number[] =>
  spawnSync("pgrep", ["-P", String(pid)], { encoding: "utf-8" })
    .stdout.split("\n")
    .filter((line) => line !== "")
    .map(Number)
    .filter(alive);

/**
 * Puts the slow git first on the machine's PATH, for every agentx and serve started from now on,
 * in front of the git the PATH had.
 */
export const slowGit = (machine: Machine): SlowGit => {
  const dir = path.join(path.dirname(machine.home), "slow-git");
  const bin = path.join(dir, "bin");
  const holdFile = path.join(dir, "hold");
  const heldFile = path.join(dir, "held");
  mkdirSync(bin, { recursive: true });
  const real = spawnSync("sh", ["-c", "command -v git"], {
    encoding: "utf-8",
    env: machine.env,
  }).stdout.trim();
  // The subcommand is the first word that is no option and no value of -c.
  const script = `#!/bin/sh
sub=
skip=
for arg do
  if [ -n "$skip" ]; then skip=; continue; fi
  case "$arg" in
    -c) skip=1 ;;
    -*) ;;
    *) sub=$arg; break ;;
  esac
done
if [ -f '${holdFile}' ] && [ "$sub" = "$(sed -n 2p '${holdFile}')" ]; then
  case "$(ps -o args= -p $PPID)" in
    *" $(sed -n 1p '${holdFile}')"*)
      echo "$$ $PPID" >> '${heldFile}'
      while [ -f '${holdFile}' ]; do sleep 0.05; done
      ;;
  esac
fi
exec '${real}' "$@"
`;
  writeFileSync(path.join(bin, "git"), script);
  chmodSync(path.join(bin, "git"), 0o755);
  machine.env.PATH = `${bin}${path.delimiter}${machine.env.PATH ?? ""}`;
  return {
    held: () =>
      existsSync(heldFile)
        ? readFileSync(heldFile, "utf-8")
            .split("\n")
            .filter((line) => line !== "")
            .map((line) => {
              const [git, agentx] = line.split(" ").map(Number);
              return { agentx: agentx ?? 0, git: git ?? 0 };
            })
        : [],
    hold: (command, subcommand) => {
      writeFileSync(holdFile, `${command}\n${subcommand}\n`);
    },
    letGo: () => {
      rmSync(holdFile, { force: true });
    },
  };
};
