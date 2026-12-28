import assert from "node:assert/strict";
import { test } from "node:test";

import { nextSort, sortRows } from "#/lib/table-sort.ts";
import type { Column } from "#/lib/table-sort.ts";

interface Row {
  at?: number;
  name: string;
}

const name: Column<Row> = { by: (row) => row.name, title: "Name" };
const when: Column<Row> = { by: (row) => row.at, down: true, title: "When" };
const columns = [name, when];

const rows: Row[] = [
  { at: 1, name: "skill-10" },
  { name: "beta" },
  { at: 3, name: "Alpha" },
  { name: "" },
  { at: 2, name: "skill-9" },
];

const cases = [
  {
    names: ["skill-10", "beta", "Alpha", "", "skill-9"],
    of: "nothing",
    sort: undefined,
  },
  {
    names: ["Alpha", "beta", "skill-9", "skill-10", ""],
    of: "a text, whatever its case, with its numbers as numbers",
    sort: { column: "Name", down: false },
  },
  {
    names: ["skill-10", "skill-9", "beta", "Alpha", ""],
    of: "a text down, with nothing still last",
    sort: { column: "Name", down: true },
  },
  {
    names: ["Alpha", "skill-9", "skill-10", "beta", ""],
    of: "the newest first, and what has no date last",
    sort: { column: "When", down: true },
  },
];

for (const { names, of, sort } of cases) {
  test(`rows sort by ${of}`, () => {
    assert.deepEqual(
      sortRows(rows, columns, sort).map((row) => row.name),
      names
    );
  });
}

test("clicks on a column sort one way, then the other, then as the table starts", () => {
  const first = nextSort(when, { column: "Name", down: false });
  assert.deepEqual(first, { column: "When", down: true });
  const second = nextSort(when, first);
  assert.deepEqual(second, { column: "When", down: false });
  assert.equal(nextSort(when, second), undefined);
});
