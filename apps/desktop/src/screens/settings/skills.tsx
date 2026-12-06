// The Skills card of Settings: Import skills (`adopt-skills.tsx`) and Ignore system files
// (`comparing-edits.tsx`).
import { AdoptSkillsRow } from "#/screens/settings/adopt-skills.tsx";
import { IgnoreSystemFilesRow } from "#/screens/settings/comparing-edits.tsx";
import { SettingsCard } from "#/screens/settings/section.tsx";

export const SkillsCard = () => (
  <SettingsCard title="Skills">
    <AdoptSkillsRow />
    <IgnoreSystemFilesRow />
  </SettingsCard>
);
