import { useState } from "react";

import type { SetColor, SkillSet } from "#/cli/events.gen.ts";
import { AddIcon } from "#/components/icons/add.tsx";
import {
  NavButton,
  NavCount,
  NavLink,
  NavNameField,
} from "#/components/nav-item.tsx";
import { SetDot } from "#/components/set-tag.tsx";
import { Separator } from "#/components/ui/separator.tsx";
import { DROP_NEW_SET, dropOnSet, useDrag } from "#/screens/skills/drag.ts";
import { openSet, setPath } from "#/screens/skills/open.ts";
import { useSkillRows } from "#/screens/skills/rows.ts";
import { SetColorMenu, SetContextMenu } from "#/screens/skills/set-menu.tsx";
import {
  createSet,
  renameSet,
  SET_NAME_LIMIT,
  setLabel,
  startNaming,
  stopNaming,
  useNaming,
  useOpenSet,
  useSets,
} from "#/screens/skills/sets.ts";
import { usePending } from "#/store/runner.ts";

/**
 * The field a set is renamed in. Its dot opens the colours, and the one picked shows on the dot at
 * once and is saved with the name.
 */
const SetNameField = ({
  set: { color, disabled, name },
  pending,
}: {
  set: SkillSet;
  pending: boolean;
}) => {
  const [picked, setPicked] = useState<SetColor>();
  const [picking, setPicking] = useState(false);
  return (
    <NavNameField
      icon={
        <SetColorMenu
          color={picked ?? color}
          disabled={pending}
          off={disabled}
          open={picking}
          onOpenChange={setPicking}
          onPick={setPicked}
        />
      }
      label={`New name for ${name}`}
      initial={name}
      changed={picked !== undefined && picked !== color}
      held={picking}
      maxLength={SET_NAME_LIMIT}
      onSave={async (typed) => {
        const renamed = await renameSet(name, typed, picked);
        if (renamed) {
          stopNaming();
        }
        return renamed;
      }}
      onCancel={stopNaming}
    />
  );
};

/**
 * One set: a click opens it, a double click renames it, a right-click opens its menu, and skills
 * are dropped on it. While it is renamed it is a field.
 */
const SetItem = ({
  set,
  count,
  active,
}: {
  set: SkillSet;
  /** How many of its skills are on this machine. */
  count: number;
  active: boolean;
}) => {
  const { color, disabled, name } = set;
  const drop = dropOnSet(name);
  const over = useDrag((s) => s.over === drop);
  const pending = usePending(setLabel(name));
  const renaming = useNaming(
    ({ naming }) => naming?.kind === "set" && naming.name === name
  );
  const link = (
    <NavLink
      to={setPath(name)}
      track="sidebar.set"
      nested
      active={active}
      icon={<SetDot color={color} off={disabled} size="md" />}
      label={name}
      drop={drop}
      over={over}
      off={disabled}
      end={<NavCount n={count} pending={pending} off={disabled} />}
      onDoubleClick={() => {
        startNaming({ kind: "set", name });
      }}
    />
  );
  return (
    <SetContextMenu set={set} disabled={renaming}>
      <li className="flex flex-none flex-col">
        {renaming ? <SetNameField set={set} pending={pending} /> : link}
      </li>
    </SetContextMenu>
  );
};

/** New set, which turns into the field its name is typed in; skills dropped on it go into the set. */
const NewSet = () => {
  const over = useDrag((s) => s.over === DROP_NEW_SET);
  const naming = useNaming((s) => s.naming);
  if (naming?.kind === "new") {
    return (
      <NavNameField
        icon={<AddIcon />}
        label="Name of the new set"
        placeholder="Name the set"
        maxLength={SET_NAME_LIMIT}
        onSave={async (typed, leaving) => {
          const name = await createSet(typed, naming.rows);
          if (name === undefined) {
            return false;
          }
          stopNaming();
          if (!leaving) {
            openSet(name);
          }
          return true;
        }}
        onCancel={stopNaming}
      />
    );
  }
  return (
    <NavButton
      track="sidebar.new-set"
      nested
      icon={<AddIcon />}
      label="New set"
      drop={DROP_NEW_SET}
      over={over}
      onClick={() => {
        startNaming({ kind: "new", rows: [] });
      }}
    />
  );
};

/**
 * The sets under Skills, after Sources: A to Z, each with its dot and count, then New set. Only
 * the sets scroll when the window has no room for all of them.
 */
export const SidebarSets = () => {
  const sets = useSets();
  const open = useOpenSet();
  const counts = new Map<string, number>();
  for (const set of useSkillRows().flatMap((row) => row.sets)) {
    counts.set(set.name, (counts.get(set.name) ?? 0) + 1);
  }
  return (
    <>
      <div className="px-2.5 py-0.5">
        <Separator />
      </div>
      {sets.length > 0 && (
        <ul
          aria-label="Sets"
          data-drop-list=""
          className="gap-nav m-0 flex min-h-8 list-none flex-col overflow-y-auto p-0"
        >
          {sets.map((set) => (
            <SetItem
              key={set.name}
              set={set}
              count={counts.get(set.name) ?? 0}
              active={set.name === open?.name}
            />
          ))}
        </ul>
      )}
      <NewSet />
    </>
  );
};
