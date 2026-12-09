// Drop to add to hub: while folders are dragged over the window, an overlay covers it and says
// that dropping adds them to the hub, where they are. Dropping runs `skill import <folder>...`
// (`importFolders` in `src/screens/skills/adopt.ts`) and shows its run in the import dialog. In a
// browser no drag gives a path, so nothing shows. Until the startup checks pass, a drag shows
// nothing and a drop does nothing.
import { useEffect, useState } from "react";

import { FolderIcon } from "#/components/icons/folder.tsx";
import { notify } from "#/components/toast.tsx";
import { listenFolderDrops } from "#/lib/folder-drop.ts";
import { DropImportDialog } from "#/screens/skills/adopt-dialog.tsx";
import { importFolders } from "#/screens/skills/adopt.ts";

/** Follows drags onto the window, `setOver` showing the overlay, until the function it returns. */
const followDrops = (setOver: (over: boolean) => void) => {
  const stop = listenFolderDrops({
    onDrop: (paths) => {
      void (async () => {
        if (!(await importFolders(paths))) {
          notify("Didn't import the folders: another import is running");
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
          className="animate-fade-in pointer-events-none fixed inset-0 z-50 flex p-3"
        >
          <div className="bg-drop-bg border-drop-border rounded-drop flex flex-1 flex-col items-center justify-center gap-3 border-2 border-dashed">
            <span className="text-drop-icon flex">
              <FolderIcon size="lg" />
            </span>
            <span className="type-dialog-title text-drop-title">
              Drop to add to hub
            </span>
            <span className="type-body text-drop-text">
              Folders stay where they are
            </span>
          </div>
        </output>
      )}
      <DropImportDialog />
    </>
  );
};
