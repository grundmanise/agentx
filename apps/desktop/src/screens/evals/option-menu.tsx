import type { ReactNode } from "react";

import { FieldButton } from "#/components/field-button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu.tsx";
import type { Tracked } from "#/lib/track.ts";

export interface Option {
  value: string;
  label: string;
  icon?: ReactNode;
  /** Why it cannot be picked. */
  reason?: string;
}

/** A name over its field. */
export const Field = ({
  label,
  aside,
  children,
}: {
  label: string;
  /** What follows the name in a quieter tone, such as "(optional)". */
  aside?: string;
  children: ReactNode;
}) => (
  <div className="gap-input-label flex min-w-0 flex-col">
    <span className="type-caption text-text-primary">
      {label}
      {aside !== undefined && (
        <span className="text-text-muted font-normal">{` ${aside}`}</span>
      )}
    </span>
    {children}
  </div>
);

/** A field that opens a menu of its choices. */
export const OptionMenu = ({
  label,
  value,
  options,
  disabled = false,
  onPick,
  track,
}: Tracked & {
  label: string;
  value: string;
  options: Option[];
  disabled?: boolean;
  onPick: (value: string) => void;
}) => {
  const picked = options.find((o) => o.value === value);
  return (
    <Field label={label}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <FieldButton
            label={label}
            icon={picked?.icon}
            disabled={disabled}
            track={track}
          >
            {picked?.label ?? ""}
          </FieldButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent placement="below-start">
          {options.map((o) => (
            <DropdownMenuItem
              key={o.value}
              track={`${track}-pick`}
              disabled={o.reason !== undefined}
              onSelect={() => {
                onPick(o.value);
              }}
            >
              <span className="flex items-center gap-2.5">
                {o.icon}
                <span className="flex min-w-0 flex-col">
                  {o.label}
                  {o.reason !== undefined && (
                    <span className="type-secondary text-text-muted">
                      {o.reason}
                    </span>
                  )}
                </span>
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </Field>
  );
};
