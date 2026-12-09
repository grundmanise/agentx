// Activity log, the last row of the App card: it opens the log of the last commands the app ran
// (src/app/activity-log.tsx).
import { Button } from "#/components/ui/button.tsx";
import { SettingsRow } from "#/screens/settings/section.tsx";
import { openActivityLog } from "#/store/activity-log.ts";

export const ActivityLogRow = () => (
  <SettingsRow
    name="Activity log"
    line="The last commands the app ran, with the failures in red."
    control={
      <Button
        variant="secondary"
        size="sm"
        track="settings.activity-log-show"
        onClick={() => {
          openActivityLog();
        }}
      >
        Show activity log
      </Button>
    }
  />
);
