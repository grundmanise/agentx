import type { SkillSet } from "#/cli/events.gen.ts";
import { SetDot, SetPill } from "#/components/set-tag.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";
import { cn } from "#/lib/utils.ts";
import { openSet } from "#/screens/skills/open.ts";

/** How many of a skill's sets its row shows before "+n". */
const MAX_TAGS = 3;

/**
 * The sets of a row's skill on one line, the names cut short when they are too long for it: a
 * click on one opens the set with the skill selected. "+n" names the rest in its tooltip.
 */
export const RowSets = ({
  sets,
  skill,
}: {
  sets: SkillSet[];
  skill: string;
}) => {
  const hidden = sets.slice(MAX_TAGS);
  return (
    <span className="gap-row-tags pt-row-tags-top flex min-w-0 items-center">
      {sets.slice(0, MAX_TAGS).map(({ color, disabled, name }) => (
        <SetPill
          key={name}
          size="row"
          track="skills.row-set"
          color={color}
          name={name}
          off={disabled}
          onClick={() => {
            openSet(name, skill);
          }}
        />
      ))}
      {hidden.length > 0 && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="type-row-desc text-row-desc relative flex-none">
              +{hidden.length}
            </span>
          </TooltipTrigger>
          <TooltipContent>
            <span className="flex flex-col gap-1">
              {hidden.map(({ color, disabled, name }) => (
                <span
                  key={name}
                  className={cn(
                    "flex items-center gap-1.5",
                    disabled === true && "text-text-disabled"
                  )}
                >
                  <SetDot color={color} off={disabled} size="sm" />
                  {name}
                </span>
              ))}
            </span>
          </TooltipContent>
        </Tooltip>
      )}
    </span>
  );
};
