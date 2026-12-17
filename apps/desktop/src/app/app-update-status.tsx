// The app update in the title bar, left of the sync status (DESIGN.md §6 "App update (title
// bar)"), while the last check found one (`app-update.ts`): "Update to latest version", whose
// click installs it and whose tooltip names the version, then "Installing…" until the download's
// size is known and "Installing 42%" with the download on its rim, then "Restart to update", in the
// accent, whose click restarts the app into it. Nothing shows while there is no update.
import {
  installAppUpdate,
  restartApp,
  settleAppUpdateRim,
  useAppUpdate,
  useAppUpdateRim,
} from "#/app/app-update.ts";
import type { AppUpdate } from "#/app/app-update.ts";
import { ArrowUpIcon } from "#/components/icons/arrow-up.tsx";
import {
  StatusAnnouncement,
  StatusButton,
} from "#/components/status-button.tsx";

/** The label, count and tooltip of each phase. */
const describe = (
  update: AppUpdate
): {
  label: string;
  count?: { value: string; widest: string };
  tooltip: string[];
} => {
  if (update.phase === "available") {
    return {
      label: "Update to latest version",
      tooltip: [`Install agentx ${update.version}`],
    };
  }
  if (update.phase === "installing") {
    return update.percent === undefined
      ? { label: "Installing…", tooltip: [] }
      : {
          count: { value: `${update.percent}%`, widest: "100%" },
          label: "Installing",
          tooltip: [],
        };
  }
  return {
    label: "Restart to update",
    tooltip: [`Restart agentx to run ${update.version}`],
  };
};

export const AppUpdateStatus = () => {
  const update = useAppUpdate();
  const rim = useAppUpdateRim();
  if (update === undefined) {
    return null;
  }
  const { label, count, tooltip } = describe(update);
  const installed = update.phase === "installed";
  return (
    <>
      <StatusButton
        tone="none"
        icon={
          <span
            className={
              installed
                ? "text-button-primary-text flex"
                : "text-accent-primary flex"
            }
          >
            <ArrowUpIcon size="2xs" />
          </span>
        }
        label={label}
        tooltip={tooltip}
        busy={update.phase === "installing"}
        count={count}
        primary={installed}
        narrows
        rim={rim}
        onRimSettled={settleAppUpdateRim}
        track="top-bar.app-update"
        onClick={
          update.phase === "installing"
            ? undefined
            : () => {
                void (update.phase === "available"
                  ? installAppUpdate()
                  : restartApp());
              }
        }
      />
      {/* The phase, never the percent, so a screen reader hears each change once. */}
      <StatusAnnouncement
        text={update.phase === "installing" ? "Installing…" : label}
      />
    </>
  );
};
