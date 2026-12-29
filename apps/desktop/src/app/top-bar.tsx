import { AppUpdateStatus } from "#/app/app-update-status.tsx";
import { HistoryButtons } from "#/app/history-buttons.tsx";
import { PublishStatus } from "#/app/publish-status.tsx";
import { CommandField } from "#/components/command-field.tsx";

/**
 * The 50px title bar. On macOS the window's own traffic lights sit in the left column; the whole
 * bar drags the window. Back and Forward start at the main panel's left edge, clear of a sheet
 * beside the page. The right column holds the app update, when there is one, and the sync status.
 * The command field stays in the middle at its full width; when the right column has too little
 * room, the app update pill narrows and cuts its label. The startup layer hides Back, Forward, the
 * command field and the publish status; until the startup checks pass, they are `locked`: shown,
 * but out of reach. The bar still drags the window.
 */
export const TopBar = ({
  commandField,
  locked,
  onOpenPalette,
}: {
  commandField: boolean;
  locked: boolean;
  onOpenPalette: () => void;
}) => (
  <header
    data-tauri-drag-region
    className="h-titlebar gap-button flex flex-none items-center px-4"
  >
    <div
      data-tauri-drag-region
      className="flex flex-1 items-center self-stretch"
    >
      {/* From the window's edge to the main panel's, past the bar's own padding. */}
      <div
        data-tauri-drag-region
        className="w-sidebar -ml-4 flex-none self-stretch"
      />
      {commandField && (
        <div inert={locked} className="contents">
          <HistoryButtons />
        </div>
      )}
    </div>
    {commandField && (
      <div inert={locked} className="contents">
        <CommandField onOpen={onOpenPalette} />
      </div>
    )}
    <div
      data-tauri-drag-region
      className="flex min-w-0 flex-1 items-center justify-end gap-2 self-stretch"
    >
      {commandField && (
        <div inert={locked} className="contents">
          <AppUpdateStatus />
          <PublishStatus />
        </div>
      )}
    </div>
  </header>
);
