// The Remove dialog of several skills: their names, each with what is lost with it, and those that
// cannot be removed, which stay. Remove runs `skill remove <name>` for each, one after another, as
// one update of the screen: a skill that cannot be removed leaves the others to go on, and one toast
// says how it went. It never deletes a skill from its source: the dialog of one skill offers that.
import { EXIT_CODES } from "#/cli/events.gen.ts";
import type { Configuration } from "#/cli/events.gen.ts";
import {
  notify,
  notifyAttention,
  notifyError,
  notifySuccess,
} from "#/components/toast.tsx";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "#/components/ui/alert-dialog.tsx";
import { Button } from "#/components/ui/button.tsx";
import { escapeControls } from "#/lib/control-chars.ts";
import { andList, plural } from "#/lib/plural.ts";
import {
  removalOf,
  removeArgs,
  removeName,
} from "#/screens/skills/placements.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { lossOf, removeLabel } from "#/screens/skills/remove-dialog.tsx";
import { asOneUpdate, withUpdate } from "#/store/feed.ts";
import { agentx, problemOf } from "#/store/runner.ts";

/** The names `skill remove` takes, each with the rows that go with it. */
const byName = (rows: SkillRow[]) => {
  const names = new Map<string, SkillRow[]>();
  for (const row of rows) {
    const name = removeName(row);
    if (name !== undefined) {
      names.set(name, [...(names.get(name) ?? []), row]);
    }
  }
  return [...names];
};

/** Says how a removal of `total` skills went, `gone` of which left. */
const report = (
  total: number,
  gone: number,
  failures: string[],
  warnings: string[]
) => {
  if (failures.length > 0) {
    notifyError({
      details: failures,
      message:
        gone === 0
          ? `${plural(total, "skill")} could not be removed`
          : `Removed ${gone} of ${plural(total, "skill")}`,
      warnings,
    });
  } else if (warnings.length > 0) {
    notifyAttention({ message: `Removed ${plural(gone, "skill")}`, warnings });
  } else {
    notifySuccess(`Removed ${plural(gone, "skill")}`);
  }
};

/**
 * Removes the skills of `rows` from this machine. `onRemoved` takes the keys of those that went, in
 * the same update as the list without them, when the app still shows the place Remove was confirmed
 * in.
 */
const removeSkills = async (
  rows: SkillRow[],
  onRemoved: (gone: ReadonlySet<string>) => void
) => {
  const place = window.location.hash;
  const names = byName(rows);
  const gone = new Set<string>();
  const failures: string[] = [];
  const warnings: string[] = [];
  await asOneUpdate(async () => {
    for (const [i, [name, held]] of names.entries()) {
      notify(`Removing skills… ${i + 1} of ${names.length}`, undefined, {
        inPlace: i > 0,
        kind: "progress",
        lasting: true,
      });
      const args = removeArgs(name);
      // oxlint-disable-next-line no-await-in-loop -- one command at a time, in order
      const outcome = await agentx(args, {
        label: removeLabel(held[0] ?? { key: name }),
        ownFailure: true,
        stayOnConflict: true,
      });
      if (outcome.exitCode === EXIT_CODES.ok) {
        for (const { key } of held) {
          gone.add(key);
        }
        warnings.push(
          ...outcome.logs
            .filter((log) => log.level === "warn")
            .map((log) => log.message)
        );
      } else {
        failures.push(`${name}: ${problemOf(args, outcome).message}`);
      }
    }
    withUpdate(() => {
      if (gone.size > 0 && window.location.hash === place) {
        onRemoved(gone);
      }
      report(rows.length, gone.size, failures, warnings);
    });
  });
};

export const RemoveSkillsDialog = ({
  rows,
  configurations,
  open,
  onClose,
  onRemoved,
}: {
  rows: SkillRow[];
  configurations: Configuration[];
  open: boolean;
  onClose: () => void;
  onRemoved: (gone: ReadonlySet<string>) => void;
}) => {
  const sorted = [...rows];
  sorted.sort((a, b) => a.name.localeCompare(b.name));
  const removable = sorted.filter((row) => removeName(row) !== undefined);
  const staying = sorted.filter((row) => removeName(row) === undefined);
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <AlertDialogContent aria-describedby={undefined}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {`Remove ${plural(removable.length, "skill")} from this machine?`}
          </AlertDialogTitle>
        </AlertDialogHeader>
        <ul
          aria-label="Skills to remove"
          className="m-0 flex min-h-0 list-none flex-col gap-2 overflow-y-auto p-0"
        >
          {removable.map((row) => {
            const loss = lossOf(row, removalOf(row, configurations).origins);
            return (
              <li key={row.key} className="flex flex-none flex-col">
                <span className="type-body text-text-primary break-words">
                  {escapeControls(row.name)}
                </span>
                {loss !== undefined && (
                  <span className="type-secondary text-text-muted">{loss}</span>
                )}
              </li>
            );
          })}
        </ul>
        {staying.length > 0 && (
          <p className="type-body text-text-secondary m-0 break-words">
            {`${andList(staying.map((row) => escapeControls(row.name)))} can’t be removed here and ${staying.length === 1 ? "stays" : "stay"}.`}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button track="remove-skills-dialog.cancel" variant="ghost">
              Cancel
            </Button>
          </AlertDialogCancel>
          <Button
            track="remove-skills-dialog.confirm"
            variant="danger"
            onClick={() => {
              void removeSkills(removable, onRemoved);
              onClose();
            }}
          >
            Remove
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
