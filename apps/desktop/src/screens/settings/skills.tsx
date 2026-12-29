// The Skills card of Settings: Import skills (`adopt-skills.tsx`), Default skills folder
// (`skills-folder.tsx`), List new skills to publish (`list-new-skills.tsx`) and Ignore system files
// (`comparing-edits.tsx`).
import { AdoptSkillsRow } from "#/screens/settings/adopt-skills.tsx";
import { IgnoreSystemFilesRow } from "#/screens/settings/comparing-edits.tsx";
import { ListNewSkillsRow } from "#/screens/settings/list-new-skills.tsx";
import { SettingsCard } from "#/screens/settings/section.tsx";
import { SkillsFolderRow } from "#/screens/settings/skills-folder.tsx";

export const SkillsCard = () => (
  <SettingsCard title="Skills">
    <AdoptSkillsRow />
    <SkillsFolderRow />
    <ListNewSkillsRow />
    <IgnoreSystemFilesRow />
  </SettingsCard>
);
