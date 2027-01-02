import { AddIcon } from "#/components/icons/add.tsx";
import { SetPill } from "#/components/set-tag.tsx";
import { Button } from "#/components/ui/button.tsx";
import { openSet } from "#/screens/skills/open.ts";
import { logicalId } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { SetPicker } from "#/screens/skills/set-picker.tsx";
import { removeFromSet } from "#/screens/skills/sets.ts";

/**
 * The sets of the skill in the detail pane: a pill for each, which opens the set with the skill
 * selected and has a cross that takes the skill out of it, and the picker that changes them, "Add to set" until there is one. Nothing for a skill
 * no set can hold.
 */
export const DetailSets = ({ row }: { row: SkillRow }) =>
  logicalId(row) === undefined ? null : (
    <section aria-label="Sets" className="flex flex-wrap items-center gap-1.5">
      {row.sets.map(({ color, disabled, name }) => (
        <SetPill
          key={name}
          size="detail"
          track="skill.open-set"
          color={color}
          name={name}
          off={disabled}
          onClick={() => {
            openSet(name, row.key);
          }}
          onRemove={() => {
            void removeFromSet(name, [row]);
          }}
        />
      ))}
      <SetPicker row={row}>
        {row.sets.length === 0 ? (
          <Button track="skill.add-to-set" variant="ghost" size="filter">
            <AddIcon size="xs" />
            Add to set
          </Button>
        ) : (
          <Button
            track="skill.add-to-set"
            variant="ghost"
            size="chip"
            aria-label="Change sets"
            title="Change sets"
          >
            <AddIcon size="xs" />
          </Button>
        )}
      </SetPicker>
    </section>
  );
