import { FolderIcon } from "#/components/icons/folder.tsx";
import { pickFolder } from "#/lib/file-dialog.ts";
import { useShownPath } from "#/screens/agents/paths.ts";
import { OptionMenu } from "#/screens/evals/option-menu.tsx";

const CHOOSE = "choose";

/** The folder the agent gets a copy of, or an empty one. */
export const FolderField = ({
  folder,
  onChange,
}: {
  /** "" for an empty one. */
  folder: string;
  onChange: (folder: string) => void;
}) => {
  const shown = useShownPath();
  const choose = async () => {
    const picked = await pickFolder(
      "Choose a folder",
      folder === "" ? undefined : folder
    );
    if (picked !== null) {
      onChange(picked);
    }
  };
  return (
    <OptionMenu
      label="Folder"
      track="evals.folder"
      value={folder}
      options={[
        { label: "Empty folder", value: "" },
        ...(folder === ""
          ? []
          : [
              {
                icon: <FolderIcon size="sm" />,
                label: shown(folder),
                value: folder,
              },
            ]),
        { label: "Choose a folder…", value: CHOOSE },
      ]}
      onPick={(value) => {
        if (value === CHOOSE) {
          void choose();
        } else {
          onChange(value);
        }
      }}
    />
  );
};
