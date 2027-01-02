// The parts of the sidebar's nav (DESIGN.md §4 "Sidebar"): a link to a place, a button that looks
// like one, and the field a set is named in, each in the same box.
import { cva } from "class-variance-authority";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { Input } from "#/components/ui/input.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { isComposing } from "#/lib/composing.ts";
import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";
import { useSlow } from "#/lib/use-slow.ts";

const navItemVariants = cva(
  "rounded-shell-nav type-nav gap-nav-icon flex min-w-0 flex-none items-center px-2.5 text-left focus-visible:-outline-offset-2",
  {
    compoundVariants: [
      { active: false, className: "text-shell-nav-text", off: false },
      { active: true, className: "text-shell-nav-active-text", off: false },
    ],
    defaultVariants: { off: false },
    variants: {
      active: {
        false: "hover:text-text-primary",
        true: "bg-shell-nav-active-bg",
      },
      nested: { false: "h-nav", true: "h-8" },
      off: { false: "", true: "text-text-disabled" },
      // What is dragged is over the item: letting go drops it there.
      over: {
        false: "",
        true: "bg-shell-nav-drop-bg outline-shell-nav-drop-border text-text-primary outline-2 -outline-offset-2 outline-solid",
      },
    },
  }
);

interface NavItemProps extends Tracked {
  /** Takes the item's text colour, so it brightens with the label. */
  icon: ReactNode;
  label: string;
  nested?: boolean;
  /** What a drag that ends on the item drops onto (src/screens/skills/drag.ts); none takes no drop. */
  drop?: string;
  /** Whether what is dragged is over the item. */
  over?: boolean;
}

/** The icon, the label, which truncates, and what sits at the item's right end. */
const NavContent = ({
  icon,
  label,
  end,
}: Pick<NavItemProps, "icon" | "label"> & { end?: ReactNode }) => (
  <>
    <span className="flex size-4 flex-none items-center justify-center">
      {icon}
    </span>
    <span className="min-w-0 flex-1 truncate">{label}</span>
    {end}
  </>
);

/** A link of the nav, with a pill or a count at its right end, within the link. */
export const NavLink = ({
  to,
  active,
  icon,
  label,
  end,
  nested = false,
  drop,
  over = false,
  off = false,
  onDoubleClick,
  track,
}: NavItemProps & {
  to: string;
  active: boolean;
  end?: ReactNode;
  /** Whether what it opens is disabled: its text is in `text.disabled` until it is pointed at. */
  off?: boolean;
  onDoubleClick?: () => void;
}) => {
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (active) {
      ref.current?.scrollIntoView({ block: "nearest" });
    }
  }, [active]);
  return (
    <Link
      ref={ref}
      to={to}
      {...trackAttribute(track)}
      aria-current={active ? "page" : undefined}
      title={off ? "Disabled" : undefined}
      data-drop={drop}
      onDoubleClick={onDoubleClick}
      className={navItemVariants({ active, nested, off, over })}
    >
      <NavContent icon={icon} label={label} end={end} />
    </Link>
  );
};

/** A nav item that does something in place and goes nowhere. */
export const NavButton = ({
  icon,
  label,
  nested = false,
  drop,
  over = false,
  onClick,
  track,
}: NavItemProps & { onClick: () => void }) => (
  <button
    type="button"
    {...trackAttribute(track)}
    data-drop={drop}
    onClick={onClick}
    className={navItemVariants({ active: false, nested, over })}
  >
    <NavContent icon={icon} label={label} />
  </button>
);

/** How many of a nav item's things there are, or a `Spinner` while a slow command changes them. */
export const NavCount = ({
  n,
  pending,
  off = false,
}: {
  n: number;
  pending: boolean;
  /** Whether the item is off, as on `NavLink`. */
  off?: boolean;
}) =>
  useSlow(pending) ? (
    <span className="text-text-muted flex">
      <Spinner />
    </span>
  ) : (
    <span
      className={
        off
          ? "type-technical-sm text-text-disabled"
          : "type-technical-sm text-shell-nav-count"
      }
    >
      {n}
    </span>
  );

/**
 * The field a nested nav item becomes while its name is typed, in the item's place. Enter or
 * leaving the field saves, and Escape cancels. While it saves, it keeps the name, and a slow save
 * ends it with a `Spinner`. The icon can be a control, which is part of the field.
 */
export const NavNameField = ({
  icon,
  label,
  initial = "",
  changed = false,
  held = false,
  placeholder,
  maxLength,
  onSave,
  onCancel,
}: {
  icon: ReactNode;
  /** The field's name for a screen reader. */
  label: string;
  initial?: string;
  /** Whether there is more to save than the name, so that `initial` is saved too. */
  changed?: boolean;
  /** Whether a menu of the icon has the focus, which returns to the field once this is false. */
  held?: boolean;
  placeholder?: string;
  maxLength: number;
  /**
   * Saves the name typed, trimmed and not empty; false when it was not saved. `leaving` when the
   * focus went elsewhere, and not on Enter.
   */
  onSave: (name: string, leaving: boolean) => Promise<boolean>;
  onCancel: () => void;
}) => {
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const slow = useSlow(saving);
  const ref = useRef<HTMLInputElement>(null);
  // Enter saves, and then the field loses the focus: it saves once.
  const done = useRef(false);
  useEffect(() => {
    ref.current?.select();
  }, []);
  useEffect(() => {
    if (!held) {
      ref.current?.focus();
    }
  }, [held]);

  const cancel = () => {
    done.current = true;
    onCancel();
  };
  const save = async (leaving: boolean) => {
    if (done.current) {
      return;
    }
    const name = value.trim();
    if (name === "" || (name === initial && !changed)) {
      if (leaving || name !== "") {
        cancel();
      }
      return;
    }
    done.current = true;
    setSaving(true);
    if (await onSave(name, leaving)) {
      return;
    }
    if (leaving) {
      onCancel();
      return;
    }
    done.current = false;
    setSaving(false);
    ref.current?.select();
  };

  return (
    <div
      className="relative flex flex-none"
      onBlur={({ currentTarget, relatedTarget }) => {
        if (!held && !currentTarget.contains(relatedTarget)) {
          void save(true);
        }
      }}
    >
      <span className="pointer-events-none absolute inset-y-0 left-2.5 m-auto flex size-4 items-center justify-center has-[button]:pointer-events-auto">
        {icon}
      </span>
      <Input
        ref={ref}
        kind="nav"
        autoFocus
        aria-label={label}
        aria-busy={saving ? true : undefined}
        placeholder={placeholder}
        maxLength={maxLength}
        readOnly={saving}
        value={value}
        onChange={(e) => {
          setValue(e.target.value.replaceAll(/\p{Cc}/gu, ""));
        }}
        onKeyDown={(e) => {
          if (isComposing(e)) {
            return;
          }
          if (e.key === "Enter") {
            void save(false);
          } else if (e.key === "Escape" && !saving) {
            cancel();
          }
        }}
      />
      {slow && (
        <span className="text-text-muted absolute inset-y-0 right-2.5 flex items-center">
          <Spinner />
        </span>
      )}
    </div>
  );
};
