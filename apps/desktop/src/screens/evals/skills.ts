// The skills an eval can test: those on this machine, and those of the sources that are not
// installed, which the picker reads when it opens.
import type { Source } from "#/cli/events.gen.ts";
import {
  originOf,
  showArgsOf,
  shortSource,
  sorted,
} from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import type { AppState } from "#/store/store.ts";

export interface EvalSkill {
  /** Names it in the picker. */
  key: string;
  /** The skill as `eval run` takes it. */
  arg: string;
  name: string;
  origin: string;
  /** The URL of its source, for a skill that is not installed. */
  source?: string;
}

const byName = (a: EvalSkill, b: EvalSkill) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/** The skills of the library and of the plugins. */
export const installedSkills = (rows: SkillRow[]): EvalSkill[] =>
  sorted(
    rows
      .filter((row) => row.kind !== "disk" || row.entry !== undefined)
      .flatMap((row) => {
        const arg = showArgsOf(row)?.[0];
        return arg === undefined
          ? []
          : [{ arg, key: row.key, name: row.name, origin: originOf(row) }];
      }),
    byName
  );

/** The skills the sources listed that the library does not hold. */
export const sourceSkills = (
  sources: Source[],
  listings: AppState["listings"],
  library: NonNullable<AppState["inventory"]>["library"]
): EvalSkill[] =>
  sorted(
    sources.flatMap(({ id, url }) =>
      (listings[id]?.skills ?? [])
        .filter(
          (skill) =>
            !library.some(
              (e) => e.source === url && e.subpath === skill.subpath
            )
        )
        .map((skill) => ({
          arg: skill.subpath === "" ? skill.name : skill.subpath,
          key: `${id}/${skill.subpath}`,
          name: skill.name,
          origin: shortSource(url),
          source: url,
        }))
    ),
    byName
  );
