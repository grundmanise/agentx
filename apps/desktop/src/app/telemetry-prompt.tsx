// The telemetry question (docs/help-center/telemetry.mdx, DESIGN.md §6 "Telemetry prompt"): a
// small card in the bottom-left corner, asked once the app has started, in a release build (one
// whose CLI reports a stable or nightly version), while the inventory this launch's serve child
// sent says the `telemetry` setting has no value, and no `config set telemetry` runs, such as one
// the Usage data switch in Settings started. It is not modal: the rest of the app stays live
// and it takes no focus. It links to what is sent, and both answers run `config set telemetry`,
// which gives the setting a value, so no later launch asks.
import { PulseIcon } from "#/components/icons/pulse.tsx";
import { Button } from "#/components/ui/button.tsx";
import { openInBrowser } from "#/lib/open-url.ts";
import { releaseChannel } from "#/lib/telemetry.ts";
import { useStartup } from "#/startup/startup.ts";
import { usePending } from "#/store/runner.ts";
import { useAppStore } from "#/store/store.ts";
import {
  TELEMETRY_LABEL,
  TELEMETRY_PAGE,
  liveSettings,
  setTelemetry,
} from "#/store/telemetry.ts";

/** Answers the question, which is not asked again this session, even if the command fails. */
const answer = (on: boolean) => {
  useAppStore.setState({ telemetryAnswered: true });
  void setTelemetry(on);
};

export const TelemetryPrompt = () => {
  const release = useStartup((s) => {
    const { version } = s.findings;
    return (
      version !== undefined &&
      "cliVersion" in version &&
      releaseChannel(version.cliVersion) !== undefined
    );
  });
  const unanswered = useAppStore((s) => {
    const settings = liveSettings(s);
    return (
      !s.telemetryAnswered &&
      settings !== undefined &&
      settings.telemetry === undefined
    );
  });
  const setting = usePending(TELEMETRY_LABEL);
  if (!release || !unanswered || setting) {
    return null;
  }
  return (
    <section
      aria-labelledby="telemetry-prompt-title"
      aria-describedby="telemetry-prompt-text"
      className="animate-floating-bar border-overlay-border bg-overlay-bg shadow-popover rounded-popover w-telemetry-prompt bottom-telemetry-prompt left-telemetry-prompt fixed z-40 flex flex-col gap-3 border p-4"
    >
      <div className="flex gap-3">
        <span className="bg-button-ghost-bg text-text-secondary rounded-card-tile flex size-8 flex-none items-center justify-center">
          <PulseIcon />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h2
            id="telemetry-prompt-title"
            className="type-row-name text-dialog-title m-0"
          >
            Help improve agentx?
          </h2>
          <p
            id="telemetry-prompt-text"
            className="type-row-desc text-dialog-subtitle m-0"
          >
            Share anonymous usage data and crash reports with PostHog. Never
            paths, names or anything you type.{" "}
            <Button
              track="telemetry-prompt.details"
              variant="link"
              size="inline"
              onClick={() => {
                void openInBrowser(TELEMETRY_PAGE);
              }}
            >
              What is sent
            </Button>
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button
          track="telemetry-prompt.no"
          variant="ghost"
          size="sm"
          onClick={() => {
            answer(false);
          }}
        >
          No thanks
        </Button>
        <Button
          track="telemetry-prompt.share"
          variant="secondary"
          size="sm"
          onClick={() => {
            answer(true);
          }}
        >
          Share
        </Button>
      </div>
    </section>
  );
};
