// What serve sent the page in e2e/serve/install-and-remove.spec.ts. Generated: do not edit. To record it
// again, run in apps/desktop:
//   RECORD_FIXTURES=1 pnpm test:serve --project=chromium e2e/serve/install-and-remove.spec.ts
import type { Recording } from "../../harness/recorder.ts";

export const recording = {
  listings: [
    {
      commit: "3f52280cee4f84d07b9a3583a31ebeca7c35bd52",
      instance_id: "88ed202c4b5ca9b9be1a61931e06af8e",
      skills: [
        {
          description: "Write reference docs for an HTTP API from its routes",
          name: "api-docs",
          subpath: "skills/api-docs",
          tree: "5348ebae97c59462ed3c6bd28ff61606973cc280",
        },
        {
          description:
            "Write a changelog entry from merged pull requests and issues",
          name: "changelog-writer",
          subpath: "skills/changelog-writer",
          tree: "e04ae7897a249e853e754c4ec15c906aa40a4c1c",
        },
        {
          description:
            "Summarize a meeting transcript into decisions and action items",
          name: "meeting-notes",
          subpath: "skills/meeting-notes",
          tree: "e03d9dbe83d042ea294aa0068eaef6a4eceeb3b0",
        },
        {
          description: "Read, fill and flatten PDF forms",
          name: "pdf-forms",
          subpath: "skills/pdf-forms",
          tree: "1f46a981538358bf3d6b09e7631de7bf2d55d736",
        },
        {
          description:
            "Turn notes into a slide outline with one idea per slide",
          name: "slide-outline",
          subpath: "skills/slide-outline",
          tree: "20992327ebf9b3a6e797143221931a9a1048fb6a",
        },
        {
          description: "Tidy messy spreadsheets: headers, types and duplicates",
          name: "spreadsheet-cleanup",
          subpath: "skills/spreadsheet-cleanup",
          tree: "b09768d5a43041f1ab3ee1f884f59ddecc8eacdd",
        },
        {
          description: "Review SQL queries for correctness and slow joins",
          name: "sql-review",
          subpath: "skills/sql-review",
          tree: "48a515e18a6783428184ac7bee421125a9b43e9e",
        },
        {
          description: "Draft a test plan for a feature, with edge cases",
          name: "test-plan",
          subpath: "skills/test-plan",
          tree: "004b0adb3bfd7356079c69e13f3f4ad7455c842e",
        },
      ],
      source: "https://github.com/acme-labs/agent-skills",
    },
    {
      commit: "a9882655f9e4379eaa58cb3de361fac1fe93e8b9",
      instance_id: "88ed202c4b5ca9b9be1a61931e06af8e",
      skills: [
        {
          description: "Fix the lint errors in the changed files",
          name: "lint-fix",
          subpath: "skills/lint-fix",
          tree: "6e1c51798444ba5823f0edbe8c206322bf0df272",
        },
        {
          description: "Summarize a pull request for reviewers",
          name: "pr-summary",
          subpath: "skills/pr-summary",
          tree: "700b3b58ff630a698b3c44955b0bb34bb71ba448",
        },
      ],
      source: "https://github.com/northwind/skills",
    },
  ],
  runs: [
    {
      args: ["version", "--json"],
      events: [
        {
          cli_version: "dev",
          schema_version: 7,
          type: "version",
        },
        {
          ok: true,
          schema_version: 7,
          type: "result",
        },
      ],
      exit_code: 0,
      logs: [],
    },
    {
      args: ["doctor", "--json"],
      events: [
        {
          check: "git",
          detail: "git 2.43.0",
          schema_version: 7,
          status: "ok",
          type: "doctor",
        },
        {
          check: "fork_merges",
          detail: "upstream changes can be merged into hub skills",
          schema_version: 7,
          status: "ok",
          type: "doctor",
        },
        {
          check: "commit_identity",
          detail: "commits get the same id on every machine",
          schema_version: 7,
          status: "ok",
          type: "doctor",
        },
        {
          check: "home",
          detail: "/home/me/.agentx is writable",
          schema_version: 7,
          status: "ok",
          type: "doctor",
        },
        {
          check: "lock",
          detail: "no other agentx command is running",
          schema_version: 7,
          status: "ok",
          type: "doctor",
        },
        {
          check: "mutations",
          detail: "no interrupted changes",
          schema_version: 7,
          status: "ok",
          type: "doctor",
        },
        {
          check: "settings",
          detail: "/home/me/.agentx/settings.json is valid",
          schema_version: 7,
          status: "ok",
          type: "doctor",
        },
        {
          check: "store",
          detail: "/home/me/.agentx/store.git opens",
          schema_version: 7,
          status: "ok",
          type: "doctor",
        },
        {
          check: "source_remotes",
          detail: "3 source remotes the settings name",
          schema_version: 7,
          status: "ok",
          type: "doctor",
        },
        {
          check: "staged_imports",
          detail: "no import is left staged",
          schema_version: 7,
          status: "ok",
          type: "doctor",
        },
        {
          check: "library",
          detail: "/home/me/.agents/skills is writable",
          schema_version: 7,
          status: "ok",
          type: "doctor",
        },
        {
          check: "client:antigravity",
          detail: "Antigravity: /home/me/.gemini/antigravity",
          schema_version: 7,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:claude-code",
          detail: "Claude Code: /home/me/.claude",
          schema_version: 7,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:cline",
          detail: "Cline: /home/me/.cline",
          schema_version: 7,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:codex",
          detail: "Codex: /home/me/.codex",
          schema_version: 7,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:cursor",
          detail: "Grok Build: /home/me/.cursor",
          schema_version: 7,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:devin",
          detail: "Devin: /home/me/.config/devin",
          schema_version: 7,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:gemini-cli",
          detail: "Gemini CLI: /home/me/.gemini",
          schema_version: 7,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:github-copilot",
          detail: "GitHub Copilot: /home/me/.copilot",
          schema_version: 7,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:junie",
          detail: "Junie: /home/me/.junie",
          schema_version: 7,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:opencode",
          detail: "OpenCode: /home/me/.config/opencode",
          schema_version: 7,
          status: "info",
          type: "doctor",
        },
        {
          check: "clients",
          detail: "10 of 73 registered clients detected",
          schema_version: 7,
          status: "info",
          type: "doctor",
        },
        {
          ok: true,
          schema_version: 7,
          type: "result",
        },
      ],
      exit_code: 0,
      logs: [],
    },
    {
      args: ["source", "add", "northwind/skills", "--json"],
      events: [
        {
          access: "writable",
          access_checked: "2026-12-12T10:17:16Z",
          added: "2026-12-12T10:17:16.729898279Z",
          commit: "a9882655f9e4379eaa58cb3de361fac1fe93e8b9",
          default_branch: "main",
          id: "165047049ccd1f36",
          last_fetched: "2026-12-12T10:17:16Z",
          schema_version: 7,
          skills: 2,
          type: "source",
          url: "https://github.com/northwind/skills",
        },
        {
          ok: true,
          schema_version: 7,
          type: "result",
        },
      ],
      exit_code: 0,
      logs: [],
    },
    {
      args: [
        "skill",
        "add",
        "https://github.com/northwind/skills",
        "--all",
        "--except",
        "lint-fix",
        "--to",
        "claude-code",
        "--to",
        "junie",
        "--json",
      ],
      events: [
        {
          access: "writable",
          access_checked: "2026-12-12T10:17:16Z",
          added: "2026-12-12T10:17:16.729898279Z",
          commit: "a9882655f9e4379eaa58cb3de361fac1fe93e8b9",
          default_branch: "main",
          id: "165047049ccd1f36",
          last_fetched: "2026-12-12T10:17:16Z",
          schema_version: 7,
          skills: 2,
          type: "source",
          url: "https://github.com/northwind/skills",
        },
        {
          current: 1,
          phase: "blobs",
          schema_version: 7,
          subject: "pr-summary",
          total: 4,
          type: "progress",
        },
        {
          current: 2,
          phase: "import",
          schema_version: 7,
          subject: "pr-summary",
          total: 4,
          type: "progress",
        },
        {
          current: 3,
          phase: "install",
          schema_version: 7,
          subject: "pr-summary",
          total: 4,
          type: "progress",
        },
        {
          current: 4,
          phase: "rescan",
          schema_version: 7,
          total: 4,
          type: "progress",
        },
        {
          content_hash:
            "2d2101b2a4bf3833772818a0e82b1c130b625bd7bf1bace5468b61452e3a8e75",
          drift: ["missing"],
          kind: "managed",
          name: "pr-summary",
          placements: [
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/pr-summary",
            },
            {
              configuration: "junie",
              kind: "copy",
              mode: "copy",
              path: "/home/me/.junie/skills/pr-summary",
            },
          ],
          schema_version: 7,
          source: "https://github.com/northwind/skills",
          source_hash:
            "2d2101b2a4bf3833772818a0e82b1c130b625bd7bf1bace5468b61452e3a8e75",
          state: "current",
          subpath: "skills/pr-summary",
          type: "library_skill",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
        {
          ok: true,
          schema_version: 7,
          summary:
            "installed pr-summary from https://github.com/northwind/skills under skills/pr-summary in 2 configurations, 1 placement as copy; always available to universal clients: cline, codex, cursor, devin, gemini-cli, github-copilot, opencode",
          type: "result",
        },
      ],
      exit_code: 0,
      logs: [],
    },
    {
      args: ["skill", "remove", "pr-summary", "--json"],
      events: [
        {
          ok: true,
          schema_version: 7,
          summary:
            "removed pr-summary from the library, 9 placements and its import branch",
          type: "result",
        },
      ],
      exit_code: 0,
      logs: [],
    },
    {
      args: [
        "source",
        "remove",
        "https://github.com/northwind/skills",
        "--json",
      ],
      events: [
        {
          id: "165047049ccd1f36",
          schema_version: 7,
          type: "source",
          url: "https://github.com/northwind/skills",
        },
        {
          ok: true,
          schema_version: 7,
          type: "result",
        },
      ],
      exit_code: 0,
      logs: [],
    },
  ],
  serve: [
    {
      adoptable: [
        {
          skills: ["readme-polish"],
          source: "https://github.com/orbit-tools/skills",
          tool: "vercel",
        },
      ],
      configurations: [
        {
          client: "antigravity",
          enabled: true,
          id: "antigravity",
          logical_id:
            "configuration:a0cc93b0f56401a4660e96cb2f81b0935fe2256c143661b1a44402fc997e255e",
          name: "Antigravity",
          path: "/home/me/.gemini/antigravity",
          physical_id:
            "configuration:a0cc93b0f56401a4660e96cb2f81b0935fe2256c143661b1a44402fc997e255e",
          placement: "symlink",
          reads_library: false,
          skill_dirs: ["/home/me/.gemini/config/skills"],
        },
        {
          client: "claude-code",
          enabled: true,
          id: "claude-code",
          logical_id:
            "configuration:ac215e91242c09de528e5eba56c97b16225fa7f47e2e81c3567964632c0bd873",
          name: "Claude Code",
          path: "/home/me/.claude",
          physical_id:
            "configuration:ac215e91242c09de528e5eba56c97b16225fa7f47e2e81c3567964632c0bd873",
          placement: "symlink",
          reads_library: false,
          skill_dirs: ["/home/me/.claude/skills"],
        },
        {
          client: "cline",
          enabled: false,
          id: "cline",
          logical_id:
            "configuration:8295542898d12d5de42404e0ce5fd0ce112c49f85d165b7fde91bb05e115a47c",
          name: "Cline",
          path: "/home/me/.cline",
          physical_id:
            "configuration:8295542898d12d5de42404e0ce5fd0ce112c49f85d165b7fde91bb05e115a47c",
          placement: "library",
          reads_library: true,
          skill_dirs: ["/home/me/.agents/skills", "/home/me/.cline/skills"],
        },
        {
          client: "codex",
          enabled: true,
          id: "codex",
          logical_id:
            "configuration:e6329b5c0dfda157de030840ed472b6a3ff7860f82cce939f7102262afc53139",
          name: "Codex",
          path: "/home/me/.codex",
          physical_id:
            "configuration:e6329b5c0dfda157de030840ed472b6a3ff7860f82cce939f7102262afc53139",
          placement: "library",
          reads_library: true,
          skill_dirs: [
            "/home/me/.agents/skills",
            "/home/me/.codex/skills",
            "/home/me/.codex/skills/.system",
          ],
        },
        {
          client: "cursor",
          enabled: true,
          id: "cursor",
          logical_id:
            "configuration:12000f1afcda3dceedb624665d58c4a558174510f3ab1b34e9aef283a7073143",
          name: "Grok Build",
          path: "/home/me/.cursor",
          physical_id:
            "configuration:12000f1afcda3dceedb624665d58c4a558174510f3ab1b34e9aef283a7073143",
          placement: "library",
          reads_library: true,
          skill_dirs: [
            "/home/me/.agents/skills",
            "/home/me/.cursor/skills",
            "/home/me/.cursor/skills-cursor",
          ],
        },
        {
          client: "devin",
          enabled: true,
          id: "devin",
          logical_id:
            "configuration:5bf00521f9c71467416374cad0153ea24313fd32369061e36e2f0ca401d2f03d",
          name: "Devin",
          path: "/home/me/.config/devin",
          physical_id:
            "configuration:5bf00521f9c71467416374cad0153ea24313fd32369061e36e2f0ca401d2f03d",
          placement: "library",
          reads_library: true,
          skill_dirs: [
            "/home/me/.agents/skills",
            "/home/me/.config/devin/skills",
          ],
        },
        {
          client: "gemini-cli",
          enabled: true,
          id: "gemini-cli",
          logical_id:
            "configuration:88f1f9cb9fc4bd25792eb45a2e6ea9cf3d1c04f374e6752b3cd8330d99785f3b",
          name: "Gemini CLI",
          path: "/home/me/.gemini",
          physical_id:
            "configuration:88f1f9cb9fc4bd25792eb45a2e6ea9cf3d1c04f374e6752b3cd8330d99785f3b",
          placement: "library",
          reads_library: true,
          skill_dirs: ["/home/me/.agents/skills", "/home/me/.gemini/skills"],
        },
        {
          client: "github-copilot",
          enabled: true,
          id: "github-copilot",
          logical_id:
            "configuration:305fc436f6054713d96be6c2dbfe78f466dfe245fbccf7b0ca681e593facd8d2",
          name: "GitHub Copilot",
          path: "/home/me/.copilot",
          physical_id:
            "configuration:305fc436f6054713d96be6c2dbfe78f466dfe245fbccf7b0ca681e593facd8d2",
          placement: "library",
          reads_library: true,
          skill_dirs: ["/home/me/.agents/skills", "/home/me/.copilot/skills"],
        },
        {
          client: "junie",
          enabled: true,
          id: "junie",
          logical_id:
            "configuration:809af5acbbb3030f25a4ec4b3de53e2c43374898f5ef280cd798fb3788551e08",
          name: "Junie",
          path: "/home/me/.junie",
          physical_id:
            "configuration:809af5acbbb3030f25a4ec4b3de53e2c43374898f5ef280cd798fb3788551e08",
          placement: "copy",
          reads_library: false,
          skill_dirs: ["/home/me/.junie/skills"],
        },
        {
          client: "opencode",
          enabled: true,
          id: "opencode",
          logical_id:
            "configuration:ce38c952867efa4cbb7b555eac376a7ac93e083aba3d49482ba1665567f36399",
          name: "OpenCode",
          path: "/home/me/.config/opencode",
          physical_id:
            "configuration:ce38c952867efa4cbb7b555eac376a7ac93e083aba3d49482ba1665567f36399",
          placement: "library",
          reads_library: true,
          skill_dirs: [
            "/home/me/.agents/skills",
            "/home/me/.config/opencode/skills",
          ],
        },
      ],
      edges: [
        {
          from: "configuration:12000f1afcda3dceedb624665d58c4a558174510f3ab1b34e9aef283a7073143",
          to: "server:4f9a2ae0b171af55f56df691adecfb3e353decf781d91563b2dbaece845117bb",
        },
        {
          from: "configuration:12000f1afcda3dceedb624665d58c4a558174510f3ab1b34e9aef283a7073143",
          to: "server:7ab2675d7757a915884a49a43ebda99e9bbe062fb9375270affd2a788b70e94e",
        },
        {
          from: "configuration:ac215e91242c09de528e5eba56c97b16225fa7f47e2e81c3567964632c0bd873",
          to: "plugin:273e71c0258b11bb33b59fe39f7ba81d423c6cca2d19e93d8159ae6d0183dcbb",
        },
        {
          from: "configuration:ac215e91242c09de528e5eba56c97b16225fa7f47e2e81c3567964632c0bd873",
          to: "server:3a4d5780952d9b5bc0913aecae034566cb338b5f7c67c798118953c33e3c4d4c",
        },
        {
          from: "configuration:ac215e91242c09de528e5eba56c97b16225fa7f47e2e81c3567964632c0bd873",
          to: "server:4f9a2ae0b171af55f56df691adecfb3e353decf781d91563b2dbaece845117bb",
        },
        {
          from: "configuration:ac215e91242c09de528e5eba56c97b16225fa7f47e2e81c3567964632c0bd873",
          to: "server:868f740bc48e52c370ba948aabfefa0f644c3c6f9fdb9eb047145e6e6dc2bda4",
        },
        {
          from: "configuration:ac215e91242c09de528e5eba56c97b16225fa7f47e2e81c3567964632c0bd873",
          to: "server:b7599ed68119394f6add7def163a454552d23e1b714671ab6576234ae93d3ccf",
        },
        {
          from: "configuration:e6329b5c0dfda157de030840ed472b6a3ff7860f82cce939f7102262afc53139",
          to: "server:03b3fe3e6d4b7b19d5e977c247effc20129ff7f7717f1382f283e524fe004ece",
        },
        {
          from: "configuration:e6329b5c0dfda157de030840ed472b6a3ff7860f82cce939f7102262afc53139",
          to: "server:4f9a2ae0b171af55f56df691adecfb3e353decf781d91563b2dbaece845117bb",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "configuration:12000f1afcda3dceedb624665d58c4a558174510f3ab1b34e9aef283a7073143",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "configuration:305fc436f6054713d96be6c2dbfe78f466dfe245fbccf7b0ca681e593facd8d2",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "configuration:5bf00521f9c71467416374cad0153ea24313fd32369061e36e2f0ca401d2f03d",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "configuration:809af5acbbb3030f25a4ec4b3de53e2c43374898f5ef280cd798fb3788551e08",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "configuration:8295542898d12d5de42404e0ce5fd0ce112c49f85d165b7fde91bb05e115a47c",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "configuration:88f1f9cb9fc4bd25792eb45a2e6ea9cf3d1c04f374e6752b3cd8330d99785f3b",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "configuration:a0cc93b0f56401a4660e96cb2f81b0935fe2256c143661b1a44402fc997e255e",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "configuration:ac215e91242c09de528e5eba56c97b16225fa7f47e2e81c3567964632c0bd873",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "configuration:ce38c952867efa4cbb7b555eac376a7ac93e083aba3d49482ba1665567f36399",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "configuration:e6329b5c0dfda157de030840ed472b6a3ff7860f82cce939f7102262afc53139",
        },
        {
          from: "plugin:273e71c0258b11bb33b59fe39f7ba81d423c6cca2d19e93d8159ae6d0183dcbb",
          to: "server:868f740bc48e52c370ba948aabfefa0f644c3c6f9fdb9eb047145e6e6dc2bda4",
        },
        {
          from: "plugin:273e71c0258b11bb33b59fe39f7ba81d423c6cca2d19e93d8159ae6d0183dcbb",
          to: "skill:712a9c902fe08c7ef7782383f99530d9b64f4fa94e717e7fc8ee97bea5e4d886",
        },
        {
          from: "plugin:273e71c0258b11bb33b59fe39f7ba81d423c6cca2d19e93d8159ae6d0183dcbb",
          to: "skill:fb447fc29b3bf1bf07e2bd28fd46848f0caef01dd140043bbcd51ea6541b0957",
        },
      ],
      installs: [
        {
          added: "2026-12-12T10:17:14Z",
          fork_id: "20499fcd-6d4e-4c7e-984f-dbd453406673",
          name: "release-notes",
        },
        {
          added: "2026-12-12T10:17:14Z",
          fork_id: "527e6838-e838-476a-a370-4caeae1863ab",
          name: "standup-summary",
        },
        {
          added: "2026-12-12T10:17:14Z",
          fork_id: "b864a8fb-7af8-4016-a22a-2697e3ba1402",
          name: "changelog-house-style",
        },
        {
          added: "2026-12-12T10:17:13Z",
          hash: "3f310936c550f1a640cc7cb1fe89e6acea0b012928a5dcbc023695a3ad81c043",
          name: "api-docs",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          subpath: "skills/api-docs",
        },
        {
          added: "2026-12-12T10:17:13Z",
          hash: "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
          name: "changelog-writer",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          subpath: "skills/changelog-writer",
        },
        {
          added: "2026-12-12T10:17:13Z",
          hash: "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
          name: "meeting-notes",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          subpath: "skills/meeting-notes",
        },
        {
          added: "2026-12-12T10:17:13Z",
          hash: "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
          name: "pdf-forms",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          subpath: "skills/pdf-forms",
        },
        {
          added: "2026-12-12T10:17:13Z",
          hash: "472a8f936182103f972e1e8a34c0ff56901e97e1c715f9e739003c7635631498",
          name: "slide-outline",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          subpath: "skills/slide-outline",
        },
        {
          added: "2026-12-12T10:17:13Z",
          hash: "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
          name: "spreadsheet-cleanup",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          subpath: "skills/spreadsheet-cleanup",
        },
        {
          added: "2026-12-12T10:17:13Z",
          hash: "d5a7af9524be4666381eacd4382c9f02f42c5c5adb55bb1f3381dd794ad0ad41",
          name: "test-plan",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          subpath: "skills/test-plan",
        },
        {
          added: "2026-12-12T10:17:17Z",
          hash: "2d2101b2a4bf3833772818a0e82b1c130b625bd7bf1bace5468b61452e3a8e75",
          name: "pr-summary",
          removed: "2026-12-12T10:17:18Z",
          source: "https://github.com/northwind/skills",
          source_commit: "a9882655f9e4379eaa58cb3de361fac1fe93e8b9",
          subpath: "skills/pr-summary",
        },
        {
          added: "2026-12-12T10:17:13Z",
          hash: "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
          name: "code-review-checklist",
          source: "https://github.com/paperplane-dev/skills",
          source_commit: "7bc7f0790d91d90059186c7cc2db57f2bb94da65",
          subpath: "skills/code-review-checklist",
        },
        {
          added: "2026-12-12T10:17:13Z",
          hash: "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
          name: "commit-message",
          source: "https://github.com/paperplane-dev/skills",
          source_commit: "7bc7f0790d91d90059186c7cc2db57f2bb94da65",
          subpath: "skills/commit-message",
        },
        {
          added: "2026-12-12T10:17:13Z",
          hash: "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
          name: "dependency-audit",
          source: "https://github.com/paperplane-dev/skills",
          source_commit: "7bc7f0790d91d90059186c7cc2db57f2bb94da65",
          subpath: "skills/dependency-audit",
        },
      ],
      instance_id: "88ed202c4b5ca9b9be1a61931e06af8e",
      library: [
        {
          content_hash:
            "3f310936c550f1a640cc7cb1fe89e6acea0b012928a5dcbc023695a3ad81c043",
          drift: ["missing"],
          kind: "managed",
          name: "api-docs",
          placements: [
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/api-docs",
            },
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/api-docs",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/api-docs",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/api-docs",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/api-docs",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/api-docs",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/api-docs",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/api-docs",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "3f310936c550f1a640cc7cb1fe89e6acea0b012928a5dcbc023695a3ad81c043",
          state: "current",
          subpath: "skills/api-docs",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
        {
          candidate: {
            content_hash:
              "4beed35e74a790bf317d4d8d0640d436819ab9383140e8a1f19859c7db97d12f",
          },
          content_hash:
            "8bb3e50e1f3c72264e1af55b7f2cc0765617e8c2288f25eca0480e77408ec345",
          fork_id: "b864a8fb-7af8-4016-a22a-2697e3ba1402",
          kind: "managed",
          name: "changelog-house-style",
          placements: [
            {
              configuration: "antigravity",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.gemini/config/skills/changelog-house-style",
            },
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/changelog-house-style",
            },
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
            {
              configuration: "junie",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.junie/skills/changelog-house-style",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
          ],
          source: "https://github.com/example-dev/agentx-hub",
          source_hash:
            "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
          state: "current",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
          upstream: "https://github.com/acme-labs/agent-skills",
          upstream_subpath: "skills/changelog-writer",
        },
        {
          candidate: {
            content_hash:
              "4beed35e74a790bf317d4d8d0640d436819ab9383140e8a1f19859c7db97d12f",
          },
          content_hash:
            "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
          kind: "managed",
          name: "changelog-writer",
          placements: [
            {
              configuration: "antigravity",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.gemini/config/skills/changelog-writer",
            },
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/changelog-writer",
            },
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              configuration: "junie",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.junie/skills/changelog-writer",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/changelog-writer",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
          state: "current",
          subpath: "skills/changelog-writer",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
        {
          content_hash:
            "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
          kind: "managed",
          name: "code-review-checklist",
          placements: [
            {
              configuration: "antigravity",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.gemini/config/skills/code-review-checklist",
            },
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/code-review-checklist",
            },
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              configuration: "junie",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.junie/skills/code-review-checklist",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
          ],
          source: "https://github.com/paperplane-dev/skills",
          source_hash:
            "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
          state: "current",
          subpath: "skills/code-review-checklist",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
        {
          content_hash:
            "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
          kind: "managed",
          name: "commit-message",
          placements: [
            {
              configuration: "antigravity",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.gemini/config/skills/commit-message",
            },
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/commit-message",
            },
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/commit-message",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/commit-message",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/commit-message",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/commit-message",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/commit-message",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/commit-message",
            },
            {
              configuration: "junie",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.junie/skills/commit-message",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/commit-message",
            },
          ],
          source: "https://github.com/paperplane-dev/skills",
          source_hash:
            "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
          state: "current",
          subpath: "skills/commit-message",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
        {
          content_hash:
            "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
          kind: "managed",
          name: "dependency-audit",
          placements: [
            {
              configuration: "antigravity",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.gemini/config/skills/dependency-audit",
            },
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/dependency-audit",
            },
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              configuration: "junie",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.junie/skills/dependency-audit",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/dependency-audit",
            },
          ],
          source: "https://github.com/paperplane-dev/skills",
          source_hash:
            "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
          state: "current",
          subpath: "skills/dependency-audit",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
        {
          content_hash:
            "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
          kind: "managed",
          name: "meeting-notes",
          placements: [
            {
              configuration: "antigravity",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.gemini/config/skills/meeting-notes",
            },
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/meeting-notes",
            },
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              configuration: "junie",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.junie/skills/meeting-notes",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/meeting-notes",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
          state: "current",
          subpath: "skills/meeting-notes",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
        {
          candidate: {
            content_hash:
              "69d092c39eccd0d30ddff98f45369f7ac791562e5d3e8ab99683894306be09f0",
          },
          content_hash:
            "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
          kind: "managed",
          name: "pdf-forms",
          placements: [
            {
              configuration: "antigravity",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.gemini/config/skills/pdf-forms",
            },
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/pdf-forms",
            },
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              configuration: "junie",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.junie/skills/pdf-forms",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/pdf-forms",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
          state: "current",
          subpath: "skills/pdf-forms",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
        {
          content_hash:
            "8b996ebb9065d904eaef4e64b414ec0ff802de5818b4f557888caa8d83d6e2d9",
          kind: "unmanaged",
          name: "readme-polish",
          placements: [
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/readme-polish",
            },
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/readme-polish",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/readme-polish",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/readme-polish",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/readme-polish",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/readme-polish",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/readme-polish",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/readme-polish",
            },
          ],
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
        {
          content_hash:
            "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
          fork_id: "20499fcd-6d4e-4c7e-984f-dbd453406673",
          kind: "managed",
          name: "release-notes",
          placements: [
            {
              configuration: "antigravity",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.gemini/config/skills/release-notes",
            },
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/release-notes",
            },
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/release-notes",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/release-notes",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/release-notes",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/release-notes",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/release-notes",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/release-notes",
            },
            {
              configuration: "junie",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.junie/skills/release-notes",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/release-notes",
            },
          ],
          source: "https://github.com/example-dev/agentx-hub",
          state: "current",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
        {
          content_hash:
            "472a8f936182103f972e1e8a34c0ff56901e97e1c715f9e739003c7635631498",
          drift: ["missing"],
          kind: "managed",
          name: "slide-outline",
          placements: [
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/slide-outline",
            },
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/slide-outline",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/slide-outline",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/slide-outline",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/slide-outline",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/slide-outline",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/slide-outline",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/slide-outline",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "472a8f936182103f972e1e8a34c0ff56901e97e1c715f9e739003c7635631498",
          state: "current",
          subpath: "skills/slide-outline",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
        {
          content_hash:
            "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
          kind: "managed",
          name: "spreadsheet-cleanup",
          placements: [
            {
              configuration: "antigravity",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.gemini/config/skills/spreadsheet-cleanup",
            },
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/spreadsheet-cleanup",
            },
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              configuration: "junie",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.junie/skills/spreadsheet-cleanup",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
          state: "current",
          subpath: "skills/spreadsheet-cleanup",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
        {
          content_hash:
            "9514aa58d4d1c835f37763f792e3ae7ce064a95b0020015e019ed1bb46ba9c1e",
          fork_id: "527e6838-e838-476a-a370-4caeae1863ab",
          kind: "managed",
          name: "standup-summary",
          placements: [
            {
              configuration: "antigravity",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.gemini/config/skills/standup-summary",
            },
            {
              configuration: "claude-code",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.claude/skills/standup-summary",
            },
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/standup-summary",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/standup-summary",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/standup-summary",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/standup-summary",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/standup-summary",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/standup-summary",
            },
            {
              configuration: "junie",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.junie/skills/standup-summary",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/standup-summary",
            },
          ],
          source: "https://github.com/example-dev/agentx-hub",
          state: "modified",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
        {
          content_hash:
            "d5a7af9524be4666381eacd4382c9f02f42c5c5adb55bb1f3381dd794ad0ad41",
          drift: ["missing"],
          kind: "managed",
          name: "test-plan",
          placements: [
            {
              configuration: "cline",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/test-plan",
            },
            {
              configuration: "codex",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/test-plan",
            },
            {
              configuration: "cursor",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/test-plan",
            },
            {
              configuration: "devin",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/test-plan",
            },
            {
              configuration: "gemini-cli",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/test-plan",
            },
            {
              configuration: "github-copilot",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/test-plan",
            },
            {
              configuration: "opencode",
              kind: "library",
              mode: "library",
              path: "/home/me/.agents/skills/test-plan",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "d5a7af9524be4666381eacd4382c9f02f42c5c5adb55bb1f3381dd794ad0ad41",
          state: "current",
          subpath: "skills/test-plan",
          universal: [
            "cline",
            "codex",
            "cursor",
            "devin",
            "gemini-cli",
            "github-copilot",
            "opencode",
          ],
        },
      ],
      machine: {
        derivation: "platform",
        home: "/home/me/.agentx",
        id: "dca9a6158c920b7187d65b914641f4fa",
        label: "laptop",
        library: "/home/me/.agents/skills",
        settings_file: "/home/me/.agentx/settings.json",
      },
      mcp_servers: [
        {
          logical_id:
            "server:70ed17d16bc2daab4940759cc466d88ff23d78f913feb344e9a641438ed6a559",
          name: "web-fetch",
          occurrences: [
            {
              args: ["web-fetch-mcp==0.6"],
              command: "uvx",
              config_file: "/home/me/.codex/config.toml",
              configuration: "codex",
              env_keys: [],
              handshake: false,
              header_keys: [],
              id: "occurrence:20f9d7a3d0269d6e17a9245cb73cc2bcdebf25492cd319bebafb3f5b794faffc",
              name: "web-fetch",
              signature: "none",
              transport: "stdio",
              url: "",
            },
          ],
          physical_id:
            "server:03b3fe3e6d4b7b19d5e977c247effc20129ff7f7717f1382f283e524fe004ece",
          versions: [],
        },
        {
          logical_id:
            "server:2396e1e285a05b0dece235b1deebbbbefbb2a14dd5af917aa262486e5d679346",
          name: "postgres",
          occurrences: [
            {
              args: [
                "run",
                "-i",
                "--rm",
                "-e",
                "DATABASE_URL",
                "ghcr.io/acme-labs/postgres-mcp:2.1",
              ],
              command: "docker",
              config_file: "/home/me/.claude.json",
              configuration: "claude-code",
              env_keys: ["DATABASE_URL"],
              handshake: false,
              header_keys: [],
              id: "occurrence:0c81e560a52c924863c77d50d5d4068704110b8d59767edafb99f82157a6b6b1",
              name: "postgres",
              signature: "none",
              transport: "stdio",
              url: "",
            },
          ],
          physical_id:
            "server:3a4d5780952d9b5bc0913aecae034566cb338b5f7c67c798118953c33e3c4d4c",
          versions: [],
        },
        {
          logical_id:
            "server:9fa274e391a2816a70a1905f98d4e616d78aac998b38c53b0868e008228e0f6c",
          name: "docs-search",
          occurrences: [
            {
              args: ["-y", "@acme-labs/docs-search-mcp"],
              command: "npx",
              config_file: "/home/me/.cursor/mcp.json",
              configuration: "cursor",
              env_keys: [],
              handshake: false,
              header_keys: [],
              id: "occurrence:017634e6c028104ef0d51f89c41b54ce0a746532e871f2322712a600351e6f9e",
              name: "docs-search",
              signature: "none",
              transport: "stdio",
              url: "",
            },
            {
              args: ["-y", "@acme-labs/docs-search-mcp@1.4.0"],
              command: "npx",
              config_file: "/home/me/.codex/config.toml",
              configuration: "codex",
              env_keys: [],
              handshake: false,
              header_keys: [],
              id: "occurrence:6b2170796f96ec69bd905ab84cf0883a1987a8e8f48e170c6d9aa75254aa8945",
              name: "docs-search",
              signature: "none",
              transport: "stdio",
              url: "",
            },
            {
              args: ["-y", "@acme-labs/docs-search-mcp@1.4.0"],
              command: "npx",
              config_file: "/home/me/.claude.json",
              configuration: "claude-code",
              env_keys: [],
              handshake: false,
              header_keys: [],
              id: "occurrence:b25dfa5ab74119bc9aeb83ab955609d046a826ca61f247f64910490a80dcce60",
              name: "docs-search",
              signature: "none",
              transport: "stdio",
              url: "",
            },
          ],
          physical_id:
            "server:4f9a2ae0b171af55f56df691adecfb3e353decf781d91563b2dbaece845117bb",
          versions: [],
        },
        {
          logical_id:
            "server:d02984b20acfe31a5c90de23fd49e31f8d90e884c647fd2c61245da74d6228df",
          name: "design-tokens",
          occurrences: [
            {
              args: [],
              command: "",
              config_file: "/home/me/.cursor/mcp.json",
              configuration: "cursor",
              env_keys: [],
              handshake: false,
              header_keys: [],
              id: "occurrence:b012279a1f6889cf35d2aa2eed2f01118edbc43b0c09d134c510bf23c326cc98",
              name: "design-tokens",
              signature: "none",
              transport: "streamable-http",
              url: "https://mcp.example.com/design-tokens",
            },
          ],
          physical_id:
            "server:7ab2675d7757a915884a49a43ebda99e9bbe062fb9375270affd2a788b70e94e",
          versions: [],
        },
        {
          logical_id:
            "server:50f151c9db5395624a46a228ef138bf8aeab5b2e8a56ff4d6e1628ebb651cd60",
          name: "release-api",
          occurrences: [
            {
              args: [
                "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/server/index.js",
              ],
              command: "node",
              config_file:
                "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/.mcp.json",
              configuration: "claude-code",
              env_keys: [],
              handshake: false,
              header_keys: [],
              id: "occurrence:85d68fda45effb87698cd97f6d22712639b1c7be94a7b58e0f98e37ab32ad440",
              name: "release-api",
              plugin: "release-kit",
              signature: "none",
              transport: "stdio",
              url: "",
            },
          ],
          physical_id:
            "server:868f740bc48e52c370ba948aabfefa0f644c3c6f9fdb9eb047145e6e6dc2bda4",
          versions: [],
        },
        {
          logical_id:
            "server:0740a72543362ebe6351f29c90ad7b6918b1e4a8dac7cb0f7a08f79771379df7",
          name: "issue-tracker",
          occurrences: [
            {
              args: [],
              command: "",
              config_file: "/home/me/.claude.json",
              configuration: "claude-code",
              env_keys: [],
              handshake: false,
              header_keys: ["Authorization"],
              id: "occurrence:921ef653eb5e16a883d018721aac1aab7276f0e27e6469adfce61509017606e0",
              name: "issue-tracker",
              signature: "none",
              transport: "streamable-http",
              url: "https://mcp.example.com/issues",
            },
          ],
          physical_id:
            "server:b7599ed68119394f6add7def163a454552d23e1b714671ab6576234ae93d3ccf",
          versions: [],
        },
      ],
      plugins: [
        {
          configuration: "claude-code",
          enabled: true,
          hooks: [],
          logical_id:
            "plugin:4dfed6fcaebb0a0b256ae1ec8bc0d65f5bb6221aee098e6c7af2a9d223802747",
          marketplace: "acme-labs",
          name: "release-kit",
          path: "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0",
          physical_id:
            "plugin:273e71c0258b11bb33b59fe39f7ba81d423c6cca2d19e93d8159ae6d0183dcbb",
          url: "https://github.com/acme-labs/claude-plugins",
          version: "1.3.0",
        },
      ],
      scan_counter: 6,
      schema_version: 7,
      settings: {
        ignore_system_files: true,
        telemetry: "off",
      },
      skills: [
        {
          logical_id:
            "skill:da9c99c29f7603e3434ec5414fb873eff38d8a20d6b9852634408b33aa0b84bf",
          name: "code-review-checklist",
          origin: {
            kind: "source",
            source: "https://github.com/paperplane-dev/skills",
          },
          physical_id:
            "skill:125676ad463d8c986fb453d45ca3f7ad63d40baeacea7597baeef915345ef0f1",
          placements: [
            {
              content_hash:
                "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
              id: "placement:2032439bd10f739cf34568fc05952e611d567feaf4c1853ef127624bded67146",
              kind: "symlink",
              path: "/home/me/.junie/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              content_hash:
                "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
              id: "placement:356f38a3c4a200fbc7cd98b680b012b69aa0bde8ede2ef03fdc28110e7b6a30b",
              kind: "symlink",
              path: "/home/me/.claude/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              content_hash:
                "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
              id: "placement:91bc63f229817243b2f7ce74421ba63937d22838c169af21e2f2003e3afe8438",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              content_hash:
                "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
              id: "placement:9279aa99cdaba750e44ffff2db723d1705e364ab3dbcd93800443b5d6e79d4dd",
              kind: "directory",
              path: "/home/me/.agents/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
            },
          ],
          versions: [
            {
              content_hash:
                "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
              description: "Check a pull request against a review checklist",
            },
          ],
        },
        {
          logical_id:
            "skill:6509ea909b3b9d6edf22bb02f9a67265df40258748a34308aa1ddbc377231819",
          name: "spreadsheet-cleanup",
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:1e625b0a6d4bdbdc04dc606f6f5f0df4f66aadb6e04c57ebd2ad4c898f9ce8c5",
          placements: [
            {
              content_hash:
                "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
              id: "placement:44f915abc33d12d109f50c01ce710451fc18169f1d2f347e6201a29ace362dbd",
              kind: "directory",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              content_hash:
                "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
              id: "placement:5a928f09805aa6a7a19214abc270bf196a38fee98fa30842cd85c174505d51b9",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              content_hash:
                "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
              id: "placement:5e02cec4a4f3680cb3b0131932db5420efb1c3374ace6c78fbe402a8842e8af3",
              kind: "symlink",
              path: "/home/me/.claude/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              content_hash:
                "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
              id: "placement:c53223ffa2633c5eec4b3446f4cbec23a5a3f9463358c7d557654c13c0825ca8",
              kind: "symlink",
              path: "/home/me/.junie/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
          ],
          versions: [
            {
              content_hash:
                "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
              description:
                "Tidy messy spreadsheets: headers, types and duplicates",
            },
          ],
        },
        {
          logical_id:
            "skill:e686ec5143cc22ede87c0f9100748121c9fc25b885c67431f283a4182a411559",
          name: "pdf-forms",
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:390e38041b3f9399fe796b63c1fb109c2a31c80ec889fa61b51326c92e6a6f88",
          placements: [
            {
              content_hash:
                "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
              id: "placement:2c1be09a27fe2fd1b90996dc27696ce955b91575f133b6466b7d8c5e8937db46",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              content_hash:
                "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
              id: "placement:b8010f92c6d4826495863ce5f6cdacb3594b69fa609e85d59dc67cc466e4670d",
              kind: "symlink",
              path: "/home/me/.claude/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              content_hash:
                "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
              id: "placement:bd9bbc3adbae7daff94dae596890ca94e0aa847af2383ae8c653f244b124bda6",
              kind: "symlink",
              path: "/home/me/.junie/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              content_hash:
                "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
              id: "placement:fdaeedc2fe6d0c1ad0d31bed6ac6877b976dfe0cf0fea1dde4609f233afacc45",
              kind: "directory",
              path: "/home/me/.agents/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
            },
          ],
          versions: [
            {
              content_hash:
                "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
              description: "Read, fill and flatten PDF forms",
            },
          ],
        },
        {
          logical_id:
            "skill:d71a4858816e455df026e0cc19cef74e70981dedb438ff8ca897abaa49e6c522",
          name: "release-notes",
          origin: {
            kind: "hub",
          },
          physical_id:
            "skill:43d69ad86d0d84bc97b47615293bbea3dfad68d25ad75aadc5f0e5db35c9aa3f",
          placements: [
            {
              content_hash:
                "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
              id: "placement:234fd7b03b37757dfe365e1de31c36d2e540ad3cf69b2a4051e6dd5fbe67ac9a",
              kind: "symlink",
              path: "/home/me/.agents/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
            },
            {
              content_hash:
                "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
              id: "placement:390c2ea4338b128c61e31fdf425b6490c88916b5f0e606b2edabf645af8bc843",
              kind: "symlink",
              path: "/home/me/.junie/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
            },
            {
              content_hash:
                "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
              id: "placement:8c3520aaaeedb87cc7fedd29ed4beaf1987d91d9f5e50ec946b8b84e108bbfe9",
              kind: "symlink",
              path: "/home/me/.claude/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
            },
            {
              content_hash:
                "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
              id: "placement:8f7420f226e243066bb83d269e8940f5c0645f90b370670c00828fbe357256af",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
            },
          ],
          versions: [
            {
              content_hash:
                "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
              description: "Draft release notes from merged pull requests",
            },
          ],
        },
        {
          logical_id:
            "skill:79def637a295ae8e593f1b4b6e91b41cbbbaca0382b77dc8f3a6adc0bcd9f0c9",
          name: "changelog-house-style",
          origin: {
            kind: "hub",
          },
          physical_id:
            "skill:545442a9d3377f40dddb8868ce93d58267aa842233fee7c7668fa23d19914ab2",
          placements: [
            {
              content_hash:
                "8bb3e50e1f3c72264e1af55b7f2cc0765617e8c2288f25eca0480e77408ec345",
              id: "placement:334ab7f321cc09d336addc2616f928284b14bedf7fc153b7bd6c9560e27504be",
              kind: "symlink",
              path: "/home/me/.agents/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
            },
            {
              content_hash:
                "8bb3e50e1f3c72264e1af55b7f2cc0765617e8c2288f25eca0480e77408ec345",
              id: "placement:55f03c941b67788a72f3005361bccecd37425102e3ba5cd192e8603d34a3a3ff",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
            },
            {
              content_hash:
                "8bb3e50e1f3c72264e1af55b7f2cc0765617e8c2288f25eca0480e77408ec345",
              id: "placement:db816e2f5f957c4a7779ba5c3926e5ccb4307f550cadd2744de35799cbbc8793",
              kind: "symlink",
              path: "/home/me/.claude/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
            },
            {
              content_hash:
                "8bb3e50e1f3c72264e1af55b7f2cc0765617e8c2288f25eca0480e77408ec345",
              id: "placement:f0a4ce0cdf9e3870ce7f5ac29ca594a85dc6d089b64d915052df9dbeb1feb0c2",
              kind: "symlink",
              path: "/home/me/.junie/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
            },
          ],
          versions: [
            {
              content_hash:
                "8bb3e50e1f3c72264e1af55b7f2cc0765617e8c2288f25eca0480e77408ec345",
              description: "Write a changelog entry from merged pull requests",
            },
          ],
        },
        {
          logical_id:
            "skill:43ab3e8108b67d76ace7f9a36a6819072be5d7289b4f45494f974f4e8d42db1b",
          name: "standup-summary",
          origin: {
            kind: "hub",
          },
          physical_id:
            "skill:5b6c767afffdf6679f45a0d6eb2ecdd3d29ad5816d559ee572c3bffe8678450c",
          placements: [
            {
              content_hash:
                "9514aa58d4d1c835f37763f792e3ae7ce064a95b0020015e019ed1bb46ba9c1e",
              id: "placement:20035f45fbc8b104c5ae547509996852fbadd23aa3842b4419925f7f11beb864",
              kind: "symlink",
              path: "/home/me/.agents/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
            },
            {
              content_hash:
                "9514aa58d4d1c835f37763f792e3ae7ce064a95b0020015e019ed1bb46ba9c1e",
              id: "placement:62246513f203ed67bb67dbb5d1d0b509cedaa294fe949a459122a883c0c174a9",
              kind: "symlink",
              path: "/home/me/.junie/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
            },
            {
              content_hash:
                "9514aa58d4d1c835f37763f792e3ae7ce064a95b0020015e019ed1bb46ba9c1e",
              id: "placement:7072f36d8e8376f046b375555d1c6e38454a2a999270a7a9ef80800794c3ee52",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
            },
            {
              content_hash:
                "9514aa58d4d1c835f37763f792e3ae7ce064a95b0020015e019ed1bb46ba9c1e",
              id: "placement:9891e428080183faf696baf7b7803562600d78503f27d64e249ced7f4b5d7bef",
              kind: "symlink",
              path: "/home/me/.claude/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
            },
          ],
          versions: [
            {
              content_hash:
                "9514aa58d4d1c835f37763f792e3ae7ce064a95b0020015e019ed1bb46ba9c1e",
              description: "Summarize yesterday's work for the daily standup",
            },
          ],
        },
        {
          logical_id:
            "skill:ba35cca3e77b44497a4a21cf18623f6005b3bf435da52da85fd5a2bc8b6777a8",
          name: "team-conventions",
          origin: {
            kind: "machine",
          },
          physical_id:
            "skill:62ae26abf880e9685d7294922206e994e54ca9622503a2d57d2cc5979ee2b6b8",
          placements: [
            {
              content_hash:
                "316400cb1a9759d349f1ee5454fd538c56835895a7b65b42a943b18ac43c7696",
              id: "placement:c1dd23a9e0d929f35f6a9d784cae154dabdd0745bd898c62e7768e3e23c62145",
              kind: "directory",
              path: "/home/me/.claude/skills/team-conventions",
              resolved_path: "/home/me/.claude/skills/team-conventions",
            },
          ],
          versions: [
            {
              content_hash:
                "316400cb1a9759d349f1ee5454fd538c56835895a7b65b42a943b18ac43c7696",
              description: "Notes on the team's coding conventions",
            },
          ],
        },
        {
          logical_id:
            "skill:b269512a82d85a9762db2def2cba4988db11a255075d2ac7c4b1b3d6a4d4d267",
          name: "test-plan",
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:6efd99d097bee53893851a9b5d9c4d742dd6d87befa05d06dfa75747148b1a01",
          placements: [
            {
              content_hash:
                "d5a7af9524be4666381eacd4382c9f02f42c5c5adb55bb1f3381dd794ad0ad41",
              id: "placement:c12c574d68d8d4a5617f67f7d35ee109a07e3de8c7201ef8f36473521d83721e",
              kind: "directory",
              path: "/home/me/.agents/skills/test-plan",
              resolved_path: "/home/me/.agents/skills/test-plan",
            },
          ],
          versions: [
            {
              content_hash:
                "d5a7af9524be4666381eacd4382c9f02f42c5c5adb55bb1f3381dd794ad0ad41",
              description: "Draft a test plan for a feature, with edge cases",
            },
          ],
        },
        {
          logical_id:
            "skill:a4b14d9752614dc59e2e5d2be8530f90720104d9a7494fd38b83b5076e37883b",
          name: "ship-checklist",
          origin: {
            kind: "plugin",
            plugin:
              "plugin:4dfed6fcaebb0a0b256ae1ec8bc0d65f5bb6221aee098e6c7af2a9d223802747",
          },
          physical_id:
            "skill:712a9c902fe08c7ef7782383f99530d9b64f4fa94e717e7fc8ee97bea5e4d886",
          placements: [
            {
              content_hash:
                "b039ccadf9d9fb642bbc7df3f60dbf18b59d010375966dd91dd89078fdbe9cff",
              id: "placement:647aacab12be2532ef6ca31f39448c54802168c7255323ee2f394a631b43e491",
              kind: "directory",
              path: "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/skills/ship-checklist",
              resolved_path:
                "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/skills/ship-checklist",
            },
          ],
          versions: [
            {
              content_hash:
                "b039ccadf9d9fb642bbc7df3f60dbf18b59d010375966dd91dd89078fdbe9cff",
              description: "Run the pre-release checklist",
            },
          ],
        },
        {
          logical_id:
            "skill:b0073a15fc60dd455fe489400e26a8b26ba8f5a435a8ad0faa84c00f4a2f3dba",
          name: "meeting-notes",
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:748a2d9d779a90aab37b06f6c428626d4bdc4fe0542d54df7505a7a4d5640ada",
          placements: [
            {
              content_hash:
                "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
              id: "placement:4bfcb7844a7be67f7feef1e38d86d8b12318d8d9a00ff03d04657e676cb951f6",
              kind: "symlink",
              path: "/home/me/.claude/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              content_hash:
                "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
              id: "placement:4e4c697900b15afb8de2de8ef38771f04031d8d164eff92eb876f0bfd9e5809e",
              kind: "symlink",
              path: "/home/me/.junie/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              content_hash:
                "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
              id: "placement:b3e9cf3f17e815b76b6ee3d4526622d9161c4dc2e3e70f0ba0c2007eeea76344",
              kind: "directory",
              path: "/home/me/.agents/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              content_hash:
                "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
              id: "placement:c6f12b8ee48d72b79e56abd843fcca98ecefbe2215b87039a7a5c9b5833d076a",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
            },
          ],
          versions: [
            {
              content_hash:
                "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
              description:
                "Summarize a meeting transcript into decisions and action items",
            },
          ],
        },
        {
          logical_id:
            "skill:1717a488585327a2c31d533b741c196e9d986d8c0575b7ddb6e6d163556c3b86",
          name: "commit-message",
          origin: {
            kind: "source",
            source: "https://github.com/paperplane-dev/skills",
          },
          physical_id:
            "skill:76d34330ae78ecd9a2e9704c61fad7c694c193fe0591ffaebed996570b3890c3",
          placements: [
            {
              content_hash:
                "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
              id: "placement:4f566f8fe43d3073e43bacaf35572968aa09228fa3b45a7fadbf3938a6db5ef1",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
            },
            {
              content_hash:
                "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
              id: "placement:852c1fabc99d91ebee25f83a95d372034b9f4e9b043cc3d3c6e8ec067b670569",
              kind: "symlink",
              path: "/home/me/.claude/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
            },
            {
              content_hash:
                "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
              id: "placement:a7de19e078e04f300b068bb3e4d0f5be44e164b232def1ae5a2d9d5e9e621b45",
              kind: "directory",
              path: "/home/me/.agents/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
            },
            {
              content_hash:
                "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
              id: "placement:ca42f72b864d2cdc66481975aa163cb4d3ca69da4b58613b0be48e37f9948cb1",
              kind: "symlink",
              path: "/home/me/.junie/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
            },
          ],
          versions: [
            {
              content_hash:
                "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
              description:
                "Write a conventional commit message for the staged changes",
            },
          ],
        },
        {
          logical_id:
            "skill:2606ef5114f81a315d19c294a2fc8b9efeacb442c712f428bd982cf42ff5d9ef",
          name: "git-bisect-helper",
          origin: {
            kind: "machine",
          },
          physical_id:
            "skill:82111ebb907faec86d201e0d34a2de1e13c396fd731ff965fad0bdd66cf7d2ae",
          placements: [
            {
              content_hash:
                "8cae017acb1cdfa24d0df707a96173df5f5e8fcae7772fc17437261504ac05ca",
              id: "placement:cae0093bf75dfb79ce03723284d4df66b422a0a1eb880a6f8360cb0901a7f68a",
              kind: "directory",
              path: "/home/me/.claude/skills/git-bisect-helper",
              resolved_path: "/home/me/.claude/skills/git-bisect-helper",
            },
          ],
          versions: [
            {
              content_hash:
                "8cae017acb1cdfa24d0df707a96173df5f5e8fcae7772fc17437261504ac05ca",
              description: "Find the commit that broke a test with git bisect",
            },
          ],
        },
        {
          logical_id:
            "skill:e1ed434c96672180496bfa34a4ecfe11044fc6ed7ff8e03e54b2a0cf07323f62",
          name: "readme-polish",
          origin: {
            kind: "machine",
          },
          physical_id:
            "skill:8a8bd9701149bbf3a57f96be1564de76279b3aa4f952f89e38131e1a8aa1d441",
          placements: [
            {
              content_hash:
                "8b996ebb9065d904eaef4e64b414ec0ff802de5818b4f557888caa8d83d6e2d9",
              id: "placement:0c5f51505a97ae22e59ddd147eedc954f9076dad33bb3ee3f8350aa05e18a6a9",
              kind: "symlink",
              path: "/home/me/.cursor/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
            },
            {
              content_hash:
                "8b996ebb9065d904eaef4e64b414ec0ff802de5818b4f557888caa8d83d6e2d9",
              id: "placement:1f8e52b653c01cc477c3e63e40b1c07841dac029a5bbf4ba445be2e213a4dbab",
              kind: "symlink",
              path: "/home/me/.claude/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
            },
            {
              content_hash:
                "8b996ebb9065d904eaef4e64b414ec0ff802de5818b4f557888caa8d83d6e2d9",
              id: "placement:d8ed2e1fe484f0ba23a23fe2f2c4209542ceb9fbf7233d0ec6f5caac8084b6db",
              kind: "directory",
              path: "/home/me/.agents/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
            },
          ],
          versions: [
            {
              content_hash:
                "8b996ebb9065d904eaef4e64b414ec0ff802de5818b4f557888caa8d83d6e2d9",
              description: "Tighten a README: install steps, usage and badges",
            },
          ],
        },
        {
          logical_id:
            "skill:c975c196465d9e8c0b8e1e8f45075cf58db8662e6d471b39d468c68b2adeb298",
          name: "changelog-writer",
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:b64c3dea070d09f6b48dabd25b6178274a15c6f567947e9071375c79396e13a0",
          placements: [
            {
              content_hash:
                "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
              id: "placement:7bef1a184aa370dc55ca141eb789b4d412325c9a665d7a9cdb37bed0c9b76881",
              kind: "symlink",
              path: "/home/me/.claude/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              content_hash:
                "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
              id: "placement:801e146529e4a6d63d493f677ed86ac92db97364d2f3b02678894fc8930bb4cb",
              kind: "symlink",
              path: "/home/me/.junie/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              content_hash:
                "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
              id: "placement:892058536797032b19196f124f82072978fa6fc13e158996a0d072b7f8784743",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              content_hash:
                "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
              id: "placement:daea01bb016d9ed4287101c64287b8713cf37f5cccf9ba14db207e49b65d4661",
              kind: "directory",
              path: "/home/me/.agents/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
            },
          ],
          versions: [
            {
              content_hash:
                "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
              description: "Write a changelog entry from merged pull requests",
            },
          ],
        },
        {
          logical_id:
            "skill:11bb8f0dccfc4dfe2b553240ad55d6c933ddbfa998937d6a31629cf3d077a84c",
          name: "api-docs",
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:ba126712d5e9d796e2e966a9923505807222d748c7307bd841044ff5f2e93a4a",
          placements: [
            {
              content_hash:
                "3f310936c550f1a640cc7cb1fe89e6acea0b012928a5dcbc023695a3ad81c043",
              id: "placement:0649e09c9f01a71abdf077e2ca5156d98307c877437201eb96a320b9018f19c0",
              kind: "directory",
              path: "/home/me/.agents/skills/api-docs",
              resolved_path: "/home/me/.agents/skills/api-docs",
            },
            {
              content_hash:
                "3f310936c550f1a640cc7cb1fe89e6acea0b012928a5dcbc023695a3ad81c043",
              id: "placement:f717111e815ec73e6070aa38d74b4bf936f3e243fc3ef03201d712fc71fcf266",
              kind: "symlink",
              path: "/home/me/.claude/skills/api-docs",
              resolved_path: "/home/me/.agents/skills/api-docs",
            },
          ],
          versions: [
            {
              content_hash:
                "3f310936c550f1a640cc7cb1fe89e6acea0b012928a5dcbc023695a3ad81c043",
              description:
                "Write reference docs for an HTTP API from its routes",
            },
          ],
        },
        {
          logical_id:
            "skill:1bf068b685e5d1cd992a77faf3c8edfaefd43e5e8ca267a315ba223be32a4891",
          name: "dependency-audit",
          origin: {
            kind: "source",
            source: "https://github.com/paperplane-dev/skills",
          },
          physical_id:
            "skill:befa578a6401eec5d09256e03edd09fb571417564f89570083bffca2b24adf66",
          placements: [
            {
              content_hash:
                "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
              id: "placement:044b16b0aef1c9e1a52231e9d31faf7991a9c140ccc74876b8ca71d960f46413",
              kind: "directory",
              path: "/home/me/.agents/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              content_hash:
                "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
              id: "placement:4035427a304af8d0bfc67f68bc4c0999550b069a8e1b5a643b3b233916c52666",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              content_hash:
                "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
              id: "placement:801c6919c2ceb92da48ea4354df01ecb4772b816f2fa4df2e300f2e9d6a54bd2",
              kind: "symlink",
              path: "/home/me/.claude/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              content_hash:
                "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
              id: "placement:978b81ee5ee43778bb577d5a864ea1ada2d837e2f7ba8255380cf95ade0f8f07",
              kind: "symlink",
              path: "/home/me/.junie/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
            },
          ],
          versions: [
            {
              content_hash:
                "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
              description:
                "List outdated and vulnerable dependencies with upgrade notes",
            },
          ],
        },
        {
          logical_id:
            "skill:434c01454413b8c456fde5443e0a828b080209dc513bedf08ee1cb2c4ffac67e",
          name: "slide-outline",
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:c57513365b288381c897fd96897b166aa7b8ddea96eb3ca0fa481638506b85a1",
          placements: [
            {
              content_hash:
                "472a8f936182103f972e1e8a34c0ff56901e97e1c715f9e739003c7635631498",
              id: "placement:6029ae43a3421dd472bffb1c5c6a92f83dbe4fbf0120b66977feaa5e0fd8d00e",
              kind: "symlink",
              path: "/home/me/.claude/skills/slide-outline",
              resolved_path: "/home/me/.agents/skills/slide-outline",
            },
            {
              content_hash:
                "472a8f936182103f972e1e8a34c0ff56901e97e1c715f9e739003c7635631498",
              id: "placement:8f441a94c33de839d940b189e6d7e17bb05a3a1d9efccedebfabbcb7653d1af5",
              kind: "directory",
              path: "/home/me/.agents/skills/slide-outline",
              resolved_path: "/home/me/.agents/skills/slide-outline",
            },
          ],
          versions: [
            {
              content_hash:
                "472a8f936182103f972e1e8a34c0ff56901e97e1c715f9e739003c7635631498",
              description:
                "Turn notes into a slide outline with one idea per slide",
            },
          ],
        },
        {
          logical_id:
            "skill:bd7eff7a873bbe68c86b67f6357c737eb90ab9b79b26914d4af0c7895f72ad2e",
          name: "tailwind-tokens",
          origin: {
            kind: "machine",
          },
          physical_id:
            "skill:e6028b8e18603bbda3bfc98f028ce2a0f7535ccc10d39e00320db4b2c1a38af3",
          placements: [
            {
              content_hash:
                "dcf1da90fdb0708d99c6c526f616c363e5ac0190afdca8442d0f06b3e4a99b99",
              id: "placement:3828e2199f6079d1dd0a6934efb0a022a4321a08de92d6715522f2b2c7d4adc6",
              kind: "directory",
              path: "/home/me/.cursor/skills/tailwind-tokens",
              resolved_path: "/home/me/.cursor/skills/tailwind-tokens",
            },
          ],
          versions: [
            {
              content_hash:
                "dcf1da90fdb0708d99c6c526f616c363e5ac0190afdca8442d0f06b3e4a99b99",
              description: "Map design tokens to Tailwind classes",
            },
          ],
        },
        {
          logical_id:
            "skill:5f48edc3ba2a712ca7b619aae8a5d35966c7f9ccd6868e806a722d7cdad87b8a",
          name: "version-bump",
          origin: {
            kind: "plugin",
            plugin:
              "plugin:4dfed6fcaebb0a0b256ae1ec8bc0d65f5bb6221aee098e6c7af2a9d223802747",
          },
          physical_id:
            "skill:fb447fc29b3bf1bf07e2bd28fd46848f0caef01dd140043bbcd51ea6541b0957",
          placements: [
            {
              content_hash:
                "af3e52a64e96b48123c164be03cc04765789369b139d3d88e3a2f89d3bd6b353",
              id: "placement:9e865128b860669b43190942b44abd37c9542709510e051cc2925479853cedc8",
              kind: "directory",
              path: "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/skills/version-bump",
              resolved_path:
                "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/skills/version-bump",
            },
          ],
          versions: [
            {
              content_hash:
                "af3e52a64e96b48123c164be03cc04765789369b139d3d88e3a2f89d3bd6b353",
              description: "Bump the version in every manifest",
            },
          ],
        },
      ],
      sources: [
        {
          access: "writable",
          access_checked: "2026-12-12T10:17:13Z",
          added: "2026-12-12T10:17:13.259616254Z",
          commit: "3f52280cee4f84d07b9a3583a31ebeca7c35bd52",
          default_branch: "main",
          id: "589e5cbf1b5b9694",
          last_fetched: "2026-12-12T10:17:15Z",
          skills: 8,
          url: "https://github.com/acme-labs/agent-skills",
        },
        {
          access: "writable",
          access_checked: "2026-12-12T10:17:13Z",
          added: "2026-12-12T10:17:13.963642449Z",
          hub: true,
          id: "67bd7c5771037eaa",
          last_fetched: "2026-12-12T10:17:15Z",
          skills: 3,
          url: "https://github.com/example-dev/agentx-hub",
        },
        {
          access: "writable",
          access_checked: "2026-12-12T10:17:13Z",
          added: "2026-12-12T10:17:13.725021670Z",
          commit: "7bc7f0790d91d90059186c7cc2db57f2bb94da65",
          default_branch: "main",
          id: "a522f5c3730933f5",
          last_fetched: "2026-12-12T10:17:15Z",
          skills: 4,
          url: "https://github.com/paperplane-dev/skills",
        },
      ],
      type: "inventory",
      updates_checked: "2026-12-12T10:17:15Z",
      warnings: [],
    },
  ],
} satisfies Recording;
