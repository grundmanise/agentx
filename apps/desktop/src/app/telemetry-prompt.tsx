// The telemetry question (docs/help-center/telemetry.mdx, DESIGN.md §6 "Telemetry prompt"): the
// shadcn Card in the bottom-left corner, asked once the app has started, in a release build (one
// whose CLI reports a stable or nightly version), while the inventory this launch's serve child
// sent says the `telemetry` setting has no value, and no `config set telemetry` runs, such as one
// the Usage data switch in Settings started. It is not modal: the rest of the app stays live
// and it takes no focus. It links to what is sent, and both answers run `config set telemetry`,
// which gives the setting a value, so no later launch asks.
import { Button } from "#/components/ui/button.tsx";
import { Card, CardTitle } from "#/components/ui/card.tsx";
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
    <div className="animate-floating-bar w-telemetry-prompt bottom-telemetry-prompt left-telemetry-prompt shadow-popover rounded-card fixed z-40">
      <Card
        aria-labelledby="telemetry-prompt-title"
        aria-describedby="telemetry-prompt-text"
      >
        <CardTitle id="telemetry-prompt-title">Help improve agentx?</CardTitle>
        <p
          id="telemetry-prompt-text"
          className="type-secondary text-text-secondary mt-2 mb-4"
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
        <div className="flex justify-end gap-1.5">
          <Button
            track="telemetry-prompt.no"
            variant="plain"
            size="sm"
            onClick={() => {
              answer(false);
            }}
          >
            No thanks
          </Button>
          <Button
            track="telemetry-prompt.allow"
            variant="ghost"
            size="sm"
            onClick={() => {
              answer(true);
            }}
          >
            Allow
          </Button>
        </div>
      </Card>
    </div>
  );
};
