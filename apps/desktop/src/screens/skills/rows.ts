// Every skill as a row: the Skills screen, the sidebar, the title bar's publish status and the palette
// read every skill through the same projection (src/screens/skills/projection.ts), so
// they count and name skills as the list does.

import type { InventoryEvent } from "#/cli/events.gen.ts";
import { projectRows } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { useAppStore } from "#/store/store.ts";
import type { AppState } from "#/store/store.ts";

const none: SkillRow[] = [];

/** The rows of the last inventory read, which the screen, the sidebar and the palette share. */
const projected = new WeakMap<InventoryEvent, SkillRow[]>();

const rowsOf = ({ inventory }: Pick<AppState, "inventory">) => {
  if (inventory === undefined) {
    return none;
  }
  let rows = projected.get(inventory);
  if (rows === undefined) {
    rows = projectRows({ inventory });
    projected.set(inventory, rows);
  }
  return rows;
};

/** Every skill on the machine as a row, from the store as it is now. */
export const currentRows = () => rowsOf(useAppStore.getState());

/** Every skill on the machine as a row; a new list only when the inventory changes. */
export const useSkillRows = () => {
  const inventory = useAppStore((s) => s.inventory);
  return rowsOf({ inventory });
};
