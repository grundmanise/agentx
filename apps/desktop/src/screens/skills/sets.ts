// The sets of skills: their commands, each with the toast and the Undo that follows it, the set the
// Skills screen shows, and the name being typed in the sidebar. A set's name is its identity, and
// the app names a skill to the CLI by its logical id. What the screens show comes from the
// inventory alone: nothing here predicts a set.
import { useLocation } from "react-router";
import { create } from "zustand";

import { EXIT_CODES } from "#/cli/events.gen.ts";
import type { CliEvent, SetColor, SkillSet } from "#/cli/events.gen.ts";
import { notify } from "#/components/toast.tsx";
import type { ToastAction } from "#/components/toast.tsx";
import { plural } from "#/lib/plural.ts";
import { followRename, skillsRoute } from "#/screens/skills/open.ts";
import { logicalId } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { asOneUpdate } from "#/store/feed.ts";
import { agentx } from "#/store/runner.ts";
import { useAppStore } from "#/store/store.ts";

/** The colours a set can have, in the order the CLI gives them to new sets. */
export const SET_COLORS: { color: SetColor; label: string }[] = [
  { color: "red", label: "Red" },
  { color: "orange", label: "Orange" },
  { color: "amber", label: "Amber" },
  { color: "lime", label: "Lime" },
  { color: "green", label: "Green" },
  { color: "teal", label: "Teal" },
  { color: "sky", label: "Sky" },
  { color: "blue", label: "Blue" },
  { color: "violet", label: "Violet" },
  { color: "pink", label: "Pink" },
];

/** The longest name the CLI takes for a set. */
export const SET_NAME_LIMIT = 60;

const none: SkillSet[] = [];

/** Every set, by name; the same list until the inventory changes. */
export const useSets = () => useAppStore((s) => s.inventory?.sets ?? none);

const currentSets = () => useAppStore.getState().inventory?.sets ?? none;

/** The set called `name`, whatever its case, as the CLI matches it. */
export const setCalled = (sets: SkillSet[], name: string) => {
  const wanted = name.trim().toLowerCase();
  return sets.find((s) => s.name.toLowerCase() === wanted);
};

/** The set the route names, on the Skills screen its own: none when none is open or it is gone. */
export const useOpenSet = () => {
  const { pathname, search } = useLocation();
  const { set: name } = skillsRoute(pathname, search);
  return useSets().find((s) => s.name === name);
};

/** The pending label of the commands that change the set called `name`. */
export const setLabel = (name: string) => `set ${name}`;

/** What is being named in the sidebar: a new set, with the skills it starts with, or a set there is. */
type Naming = { kind: "new"; rows: SkillRow[] } | { kind: "set"; name: string };

export const useNaming = create<{ naming?: Naming }>()(() => ({}));

export const startNaming = (naming: Naming) => {
  useNaming.setState({ naming });
};

export const stopNaming = () => {
  useNaming.setState({ naming: undefined });
};

/** The rows of `rows` a set can hold, one per logical id. */
export const settable = (rows: SkillRow[]) => {
  const ids = new Set<string>();
  return rows.filter((row) => {
    const id = logicalId(row);
    if (id === undefined || ids.has(id)) {
      return false;
    }
    ids.add(id);
    return true;
  });
};

const idsOf = (rows: SkillRow[]) => rows.flatMap((row) => logicalId(row) ?? []);

/** The skills as a toast names them: one by its name, several by how many. */
const named = (rows: SkillRow[]) => {
  const [only] = rows;
  return rows.length === 1 && only !== undefined
    ? only.name
    : plural(rows.length, "skill");
};

const undo = (onClick: () => void): ToastAction => ({
  label: "Undo",
  onClick,
  track: "set.undo",
});

/** The rows a change concerns: those in the set called `name` now, or those not in it. */
const among = (rows: SkillRow[], name: string, inSet: boolean) => {
  const ids = currentSets().find((s) => s.name === name)?.skills ?? [];
  return settable(rows).filter(
    (row) => ids.includes(logicalId(row) ?? "") === inSet
  );
};

