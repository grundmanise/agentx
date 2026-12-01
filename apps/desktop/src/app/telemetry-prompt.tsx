// The telemetry question (docs/help-center/telemetry.mdx, DESIGN.md §6 "Telemetry prompt"): a
// notification, a toast in the bottom-left toaster that stays until it is answered, asked once the
// app has started, in a release build (one whose CLI reports a stable or nightly version), while
// the inventory this launch's serve child sent says the `telemetry` setting has no value, and no
// `config set telemetry` runs, such as one the Usage data switch in Settings started. It links to
// what is sent, and both answers run `config set telemetry`, which gives the setting a value, so
// no later launch asks.
import { useEffect } from "react";
import { toast } from "sonner";

import {
  Alert,
  AlertAction,
  AlertContent,
  AlertDescription,
  AlertTile,
  AlertTitle,
} from "#/components/ui/alert.tsx";
import { Button } from "#/components/ui/button.tsx";
import { NOTIFICATIONS } from "#/components/ui/sonner.tsx";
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

const TOAST_ID = "telemetry-prompt";

/** Answers the question, which is not asked again this session, even if the command fails. */
const answer = (on: boolean) => {
  useAppStore.setState({ telemetryAnswered: true });
  void setTelemetry(on);
};

/** The notification's card: the shadcn Alert on the card's fill. */
const Prompt = () => (
  <div className="shadow-popover rounded-banner">
    <Alert
      tone="card"
      aria-label="Help improve agentx?"
      aria-describedby="telemetry-prompt-text"
    >
      <AlertTile tone="card" icon="health" />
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
    </Alert>
  </div>
);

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
  const asking = release && unanswered && !setting;
  useEffect(() => {
    if (asking) {
      toast.custom(() => <Prompt />, {
        dismissible: false,
        duration: Number.POSITIVE_INFINITY,
        id: TOAST_ID,
        toasterId: NOTIFICATIONS,
      });
    } else {
      toast.dismiss(TOAST_ID);
    }
  }, [asking]);
  return null;
};
