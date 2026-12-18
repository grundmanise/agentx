// What's new, for real changes pushed to a source: an edit, a new file, a deleted file, a rename, a
// long line, a very long patch, CRLF endings, a binary file and text that is not UTF-8. Each
// skill's sheet shows, file by file, the lines `git diff` writes for the same change; and a skill
// edited here whose update changes the same lines shows its conflict.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import { windowSizes } from "../harness/gallery.ts";
import {
  agentx,
  expect,
  expectScreen,
  sourceRepo,
  test,
  toastGone,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";

const slug = "diff-lab/skills";

/** The dates of the version installed and of the update, so the sheet names the same two. */
const installed = "2026-10-01T09:00:00Z";
const updated = "2026-10-15T09:00:00Z";

const lines = (count: number, line: (i: number) => string) =>
  Array.from({ length: count }, (_, i) => `${line(i + 1)}\n`).join("");

const longLine = Array.from(
  { length: 60 },
  (_, i) => `word${i + 1} of a line that never wraps in an editor`
).join(" ");

/** A file of a skill folder: text, or bytes. */
type Content = string | Buffer;

interface Change {
  /** The skill, which holds one change. */
  name: string;
  /** Its files besides SKILL.md in the installed version; null deletes one in the update. */
  before: Record<string, Content>;
  after: Record<string, Content | null>;
}

const png = (shade: number) =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
    Buffer.alloc(64, shade),
  ]);

const changes: Change[] = [
  {
    after: {
      "steps.md":
        "# Steps\n\n1. Read the brief.\n2. Write the draft twice.\n3. Ship it.\n",
    },
    before: {
      "steps.md":
        "# Steps\n\n1. Read the brief.\n2. Write the draft.\n3. Ship it.\n",
    },
    name: "an-edit",
  },
  {
    after: { "notes.md": "# Notes\n\nA file the update adds.\n" },
    before: {},
    name: "a-new-file",
  },
  {
    after: { "reference.md": null },
    before: { "reference.md": "# Reference\n\nA file the update deletes.\n" },
    name: "a-deleted-file",
  },
  {
    after: {
      "docs/guide.md": "# Guide\n\nThe same text, moved.\n",
      "guide.md": null,
    },
    before: { "guide.md": "# Guide\n\nThe same text, moved.\n" },
    name: "a-rename",
  },
  {
    after: { "long.md": `# Long\n\n${longLine} and more.\n` },
    before: { "long.md": `# Long\n\n${longLine}\n` },
    name: "a-long-line",
  },
  {
    after: { "table.md": lines(1500, (i) => `| ${i} | row ${i} | changed |`) },
    before: { "table.md": lines(1500, (i) => `| ${i} | row ${i} | kept |`) },
    name: "a-long-patch",
  },
  {
    after: {
      "windows.txt": "first line\r\nsecond line, edited\r\nthird line\r\n",
    },
    before: { "windows.txt": "first line\r\nsecond line\r\nthird line\r\n" },
    name: "crlf-endings",
  },
  {
    after: { "logo.png": png(0xcc) },
    before: { "logo.png": png(0x33) },
    name: "a-binary-file",
  },
  {
    after: {
      "legacy.txt": Buffer.from(
        "Café, crème brûlée, déjà vu.\nÀ bientôt.\n",
        "latin1"
      ),
    },
    before: {
      "legacy.txt": Buffer.from("Café, crème brûlée.\nÀ bientôt.\n", "latin1"),
    },
    name: "latin1-text",
  },
];

/** The skill edited here and upstream on the same line. */
const conflicting = "a-conflict";

const skillMd = (name: string, step: string) =>
  `---\nname: ${name}\ndescription: Shows one kind of change\n---\n\n# ${name}\n\n${step}\n`;

/** git in the work folder of the source's repo, as its author, at a fixed date. */
const git = (machine: Machine, work: string, date: string, ...args: string[]) =>
  execFileSync("git", args, {
    cwd: work,
    env: {
      ...machine.env,
      GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_DATE: date,
    },
  });

/** Writes the files of each skill into the repo's work folder, deleting those that are null. */
const write = (work: string, files: Record<string, Content | null>) => {
  for (const [file, content] of Object.entries(files)) {
    const at = path.join(work, file);
    if (content === null) {
      rmSync(at);
    } else {
      mkdirSync(path.dirname(at), { recursive: true });
      writeFileSync(at, content);
    }
  }
};

