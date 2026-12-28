// General: Hide passwords and keys (`src/lib/hide-secrets.ts`).
import { useId } from "react";

import { Switch } from "#/components/ui/switch.tsx";
import { useHideSecrets } from "#/lib/hide-secrets.ts";
import { SettingsCard, SettingsRow } from "#/screens/settings/section.tsx";

export const GeneralCard = () => {
  const id = useId();
  const [hidden, setHidden] = useHideSecrets();
  return (
    <SettingsCard title="General">
      <SettingsRow
        name="Hide passwords and keys"
        line="Show them as dots in an agent's config and history."
        lineId={`${id}-line`}
        htmlFor={id}
        control={
          <Switch
            id={id}
            track="settings.hide-secrets-toggle"
            aria-label="Hide passwords and keys"
            aria-describedby={`${id}-line`}
            checked={hidden}
            onCheckedChange={setHidden}
          />
        }
      />
    </SettingsCard>
  );
};