/** Adds the skills to a set or takes them out, with an Undo that does the opposite for those it changed. */
const change = async (name: string, rows: SkillRow[], add: boolean) => {
  const changed = among(rows, name, !add);
  if (changed.length === 0) {
    const there = settable(rows);
    if (add && there.length > 0) {
      notify(
        `${named(there)} ${there.length === 1 ? "is" : "are"} already in ${name}`
      );
    }
    return;
  }
  await agentx(["set", add ? "add" : "remove", "--", name, ...idsOf(changed)], {
    action: undo(() => {
      void change(name, changed, !add);
    }),
    label: setLabel(name),
    success: add
      ? `Added ${named(changed)} to ${name}`
      : `Removed ${named(changed)} from ${name}`,
  });
};

export const addToSet = async (name: string, rows: SkillRow[]) => {
  await change(name, rows, true);
};

export const removeFromSet = async (name: string, rows: SkillRow[]) => {
  await change(name, rows, false);
};

const deletedText = (name: string, disabled = false) =>
  `Deleted ${name}. Its skills stay${disabled ? " disabled" : ""}.`;

/** The name of the set a command's events say it made or changed. */
const eventName = (events: CliEvent[]) =>
  events.find((e) => e.type === "set")?.name;

/**
 * Makes a set of the skills, or adds them to the set of that name when there is one, and returns
 * the set's name, or undefined when there is no such set after all. Undo, for a set that starts
 * with skills, deletes it.
 */
export const createSet = async (
  typed: string,
  rows: SkillRow[]
): Promise<string | undefined> => {
  const taken = setCalled(currentSets(), typed);
  if (taken !== undefined) {
    if (rows.length > 0) {
      await addToSet(taken.name, rows);
    }
    return taken.name;
  }
  const held = settable(rows);
  const { events, exitCode } = await agentx(
    ["set", "create", "--", typed, ...idsOf(held)],
    {
      action: undo(() => {
        void agentx(["set", "delete", "--", typed], {
          label: setLabel(typed),
          success: deletedText(typed),
        });
      }),
      label: setLabel(typed),
      success:
        held.length === 0 ? undefined : `Added ${named(held)} to ${typed}`,
    }
  );
  return exitCode === EXIT_CODES.ok ? (eventName(events) ?? typed) : undefined;
};

/**
 * Takes a set's skills out of every agent, or puts them back where they were when it is disabled,
 * with an Undo that does the opposite.
 */
export const switchSet = async (name: string, enable: boolean) => {
  await agentx(["set", enable ? "enable" : "disable", "--", name], {
    action: undo(() => {
      void switchSet(name, !enable);
    }),
    label: setLabel(name),
    success: `${enable ? "Enabled" : "Disabled"} ${name}`,
  });
};

/** Deletes a set, with an Undo that makes it again with those of its skills on this machine. */
export const deleteSet = async ({
  color,
  disabled,
  name,
  skills,
}: SkillSet) => {
  const restore = async () => {
    const here = new Set(
      useAppStore.getState().inventory?.skills.map((s) => s.logical_id)
    );
    return await agentx(
      [
        "set",
        "create",
        "--color",
        color,
        "--",
        name,
        ...skills.filter((id) => here.has(id)),
      ],
      { label: setLabel(name) }
    );
  };
  const restoreDisabled = async () => {
    const { exitCode } = await restore();
    if (exitCode === EXIT_CODES.ok) {
      await agentx(["set", "disable", "--", name], { label: setLabel(name) });
    }
  };
  await agentx(["set", "delete", "--", name], {
    action: undo(() => {
      void (disabled === true ? asOneUpdate(restoreDisabled) : restore());
    }),
    label: setLabel(name),
    success: deletedText(name, disabled),
  });
};

/** Gives a set another colour. */
export const recolorSet = async (name: string, color: SetColor) => {
  await agentx(["set", "edit", "--color", color, "--", name], {
    label: setLabel(name),
  });
};

/**
 * Gives a set the name typed for it and the colour picked with it, if any. The route takes the
 * name in the same update when the set is open.
 */
export const renameSet = async (
  name: string,
  typed: string,
  color?: SetColor
) => {
  const { events, exitCode } = await agentx(
    [
      "set",
      "edit",
      ...(typed === name ? [] : ["--name", typed]),
      ...(color === undefined ? [] : ["--color", color]),
      "--",
      name,
    ],
    { label: setLabel(name) }
  );
  if (exitCode !== EXIT_CODES.ok) {
    return false;
  }
  followRename(name, eventName(events) ?? typed);
  return true;
};
