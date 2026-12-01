// App: the app's version, when it last checked, Release notes and All releases, and one button
// that checks for updates and, once a check finds one, follows it as the title bar does
// (`src/app/app-update-status.tsx`): Update, Installing, Restart to update. Then the update track
// (Stable or Nightly, a segmented control) and Automatic update checks, app preferences (ADR 0013,
// ADR 0019), and on macOS the `agentx` command, which Install links into `PATH` on demand
// (`src/app/cli-command.ts`). Release notes opens this version's release on GitHub, What's new
// the release of the update a check found, and All releases every release's notes; a build that
// is no release, version 0.0.0, has no Release notes. The version and
// the preferences come with the app's settings (`src/lib/app-settings.ts`), so the rows show
// together. A browser has no app, so there the card is left out.
import { useEffect, useId } from "react";
import type { ReactNode } from "react";

import {
  checkAppUpdateNow,
  installAppUpdate,
  restartApp,
  setCheckUpdates,
  setUpdateTrack,
  updateTrack,
  useAppUpdate,
  useAppUpdateCheckedAt,
  useAppUpdateChecking,
} from "#/app/app-update.ts";
import {
  installCliCommand,
  LINK,
  readCliCommand,
  removeCliCommand,
  useCliCommand,
  useCliCommandBusy,
} from "#/app/cli-command.ts";
import type { CliCommand } from "#/app/cli-command.ts";
import { Button } from "#/components/ui/button.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { Switch } from "#/components/ui/switch.tsx";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group.tsx";
import { useAppSettings } from "#/lib/app-settings.ts";
import type { UpdateTrack } from "#/lib/app-settings.ts";
import { formatDate } from "#/lib/dates.ts";
import { openInBrowser } from "#/lib/open-url.ts";
import { inApp } from "#/lib/platform.ts";
import { SettingsCard, SettingsRow } from "#/screens/settings/section.tsx";

const RELEASES = "https://github.com/grundmanise/agentx/releases";

/** A build that is no release has this version, and no release page. */
const NO_RELEASE = "0.0.0";

/** The button of the version row: Check for updates, or the update a check found. */
const UpdateButton = () => {
  const update = useAppUpdate();
  const checking = useAppUpdateChecking();
  if (update?.phase === "available") {
    return (
      <Button
        variant="primary"
        size="sm"
        track="settings.app-update-install"
        onClick={() => {
          void installAppUpdate();
        }}
      >
        Update
      </Button>
    );
  }
  if (update?.phase === "installing") {
    return (
      <Button
        variant="secondary"
        size="sm"
        track="settings.app-update-installing"
        aria-busy
        disabled
      >
        <Spinner />
        {update.percent === undefined
          ? "Installing…"
          : `Installing ${update.percent}%`}
      </Button>
    );
  }
  if (update?.phase === "installed") {
    return (
      <Button
        variant="primary"
        size="sm"
        track="settings.app-update-restart"
        onClick={() => {
          void restartApp();
        }}
      >
        Restart to update
      </Button>
    );
  }
  return (
    <Button
      variant="secondary"
      size="sm"
      track="settings.check-updates-now"
      aria-busy={checking ? true : undefined}
      disabled={checking}
      onClick={() => {
        void checkAppUpdateNow();
      }}
    >
      {checking && <Spinner />}
      {checking ? "Checking…" : "Check for updates"}
    </Button>
  );
};

/** A link to a version's release on GitHub. */
const ReleaseLink = ({
  version,
  track,
  label,
}: {
  version: string;
  track: string;
  label: string;
}) => (
  <Button
    variant="link"
    size="inline"
    track={track}
    onClick={() => {
      void openInBrowser(`${RELEASES}/tag/v${version}`);
    }}
  >
    {label}
  </Button>
);

/** When the app last checked, as "Last checked Dec 1 at 09:42". */
const checkedLine = (at: number | undefined) => {
  if (at === undefined) {
    return "Not checked yet";
  }
  const time = new Date(at).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `Last checked ${formatDate(new Date(at).toISOString())} at ${time}`;
};

/**
 * The version, then when the app last checked or the update it found, then Release notes (What's
 * new for a found update) and All releases.
 */
