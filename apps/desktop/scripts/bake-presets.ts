// Builds presets ahead into AGENTX_PRESETS, as the serve suite's image does, so that a test on one
// copies it instead of building it (e2e/presets/index.ts). A preset baked there before is built
// again.
//
//   AGENTX_PRESETS=/srv/presets AGENTX_CLI=/usr/local/bin/agentx node scripts/bake-presets.ts big heavy
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { buildPreset, isPresetName } from "../e2e/presets/index.ts";
import type { Baked } from "../e2e/presets/index.ts";
import { machineEnv } from "../e2e/presets/kit.ts";

const dir = process.env.AGENTX_PRESETS ?? "";
const cli = process.env.AGENTX_CLI ?? "";
const names = process.argv.slice(2);
if (dir === "" || cli === "" || !names.every(isPresetName)) {
  console.error(
    "usage: AGENTX_PRESETS=<dir> AGENTX_CLI=<agentx> node scripts/bake-presets.ts <preset>..."
  );
  process.exit(2);
}

for (const name of names) {
  rmSync(path.join(dir, name), { force: true, recursive: true });
  const home = path.join(dir, name, "home");
  const remotes = path.join(dir, name, "remotes");
  mkdirSync(home, { recursive: true });
  mkdirSync(remotes, { recursive: true });
  const made = buildPreset(name, { cli, home, remotes }, machineEnv(home));
  const kept: Baked = { home, made, remotes };
  writeFileSync(path.join(dir, name, "made.json"), JSON.stringify(kept));
}
