// What an editor on the Agents page says when the file changed under a draft: the user's text stays,
// nothing is saved over the change, and they choose.
import { notify } from "#/components/toast.tsx";
import {
  Alert,
  AlertAction,
  AlertContent,
  AlertDescription,
  AlertTile,
  AlertTitle,
} from "#/components/ui/alert.tsx";
import { Button } from "#/components/ui/button.tsx";
import type { Draft } from "#/screens/agents/drafts.ts";

export const ChangedSince = ({
  name,
  draft,
  now,
  onDraft,
}: {
  /** The file or the option. */
  name: string;
  draft: Draft;
  /** A draft of what the file has now. */
  now: Draft;
  onDraft: (draft: Draft) => void;
}) => (
  <Alert tone="attention">
    <AlertTile tone="attention" />
    <AlertContent>
      <AlertTitle>{`${name} changed since you started`}</AlertTitle>
      <AlertDescription>
        Your text is still here and not saved.
      </AlertDescription>
    </AlertContent>
    <AlertAction>
      <Button
        variant="ghost"
        size="sm"
        track="agents.draft-load"
        onClick={() => {
          onDraft(now);
          notify("Loaded the new text", {
            label: "Undo",
            onClick: () => {
              onDraft(draft);
            },
            track: "agent-toast.undo-load",
          });
        }}
      >
        Load the new text
      </Button>
      <Button
        variant="secondary"
        size="sm"
        track="agents.draft-keep"
        onClick={() => {
          onDraft({ base: now.base, text: draft.text });
        }}
      >
        Keep my text
      </Button>
    </AlertAction>
  </Alert>
);
