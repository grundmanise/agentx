// The telemetry question (docs/help-center/telemetry.mdx, DESIGN.md §6 "Telemetry prompt"): the
// Notification in the bottom-left corner, asked once the app has started, in a release build (one
// whose CLI reports a stable or nightly version), while the inventory this launch's serve child
// sent says the `telemetry` setting has no value, and no `config set telemetry` runs, such as one
// the Usage data switch in Settings started. It links to what is sent, and both answers run `config set telemetry`,
// which gives the setting a value, so no later launch asks.
import {
  AlertAction,
  AlertContent,
  AlertDescription,
  AlertTitle,
} from "#/components/ui/alert.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Notification } from "#/components/ui/notification.tsx";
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
    <Notification
      icon="health"
      label="Help improve agentx?"
      describedBy="telemetry-prompt-text"
    >
      <AlertContent>
        <AlertTitle>Help improve agentx?</AlertTitle>
        <AlertDescription id="telemetry-prompt-text">
          Help us fix bugs and shape new features with anonymous crash reports
          and usage stats. No personal data is sent.{" "}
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
        </AlertDescription>
      </AlertContent>
      <AlertAction>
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
      </AlertAction>
    </Notification>
  );
};
