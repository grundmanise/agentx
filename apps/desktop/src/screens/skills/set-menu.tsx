import type { ReactElement } from "react";

import type { SkillSet } from "#/cli/events.gen.ts";
import { MoreIcon } from "#/components/icons/more.tsx";
import { SetDot } from "#/components/set-tag.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "#/components/ui/context-menu.tsx";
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

/** A menu's rows work only inside a menu of their own kind. */
const kinds = {
  button: {
    Item: DropdownMenuItem,
    RadioGroup: DropdownMenuRadioGroup,
    RadioItem: DropdownMenuRadioItem,
    Separator: DropdownMenuSeparator,
  },
  "right-click": {
    Item: ContextMenuItem,
    RadioGroup: ContextMenuRadioGroup,
    RadioItem: ContextMenuRadioItem,
    Separator: ContextMenuSeparator,
  },
};

/**
 * What can be done to a set: Rename, which edits the name in the sidebar, the ten colours and
 * Delete set, which leaves its skills where they are.
 */
const Rows = ({ set, kind }: { set: SkillSet; kind: keyof typeof kinds }) => {
  const parts = kinds[kind];
  return (
    <>
      <parts.Item
        track="set.rename"
        onSelect={() => {
          startNaming({ kind: "set", name: set.name });
        }}
      >
        <span className="type-body text-text-primary">Rename</span>
      </parts.Item>
      <parts.Separator />
      <parts.RadioGroup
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
          <parts.RadioItem
            key={color}
            track="set.color"
            value={color}
            aria-label={label}
            title={label}
          >
            <SetDot color={color} size="lg" />
          </parts.RadioItem>
        ))}
      </parts.RadioGroup>
      <parts.Separator />
      <parts.Item
        track="set.delete"
        onSelect={() => {
          void deleteSet(set);
        }}
      >
        <span className="type-body text-tone-danger-fg">Delete set</span>
      </parts.Item>
    </>
  );
};

/** Leaves the focus on the name in the sidebar when Rename moved it there. */
const keepNaming = (event: Event) => {
  if (useNaming.getState().naming !== undefined) {
    event.preventDefault();
  }
};

/** The menu beside an open set's title. */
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
      <DropdownMenuContent onCloseAutoFocus={keepNaming}>
        <Rows set={set} kind="button" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/** The same menu on a right-click on `children`; while `disabled`, a right-click is the system's. */
export const SetContextMenu = ({
  set,
  disabled,
  children,
}: {
  set: SkillSet;
  disabled: boolean;
  children: ReactElement;
}) => (
  <ContextMenu>
    <ContextMenuTrigger asChild disabled={disabled}>
      {children}
    </ContextMenuTrigger>
    <ContextMenuContent onCloseAutoFocus={keepNaming}>
      <Rows set={set} kind="right-click" />
    </ContextMenuContent>
  </ContextMenu>
);
