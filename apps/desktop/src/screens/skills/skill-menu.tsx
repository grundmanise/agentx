// The menu of a right-click on a row of the Skills list: Remove, for the picked skills when the row
// is one of them, else for its own. It opens the Remove dialog of one skill, or that of several.
import { useRef, useState } from "react";
import type { ReactElement } from "react";

import type { Configuration } from "#/cli/events.gen.ts";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "#/components/ui/context-menu.tsx";
import type { useMultiSelect } from "#/lib/multi-select.ts";
import { plural } from "#/lib/plural.ts";
import { removeName } from "#/screens/skills/placements.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { RemoveDialog } from "#/screens/skills/remove-dialog.tsx";
import { RemoveSkillsDialog } from "#/screens/skills/remove-skills-dialog.tsx";
import { useSkillRows } from "#/screens/skills/rows.ts";

const none: SkillRow[] = [];

export const SkillMenu = ({
  configurations,
  rowsAt,
  selection,
  onRemoved,
  children,
}: {
  configurations: Configuration[];
  /** The skills a right-click on an element is for: the picked ones, its row's, or none. */
  rowsAt: (target: EventTarget) => SkillRow[];
  selection: Pick<
    ReturnType<typeof useMultiSelect>,
    "hold" | "picked" | "restore"
  >;
  /** Runs once skills are removed, by their keys, in the same update as the list without them. */
  onRemoved: (gone: ReadonlySet<string>) => void;
  /** The list. */
  children: ReactElement;
}) => {
  const [opened, setOpened] = useState(none);
  const [removing, setRemoving] = useState(false);
  // Whether the menu picked its row, which goes back to what was picked as it closes.
  const holds = useRef(false);
  const current = useSkillRows();
  // As the inventory has them now, so that the dialog says what is true as it asks.
  const rows = removing
    ? opened.map((row) => current.find((r) => r.key === row.key) ?? row)
    : opened;
  const removable = rows.filter((row) => removeName(row) !== undefined);
  const [only] = removable;
  const several = rows.length > 1;
  const close = () => {
    setRemoving(false);
  };
  return (
    <>
      <ContextMenu
        onOpenChange={(open) => {
          if (!open && holds.current) {
            holds.current = false;
            selection.restore();
          }
        }}
      >
        <ContextMenuTrigger
          asChild
          onContextMenu={(e) => {
            const at = rowsAt(e.target);
            const [first] = at;
            if (first === undefined) {
              e.preventDefault();
              return;
            }
            setOpened(at);
            if (!selection.picked.has(first.key)) {
              holds.current = true;
              selection.hold(first.key);
            }
          }}
        >
          {children}
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem
            track="skills.menu-remove"
            disabled={removable.length === 0}
            onSelect={() => {
              setRemoving(true);
            }}
          >
            <span className="type-body text-tone-danger-fg">
              {several && removable.length > 0
                ? `Remove ${plural(removable.length, "skill")}`
                : "Remove"}
            </span>
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      {several ? (
        <RemoveSkillsDialog
          rows={rows}
          configurations={configurations}
          open={removing}
          onClose={close}
          onRemoved={onRemoved}
        />
      ) : (
        only !== undefined && (
          <RemoveDialog
            row={only}
            configurations={configurations}
            open={removing}
            onClose={close}
            onRemoved={() => {
              onRemoved(new Set([only.key]));
            }}
          />
        )
      )}
    </>
  );
};
