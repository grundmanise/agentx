// Default skills folder, in the Skills card of Settings: where a hub skill agentx creates or
// installs on this machine goes, the inventory's `skills_folder` setting, or the library while it
// is absent. Choose… picks a folder in the open dialog and runs `config skills-folder <folder>`;
// Use library, shown only while a folder is set, runs `config skills-folder --library`. Each is
// pending until the inventory that follows it arrives, and a refusal shows as an error toast.
import { MorphButton } from "#/components/morph-button.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { pickFolder } from "#/lib/file-dialog.ts";
import { cn } from "#/lib/utils.ts";
import { SettingsRow } from "#/screens/settings/section.tsx";
import { agentx, usePending } from "#/store/runner.ts";
import { useAppStore } from "#/store/store.ts";

/** The pending label of `config skills-folder <folder>`. */
const CHOOSE_LABEL = "skills folder choose";
/** The pending label of `config skills-folder --library`. */
const LIBRARY_LABEL = "skills folder library";

export const SkillsFolderRow = () => {
  const settings = useAppStore((s) => s.inventory?.settings);
  const choosing = usePending(CHOOSE_LABEL);
  const resetting = usePending(LIBRARY_LABEL);
  if (settings === undefined) {
    return null;
  }
  const folder = settings.skills_folder;
  const busy = choosing || resetting;
  const choose = async () => {
    const picked = await pickFolder("Default skills folder", folder);
    if (picked === null) {
      return;
    }
    await agentx(["config", "skills-folder", picked], {
      label: CHOOSE_LABEL,
      success: `New hub skills go in ${picked}`,
    });
  };
  return (
    <SettingsRow
      name="Default skills folder"
      line="Where hub skills you create or install on this machine go."
      control={
        <>
          <span
            className={cn(
              "text-text-secondary text-right break-all select-text",
              folder === undefined ? "type-body" : "type-technical"
            )}
          >
            {folder ?? "Library"}
          </span>
          {folder !== undefined && (
            <MorphButton
              morph={resetting}
              variant="ghost"
              size="sm"
              track="settings.skills-folder-library"
              disabled={busy}
              aria-busy={resetting ? true : undefined}
              onClick={() => {
                void agentx(["config", "skills-folder", "--library"], {
                  label: LIBRARY_LABEL,
                  success: "New hub skills go in the library",
                });
              }}
            >
              {resetting && <Spinner />}
              Use library
            </MorphButton>
          )}
          <MorphButton
            morph={choosing}
            variant="secondary"
            size="sm"
            track="settings.skills-folder-choose"
            disabled={busy}
            aria-busy={choosing ? true : undefined}
            onClick={() => {
              void choose();
            }}
          >
            {choosing && <Spinner />}
            Choose…
          </MorphButton>
        </>
      }
    />
  );
};
