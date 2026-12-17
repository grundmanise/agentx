// Folders dragged onto the app's window, through the webview's drag and drop events of Tauri
// (`getCurrentWebview().onDragDropEvent`), which give the absolute path of each one dropped. A
// browser gives a page no path, so there nothing is listened to. The app shell calls this and
// never the API; the tests' mocked shell sends the events with `dragOver()` and `drop()`.
import { getCurrentWebview } from "@tauri-apps/api/webview";

import { inApp } from "#/lib/platform.ts";

export interface FolderDropHandlers {
  /** Something is dragged over the window: files or folders, by path. */
  onEnter: () => void;
  /** The drag left the window, or was cancelled. */
  onLeave: () => void;
  /** It was dropped: the paths of what was dropped. */
  onDrop: (paths: string[]) => void;
}

/** Follows drags onto the window until the function it returns is called. */
export const listenFolderDrops = (handlers: FolderDropHandlers) => {
  if (!inApp) {
    return () => {
      // A browser gives no paths, so it takes no drop.
    };
  }
  let disposed = false;
  const stop = getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (disposed) {
      return;
    }
    switch (payload.type) {
      case "enter": {
        if (payload.paths.length > 0) {
          handlers.onEnter();
        }
        break;
      }
      case "drop": {
        handlers.onLeave();
        if (payload.paths.length > 0) {
          handlers.onDrop(payload.paths);
        }
        break;
      }
      case "leave": {
        handlers.onLeave();
        break;
      }
      case "over": {
        break;
      }
      default: {
        break;
      }
    }
  });
  return () => {
    disposed = true;
    void (async () => {
      (await stop)();
    })();
  };
};
