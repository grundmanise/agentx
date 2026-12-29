// Publishing skills: what the Publish dialog of one skill (publish-dialog.tsx) and the publish of
// several at once share. The title bar's popover publishes the skills checked there, and the
// palette's Publish all every skill with edits: one `skill publish <name>` after another
// (docs/spec/cli-contract.md, "Publishing"). One toast says how it went, in the words the dialog
// uses for one skill; the list redraws from the inventory that follows. What the user set for a
// skill in the popover is kept until the skill is published, or the app closes.
import { create } from "zustand";

import { EXIT_CODES } from "#/cli/events.gen.ts";
import type { PublishEvent } from "#/cli/events.gen.ts";
import type { RimRun } from "#/components/progress-rim/rim-progress.ts";
import { notify, notifyError, notifySuccess } from "#/components/toast.tsx";
import type { ErrorToast, ToastAction } from "#/components/toast.tsx";
import {
  againRule,
  doctorRule,
  rewriteHint,
  withAppHint,
} from "#/lib/app-hint.ts";
import type { HintRule } from "#/lib/app-hint.ts";
import { problemSentence } from "#/lib/problem-text.ts";
import { shortSource } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { currentRows } from "#/screens/skills/rows.ts";
import { addSource, updateSkill } from "#/screens/skills/updates.ts";
import type { PublishChoice, PublishItem } from "#/screens/skills/writable.ts";
import { asOneUpdate } from "#/store/feed.ts";
import type { Outcome } from "#/store/runner.ts";
import { agentx, problemOf } from "#/store/runner.ts";
import { useAppStore } from "#/store/store.ts";
import type { Problem } from "#/store/store.ts";

/** The label of a publish of several skills, which shows as pending while it runs. */
export const PUBLISH_ALL = "publish all";

const useChoicesStore = create<{ choices: Record<string, PublishChoice> }>()(
  () => ({ choices: {} })
);

/** What the user set in the popover, by the skill's name. */
export const usePublishChoices = () => useChoicesStore((s) => s.choices);

/** Keeps `choice` for the skill `name`, over what was set for it before. */
export const choosePublish = (name: string, choice: PublishChoice) => {
  useChoicesStore.setState(({ choices }) => ({
    choices: { ...choices, [name]: { ...choices[name], ...choice } },
  }));
};

/** Forgets what was set for the skill `name`, which is published. */
export const forgetPublishChoice = (name: string) => {
  useChoicesStore.setState(({ choices }) => ({
    choices: Object.fromEntries(
      Object.entries(choices).filter(([key]) => key !== name)
    ),
  }));
};

/**
 * The command line of a publish: `--to` names the source of a first publish by its id, and
 * `--message` is there only when What changed holds more than spaces.
 */
export const publishArgs = (
  name: string,
  { message, to }: { message: string; to?: string }
) => {
  const text = message.trim();
  return [
    "skill",
    "publish",
    name,
    ...(to === undefined ? [] : ["--to", to]),
    ...(text === "" ? [] : ["--message", text]),
  ];
};

/**
 * The hints of `skill publish` that name a command, matched whole, and the app's words for each.
 * A hint no rule matches shows as the CLI wrote it.
 */
const publishHintRules: HintRule[] = [
  {
    app: () => "add the source again, then publish again",
    cli: /^run 'agentx source add .+' to add it again, then publish again$/u,
  },
  {
    app: () => "publish again to publish it as it is now",
    cli: /^run 'agentx skill publish .+' again to publish it as it is now$/u,
  },
  {
    app: () =>
      "use Check updates to record that, or Remove to remove the skill",
    cli: /^run 'agentx skill check-updates' to record that, or 'agentx skill remove .+' to remove it$/u,
  },
  {
    app: () => "update the skill to take the change in, then publish again",
    cli: /^run 'agentx skill update .+' to take the change in, then publish again$/u,
  },
  {
    app: () =>
      "add the source again with the branch to publish to after a #, then update the skill from it and publish again",
    cli: /^add the source at the branch to publish to with 'agentx source add .+#<branch>', then update the skill from it and publish again$/u,
  },
  {
    app: ({ first }) => `${first ?? ""}, then publish again`,
    cli: /^(?<first>.+), then run 'agentx skill publish .+' again$/u,
  },
  {
    app: ({ rest }) =>
      rest === undefined ? "publish again" : `publish again; ${rest}`,
    cli: /^run 'agentx skill publish .+?' again(?:; (?<rest>.+))?$/u,
  },
  doctorRule,
  againRule("publish again"),
];

