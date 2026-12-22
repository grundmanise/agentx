// What the Sources screen makes of a source's listing: the cards of skills that share a name and
// what Add runs for them, a source's repository and skill pages, and the date each card shows.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { Install } from "#/cli/events.gen.ts";
import {
  installableCards,
  installOf,
  listingCards,
  oneOfEachName,
  planAdds,
  sameName,
  skillPage,
  webUrl,
} from "#/screens/sources/projection.ts";

const ACME = "https://github.com/acme/skills";
const ACME_ID = "1c9d0b7e4a2f6d38";
const ZETA = "https://gitlab.com/zeta/tools";

/** A skill of acme's listing at `subpath`. */
const listed = (subpath: string, name: string) => ({
  description: name,
  name,
  source: ACME_ID,
  subpath,
  tree: `t-${name}`,
});

test("a source whose skills share a name: either can be selected, the other left out by its folder", () => {
  const listing = [
    ["alpha/pdf", "pdf"],
    ["beta/pdf", "pdf"],
    ["format", "format"],
  ].map(([subpath = "", name = ""]) => ({
    description: name,
    name,
    source: ACME_ID,
    subpath,
    tree: `t-${subpath}`,
  }));
  const cards = listingCards(listing, ACME, []);
  const [alpha, beta, format] = cards;
  if (alpha === undefined || beta === undefined || format === undefined) {
    throw new Error("three cards");
  }
  assert.equal(
    cards.every((c) => c.status === undefined),
    true
  );
  assert.deepEqual(
    oneOfEachName(cards).map((c) => c.skillMd?.subpath),
    ["alpha/pdf", "format"]
  );
  assert.equal(sameName(alpha, beta), true);
  assert.equal(sameName(alpha, format), false);
  const plan = (selected: typeof cards) =>
    planAdds({
      allOf: new Map([[ACME, cards]]),
      every: [],
      selected,
      targets: [],
    }).map((p) => p.args);
  assert.deepEqual(plan([alpha, format]), [
    ["skill", "add", ACME, "--all", "--except", "beta/pdf"],
  ]);
  assert.deepEqual(plan([beta, format]), [
    ["skill", "add", ACME, "--all", "--except", "alpha/pdf"],
  ]);
  assert.deepEqual(plan([format]), [
    [
      "skill",
      "add",
      ACME,
      "--all",
      "--except",
      "alpha/pdf",
      "--except",
      "beta/pdf",
    ],
  ]);
  assert.deepEqual(
    planAdds({ every: [], selected: [beta, format], targets: [] }).map(
      (p) => p.args
    ),
    [["skill", "add", ACME, "--name", "format", "--name", "beta/pdf"]]
  );
});

test("the repository link of a source URL", () => {
  const cases: [string, string | undefined][] = [
    ["https://github.com/acme/skills.git", "https://github.com/acme/skills"],
    [
      "https://git.example.com:8443/team/skills.git",
      "https://git.example.com:8443/team/skills",
    ],
    [
      "ssh://git@git.example.com:2222/team/skills.git",
      "https://git.example.com/team/skills",
    ],
    ["git@github.com:acme/skills.git", "https://github.com/acme/skills"],
    ["/home/me/skills", undefined],
  ];
  assert.deepEqual(
    cases.map(([url]) => [url, webUrl(url)]),
    cases
  );
});

test("the page of a skill in its source", () => {
  const cases: [string, string, string, string | undefined][] = [
    [ACME, "v2", "skills/docx", `${ACME}/tree/v2/skills/docx`],
    [ACME, "release/1.x", "", `${ACME}/tree/release/1.x`],
    [
      "https://gitlab.com/group/sub/repo",
      "HEAD",
      "tools/a b",
      "https://gitlab.com/group/sub/repo/-/tree/HEAD/tools/a%20b",
    ],
    [
      "https://bitbucket.org/acme/skills",
      "HEAD",
      "pdf",
      "https://bitbucket.org/acme/skills/src/HEAD/pdf",
    ],
    ["https://git.example.com/team/skills", "HEAD", "x", undefined],
    ["/home/me/skills", "HEAD", "x", undefined],
  ];
  assert.deepEqual(
    cases.map(([url, ref, subpath]) => [
      url,
      ref,
      subpath,
      skillPage(url, ref, subpath),
    ]),
    cases
  );
});

test("the dates of a card's skill: a source's by its source and directory name, a hub skill's by its name", () => {
  const added = "2026-10-02T09:00:00Z";
  const installs: Install[] = [
    { added, hub: true, name: "my-pdf" },
    { added, dir: "pdf", name: "pdf", source: ZETA },
    { added, dir: "pdf", name: "pdf", source: ACME },
    { added, dir: "docx", name: "docx", source: ACME },
    { added, dir: "skills", name: "root", source: ACME },
  ];
  const cards = [
    ...listingCards(
      [
        listed("", "root"),
        listed("plugins/office/docx", "docx"),
        listed("skills/pdf", "pdf"),
        listed("skills/xlsx", "xlsx"),
      ],
      ACME,
      []
    ),
    ...installableCards(
      [
        {
          name: "my-pdf",
          upstream: ACME,
          upstream_subpath: "skills/pdf",
        },
        { name: "release-notes" },
      ],
      []
    ),
  ];
  // Which entry each card reads, by its index; -1 for none.
  const read = (name: string) => {
    const found = cards.find((c) => c.name === name);
    const install =
      found === undefined ? undefined : installOf(found, installs);
    return install === undefined ? -1 : installs.indexOf(install);
  };
  const cases: [string, number][] = [
    ["pdf", 2],
    ["docx", 3],
    ["root", 4],
    ["xlsx", -1],
    ["my-pdf", 0],
    ["release-notes", -1],
  ];
  assert.deepEqual(
    cases.map(([name]) => [name, read(name)]),
    cases
  );
});
