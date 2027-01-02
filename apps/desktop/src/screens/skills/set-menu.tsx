import type { ReactElement } from "react";

import type { SetColor, SkillSet } from "#/cli/events.gen.ts";
import { MoreIcon } from "#/components/icons/more.tsx";
import { MorphButton } from "#/components/morph-button.tsx";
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
import { useSlow } from "#/lib/use-slow.ts";
import { useSkillRows } from "#/screens/skills/rows.ts";
import {
  deleteSet,
  recolorSet,
  SET_COLORS,
  setLabel,
  startNaming,
  switchSet,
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

/** The ten colours side by side, `color` ringed. */
const Swatches = ({
  kind,
  color,
  onPick,
}: {
  kind: keyof typeof kinds;
  color: SetColor;
  /** Takes a colour other than `color`. */
  onPick: (color: SetColor) => void;
}) => {
  const parts = kinds[kind];
  return (
    <parts.RadioGroup
      aria-label="Color"
      value={color}
      onValueChange={(value) => {
        const next = SET_COLORS.find((c) => c.color === value);
        if (next !== undefined && next.color !== color) {
          onPick(next.color);
        }
      }}
    >
      {SET_COLORS.map((swatch) => (
        <parts.RadioItem
          key={swatch.color}
          track="set.color"
          value={swatch.color}
          aria-label={swatch.label}
          title={swatch.label}
        >
          <SetDot color={swatch.color} size="lg" />
        </parts.RadioItem>
      ))}
    </parts.RadioGroup>
  );
};

/** Whether there is anything to switch: the set is disabled, or an agent has a library skill of it. */
const useSwitchable = (set: SkillSet) => {
  const rows = useSkillRows();
  return (
    set.disabled === true ||
    rows.some(
      (row) =>
        row.enabled &&
        row.entry !== undefined &&
        row.sets.some((s) => s.name === set.name)
    )
  );
};

/** Disables an open set, or enables a disabled one; the menu beside it shows the command running. */
export const SetSwitch = ({ set }: { set: SkillSet }) => {
  const disabled = set.disabled === true;
  const pending = usePending(setLabel(set.name));
  const switchable = useSwitchable(set);
  return (
    <MorphButton
      track="set.switch"
      morph={disabled}
      size="sm"
      disabled={!switchable}
      aria-busy={pending ? true : undefined}
      onClick={() => {
        if (!pending) {
          void switchSet(set.name, disabled);
        }
      }}
    >
      {disabled ? "Enable" : "Disable"}
    </MorphButton>
  );
};

/**
 * What can be done to a set: Rename, which edits the name in the sidebar, Disable or Enable, the
 * ten colours and Delete set, which leaves its skills where they are.
 */
const Rows = ({ set, kind }: { set: SkillSet; kind: keyof typeof kinds }) => {
  const parts = kinds[kind];
  const pending = usePending(setLabel(set.name));
  const switchable = useSwitchable(set);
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
      <parts.Item
        track="set.switch"
        disabled={pending || !switchable}
        onSelect={() => {
          void switchSet(set.name, set.disabled === true);
        }}
      >
        <span className="type-body text-text-primary">
          {set.disabled === true ? "Enable set" : "Disable set"}
        </span>
      </parts.Item>
      <parts.Separator />
      <Swatches
        kind={kind}
        color={set.color}
        onPick={(color) => {
          void recolorSet(set.name, color);
        }}
      />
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
  const slow = useSlow(pending);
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
          {slow ? <Spinner /> : <MoreIcon />}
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

/**
 * The dot of a set while its name is typed, a button that opens the colours. The focus is the
 * field's to take back when they close.
 */
export const SetColorMenu = ({
  color,
  disabled,
  off,
  open,
  onOpenChange,
  onPick,
}: {
  color: SetColor;
  disabled: boolean;
  /** Whether the set is disabled. */
  off: boolean | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (color: SetColor) => void;
}) => (
  <DropdownMenu open={open} onOpenChange={onOpenChange}>
    <DropdownMenuTrigger asChild>
      <Button
        track="set.color-menu"
        variant="ghost"
        size="chip"
        aria-label="Color"
        title="Color"
        disabled={disabled}
      >
        <SetDot color={color} off={off} size="md" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent
      placement="below-start"
      onCloseAutoFocus={(e) => {
        e.preventDefault();
      }}
    >
      <Swatches kind="button" color={color} onPick={onPick} />
    </DropdownMenuContent>
  </DropdownMenu>
);
