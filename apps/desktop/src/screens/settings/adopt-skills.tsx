// Import skills, in the Skills card of Settings: Import opens the import dialog for every
// unmanaged skill, as the Unmanaged group's Import all does. With none to import, a line under the
// row says so, and the row stays.
import { useState } from "react";

import { Button } from "#/components/ui/button.tsx";
import { SettingsRow } from "#/screens/settings/section.tsx";
import { AdoptDialog } from "#/screens/skills/adopt-dialog.tsx";
import { useAdoptRun } from "#/screens/skills/adopt.ts";
import { importPlan } from "#/screens/skills/import-plan.ts";
import { useSkillRows } from "#/screens/skills/rows.ts";
import { useAppStore } from "#/store/store.ts";

export const AdoptSkillsRow = () => {
  const inventory = useAppStore((s) => s.inventory);
  const rows = useSkillRows();
  const busy = useAdoptRun((s) => s.run !== undefined);
  const [open, setOpen] = useState(false);
  const none = importPlan(rows, inventory).skills.length === 0;
  return (
    <SettingsRow
      name="Import skills"
      line="Let agentx manage skills other tools installed."
      control={
        none ? undefined : (
          <Button
            variant="secondary"
            size="sm"
            track="settings.import-all"
            disabled={busy}
            onClick={() => {
              setOpen(true);
            }}
          >
            Import
          </Button>
        )
      }
    >
      {none && (
        <p className="type-secondary text-text-hint m-0">No skills to import</p>
      )}
      <AdoptDialog open={open} onOpenChange={setOpen} />
    </SettingsRow>
  );
};