/** What a Git host answers for a branch that takes changes through a pull request alone. */
const PROTECTED = /protected branch|pull request|merge request/iu;

/** A push a source declined, in the CLI's words: the source, its branch and its host's reason. */
const DECLINED = /(?<source>\S+) declined \S+: .+$/su;

/**
 * The CLI's message for a command whose push a source declined because it takes no direct changes,
 * with that in place of the host's reason. Undefined for any other outcome.
 */
export const directChangesDeclined = (
  outcome: Outcome
): Problem | undefined => {
  const error = outcome.events.find((e) => e.type === "error");
  const source = DECLINED.exec(error?.message ?? "")?.groups?.source;
  return error === undefined ||
    source === undefined ||
    !PROTECTED.test(error.message)
    ? undefined
    : {
        message: error.message.replace(
          DECLINED,
          () => `${shortSource(source)} does not take direct changes`
        ),
      };
};

/**
 * A push of the skill `name` that its source declined: that the skill was not published, that the
 * source takes no direct changes, or the CLI's reason for any other rule of its host, and `kept`,
 * what stays. Undefined for a publish that ended otherwise.
 */
const declined = (
  outcome: Outcome,
  name: string,
  kept: string
): Problem | undefined => {
  const event = outcome.events.find((e) => e.type === "publish");
  const error = outcome.events.find((e) => e.type === "error");
  if (event?.outcome !== "declined" || error === undefined) {
    return undefined;
  }
  return {
    hint: `${directChangesDeclined(outcome)?.message ?? error.message}. ${kept}`,
    message: `${name} skill was not published`,
  };
};

/** What stays when a source declines a skill, a new one or its edits. */
const stays = (fresh: boolean) =>
  fresh ? "It stays on this machine" : "Your edits stay on this machine";

/**
 * The error toast of a failed publish of `row` that the source declined, or whose hint names a
 * command: the CLI's message and its warnings, the hint in the app's words, and Add source for a
 * skill whose source was removed (exit 5). Undefined leaves the runner's own toast.
 */
export const publishFailure = (
  outcome: Outcome,
  row: SkillRow
): ErrorToast | undefined => {
  const refused = declined(outcome, row.name, stays(row.kind === "machine"));
  if (refused !== undefined) {
    return refused;
  }
  const source = row.entry?.source;
  const error = outcome.events.find((e) => e.type === "error");
  const hint = rewriteHint(error?.hint, publishHintRules);
  const action =
    outcome.exitCode === EXIT_CODES.not_found && source !== undefined
      ? { action: addSource(source) }
      : {};
  return error === undefined || hint === error.hint
    ? undefined
    : {
        ...action,
        hint,
        message: error.message,
        warnings: outcome.logs
          .filter((l) => l.level === "warn")
          .map((l) => l.message),
      };
};

/** The toast of a skill its source at `url` changed: it needs an update before a publish. */
export const changedElsewhere = (name: string, url: string) =>
  `There is a newer version of ${name} skill in ${shortSource(url)}. Update it first, then publish your changes.`;

/** The toast of a publish that sent nothing: the skill already matches what is published. */
export const alreadyPublished = (name: string) =>
  `${name} skill was not published. It already matches the published version.`;

/** The toast of a publish of several that pushed no skill. */
const NONE_PUBLISHED =
  "No skills were published. They already match the published versions.";

const plural = (n: number, one: string, many: string) =>
  n === 1 ? `${n} ${one}` : `${n} ${many}`;

/** How far the running publish of several got: the skill under way, of how many. */
interface Progress {
  current: number;
  total: number;
}

const useProgressStore = create<{ progress?: Progress; rim?: RimRun }>()(
  () => ({})
);