const folderOf = (name: string) => `skills/${name}`;

const filesOf = (side: "before" | "after") =>
  Object.fromEntries(
    changes.flatMap((change) =>
      Object.entries(change[side]).map(([file, content]) => [
        `${folderOf(change.name)}/${file}`,
        content,
      ])
    )
  );

/** One file of a diff: its status, and its lines with their marks, or "binary". */
interface FileDiff {
  /** added, deleted or modified. */
  status: string;
  lines: string[] | "binary";
}

/** What `git diff` writes for the skill between two commits, by path inside the skill. */
const gitDiff = (
  machine: Machine,
  work: string,
  from: string,
  name: string
): Record<string, FileDiff> => {
  const out = git(
    machine,
    work,
    updated,
    "diff",
    "--no-renames",
    "--no-color",
    `--relative=${folderOf(name)}/`,
    from,
    "HEAD"
  ).toString("utf-8");
  const files: Record<string, FileDiff> = {};
  for (const chunk of out.split(/^diff --git /mu).slice(1)) {
    const file = /^a\/(?<file>\S+) /u.exec(chunk)?.groups?.file ?? "";
    let status = "modified";
    if (/^new file mode/mu.test(chunk)) {
      status = "added";
    } else if (/^deleted file mode/mu.test(chunk)) {
      status = "deleted";
    }
    if (/^Binary files /mu.test(chunk)) {
      files[file] = { lines: "binary", status };
      continue;
    }
    const body = chunk.slice(chunk.search(/^@@/mu)).split("\n");
    files[file] = {
      lines: body
        .filter((line) => /^[ +-]/u.test(line))
        .map(
          (line) => `${line[0]}${line.slice(1) === "" ? " " : line.slice(1)}`
        ),
      status,
    };
  }
  return files;
};

/** What the What's new sheet shows, by path: each file's status and its lines with their marks. */
const sheetDiff = async (page: Page): Promise<Record<string, FileDiff>> => {
  const sheet = page.getByRole("dialog", { name: "What's new" });
  const toggles = sheet.getByRole("heading", { level: 3 }).getByRole("button");
  await expect(toggles).not.toHaveCount(0);
  const files: Record<string, FileDiff> = {};
  for (const toggle of await toggles.all()) {
    // oxlint-disable-next-line no-await-in-loop -- one file at a time
    const file = (await toggle.getAttribute("aria-label")) ?? "";
    const text =
      // oxlint-disable-next-line no-await-in-loop -- one file at a time
      (await toggle
        .locator("xpath=ancestor::*[@data-slot='accordion-row'][1]")
        .textContent()) ?? "";
    const code = sheet.getByRole("region", { name: `Changes to ${file}` });
    // oxlint-disable-next-line no-await-in-loop -- one file at a time
    const binary = await sheet
      .getByRole("region", { exact: true, name: file })
      .getByText("Binary file", { exact: true })
      .isVisible();
    files[file] = {
      lines: binary
        ? "binary"
        : // oxlint-disable-next-line no-await-in-loop -- one file at a time
          await code.evaluate((pane) =>
            [...pane.children].map((row) => {
              let mark = " ";
              if (row.querySelector("ins") !== null) {
                mark = "+";
              } else if (row.querySelector("del") !== null) {
                mark = "-";
              }
              return `${mark}${row.lastElementChild?.textContent ?? ""}`;
            })
          ),
      status: text.slice(0, text.length - file.length),
    };
  }
  return files;
};