const VersionRow = ({ version }: { version: string }) => {
  const update = useAppUpdate();
  const checkedAt = useAppUpdateCheckedAt();
  const available = update?.phase === "available" ? update.version : undefined;
  let notes: ReactNode;
  if (available !== undefined) {
    notes = (
      <ReleaseLink
        version={available}
        track="settings.whats-new"
        label="What's new"
      />
    );
  } else if (version !== NO_RELEASE) {
    notes = (
      <ReleaseLink
        version={version}
        track="settings.release-notes"
        label="Release notes"
      />
    );
  }
  return (
    <SettingsRow
      name={<span className="select-text">agentx {version}</span>}
      line={
        <span className="flex flex-col gap-1">
          <span>
            {available === undefined
              ? checkedLine(checkedAt)
              : `agentx ${available} is available`}
          </span>
          <span className="flex gap-3">
            {notes}
            <Button
              variant="link"
              size="inline"
              track="settings.all-releases"
              onClick={() => {
                void openInBrowser(RELEASES);
              }}
            >
              All releases
            </Button>
          </span>
        </span>
      }
      control={<UpdateButton />}
    />
  );
};

const UpdateTrackRow = ({ track }: { track: UpdateTrack }) => {
  const id = useId();
  return (
    <SettingsRow
      name="Update track"
      line="Nightly gets fixes and features first, but could be less stable."
      lineId={`${id}-line`}
      control={
        <ToggleGroup
          kind="segmented"
          surface="card"
          aria-label="Update track"
          aria-describedby={`${id}-line`}
          value={track}
          onValueChange={(value) => {
            void setUpdateTrack(value === "nightly" ? "nightly" : "stable");
          }}
        >
          <ToggleGroupItem value="stable" track="settings.update-track-stable">
            Stable
          </ToggleGroupItem>
          <ToggleGroupItem
            value="nightly"
            track="settings.update-track-nightly"
          >
            Nightly
          </ToggleGroupItem>
        </ToggleGroup>
      }
    />
  );
};

const AutomaticChecks = ({ checked }: { checked: boolean }) => {
  const id = useId();
  return (
    <SettingsRow
      name="Automatic update checks"
      line="After the app starts and once a day."
      lineId={`${id}-line`}
      htmlFor={id}
      control={
        <Switch
          id={id}
          track="settings.check-updates-toggle"
          aria-label="Automatic update checks"
          aria-describedby={`${id}-line`}
          checked={checked}
          onCheckedChange={(on) => {
            void setCheckUpdates(on);
          }}
        />
      }
    />
  );
};

/** What the command row says: where `agentx` runs from, or what Install does. */
const commandLine = ({ first, linked }: CliCommand): string => {
  if (first !== null && !first.ours) {
    return linked
      ? `Another agentx at ${first.path} runs before this app's link at ${LINK}.`
      : `Another agentx at ${first.path} runs first. Remove it to use this app's.`;
  }
  if (first !== null) {
    return `Installed at ${first.path}.`;
  }
  if (linked) {
    return `Installed at ${LINK}, which is not on PATH.`;
  }
  return "Use agentx CLI from your terminal.";
};

const TerminalCommandRow = () => {
  const command = useCliCommand();
  const busy = useCliCommandBusy();
  useEffect(() => {
    void readCliCommand();
  }, []);
  if (command === undefined || !command.supported) {
    return null;
  }
  let control: ReactNode;
  if (command.linked) {
    control = (
      <Button
        variant="secondary"
        size="sm"
        track="settings.cli-command-remove"
        aria-busy={busy ? true : undefined}
        disabled={busy}
        onClick={() => {
          void removeCliCommand();
        }}
      >
        {busy && <Spinner />}
        Remove
      </Button>
    );
  } else if (command.first === null) {
    control = (
      <Button
        variant="secondary"
        size="sm"
        track="settings.cli-command-install"
        aria-busy={busy ? true : undefined}
        disabled={busy}
        onClick={() => {
          void installCliCommand();
        }}
      >
        {busy && <Spinner />}
        Install
      </Button>
    );
  }
  return (
    <SettingsRow
      name="Terminal command"
      line={commandLine(command)}
      control={control}
    />
  );
};

export const AppCard = () => {
  const settings = useAppSettings((s) => s);
  if (!inApp) {
    return null;
  }
  return (
    <SettingsCard title="App">
      {settings !== undefined && (
        <>
          <VersionRow version={settings.version} />
          <UpdateTrackRow track={updateTrack(settings)} />
          <AutomaticChecks checked={settings.preferences.check_updates} />
          <TerminalCommandRow />
        </>
      )}
    </SettingsCard>
  );
};