/** How far the running publish of several got; undefined while none runs. */
export const usePublishProgress = () => useProgressStore((s) => s.progress);

/** The publish the title bar's rim shows: while it runs, then until the rim has faded. */
export const usePublishRim = () => useProgressStore((s) => s.rim);

/** The rim has faded: it shows no run until the next publish of several. */
export const settlePublishRim = () => {
  useProgressStore.setState({ rim: undefined });
};

/** Update, for a skill its source changed: `skill update <name>`. */
const updateAction = (name: string): ToastAction | undefined => {
  const row = currentRows().find((r) => r.key === name);
  return row === undefined
    ? undefined
    : {
        label: "Update",
        onClick: () => {
          void updateSkill(row);
        },
        track: "publish-toast.update",
      };
};

/** One skill's publish within a publish of several. */
interface Published {
  name: string;
  fresh: boolean;
  outcome: Outcome;
  event: PublishEvent | undefined;
}

/**
 * The toast of a publish of several that ended: how many skills it published, a skill its source changed
 * with Update, or, for any other failure, the first one's reason in the words of one skill's.
 */
const reportPublishAll = (runs: Published[]) => {
  const pushed = runs.filter((r) => r.event?.outcome === "pushed").length;
  const failed = runs.filter((r) => r.outcome.exitCode !== EXIT_CODES.ok);
  const moved = failed.find((r) => r.event?.outcome === "moved");
  const other = failed.find((r) => r.event?.outcome !== "moved");
  const count = `Published ${pushed} of ${plural(runs.length, "skill", "skills")}`;
  if (other !== undefined) {
    const problem =
      declined(other.outcome, other.name, stays(other.fresh)) ??
      withAppHint(
        problemOf(["skill", "publish"], other.outcome),
        publishHintRules
      );
    const keep = runs.map((r) => r.name);
    notifyError(
      runs.length === 1
        ? { ...problem, keep }
        : {
            hint: problemSentence(problem, { keep }),
            keep,
            message: count,
          }
    );
    return;
  }
  if (moved?.event !== undefined) {
    const why = changedElsewhere(moved.name, moved.event.source);
    notify(
      runs.length === 1 ? why : `${count}. ${why}`,
      updateAction(moved.name),
      { kind: "warning" }
    );
    return;
  }
  // Nothing pushed is no success: a plain report says so.
  if (pushed === 0) {
    notify(NONE_PUBLISHED);
  } else {
    notifySuccess(`Published ${plural(pushed, "skill", "skills")}`);
  }
};

/**
 * Publishes `items`, one `skill publish <name>` after another, as one update of the screen. A skill that
 * cannot be published leaves the others to go on. Its progress shows in the title bar while it
 * runs, then one toast says how it went.
 */
export const publishAll = async (items: readonly PublishItem[]) => {
  if (
    items.length === 0 ||
    Object.hasOwn(useAppStore.getState().pending, PUBLISH_ALL)
  ) {
    return;
  }
  const total = items.length;
  const runs: Published[] = [];
  await asOneUpdate(async () => {
    for (const [i, { fresh, message, row, target }] of items.entries()) {
      const { name } = row;
      useProgressStore.setState({
        progress: { current: i + 1, total },
        rim: { fraction: i / total, state: "running" },
      });
      // oxlint-disable-next-line no-await-in-loop -- one command at a time, in order
      const outcome = await agentx(
        publishArgs(name, { message, to: fresh ? target?.id : undefined }),
        { label: PUBLISH_ALL, ownFailure: true, stayOnConflict: true }
      );
      if (outcome.exitCode === EXIT_CODES.ok) {
        forgetPublishChoice(name);
      }
      runs.push({
        event: outcome.events.find((e) => e.type === "publish"),
        fresh,
        name,
        outcome,
      });
    }
  });
  const done = runs.every((r) => r.outcome.exitCode === EXIT_CODES.ok);
  useProgressStore.setState({
    progress: undefined,
    rim: { fraction: done ? 1 : 0, state: done ? "done" : "stopped" },
  });
  reportPublishAll(runs);
};
