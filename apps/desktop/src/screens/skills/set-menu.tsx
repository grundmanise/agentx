import type { SkillSet } from "#/cli/events.gen.ts";
import { SetDot } from "#/components/set-tag.tsx";
import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "#/components/ui/dropdown-menu.tsx";
import {
  deleteSet,
  recolorSet,
  SET_COLORS,
  startNaming,
  useNaming,
} from "#/screens/skills/sets.ts";

/** Leaves the focus on the name in the sidebar when Rename moved it there. */
export const keepNaming = (event: Event) => {
  if (useNaming.getState().naming !== undefined) {
    event.preventDefault();
  }
};

/**
 * What the menu of an open set holds for the set itself: Rename, which edits the name in the
 * sidebar, the ten colours and Delete set, which leaves its skills where they are.
 */
export const SetMenuItems = ({ set }: { set: SkillSet }) => (
  <>
    <DropdownMenuItem
      track="set.rename"
      onSelect={() => {
        startNaming({ kind: "set", name: set.name });
      }}
    >
      <span className="type-body text-text-primary">Rename</span>
    </DropdownMenuItem>
    <DropdownMenuSeparator />
    <DropdownMenuRadioGroup
      aria-label="Color"
      value={set.color}
      onValueChange={(value) => {
        const next = SET_COLORS.find((c) => c.color === value);
        if (next !== undefined && next.color !== set.color) {
          void recolorSet(set.name, next.color);
        }
      }}
    >
      {SET_COLORS.map(({ color, label }) => (
        <DropdownMenuRadioItem
          key={color}
          track="set.color"
          value={color}
          aria-label={label}
          title={label}
        >
          <SetDot color={color} size="lg" />
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
    <DropdownMenuSeparator />
    <DropdownMenuItem
      track="set.delete"
      onSelect={() => {
        void deleteSet(set);
      }}
    >
      <span className="type-body text-tone-danger-fg">Delete set</span>
    </DropdownMenuItem>
  </>
);
