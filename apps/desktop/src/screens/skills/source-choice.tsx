// The source a skill goes to, picked from the ones this machine can write to: in the Publish dialog
// of a skill of this machine, and in the Move dialog.
import { useId } from "react";

import type { Source } from "#/cli/events.gen.ts";
import { Badge } from "#/components/ui/badge.tsx";
import { RadioGroup, RadioGroupItem } from "#/components/ui/radio-group.tsx";
import type { Tracked } from "#/lib/track.ts";
import { shortSource } from "#/screens/skills/projection.ts";

export const SourceChoice = ({
  label,
  sources,
  value,
  disabled,
  onPick,
  track,
}: Tracked & {
  label: string;
  sources: readonly Source[];
  /** The id of the source picked; undefined while none is. */
  value: string | undefined;
  disabled: boolean;
  onPick: (id: string) => void;
}) => {
  const labelId = useId();
  return (
    <div className="gap-input-label flex flex-col">
      <span id={labelId} className="type-secondary text-text-secondary">
        {label}
      </span>
      <RadioGroup
        aria-labelledby={labelId}
        value={value ?? ""}
        disabled={disabled}
        onValueChange={onPick}
      >
        {sources.map((source) => (
          <RadioGroupItem
            key={source.id}
            track={track}
            value={source.id}
            checked={value === source.id}
            label={
              <span className="flex items-center gap-2">
                <span className="type-technical">
                  {shortSource(source.url)}
                </span>
                {source.default === true && (
                  <Badge tone="neutral">Default</Badge>
                )}
              </span>
            }
          />
        ))}
      </RadioGroup>
    </div>
  );
};