test("What's new shows each kind of change as git diff writes it, and a conflict shows as one", async ({
  machine,
  page,
}) => {
  test.slow(true, "a patch of 3,000 lines draws in the sheet twice");
  const url = sourceRepo(machine, slug, [
    ...changes.map((change) => ({
      body: `# ${change.name}\n\nShows one kind of change.\n`,
      description: "Shows one kind of change",
      name: change.name,
    })),
    { description: "Shows one kind of change", name: conflicting },
  ]);
  const work = path.join(machine.home, "..", "work");
  execFileSync("git", ["clone", "--quiet", url, work], { env: machine.env });
  write(work, {
    ...filesOf("before"),
    [`${folderOf(conflicting)}/SKILL.md`]: skillMd(conflicting, "Step: read."),
  });
  git(machine, work, installed, "add", "--all");
  git(
    machine,
    work,
    installed,
    "commit",
    "--quiet",
    "--message",
    "Add the files"
  );
  git(machine, work, installed, "push", "--quiet", "origin", "HEAD");
  const base = git(machine, work, installed, "rev-parse", "HEAD")
    .toString()
    .trim();
  await agentx(machine, "skill", "add", url, "--all");

  writeFileSync(
    path.join(machine.home, ".agentx", "skills", conflicting, "SKILL.md"),
    skillMd(conflicting, "Step: read twice.")
  );
  write(work, {
    ...filesOf("after"),
    [`${folderOf(conflicting)}/SKILL.md`]: skillMd(
      conflicting,
      "Step: read the brief."
    ),
  });
  git(machine, work, updated, "add", "--all");
  git(
    machine,
    work,
    updated,
    "commit",
    "--quiet",
    "--message",
    "Change every skill"
  );
  git(machine, work, updated, "push", "--quiet", "origin", "HEAD");

  // The page's serve checked for updates as it started, before the push: check again.
  await page.goto("/#/skills");
  await page
    .getByRole("region", { name: "Skills list" })
    .getByRole("button", { exact: true, name: "Check updates" })
    .click();
  const found = page.getByRole("dialog", { name: "Updates available" });
  await expect(found).toContainText(`All ${changes.length + 1} selected`);
  await found.getByRole("button", { exact: true, name: "Cancel" }).click();
  const list = page.getByRole("navigation", { name: "Skills" });
  const pane = page.getByRole("region", { name: "Skill details" });
  for (const change of changes) {
    // oxlint-disable-next-line no-await-in-loop -- one skill at a time
    await list.getByRole("button", { exact: true, name: change.name }).click();
    const skill = pane.getByRole("article", { name: change.name });
    const files = skill.getByRole("region", { name: "Files" });
    // The sheet shows the pane's read of the skill: wait for it, so that the sheet draws even the
    // long patch as it opens.
    // oxlint-disable-next-line no-await-in-loop -- one skill at a time
    await expect(files).toBeVisible();
    // oxlint-disable-next-line no-await-in-loop -- one skill at a time
    await expect(files.locator("[aria-busy=true]")).toHaveCount(0);
    // oxlint-disable-next-line no-await-in-loop -- one skill at a time
    await skill
      .getByRole("button", { exact: true, name: "See changes" })
      .click();
    // oxlint-disable-next-line no-await-in-loop -- one skill at a time
    expect(await sheetDiff(page), change.name).toEqual(
      gitDiff(machine, work, base, change.name)
    );
    for (const size of windowSizes) {
      // oxlint-disable-next-line no-await-in-loop -- one window size at a time
      await page.setViewportSize(size);
      for (const colorScheme of ["light", "dark"] as const) {
        // oxlint-disable-next-line no-await-in-loop -- one appearance at a time
        await page.emulateMedia({ colorScheme });
        // oxlint-disable-next-line no-await-in-loop -- one screenshot at a time
        await expectScreen(
          page,
          machine,
          `${change.name}-${size.width}x${size.height}.png`
        );
      }
    }
    // oxlint-disable-next-line no-await-in-loop -- one skill at a time
    await page.keyboard.press("Escape");
  }

  await list.evaluate((nav) => {
    nav.scrollTo(0, 0);
  });
  await list.getByRole("button", { exact: true, name: conflicting }).click();
  const skill = pane.getByRole("article", { name: conflicting });
  await skill.getByRole("button", { exact: true, name: "Update" }).click();
  await expect(
    skill.getByRole("note", { name: "Update has conflicts" })
  ).toContainText(
    "Your edits and the update changed the same lines in SKILL.md."
  );
  // Its warning toast says so too, and leaves after a few seconds.
  const toast = page
    .getByRole("region", { name: /^Messages/u })
    .getByText(`${conflicting} skill has conflicts`);
  await expect(toast).toBeVisible();
  await toastGone(toast);
  for (const size of windowSizes) {
    // oxlint-disable-next-line no-await-in-loop -- one window size at a time
    await page.setViewportSize(size);
    for (const colorScheme of ["light", "dark"] as const) {
      // oxlint-disable-next-line no-await-in-loop -- one appearance at a time
      await page.emulateMedia({ colorScheme });
      // oxlint-disable-next-line no-await-in-loop -- one screenshot at a time
      await expectScreen(
        page,
        machine,
        `${conflicting}-${size.width}x${size.height}.png`
      );
    }
  }
});
