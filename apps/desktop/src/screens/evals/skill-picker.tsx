import { useEffect, useId, useState } from "react";

import { FieldButton } from "#/components/field-button.tsx";
import { SearchIcon } from "#/components/icons/search.tsx";
import { RowButton } from "#/components/row-button.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "#/components/ui/input-group.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "#/components/ui/popover.tsx";
import { installedSkills, sourceSkills } from "#/screens/evals/skills.ts";
import type { EvalSkill } from "#/screens/evals/skills.ts";
import { useSkillRows } from "#/screens/skills/rows.ts";
import { loadListing } from "#/store/loaders.ts";
import { sourcesOf, useAppStore } from "#/store/store.ts";

/** How many skills the list shows at most: a search finds the rest. */
const SHOWN = 100;

const SkillOption = ({
  skill,
  picked,
  onPick,
}: {
  skill: EvalSkill;
  picked: boolean;
  onPick: () => void;
}) => {
  const originId = useId();
  return (
    <li className="rounded-popover-row hover:bg-popover-row-hover relative flex items-center gap-3 px-2.5 py-2">
      <span className="flex min-w-0 flex-1 flex-col">
        <RowButton
          name={skill.name}
          describedBy={originId}
          current={picked}
          ring
          onClick={onPick}
          track="evals.skill-pick"
        />
        <span id={originId} className="type-secondary text-text-muted truncate">
          {skill.origin}
        </span>
      </span>
      {skill.source !== undefined && (
        <span className="type-secondary text-text-muted">Not installed</span>
      )}
    </li>
  );
};

const Options = ({
  value,
  onPick,
}: {
  value: EvalSkill | undefined;
  onPick: (skill: EvalSkill) => void;
}) => {
  const [query, setQuery] = useState("");
  const rows = useSkillRows();
  const sources = useAppStore(sourcesOf);
  const listings = useAppStore((s) => s.listings);
  const library = useAppStore((s) => s.inventory?.library);
  useEffect(() => {
    for (const { id } of sources) {
      void loadListing(id);
    }
  }, [sources]);
  const needle = query.trim().toLowerCase();
  const found = [
    ...installedSkills(rows),
    ...sourceSkills(sources, listings, library ?? []),
  ].filter(
    (s) =>
      s.name.toLowerCase().includes(needle) ||
      s.origin.toLowerCase().includes(needle)
  );
  return (
    <>
      <InputGroup>
        <InputGroupAddon>
          <SearchIcon size="xs" />
        </InputGroupAddon>
        <InputGroupInput
          kind="list-search"
          type="search"
          aria-label="Search skills"
          placeholder="Search installed skills and sources"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
        />
      </InputGroup>
      <ul
        aria-label="Skills"
        className="max-h-eval-skills m-0 flex list-none flex-col overflow-y-auto p-0 pt-2"
      >
        {found.slice(0, SHOWN).map((skill) => (
          <SkillOption
            key={skill.key}
            skill={skill}
            picked={skill.key === value?.key}
            onPick={() => {
              onPick(skill);
            }}
          />
        ))}
        {found.length === 0 && (
          <li className="type-secondary text-text-hint px-2.5 py-2">
            No skills match
          </li>
        )}
      </ul>
    </>
  );
};

/** The field that picks the skill to test, installed or in a source. */
export const SkillPicker = ({
  value,
  onPick,
}: {
  value: EvalSkill | undefined;
  onPick: (skill: EvalSkill) => void;
}) => {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FieldButton label="Skill" track="evals.skill">
          {value === undefined ? (
            <span className="text-input-placeholder">Pick a skill</span>
          ) : (
            <span className="flex min-w-0 items-baseline gap-2.5">
              {value.name}
              <span className="type-secondary text-text-muted truncate">
                {value.origin}
              </span>
            </span>
          )}
        </FieldButton>
      </PopoverTrigger>
      <PopoverContent padding="rows" aria-label="Skills">
        <Options
          value={value}
          onPick={(skill) => {
            onPick(skill);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
};
