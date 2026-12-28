import type { SkillSet } from "#/cli/events.gen.ts";
import { MoreIcon } from "#/components/icons/more.tsx";
import { SetDot } from "#/components/set-tag.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import {
  deleteSet,
  recolorSet,
  SET_COLORS,
  setLabel,
  startNaming,
  useNaming,
} from "#/screens/skills/sets.ts";
import { usePending } from "#/store/runner.ts";

/**
 * The menu beside an open set's title: Rename, which edits the name in the sidebar, the ten
 * colours and Delete set, which leaves its skills where they are.
 */
export const SetMenu = ({ set }: { set: SkillSet }) => {
  const pending = usePending(setLabel(set.name));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          track="set.menu"
          variant="ghost"
          size="icon-sm"
          aria-label="Set options"
          aria-busy={pending ? true : undefined}
        >
          {pending ? <Spinner /> : <MoreIcon />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        onCloseAutoFocus={(e) => {
          // Rename moved the focus to the name in the sidebar.
          if (useNaming.getState().naming !== undefined) {
            e.preventDefault();
          }
        }}
      >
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
