// Presentation: Hide sensitive values (`src/lib/hide-sensitive.ts`).
import { useId } from "react";

import { Switch } from "#/components/ui/switch.tsx";
import { useHideSensitive } from "#/lib/hide-sensitive.ts";
import { SettingsCard, SettingsRow } from "#/screens/settings/section.tsx";

export const PresentationCard = () => {
  const id = useId();
  const [hidden, setHidden] = useHideSensitive();
  return (
    <SettingsCard title="Presentation">
      <SettingsRow
        name="Hide sensitive values"
        line="Do not reveal passwords, keys and other sensitive data in the app."
        lineId={`${id}-line`}
        htmlFor={id}
        control={
          <Switch
            id={id}
            track="settings.hide-sensitive-toggle"
            aria-label="Hide sensitive values"
            aria-describedby={`${id}-line`}
            checked={hidden}
            onCheckedChange={setHidden}
          />
        }
      />
    </SettingsCard>
  );
};
