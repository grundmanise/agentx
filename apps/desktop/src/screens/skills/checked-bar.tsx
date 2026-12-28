import type { SkillSet } from "#/cli/events.gen.ts";
import { FloatingBar, FloatingBarDivider } from "#/components/floating-bar.tsx";
import { CloseIcon } from "#/components/icons/close.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { SetPicker } from "#/screens/skills/set-picker.tsx";
import { removeFromSet, setLabel } from "#/screens/skills/sets.ts";
import { usePending } from "#/store/runner.ts";

interface BarValues {
  chosen: SkillRow[];
  set?: SkillSet;
  busy: boolean;
  onClear: () => void;
}

const Bar = ({ chosen, set, busy, onClear }: BarValues) => (
  <>
    <span className="type-secondary text-text-muted whitespace-nowrap">
      {chosen.length} selected
    </span>
    <FloatingBarDivider />
    <span className="gap-button flex items-center">
      <SetPicker rows={chosen} onDone={onClear}>
        <Button track="skills.bulk-add-to-set" size="sm" variant="secondary">
          Add to set
        </Button>
      </SetPicker>
      {set !== undefined && (
        <Button
          track="skills.bulk-remove-from-set"
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => {
            void removeFromSet(set.name, chosen);
          }}
        >
          {busy && <Spinner />}
          Remove from set
        </Button>
      )}
      <Button
        track="skills.bulk-clear"
        size="icon-sm"
        variant="ghost"
        aria-label="Clear selection"
        onClick={onClear}
      >
        <CloseIcon size="sm" />
      </Button>
    </span>
  </>
);

/**
 * The floating bar of the Skills screen while any skill is checked: Add to set, inside an open
 * set Remove from set, and the cross that clears the checks.
 */
export const CheckedBar = ({
  chosen,
  set,
  onClear,
}: {
  /** The checked skills, in the list's order. */
  chosen: SkillRow[];
  /** The open set. */
  set: SkillSet | undefined;
  onClear: () => void;
}) => {
  const busy = usePending(setLabel(set?.name ?? ""));
  return (
    <FloatingBar
      shown={chosen.length > 0}
      label="Selected skills"
      values={{ busy, chosen, onClear, set }}
    >
      {(values) => <Bar {...values} />}
    </FloatingBar>
  );
};
