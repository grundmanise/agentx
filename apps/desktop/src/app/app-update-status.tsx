// The app update in the title bar, left of the publish status (DESIGN.md §6 "App update (title
// bar)"), while the last check found one (`app-update.ts`): "Update to latest version", whose
// click installs it and whose tooltip names the version, then "Installing 42%" (0% until the
// download's size is known) with the download on its rim, then "Restart to update", whose click
// restarts the app into it and whose tooltip says that finishes the update. Nothing shows while
// there is no update.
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
    return {
      count: { value: `${update.percent ?? 0}%`, widest: "100%" },
      label: "Installing",
      tooltip: [],
    };
  }
  return {
    label: "Restart to update",
    tooltip: ["Restart agentx to finish the update"],
  };
};

export const AppUpdateStatus = () => {
  const update = useAppUpdate();
  const rim = useAppUpdateRim();
  if (update === undefined) {
    return null;
  }
  const { label, count, tooltip } = describe(update);
  return (
    <>
      <StatusButton
        tone="none"
        icon={
          <span className="text-accent-primary flex">
            <ArrowUpIcon size="2xs" />
          </span>
        }
        label={label}
        tooltip={tooltip}
        busy={update.phase === "installing"}
        count={count}
        morph={update.phase}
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
