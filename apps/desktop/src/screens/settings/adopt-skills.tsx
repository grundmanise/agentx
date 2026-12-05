// Import skills, in the Hub card of Settings: one button per tool that recorded skills agentx can
// import, each opening the import dialog for that tool's skills. With none to import, a line under
// the row says so, and the row stays.
import { useState } from "react";

import { Button } from "#/components/ui/button.tsx";
import { SettingsRow } from "#/screens/settings/section.tsx";
import { AdoptDialog } from "#/screens/skills/adopt-dialog.tsx";
import {
  ORIGINS,
  TOOL_ARGS,
  importPlan,
  originName,
  useAdoptRun,
} from "#/screens/skills/adopt.ts";
import type { ToolArg } from "#/screens/skills/adopt.ts";
import { useSkillRows } from "#/screens/skills/rows.ts";
import { useAppStore } from "#/store/store.ts";

export const AdoptSkillsRow = () => {
  const inventory = useAppStore((s) => s.inventory);
  const rows = useSkillRows();
  const busy = useAdoptRun((s) => s.run !== undefined);
  // The tool whose skills the dialog imports. It stays while the dialog closes.
  const [adopting, setAdopting] = useState<ToolArg>("skills-cli");
  const [open, setOpen] = useState(false);
  const tools = ORIGINS.flatMap((origin) =>
    origin === "other" ||
    importPlan(rows, inventory, TOOL_ARGS[origin]).skills.length === 0
      ? []
      : [{ arg: TOOL_ARGS[origin], name: originName(origin) }]
  );
  return (
    <SettingsRow
      name="Import skills"
      line="Let agentx manage the skills another tool installed."
      control={
        tools.length === 0
          ? undefined
          : tools.map(({ arg, name }) => (
              <Button
                key={arg}
                variant="secondary"
                size="sm"
                track="settings.adopt-import"
                disabled={busy}
                onClick={() => {
                  setAdopting(arg);
                  setOpen(true);
                }}
              >
                {`Import from ${name}`}
              </Button>
            ))
      }
    >
      {tools.length === 0 && (
        <p className="type-secondary text-text-hint m-0">
          No skills from the Skills CLI or Skillshare to import
        </p>
      )}
      <AdoptDialog
        scope={adopting}
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            setOpen(false);
          }
        }}
      />
    </SettingsRow>
  );
};
