// Drop to add to hub: while folders are dragged over the window, an overlay covers it, the app
// dimmed and blurred under a drop zone centred in it, 80% of its width and height. Dropping
// first asks the CLI what adding the folders would do (`previewFolders` in
// `src/screens/skills/adopt.ts`) and shows it in the import dialog, which adds them on Add. In a
// browser no drag gives a path, so nothing shows. Until the startup checks pass, a drag shows
// nothing and a drop does nothing.
import { useEffect, useState } from "react";

import { FolderAddIcon } from "#/components/icons/folder-add.tsx";
import { notify } from "#/components/toast.tsx";
import { listenFolderDrops } from "#/lib/folder-drop.ts";
import { DropImportDialog } from "#/screens/skills/adopt-dialog.tsx";
import { previewFolders } from "#/screens/skills/adopt.ts";

/** Follows drags onto the window, `setOver` showing the overlay, until the function it returns. */
const followDrops = (setOver: (over: boolean) => void) => {
  const stop = listenFolderDrops({
    onDrop: (paths) => {
      void (async () => {
        if (!(await previewFolders(paths))) {
          notify("Didn't add the folders: another import is running");
        }
      })();
    },
    onEnter: () => {
      setOver(true);
    },
    onLeave: () => {
      setOver(false);
    },
  });
  return () => {
    stop();
    setOver(false);
  };
};

export const DropToHub = ({ reachable }: { reachable: boolean }) => {
  const [over, setOver] = useState(false);
  useEffect(() => (reachable ? followDrops(setOver) : undefined), [reachable]);
  return (
    <>
      {over && (
        <output
          aria-label="Drop to add to hub"
          className="animate-fade-in bg-drop-scrim backdrop-blur-drop pointer-events-none fixed inset-0 z-50 flex items-center justify-center"
        >
          <div className="animate-drop-zone bg-drop-bg border-drop-border rounded-drop shadow-drop w-drop-zone h-drop-zone flex flex-col items-center justify-center gap-5 border-2 border-dashed">
            <span className="bg-drop-tile-bg text-drop-icon rounded-drop-tile size-drop-tile flex items-center justify-center">
              <FolderAddIcon size="xl" />
            </span>
            <span className="type-dialog-title text-drop-title">
              Drop to add to hub
            </span>
          </div>
        </output>
      )}
      <DropImportDialog />
    </>
  );
};
