// Removing an agent: its configuration directory is deleted with everything in it
// (`config remove <id> --yes`), after one confirm dialog that names it. The CLI refuses to remove
// Universal, the folder other agents read, so Universal has no Remove.
import { useState } from "react";

import type { CliEvent, Configuration } from "#/cli/events.gen.ts";
import { Button } from "#/components/ui/button.tsx";
import type { ButtonProps } from "#/components/ui/button.tsx";
import { againRule, withAppHint } from "#/lib/app-hint.ts";
import { andList } from "#/lib/plural.ts";
import { closeAgent, isOpen } from "#/screens/agents/open.ts";
import { Confirm } from "#/screens/settings/confirm.tsx";
import { agentx, usePending } from "#/store/runner.ts";
import type { Outcome } from "#/store/runner.ts";

/**
 * "Removed Antigravity", or "Removed Antigravity and Antigravity CLI" when the deleted directory
 * held another configuration: the names the CLI says it removed.
 */
const removedText = (events: CliEvent[]) =>
  `Removed ${andList(
    events.filter((e) => e.type === "config_removal").map((e) => e.name)
  )}`;

/** A failed removal in the app's words: the CLI's message, and a hint that names Remove. */
const removeFailure = ({ events }: Outcome) => {
  const error = events.find((e) => e.type === "error");
  return error === undefined
    ? undefined
    : withAppHint(
        error.hint === undefined
          ? { message: error.message }
          : { hint: error.hint, message: error.message },
        [againRule("remove it again")]
      );
};

/** The label of a configuration's Remove: the runner's name for it. */
const removeLabel = (c: Configuration) => `remove ${c.id}`;

const remove = async (c: Configuration) => {
  const { exitCode } = await agentx(["config", "remove", c.id, "--yes"], {
    failure: removeFailure,
    label: removeLabel(c),
    success: removedText,
  });
  if (exitCode === 0 && isOpen(c.id)) {
    closeAgent({ replace: true });
  }
};

export const RemoveButton = ({
  c,
  size,
}: {
  c: Configuration;
  size: ButtonProps["size"];
}) => {
  const [confirming, setConfirming] = useState(false);
  const pending = usePending(removeLabel(c));
  return (
    <>
      <Button
        variant="danger-quiet"
        size={size}
        track="agents.remove"
        aria-label={`Remove ${c.name}`}
        disabled={pending}
        aria-busy={pending}
        onClick={() => {
          setConfirming(true);
        }}
      >
        Remove
      </Button>
      <Confirm
        open={confirming}
        onOpenChange={setConfirming}
        title={`Remove ${c.name}?`}
        description="Its configuration directory is deleted from this machine, with everything in it."
        detail={c.path}
        action="Remove"
        track="remove-agent-dialog.confirm"
        cancelTrack="remove-agent-dialog.cancel"
        onConfirm={() => {
          setConfirming(false);
          void remove(c);
        }}
      />
    </>
  );
};
