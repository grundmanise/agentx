// List new skills to publish, in the Skills card of Settings (`src/lib/list-new-skills.ts`).
import { useId } from "react";

import { Switch } from "#/components/ui/switch.tsx";
import { useListNewSkills } from "#/lib/list-new-skills.ts";
import { SettingsRow } from "#/screens/settings/section.tsx";

export const ListNewSkillsRow = () => {
  const id = useId();
  const [listed, setListed] = useListNewSkills();
  return (
    <SettingsRow
      name="List new skills to publish"
      line="The title bar counts and lists skills you never published"
      lineId={`${id}-line`}
      htmlFor={id}
      control={
        <Switch
          id={id}
          track="settings.list-new-skills-toggle"
          aria-label="List new skills to publish"
          aria-describedby={`${id}-line`}
          checked={listed}
          onCheckedChange={setListed}
        />
      }
    />
  );
};
