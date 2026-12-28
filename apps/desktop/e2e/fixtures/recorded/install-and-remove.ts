// What serve sent the page in e2e/serve/install-and-remove.spec.ts. Generated: do not edit. To record it
// again, run in apps/desktop:
//   RECORD_FIXTURES=1 pnpm test:serve --project=chromium e2e/serve/install-and-remove.spec.ts
import type { Recording } from "../../harness/recorder.ts";

export const recording: Recording = {
  listings: [
    {
      commit: "354187c571a83563d9d91268905b9a88d531df9d",
      instance_id: "438961a5ecd2abb081345e86be3daa30",
      skills: [
        {
          description: "Write reference docs for an HTTP API from its routes",
          name: "api-docs",
          subpath: "skills/api-docs",
          tree: "5348ebae97c59462ed3c6bd28ff61606973cc280",
        },
        {
          description: "Write a changelog entry from merged pull requests",
          name: "changelog-writer",
          subpath: "skills/changelog-writer",
          tree: "087f880663fb5e99aded308c93474f0b7a8211f8",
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
          tree: "101291abf22c4b1b33c3f3e25a6cd2f0c21d366b",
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
      commit: "3f52280cee4f84d07b9a3583a31ebeca7c35bd52",
      instance_id: "438961a5ecd2abb081345e86be3daa30",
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
      instance_id: "438961a5ecd2abb081345e86be3daa30",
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
          schema_version: 9,
          type: "version",
        },
        {
          ok: true,
          schema_version: 9,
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
          schema_version: 9,
          status: "ok",
          type: "doctor",
        },
        {
          check: "fork_merges",
          detail: "upstream changes can be merged into hub skills",
          schema_version: 9,
          status: "ok",
          type: "doctor",
        },
        {
          check: "commit_identity",
          detail: "commits get the same id on every machine",
          schema_version: 9,
          status: "ok",
          type: "doctor",
        },
        {
          check: "home",
          detail: "/home/me/.agentx is writable",
          schema_version: 9,
          status: "ok",
          type: "doctor",
        },
        {
          check: "lock",
          detail: "no other agentx command is running",
          schema_version: 9,
          status: "ok",
          type: "doctor",
        },
        {
          check: "mutations",
          detail: "no interrupted changes",
          schema_version: 9,
          status: "ok",
          type: "doctor",
        },
        {
          check: "settings",
          detail: "/home/me/.agentx/settings.json is valid",
          schema_version: 9,
          status: "ok",
          type: "doctor",
        },
        {
          check: "store",
          detail: "/home/me/.agentx/store.git opens",
          schema_version: 9,
          status: "ok",
          type: "doctor",
        },
        {
          check: "source_remotes",
          detail: "3 source remotes the settings name",
          schema_version: 9,
          status: "ok",
          type: "doctor",
        },
        {
          check: "staged_imports",
          detail: "no import is left staged",
          schema_version: 9,
          status: "ok",
          type: "doctor",
        },
        {
          check: "library",
          detail: "/home/me/.agentx/skills is writable",
          schema_version: 9,
          status: "ok",
          type: "doctor",
        },
        {
          check: "client:antigravity",
          detail: "Antigravity: /home/me/.gemini/antigravity",
          schema_version: 9,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:claude-code",
          detail: "Claude Code: /home/me/.claude",
          schema_version: 9,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:cline",
          detail: "Cline: /home/me/.cline",
          schema_version: 9,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:codex",
          detail: "Codex: /home/me/.codex",
          schema_version: 9,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:cursor",
          detail: "Grok Build: /home/me/.cursor",
          schema_version: 9,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:devin",
          detail: "Devin: /home/me/.config/devin",
          schema_version: 9,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:gemini-cli",
          detail: "Gemini CLI: /home/me/.gemini",
          schema_version: 9,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:github-copilot",
          detail: "GitHub Copilot: /home/me/.copilot",
          schema_version: 9,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:junie",
          detail: "Junie: /home/me/.junie",
          schema_version: 9,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:opencode",
          detail: "OpenCode: /home/me/.config/opencode",
          schema_version: 9,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:universal",
          detail: "Universal: /home/me/.agents/skills",
          schema_version: 9,
          status: "info",
          type: "doctor",
        },
        {
          check: "clients",
          detail: "11 of 74 registered clients detected",
          schema_version: 9,
          status: "info",
          type: "doctor",
        },
        {
          ok: true,
          schema_version: 9,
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
          access_checked: "2026-12-28T23:18:21Z",
          added: "2026-12-28T23:18:21.341969856Z",
          commit: "a9882655f9e4379eaa58cb3de361fac1fe93e8b9",
          default_branch: "main",
          id: "165047049ccd1f36",
          last_fetched: "2026-12-28T23:18:21Z",
          schema_version: 9,
          skills: 2,
          type: "source",
          url: "https://github.com/northwind/skills",
        },
        {
          ok: true,
          schema_version: 9,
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
        "--to",
        "universal",
        "--json",
      ],
      events: [
        {
          access: "writable",
          access_checked: "2026-12-28T23:18:21Z",
          added: "2026-12-28T23:18:21.341969856Z",
          commit: "a9882655f9e4379eaa58cb3de361fac1fe93e8b9",
          default_branch: "main",
          id: "165047049ccd1f36",
          last_fetched: "2026-12-28T23:18:21Z",
          schema_version: 9,
          skills: 2,
          type: "source",
          url: "https://github.com/northwind/skills",
        },
        {
          current: 1,
          phase: "blobs",
          schema_version: 9,
          subject: "pr-summary",
          total: 4,
          type: "progress",
        },
        {
          current: 2,
          phase: "import",
          schema_version: 9,
          subject: "pr-summary",
          total: 4,
          type: "progress",
        },
        {
          current: 3,
          phase: "install",
          schema_version: 9,
          subject: "pr-summary",
          total: 4,
          type: "progress",
        },
        {
          current: 4,
          phase: "rescan",
          schema_version: 9,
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
              configuration: "cline",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/pr-summary",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/pr-summary",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/pr-summary",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/pr-summary",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/pr-summary",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/pr-summary",
            },
            {
              configuration: "junie",
              kind: "copy",
              mode: "copy",
              path: "/home/me/.junie/skills/pr-summary",
            },
            {
              configuration: "opencode",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/pr-summary",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/pr-summary",
            },
          ],
          schema_version: 9,
          source: "https://github.com/northwind/skills",
          source_hash:
            "2d2101b2a4bf3833772818a0e82b1c130b625bd7bf1bace5468b61452e3a8e75",
          state: "current",
          subpath: "skills/pr-summary",
          type: "library_skill",
        },
        {
          ok: true,
          schema_version: 9,
          summary:
            "installed pr-summary from https://github.com/northwind/skills under skills/pr-summary in 3 configurations, 1 placement as copy",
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
          schema_version: 9,
          summary:
            "removed pr-summary from the library, 3 placements and its import branch",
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
          schema_version: 9,
          type: "source",
          url: "https://github.com/northwind/skills",
        },
        {
          ok: true,
          schema_version: 9,
          type: "result",
        },
      ],
      exit_code: 0,
      logs: [],
    },
  ],
  serve: [
    {
      schema_version: 9,
      type: "startup_done",
    },
    {
      adoptable: [
        {
          skills: ["readme-polish"],
          source: "https://github.com/orbit-tools/skills",
          tool: "vercel",
        },
      ],
      arrivals: [],
      configurations: [
        {
          client: "antigravity",
          enabled_plugins: {},
          files: null,
          id: "antigravity",
          name: "Antigravity",
          path: "/home/me/.gemini/antigravity",
          placement: "symlink",
          plugin_dirs: [],
          reads_universal: false,
          skill_dirs: ["/home/me/.gemini/config/skills"],
        },
        {
          client: "claude-code",
          enabled_plugins: {
            "plugin:4dfed6fcaebb0a0b256ae1ec8bc0d65f5bb6221aee098e6c7af2a9d223802747": true,
          },
          files: {
            config: {
              exists: true,
              path: "/home/me/.claude/settings.json",
              schema:
                "ec5370ea021e137730f0064ccd11325b87272402b9ef45505bfac42167c546da",
              set: 1,
            },
            instructions: [],
            last_change: null,
            universal: false,
          },
          id: "claude-code",
          name: "Claude Code",
          path: "/home/me/.claude",
          placement: "symlink",
          plugin_dirs: [
            "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0",
          ],
          reads_universal: false,
          skill_dirs: ["/home/me/.claude/skills"],
        },
        {
          client: "cline",
          enabled_plugins: {},
          files: {
            config: {
              exists: false,
              path: "/home/me/.cline/data/settings/global-settings.json",
              set: 0,
            },
            instructions: [],
            last_change: null,
            universal: true,
          },
          id: "cline",
          name: "Cline",
          path: "/home/me/.cline",
          placement: "universal",
          plugin_dirs: [],
          reads_universal: true,
          skill_dirs: ["/home/me/.agents/skills", "/home/me/.cline/skills"],
        },
        {
          client: "codex",
          enabled_plugins: {},
          files: {
            config: {
              exists: true,
              path: "/home/me/.codex/config.toml",
              set: 5,
            },
            instructions: [],
            last_change: null,
            universal: false,
          },
          id: "codex",
          name: "Codex",
          path: "/home/me/.codex",
          placement: "universal",
          plugin_dirs: [],
          reads_universal: true,
          skill_dirs: [
            "/home/me/.agents/skills",
            "/home/me/.codex/skills",
            "/home/me/.codex/skills/.system",
          ],
        },
        {
          client: "cursor",
          enabled_plugins: {},
          files: null,
          id: "cursor",
          name: "Grok Build",
          path: "/home/me/.cursor",
          placement: "universal",
          plugin_dirs: [],
          reads_universal: true,
          skill_dirs: [
            "/home/me/.agents/skills",
            "/home/me/.cursor/skills",
            "/home/me/.cursor/skills-cursor",
          ],
        },
        {
          client: "devin",
          enabled_plugins: {},
          files: {
            config: {
              exists: false,
              path: "/home/me/.config/devin/config.json",
              set: 0,
            },
            instructions: [],
            last_change: null,
            universal: false,
          },
          id: "devin",
          name: "Devin",
          path: "/home/me/.config/devin",
          placement: "universal",
          plugin_dirs: [],
          reads_universal: true,
          skill_dirs: [
            "/home/me/.agents/skills",
            "/home/me/.config/devin/skills",
          ],
        },
        {
          client: "gemini-cli",
          enabled_plugins: {},
          files: {
            config: {
              exists: false,
              path: "/home/me/.gemini/settings.json",
              set: 0,
            },
            instructions: [],
            last_change: null,
            universal: false,
          },
          id: "gemini-cli",
          name: "Gemini CLI",
          path: "/home/me/.gemini",
          placement: "universal",
          plugin_dirs: [],
          reads_universal: true,
          skill_dirs: ["/home/me/.agents/skills", "/home/me/.gemini/skills"],
        },
        {
          client: "github-copilot",
          enabled_plugins: {},
          files: {
            config: {
              exists: false,
              path: "/home/me/.copilot/settings.json",
              set: 0,
            },
            instructions: [],
            last_change: null,
            universal: false,
          },
          id: "github-copilot",
          name: "GitHub Copilot",
          path: "/home/me/.copilot",
          placement: "universal",
          plugin_dirs: [],
          reads_universal: true,
          skill_dirs: ["/home/me/.agents/skills", "/home/me/.copilot/skills"],
        },
        {
          client: "junie",
          enabled_plugins: {},
          files: {
            config: {
              exists: false,
              path: "/home/me/.junie/config.json",
              set: 0,
            },
            instructions: [],
            last_change: null,
            universal: false,
          },
          id: "junie",
          name: "Junie",
          path: "/home/me/.junie",
          placement: "copy",
          plugin_dirs: [],
          reads_universal: false,
          skill_dirs: ["/home/me/.junie/skills"],
        },
        {
          client: "opencode",
          enabled_plugins: {},
          files: {
            config: {
              exists: false,
              path: "/home/me/.config/opencode/opencode.json",
              set: 0,
            },
            instructions: [],
            last_change: null,
            universal: false,
          },
          id: "opencode",
          name: "OpenCode",
          path: "/home/me/.config/opencode",
          placement: "universal",
          plugin_dirs: [],
          reads_universal: true,
          skill_dirs: [
            "/home/me/.agents/skills",
            "/home/me/.config/opencode/skills",
          ],
        },
        {
          client: "universal",
          enabled_plugins: {},
          files: {
            config: null,
            instructions: [],
            last_change: null,
            universal: null,
          },
          id: "universal",
          name: "Universal",
          path: "/home/me/.agents/skills",
          placement: "symlink",
          plugin_dirs: [],
          reads_universal: false,
          skill_dirs: ["/home/me/.agents/skills"],
        },
      ],
      edges: [
        {
          from: "claude-code",
          to: "server:3a4d5780952d9b5bc0913aecae034566cb338b5f7c67c798118953c33e3c4d4c",
        },
        {
          from: "claude-code",
          to: "server:4f9a2ae0b171af55f56df691adecfb3e353decf781d91563b2dbaece845117bb",
        },
        {
          from: "claude-code",
          to: "server:868f740bc48e52c370ba948aabfefa0f644c3c6f9fdb9eb047145e6e6dc2bda4",
        },
        {
          from: "claude-code",
          to: "server:b7599ed68119394f6add7def163a454552d23e1b714671ab6576234ae93d3ccf",
        },
        {
          from: "codex",
          to: "server:03b3fe3e6d4b7b19d5e977c247effc20129ff7f7717f1382f283e524fe004ece",
        },
        {
          from: "codex",
          to: "server:4f9a2ae0b171af55f56df691adecfb3e353decf781d91563b2dbaece845117bb",
        },
        {
          from: "cursor",
          to: "server:4f9a2ae0b171af55f56df691adecfb3e353decf781d91563b2dbaece845117bb",
        },
        {
          from: "cursor",
          to: "server:7ab2675d7757a915884a49a43ebda99e9bbe062fb9375270affd2a788b70e94e",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "antigravity",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "claude-code",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "cline",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "codex",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "cursor",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "devin",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "gemini-cli",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "github-copilot",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "junie",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "opencode",
        },
        {
          from: "dca9a6158c920b7187d65b914641f4fa",
          to: "universal",
        },
        {
          from: "plugin:8abdf957f5408cd3d60b9e73d2144b67d232a33ba7e393783aff8b92fbcabbd8",
          to: "server:868f740bc48e52c370ba948aabfefa0f644c3c6f9fdb9eb047145e6e6dc2bda4",
        },
        {
          from: "plugin:8abdf957f5408cd3d60b9e73d2144b67d232a33ba7e393783aff8b92fbcabbd8",
          to: "skill:712a9c902fe08c7ef7782383f99530d9b64f4fa94e717e7fc8ee97bea5e4d886",
        },
        {
          from: "plugin:8abdf957f5408cd3d60b9e73d2144b67d232a33ba7e393783aff8b92fbcabbd8",
          to: "skill:fb447fc29b3bf1bf07e2bd28fd46848f0caef01dd140043bbcd51ea6541b0957",
        },
      ],
      installs: [
        {
          added: "2026-12-28T23:18:17Z",
          hub: true,
          name: "changelog-house-style",
          removed: "2026-12-28T23:18:19Z",
        },
        {
          added: "2026-12-28T23:18:17Z",
          hub: true,
          name: "release-notes",
          removed: "2026-12-28T23:18:18Z",
        },
        {
          added: "2026-12-28T23:18:17Z",
          hub: true,
          name: "standup-summary",
          removed: "2026-12-28T23:18:19Z",
        },
        {
          added: "2026-12-28T23:18:16Z",
          dir: "api-docs",
          hash: "3f310936c550f1a640cc7cb1fe89e6acea0b012928a5dcbc023695a3ad81c043",
          name: "api-docs",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
        },
        {
          added: "2026-12-28T23:18:16Z",
          dir: "changelog-writer",
          hash: "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
          name: "changelog-writer",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
        },
        {
          added: "2026-12-28T23:18:16Z",
          dir: "meeting-notes",
          hash: "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
          name: "meeting-notes",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
        },
        {
          added: "2026-12-28T23:18:16Z",
          dir: "pdf-forms",
          hash: "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
          name: "pdf-forms",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
        },
        {
          added: "2026-12-28T23:18:16Z",
          dir: "slide-outline",
          hash: "472a8f936182103f972e1e8a34c0ff56901e97e1c715f9e739003c7635631498",
          name: "slide-outline",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
        },
        {
          added: "2026-12-28T23:18:16Z",
          dir: "spreadsheet-cleanup",
          hash: "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
          name: "spreadsheet-cleanup",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
        },
        {
          added: "2026-12-28T23:18:16Z",
          dir: "test-plan",
          hash: "d5a7af9524be4666381eacd4382c9f02f42c5c5adb55bb1f3381dd794ad0ad41",
          name: "test-plan",
          source: "https://github.com/acme-labs/agent-skills",
          source_commit: "354187c571a83563d9d91268905b9a88d531df9d",
        },
        {
          added: "2026-12-28T23:18:19Z",
          dir: "changelog-house-style",
          hash: "f33801308c8f822f4db6cf82ded61d5ce58f53b54ebaaba870b9d4418bec02c3",
          name: "changelog-house-style",
          source: "https://github.com/example-dev/own-skills",
          source_commit: "c62cd57dc9d697d59ddf8efeb96855f8f24f330a",
        },
        {
          added: "2026-12-28T23:18:18Z",
          dir: "release-notes",
          hash: "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
          name: "release-notes",
          source: "https://github.com/example-dev/own-skills",
          source_commit: "f3f94ed353fb4f07c3a3996ebc64a64f7c4af713",
        },
        {
          added: "2026-12-28T23:18:19Z",
          dir: "standup-summary",
          hash: "e48cc3faeaad572d4d392bd7206652cffc12ec2c385a7e39826fbe62b7a9b0d1",
          name: "standup-summary",
          source: "https://github.com/example-dev/own-skills",
          source_commit: "b4269fc4f19e483932fb5cf09fc312bf33ab1ff6",
        },
        {
          added: "2026-12-28T23:18:22Z",
          dir: "pr-summary",
          hash: "2d2101b2a4bf3833772818a0e82b1c130b625bd7bf1bace5468b61452e3a8e75",
          name: "pr-summary",
          removed: "2026-12-28T23:18:23Z",
          source: "https://github.com/northwind/skills",
          source_commit: "a9882655f9e4379eaa58cb3de361fac1fe93e8b9",
        },
        {
          added: "2026-12-28T23:18:17Z",
          dir: "code-review-checklist",
          hash: "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
          name: "code-review-checklist",
          source: "https://github.com/paperplane-dev/skills",
          source_commit: "7bc7f0790d91d90059186c7cc2db57f2bb94da65",
        },
        {
          added: "2026-12-28T23:18:17Z",
          dir: "commit-message",
          hash: "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
          name: "commit-message",
          source: "https://github.com/paperplane-dev/skills",
          source_commit: "7bc7f0790d91d90059186c7cc2db57f2bb94da65",
        },
        {
          added: "2026-12-28T23:18:17Z",
          dir: "dependency-audit",
          hash: "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
          name: "dependency-audit",
          source: "https://github.com/paperplane-dev/skills",
          source_commit: "7bc7f0790d91d90059186c7cc2db57f2bb94da65",
        },
      ],
      instance_id: "438961a5ecd2abb081345e86be3daa30",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/api-docs",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/api-docs",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/api-docs",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/api-docs",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/api-docs",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/api-docs",
            },
            {
              configuration: "opencode",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/api-docs",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/api-docs",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "3f310936c550f1a640cc7cb1fe89e6acea0b012928a5dcbc023695a3ad81c043",
          state: "current",
          subpath: "skills/api-docs",
        },
        {
          candidate: {
            content_hash:
              "4beed35e74a790bf317d4d8d0640d436819ab9383140e8a1f19859c7db97d12f",
          },
          content_hash:
            "f33801308c8f822f4db6cf82ded61d5ce58f53b54ebaaba870b9d4418bec02c3",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/changelog-house-style",
            },
          ],
          source: "https://github.com/example-dev/own-skills",
          source_hash:
            "f33801308c8f822f4db6cf82ded61d5ce58f53b54ebaaba870b9d4418bec02c3",
          state: "current",
          subpath: "skills/changelog-house-style",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/changelog-writer",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/changelog-writer",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
          state: "current",
          subpath: "skills/changelog-writer",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/code-review-checklist",
            },
          ],
          source: "https://github.com/paperplane-dev/skills",
          source_hash:
            "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
          state: "current",
          subpath: "skills/code-review-checklist",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/commit-message",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/commit-message",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/commit-message",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/commit-message",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/commit-message",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/commit-message",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/commit-message",
            },
          ],
          source: "https://github.com/paperplane-dev/skills",
          source_hash:
            "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
          state: "current",
          subpath: "skills/commit-message",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/dependency-audit",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/dependency-audit",
            },
          ],
          source: "https://github.com/paperplane-dev/skills",
          source_hash:
            "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
          state: "current",
          subpath: "skills/dependency-audit",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/meeting-notes",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/meeting-notes",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
          state: "current",
          subpath: "skills/meeting-notes",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/pdf-forms",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/pdf-forms",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
          state: "current",
          subpath: "skills/pdf-forms",
        },
        {
          content_hash:
            "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/release-notes",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/release-notes",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/release-notes",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/release-notes",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/release-notes",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/release-notes",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/release-notes",
            },
          ],
          source: "https://github.com/example-dev/own-skills",
          source_hash:
            "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
          state: "current",
          subpath: "skills/release-notes",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/slide-outline",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/slide-outline",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/slide-outline",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/slide-outline",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/slide-outline",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/slide-outline",
            },
            {
              configuration: "opencode",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/slide-outline",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/slide-outline",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "472a8f936182103f972e1e8a34c0ff56901e97e1c715f9e739003c7635631498",
          state: "current",
          subpath: "skills/slide-outline",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
          state: "current",
          subpath: "skills/spreadsheet-cleanup",
        },
        {
          content_hash:
            "9514aa58d4d1c835f37763f792e3ae7ce064a95b0020015e019ed1bb46ba9c1e",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/standup-summary",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/standup-summary",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/standup-summary",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/standup-summary",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/standup-summary",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/standup-summary",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/standup-summary",
            },
          ],
          source: "https://github.com/example-dev/own-skills",
          source_hash:
            "e48cc3faeaad572d4d392bd7206652cffc12ec2c385a7e39826fbe62b7a9b0d1",
          state: "modified",
          subpath: "skills/standup-summary",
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
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/test-plan",
            },
            {
              configuration: "codex",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/test-plan",
            },
            {
              configuration: "cursor",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/test-plan",
            },
            {
              configuration: "devin",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/test-plan",
            },
            {
              configuration: "gemini-cli",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/test-plan",
            },
            {
              configuration: "github-copilot",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/test-plan",
            },
            {
              configuration: "opencode",
              kind: "universal",
              mode: "universal",
              path: "/home/me/.agents/skills/test-plan",
            },
            {
              configuration: "universal",
              kind: "symlink",
              mode: "symlink",
              path: "/home/me/.agents/skills/test-plan",
            },
          ],
          source: "https://github.com/acme-labs/agent-skills",
          source_hash:
            "d5a7af9524be4666381eacd4382c9f02f42c5c5adb55bb1f3381dd794ad0ad41",
          state: "current",
          subpath: "skills/test-plan",
        },
      ],
      machine: {
        derivation: "platform",
        home: "/home/me/.agentx",
        id: "dca9a6158c920b7187d65b914641f4fa",
        label: "laptop",
        library: "/home/me/.agentx/skills",
        settings_file: "/home/me/.agentx/settings.json",
        universal: "/home/me/.agents/skills",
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
              id: "occurrence:625fc77e65d55c3bd8e2afef3995ee4f10ae1e7863b6a2a20afad7539c148ee1",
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
              id: "occurrence:06676aa86b6aba88bfef46829e6aa7c84c4451d0b34a47cb99e687f229fb27f8",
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
              args: ["-y", "@acme-labs/docs-search-mcp@1.4.0"],
              command: "npx",
              config_file: "/home/me/.claude.json",
              configuration: "claude-code",
              env_keys: [],
              handshake: false,
              header_keys: [],
              id: "occurrence:1c5caaf6b572dd4bc433c8cc191d5fe62f190e0694faa466c90a7124af72b370",
              name: "docs-search",
              signature: "none",
              transport: "stdio",
              url: "",
            },
            {
              args: ["-y", "@acme-labs/docs-search-mcp"],
              command: "npx",
              config_file: "/home/me/.cursor/mcp.json",
              configuration: "cursor",
              env_keys: [],
              handshake: false,
              header_keys: [],
              id: "occurrence:31ad37110caeb192195d14d0f522b5df71f7626637e4cd1b5939d97883ca7a2e",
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
              id: "occurrence:50d48606e0a16cabb4410e16590c2a549df827b9063c2e096e0d97a90aa55ed2",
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
              id: "occurrence:e4b73be3474f877d8c5d2989a2e4d8ccff7dc0f84177a31d740729f48e34f018",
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
              id: "occurrence:ad4bd531edaa7b452aff69a09659d241388d70e544d0f599a70c1f2e1ad52460",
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
              id: "occurrence:d406e244fe28aec3cce1bf0ede6ec53c768ad389e525cd816381d466c41ec5b8",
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
          logical_id:
            "plugin:4dfed6fcaebb0a0b256ae1ec8bc0d65f5bb6221aee098e6c7af2a9d223802747",
          marketplace: "acme-labs",
          name: "release-kit",
          occurrences: [
            {
              hooks: [],
              id: "occurrence:18ad3a0fa9daafb9acf33443fafe4a1cc74eb8f8bfe961a08234a8316a73f06a",
              path: "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0",
              url: "https://github.com/acme-labs/claude-plugins",
              version: "1.3.0",
            },
          ],
          physical_id:
            "plugin:8abdf957f5408cd3d60b9e73d2144b67d232a33ba7e393783aff8b92fbcabbd8",
        },
      ],
      scan_counter: 6,
      schema_version: 9,
      sets: [],
      settings: {
        ignore_system_files: true,
        telemetry: "off",
      },
      skills: [
        {
          logical_id:
            "skill:da9c99c29f7603e3434ec5414fb873eff38d8a20d6b9852634408b33aa0b84bf",
          name: "code-review-checklist",
          occurrences: [
            {
              content_hash:
                "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
              id: "occurrence:25a92ae86e1ff3fb7b8425dcb32f4fd9cf0f599801e774e4837360e85deadfc1",
              kind: "symlink",
              path: "/home/me/.junie/skills/code-review-checklist",
              resolved_path: "/home/me/.agentx/skills/code-review-checklist",
            },
            {
              content_hash:
                "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
              id: "occurrence:2850444c378601f6704236ffae558341ae186bd967d25266d0e908f9e91d2492",
              kind: "symlink",
              path: "/home/me/.claude/skills/code-review-checklist",
              resolved_path: "/home/me/.agentx/skills/code-review-checklist",
            },
            {
              content_hash:
                "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
              id: "occurrence:498c48ff77e7d6ff842dc843b055b637aae1a2881429608f34b3d12048231b16",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/code-review-checklist",
              resolved_path: "/home/me/.agentx/skills/code-review-checklist",
            },
            {
              content_hash:
                "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
              id: "occurrence:7077d6bf317a4b8062572196cdfbbe1e5390e53dcb0304ba69e91a3178506a96",
              kind: "directory",
              path: "/home/me/.agentx/skills/code-review-checklist",
              resolved_path: "/home/me/.agentx/skills/code-review-checklist",
            },
            {
              content_hash:
                "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
              id: "occurrence:fcc8400b1015a47a0b56e35195cfc824b07995588c047054ad3de189b79c84e6",
              kind: "symlink",
              path: "/home/me/.agents/skills/code-review-checklist",
              resolved_path: "/home/me/.agentx/skills/code-review-checklist",
            },
          ],
          origin: {
            kind: "source",
            source: "https://github.com/paperplane-dev/skills",
          },
          physical_id:
            "skill:125676ad463d8c986fb453d45ca3f7ad63d40baeacea7597baeef915345ef0f1",
          versions: [
            {
              content_hash:
                "1bcdd64e790aaa74ebb8451798247beeeb0ae05eed1a6e3c3c10c8ec732a9b2e",
              description: "Check a pull request against a review checklist",
              name: "code-review-checklist",
            },
          ],
        },
        {
          logical_id:
            "skill:6509ea909b3b9d6edf22bb02f9a67265df40258748a34308aa1ddbc377231819",
          name: "spreadsheet-cleanup",
          occurrences: [
            {
              content_hash:
                "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
              id: "occurrence:0ed0f3e800b8bb8324db7acfb124d53e1e32c2510234dc7ad7b96c47a12c0aa1",
              kind: "symlink",
              path: "/home/me/.junie/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agentx/skills/spreadsheet-cleanup",
            },
            {
              content_hash:
                "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
              id: "occurrence:13c479a57f80020b34035cce16399f6d1972ebd94c0f2dcad20325875077950b",
              kind: "directory",
              path: "/home/me/.agentx/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agentx/skills/spreadsheet-cleanup",
            },
            {
              content_hash:
                "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
              id: "occurrence:ac1f91b20167b4e217408042e8fc9824835cd023a4d010031e99e706aa82d028",
              kind: "symlink",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agentx/skills/spreadsheet-cleanup",
            },
            {
              content_hash:
                "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
              id: "occurrence:c60aece3118d38008b5a0482f5c240221fbc37cf131fa87f07f80c67929479bb",
              kind: "symlink",
              path: "/home/me/.claude/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agentx/skills/spreadsheet-cleanup",
            },
            {
              content_hash:
                "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
              id: "occurrence:e7480eb7e5154f044131127f579691d6a0eec91a93a6290764d9b7c0953cd2b1",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agentx/skills/spreadsheet-cleanup",
            },
          ],
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:1e625b0a6d4bdbdc04dc606f6f5f0df4f66aadb6e04c57ebd2ad4c898f9ce8c5",
          versions: [
            {
              content_hash:
                "db8e791e2f3104778bfdec88f580a74335dd7f343d6a1c4d9ab5c28620836d05",
              description:
                "Tidy messy spreadsheets: headers, types and duplicates",
              name: "spreadsheet-cleanup",
            },
          ],
        },
        {
          logical_id:
            "skill:e686ec5143cc22ede87c0f9100748121c9fc25b885c67431f283a4182a411559",
          name: "pdf-forms",
          occurrences: [
            {
              content_hash:
                "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
              id: "occurrence:3f8711d899da3d8a2dd0a8eacd6240425fbdb6455b885ab0ae27ab96a07263b4",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/pdf-forms",
              resolved_path: "/home/me/.agentx/skills/pdf-forms",
            },
            {
              content_hash:
                "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
              id: "occurrence:63349765cb7b69c2aead6dd19b91a003e1a723fc6b01c8aa017d32c74863f10d",
              kind: "directory",
              path: "/home/me/.agentx/skills/pdf-forms",
              resolved_path: "/home/me/.agentx/skills/pdf-forms",
            },
            {
              content_hash:
                "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
              id: "occurrence:85420c739213c600c76f3966874aa0626235b177c0784fd8da87a6b99f049207",
              kind: "symlink",
              path: "/home/me/.claude/skills/pdf-forms",
              resolved_path: "/home/me/.agentx/skills/pdf-forms",
            },
            {
              content_hash:
                "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
              id: "occurrence:aa0dd77431428cf3cc71eb38f9ebb51dd82ffdc9f001f4d6a23fd3e697309b02",
              kind: "symlink",
              path: "/home/me/.agents/skills/pdf-forms",
              resolved_path: "/home/me/.agentx/skills/pdf-forms",
            },
            {
              content_hash:
                "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
              id: "occurrence:ff96b25c441f83c528316a5916b6198b8df994ed72fe30ce91b9e33957adfc67",
              kind: "symlink",
              path: "/home/me/.junie/skills/pdf-forms",
              resolved_path: "/home/me/.agentx/skills/pdf-forms",
            },
          ],
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:390e38041b3f9399fe796b63c1fb109c2a31c80ec889fa61b51326c92e6a6f88",
          versions: [
            {
              content_hash:
                "73467dde8d8504d9d355d467d081d688f98ade63cafb7fe9151d56cdef3ddb4a",
              description: "Read, fill and flatten PDF forms",
              name: "pdf-forms",
            },
          ],
        },
        {
          logical_id:
            "skill:95da0d006ffdc64063846a9b23c4229d5afd72f57236664c5eb82c5768d55ab6",
          name: "standup-summary",
          occurrences: [
            {
              content_hash:
                "9514aa58d4d1c835f37763f792e3ae7ce064a95b0020015e019ed1bb46ba9c1e",
              id: "occurrence:1bdb9043ed392adc19f6b6f950bb934fbbe0973c614ce0c2dea2fa625cf6c186",
              kind: "directory",
              path: "/home/me/.agentx/skills/standup-summary",
              resolved_path: "/home/me/.agentx/skills/standup-summary",
            },
            {
              content_hash:
                "9514aa58d4d1c835f37763f792e3ae7ce064a95b0020015e019ed1bb46ba9c1e",
              id: "occurrence:3541573548d376cc4ad72e11fbd46899c82c1dc8c7bb049b1d1e0ee7f39ac12f",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/standup-summary",
              resolved_path: "/home/me/.agentx/skills/standup-summary",
            },
            {
              content_hash:
                "9514aa58d4d1c835f37763f792e3ae7ce064a95b0020015e019ed1bb46ba9c1e",
              id: "occurrence:79ac3fe0016b52cd1ca0f85639bacc06fbc1336d33aad370676ac79d285bdd22",
              kind: "symlink",
              path: "/home/me/.junie/skills/standup-summary",
              resolved_path: "/home/me/.agentx/skills/standup-summary",
            },
            {
              content_hash:
                "9514aa58d4d1c835f37763f792e3ae7ce064a95b0020015e019ed1bb46ba9c1e",
              id: "occurrence:a7613102ac7062d9e2dfee1d7ddb7c3c99f4de0a7dfd1643ed2d284f622ce671",
              kind: "symlink",
              path: "/home/me/.agents/skills/standup-summary",
              resolved_path: "/home/me/.agentx/skills/standup-summary",
            },
            {
              content_hash:
                "9514aa58d4d1c835f37763f792e3ae7ce064a95b0020015e019ed1bb46ba9c1e",
              id: "occurrence:ab8748eff429fdc2f5c2d682bf97592c4288b0d94f231a9c23e4c5309d2ed6bd",
              kind: "symlink",
              path: "/home/me/.claude/skills/standup-summary",
              resolved_path: "/home/me/.agentx/skills/standup-summary",
            },
          ],
          origin: {
            kind: "source",
            source: "https://github.com/example-dev/own-skills",
          },
          physical_id:
            "skill:5768deee40b3d1f6e2f60eac4646866d40c740aa71c503da8d51d0080b646470",
          versions: [
            {
              content_hash:
                "9514aa58d4d1c835f37763f792e3ae7ce064a95b0020015e019ed1bb46ba9c1e",
              description: "Summarize yesterday's work for the daily standup",
              name: "standup-summary",
            },
          ],
        },
        {
          logical_id:
            "skill:ba35cca3e77b44497a4a21cf18623f6005b3bf435da52da85fd5a2bc8b6777a8",
          name: "team-conventions",
          occurrences: [
            {
              content_hash:
                "316400cb1a9759d349f1ee5454fd538c56835895a7b65b42a943b18ac43c7696",
              id: "occurrence:1e558259bf4d907ad60932fb9586cf5ac16757e69e90b5f9076667004bfaf971",
              kind: "directory",
              path: "/home/me/.claude/skills/team-conventions",
              resolved_path: "/home/me/.claude/skills/team-conventions",
            },
          ],
          origin: {
            kind: "machine",
          },
          physical_id:
            "skill:62ae26abf880e9685d7294922206e994e54ca9622503a2d57d2cc5979ee2b6b8",
          versions: [
            {
              content_hash:
                "316400cb1a9759d349f1ee5454fd538c56835895a7b65b42a943b18ac43c7696",
              description: "Notes on the team's coding conventions",
              name: "team-conventions",
            },
          ],
        },
        {
          logical_id:
            "skill:b269512a82d85a9762db2def2cba4988db11a255075d2ac7c4b1b3d6a4d4d267",
          name: "test-plan",
          occurrences: [
            {
              content_hash:
                "d5a7af9524be4666381eacd4382c9f02f42c5c5adb55bb1f3381dd794ad0ad41",
              id: "occurrence:14a9a49209680302fbe7620a669b68df379644ee4098bf5f0bac507bd49c0c3a",
              kind: "directory",
              path: "/home/me/.agentx/skills/test-plan",
              resolved_path: "/home/me/.agentx/skills/test-plan",
            },
            {
              content_hash:
                "d5a7af9524be4666381eacd4382c9f02f42c5c5adb55bb1f3381dd794ad0ad41",
              id: "occurrence:ed927dcefc4a50f901beacbd11c4c83cb74a1253c2878a106e786335afcf90a0",
              kind: "symlink",
              path: "/home/me/.agents/skills/test-plan",
              resolved_path: "/home/me/.agentx/skills/test-plan",
            },
          ],
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:6efd99d097bee53893851a9b5d9c4d742dd6d87befa05d06dfa75747148b1a01",
          versions: [
            {
              content_hash:
                "d5a7af9524be4666381eacd4382c9f02f42c5c5adb55bb1f3381dd794ad0ad41",
              description: "Draft a test plan for a feature, with edge cases",
              name: "test-plan",
            },
          ],
        },
        {
          logical_id:
            "skill:a4b14d9752614dc59e2e5d2be8530f90720104d9a7494fd38b83b5076e37883b",
          name: "ship-checklist",
          occurrences: [
            {
              content_hash:
                "b039ccadf9d9fb642bbc7df3f60dbf18b59d010375966dd91dd89078fdbe9cff",
              id: "occurrence:2bd1d5eb1c993fa0ac2532c8522721bc6fe39a01b2cd6e3f8507a7087794eb31",
              kind: "directory",
              path: "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/skills/ship-checklist",
              resolved_path:
                "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/skills/ship-checklist",
            },
          ],
          origin: {
            kind: "plugin",
            plugin:
              "plugin:4dfed6fcaebb0a0b256ae1ec8bc0d65f5bb6221aee098e6c7af2a9d223802747",
          },
          physical_id:
            "skill:712a9c902fe08c7ef7782383f99530d9b64f4fa94e717e7fc8ee97bea5e4d886",
          versions: [
            {
              content_hash:
                "b039ccadf9d9fb642bbc7df3f60dbf18b59d010375966dd91dd89078fdbe9cff",
              description: "Run the pre-release checklist",
              name: "ship-checklist",
            },
          ],
        },
        {
          logical_id:
            "skill:b0073a15fc60dd455fe489400e26a8b26ba8f5a435a8ad0faa84c00f4a2f3dba",
          name: "meeting-notes",
          occurrences: [
            {
              content_hash:
                "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
              id: "occurrence:24c88315c8fdbb4db867b5e58a8bd96a167d67bd1b9b553fdfbd1ef7a1429ab3",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/meeting-notes",
              resolved_path: "/home/me/.agentx/skills/meeting-notes",
            },
            {
              content_hash:
                "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
              id: "occurrence:760972382c331a9f859b2bb5251480606867db2cfd890ed7b6b5da80d011e7a1",
              kind: "directory",
              path: "/home/me/.agentx/skills/meeting-notes",
              resolved_path: "/home/me/.agentx/skills/meeting-notes",
            },
            {
              content_hash:
                "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
              id: "occurrence:7706227a6924661d62779ab7f8f5549e0a158328aab7e8df0b781f00559481ea",
              kind: "symlink",
              path: "/home/me/.claude/skills/meeting-notes",
              resolved_path: "/home/me/.agentx/skills/meeting-notes",
            },
            {
              content_hash:
                "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
              id: "occurrence:ae9ea56be8573fa20918888343845a1a9bba520c0beedcdec8ec3f639c2965b0",
              kind: "symlink",
              path: "/home/me/.agents/skills/meeting-notes",
              resolved_path: "/home/me/.agentx/skills/meeting-notes",
            },
            {
              content_hash:
                "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
              id: "occurrence:d447d1262fc663d5405938c0801d50527f0f90d25d05f67557c9967ac54c2a6d",
              kind: "symlink",
              path: "/home/me/.junie/skills/meeting-notes",
              resolved_path: "/home/me/.agentx/skills/meeting-notes",
            },
          ],
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:748a2d9d779a90aab37b06f6c428626d4bdc4fe0542d54df7505a7a4d5640ada",
          versions: [
            {
              content_hash:
                "d3fda47417f891382ca73770cbef3ee7e148811783af91a66885dd42a77c7a0c",
              description:
                "Summarize a meeting transcript into decisions and action items",
              name: "meeting-notes",
            },
          ],
        },
        {
          logical_id:
            "skill:1717a488585327a2c31d533b741c196e9d986d8c0575b7ddb6e6d163556c3b86",
          name: "commit-message",
          occurrences: [
            {
              content_hash:
                "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
              id: "occurrence:384551cb7304c63f2cbf8d9365d537487b0590ab45819bb597ed6bc0b2980af1",
              kind: "symlink",
              path: "/home/me/.agents/skills/commit-message",
              resolved_path: "/home/me/.agentx/skills/commit-message",
            },
            {
              content_hash:
                "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
              id: "occurrence:3c7c34ab7ea4c29900d38f37158131e6cf1a0bc580b1f177839c1ce7f25a354b",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/commit-message",
              resolved_path: "/home/me/.agentx/skills/commit-message",
            },
            {
              content_hash:
                "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
              id: "occurrence:3da6e7d2a6e5e2fe818d1269ebdcf7fcc55a07d8d427d35f2b68769533f6e3cf",
              kind: "symlink",
              path: "/home/me/.claude/skills/commit-message",
              resolved_path: "/home/me/.agentx/skills/commit-message",
            },
            {
              content_hash:
                "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
              id: "occurrence:5cec23932de2dea0408f3b741bb33f428ab04d3de95daee1485d583ec56717c9",
              kind: "directory",
              path: "/home/me/.agentx/skills/commit-message",
              resolved_path: "/home/me/.agentx/skills/commit-message",
            },
            {
              content_hash:
                "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
              id: "occurrence:bb41a62770ca750119bca5f4f00f8593c664897b4af2a2781e75e439a07a462b",
              kind: "symlink",
              path: "/home/me/.junie/skills/commit-message",
              resolved_path: "/home/me/.agentx/skills/commit-message",
            },
          ],
          origin: {
            kind: "source",
            source: "https://github.com/paperplane-dev/skills",
          },
          physical_id:
            "skill:76d34330ae78ecd9a2e9704c61fad7c694c193fe0591ffaebed996570b3890c3",
          versions: [
            {
              content_hash:
                "8e7e70fc47d3d09825bc08dfb1bd3dad38beccf72e591ad8b45a97d4b6a0be6f",
              description:
                "Write a conventional commit message for the staged changes",
              name: "commit-message",
            },
          ],
        },
        {
          logical_id:
            "skill:2606ef5114f81a315d19c294a2fc8b9efeacb442c712f428bd982cf42ff5d9ef",
          name: "git-bisect-helper",
          occurrences: [
            {
              content_hash:
                "8cae017acb1cdfa24d0df707a96173df5f5e8fcae7772fc17437261504ac05ca",
              id: "occurrence:6688b81ec7ccd6f126d99d5bc10a09811e3711e961a8721d00d9aafcd0ced42b",
              kind: "directory",
              path: "/home/me/.claude/skills/git-bisect-helper",
              resolved_path: "/home/me/.claude/skills/git-bisect-helper",
            },
          ],
          origin: {
            kind: "machine",
          },
          physical_id:
            "skill:82111ebb907faec86d201e0d34a2de1e13c396fd731ff965fad0bdd66cf7d2ae",
          versions: [
            {
              content_hash:
                "8cae017acb1cdfa24d0df707a96173df5f5e8fcae7772fc17437261504ac05ca",
              description: "Find the commit that broke a test with git bisect",
              name: "git-bisect-helper",
            },
          ],
        },
        {
          logical_id:
            "skill:e1ed434c96672180496bfa34a4ecfe11044fc6ed7ff8e03e54b2a0cf07323f62",
          name: "readme-polish",
          occurrences: [
            {
              content_hash:
                "8b996ebb9065d904eaef4e64b414ec0ff802de5818b4f557888caa8d83d6e2d9",
              id: "occurrence:529a738c2ae04a1d6ea02a058d4652c92646d2f10ca1c866fc23cf84653baf78",
              kind: "directory",
              path: "/home/me/.agents/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
            },
            {
              content_hash:
                "8b996ebb9065d904eaef4e64b414ec0ff802de5818b4f557888caa8d83d6e2d9",
              id: "occurrence:56e268a238ef9a8f5382610adfdb0ed255c227421c8ee444fed715bc5b7cfb9e",
              kind: "symlink",
              path: "/home/me/.claude/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
            },
            {
              content_hash:
                "8b996ebb9065d904eaef4e64b414ec0ff802de5818b4f557888caa8d83d6e2d9",
              id: "occurrence:d6f351987fed7db3c6db739e2efdc74c44f33aeb82aada2d657f980dfc15f3e8",
              kind: "symlink",
              path: "/home/me/.cursor/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
            },
          ],
          origin: {
            kind: "machine",
          },
          physical_id:
            "skill:8a8bd9701149bbf3a57f96be1564de76279b3aa4f952f89e38131e1a8aa1d441",
          versions: [
            {
              content_hash:
                "8b996ebb9065d904eaef4e64b414ec0ff802de5818b4f557888caa8d83d6e2d9",
              description: "Tighten a README: install steps, usage and badges",
              name: "readme-polish",
            },
          ],
        },
        {
          logical_id:
            "skill:c975c196465d9e8c0b8e1e8f45075cf58db8662e6d471b39d468c68b2adeb298",
          name: "changelog-writer",
          occurrences: [
            {
              content_hash:
                "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
              id: "occurrence:0becb31c04c2cc1ea9dcbab359dd2abb9456ece31456aeee167678f648dca888",
              kind: "symlink",
              path: "/home/me/.junie/skills/changelog-writer",
              resolved_path: "/home/me/.agentx/skills/changelog-writer",
            },
            {
              content_hash:
                "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
              id: "occurrence:1b7fb73204e1cabdcf8fb0200c50119aec776a4b658a910030cad4397ba173c3",
              kind: "symlink",
              path: "/home/me/.claude/skills/changelog-writer",
              resolved_path: "/home/me/.agentx/skills/changelog-writer",
            },
            {
              content_hash:
                "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
              id: "occurrence:1fb78b0140307b4194f5e27d1eb48fc0243236e922302858cb1982775b0209e8",
              kind: "symlink",
              path: "/home/me/.agents/skills/changelog-writer",
              resolved_path: "/home/me/.agentx/skills/changelog-writer",
            },
            {
              content_hash:
                "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
              id: "occurrence:99ee058d4f8949aaba85d99d8df7f39fd6cd8d82b6ecaa2c83570e77f1a45ce4",
              kind: "directory",
              path: "/home/me/.agentx/skills/changelog-writer",
              resolved_path: "/home/me/.agentx/skills/changelog-writer",
            },
            {
              content_hash:
                "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
              id: "occurrence:fcc9a70ce7d9ce0d51648707bad2cba31649570f35092a9e8814837f3a929e62",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/changelog-writer",
              resolved_path: "/home/me/.agentx/skills/changelog-writer",
            },
          ],
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:b64c3dea070d09f6b48dabd25b6178274a15c6f567947e9071375c79396e13a0",
          versions: [
            {
              content_hash:
                "0357f270d3e3ec151403baef88f5aa1252d90e271bc7647b4b1ad34f47bac8a6",
              description: "Write a changelog entry from merged pull requests",
              name: "changelog-writer",
            },
          ],
        },
        {
          logical_id:
            "skill:11bb8f0dccfc4dfe2b553240ad55d6c933ddbfa998937d6a31629cf3d077a84c",
          name: "api-docs",
          occurrences: [
            {
              content_hash:
                "3f310936c550f1a640cc7cb1fe89e6acea0b012928a5dcbc023695a3ad81c043",
              id: "occurrence:71802b0a9f87f3365a002856961b024431f2521bf5f5d8a084427234217b2d84",
              kind: "symlink",
              path: "/home/me/.claude/skills/api-docs",
              resolved_path: "/home/me/.agentx/skills/api-docs",
            },
            {
              content_hash:
                "3f310936c550f1a640cc7cb1fe89e6acea0b012928a5dcbc023695a3ad81c043",
              id: "occurrence:f93d121a6ef38cc7cf7c38df8a1f65e0a42e95a32265c30f79c8ef97a7a8f40f",
              kind: "symlink",
              path: "/home/me/.agents/skills/api-docs",
              resolved_path: "/home/me/.agentx/skills/api-docs",
            },
            {
              content_hash:
                "3f310936c550f1a640cc7cb1fe89e6acea0b012928a5dcbc023695a3ad81c043",
              id: "occurrence:fc7ef73f23baa20507458c4006e6cd968959bd5b78fa83c6e123da229da900e8",
              kind: "directory",
              path: "/home/me/.agentx/skills/api-docs",
              resolved_path: "/home/me/.agentx/skills/api-docs",
            },
          ],
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:ba126712d5e9d796e2e966a9923505807222d748c7307bd841044ff5f2e93a4a",
          versions: [
            {
              content_hash:
                "3f310936c550f1a640cc7cb1fe89e6acea0b012928a5dcbc023695a3ad81c043",
              description:
                "Write reference docs for an HTTP API from its routes",
              name: "api-docs",
            },
          ],
        },
        {
          logical_id:
            "skill:1bf068b685e5d1cd992a77faf3c8edfaefd43e5e8ca267a315ba223be32a4891",
          name: "dependency-audit",
          occurrences: [
            {
              content_hash:
                "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
              id: "occurrence:51eb50260abde2a3a50a4c65f89530c83480e7dd8e815d0761786f2326f74989",
              kind: "symlink",
              path: "/home/me/.junie/skills/dependency-audit",
              resolved_path: "/home/me/.agentx/skills/dependency-audit",
            },
            {
              content_hash:
                "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
              id: "occurrence:d17de36dbcbe48ed489f82ebc87d9072cc13e98c6da8aa2678368c9be3aa9a71",
              kind: "directory",
              path: "/home/me/.agentx/skills/dependency-audit",
              resolved_path: "/home/me/.agentx/skills/dependency-audit",
            },
            {
              content_hash:
                "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
              id: "occurrence:e1538fb184491da95877fb4c7d16f21300bb72fc7899b827fbe1c2e563e86f51",
              kind: "symlink",
              path: "/home/me/.agents/skills/dependency-audit",
              resolved_path: "/home/me/.agentx/skills/dependency-audit",
            },
            {
              content_hash:
                "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
              id: "occurrence:f079dbf5db20ee473e5600ee63b2f7f711f424a7696caeeec6d3a02aa667a20b",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/dependency-audit",
              resolved_path: "/home/me/.agentx/skills/dependency-audit",
            },
            {
              content_hash:
                "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
              id: "occurrence:f8582660d211448152ca29d1157ae71f306535a4b75d5ec064d1a2e138c86b4f",
              kind: "symlink",
              path: "/home/me/.claude/skills/dependency-audit",
              resolved_path: "/home/me/.agentx/skills/dependency-audit",
            },
          ],
          origin: {
            kind: "source",
            source: "https://github.com/paperplane-dev/skills",
          },
          physical_id:
            "skill:befa578a6401eec5d09256e03edd09fb571417564f89570083bffca2b24adf66",
          versions: [
            {
              content_hash:
                "c40f9c451e435a860ade6a0dfe89ad9020147fa466b3945c4cc9025f5c078983",
              description:
                "List outdated and vulnerable dependencies with upgrade notes",
              name: "dependency-audit",
            },
          ],
        },
        {
          logical_id:
            "skill:434c01454413b8c456fde5443e0a828b080209dc513bedf08ee1cb2c4ffac67e",
          name: "slide-outline",
          occurrences: [
            {
              content_hash:
                "472a8f936182103f972e1e8a34c0ff56901e97e1c715f9e739003c7635631498",
              id: "occurrence:2d21d596a46e43b07418dfaa51cf5111d6d6bc3c9d974ae4131a97eca980b1ca",
              kind: "symlink",
              path: "/home/me/.claude/skills/slide-outline",
              resolved_path: "/home/me/.agentx/skills/slide-outline",
            },
            {
              content_hash:
                "472a8f936182103f972e1e8a34c0ff56901e97e1c715f9e739003c7635631498",
              id: "occurrence:8cd1e0214596ec06cc57b20127a3d85556a5216ff3709f4cbe148087a19679ae",
              kind: "directory",
              path: "/home/me/.agentx/skills/slide-outline",
              resolved_path: "/home/me/.agentx/skills/slide-outline",
            },
            {
              content_hash:
                "472a8f936182103f972e1e8a34c0ff56901e97e1c715f9e739003c7635631498",
              id: "occurrence:a16885368e2ee3c625789a53116218b41808ff86b8d77d632fa51882e5bc37a3",
              kind: "symlink",
              path: "/home/me/.agents/skills/slide-outline",
              resolved_path: "/home/me/.agentx/skills/slide-outline",
            },
          ],
          origin: {
            kind: "source",
            source: "https://github.com/acme-labs/agent-skills",
          },
          physical_id:
            "skill:c57513365b288381c897fd96897b166aa7b8ddea96eb3ca0fa481638506b85a1",
          versions: [
            {
              content_hash:
                "472a8f936182103f972e1e8a34c0ff56901e97e1c715f9e739003c7635631498",
              description:
                "Turn notes into a slide outline with one idea per slide",
              name: "slide-outline",
            },
          ],
        },
        {
          logical_id:
            "skill:f420780f5961c551b7161e0607e92d75eab7ddf9637975c559018d516dcbd6ed",
          name: "changelog-house-style",
          occurrences: [
            {
              content_hash:
                "f33801308c8f822f4db6cf82ded61d5ce58f53b54ebaaba870b9d4418bec02c3",
              id: "occurrence:3bc4546248aaced8b042a7226c69bbce77ee18fc87fe606dd900d09c70959f66",
              kind: "directory",
              path: "/home/me/.agentx/skills/changelog-house-style",
              resolved_path: "/home/me/.agentx/skills/changelog-house-style",
            },
            {
              content_hash:
                "f33801308c8f822f4db6cf82ded61d5ce58f53b54ebaaba870b9d4418bec02c3",
              id: "occurrence:660c346a30167bdb64653e9350bf28c01e645262e7694f7200496e9d3c2cfb00",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/changelog-house-style",
              resolved_path: "/home/me/.agentx/skills/changelog-house-style",
            },
            {
              content_hash:
                "f33801308c8f822f4db6cf82ded61d5ce58f53b54ebaaba870b9d4418bec02c3",
              id: "occurrence:916054594c160fb657c65fd8d00ee4d808e1ebc04f07e5562198430d114b8127",
              kind: "symlink",
              path: "/home/me/.agents/skills/changelog-house-style",
              resolved_path: "/home/me/.agentx/skills/changelog-house-style",
            },
            {
              content_hash:
                "f33801308c8f822f4db6cf82ded61d5ce58f53b54ebaaba870b9d4418bec02c3",
              id: "occurrence:bdff23aa5726f33d86fc005f7ab791e534f6885b95fe4727ed151fd0d7951ef2",
              kind: "symlink",
              path: "/home/me/.junie/skills/changelog-house-style",
              resolved_path: "/home/me/.agentx/skills/changelog-house-style",
            },
            {
              content_hash:
                "f33801308c8f822f4db6cf82ded61d5ce58f53b54ebaaba870b9d4418bec02c3",
              id: "occurrence:dcbfd23302206d53c04303b41041747d0272da6776499d94dadfe9612d7bdef1",
              kind: "symlink",
              path: "/home/me/.claude/skills/changelog-house-style",
              resolved_path: "/home/me/.agentx/skills/changelog-house-style",
            },
          ],
          origin: {
            kind: "source",
            source: "https://github.com/example-dev/own-skills",
          },
          physical_id:
            "skill:e161e3b9a0af2df903398075ecccc8e68333e06216ba3b6127c315f033e9cf93",
          versions: [
            {
              content_hash:
                "f33801308c8f822f4db6cf82ded61d5ce58f53b54ebaaba870b9d4418bec02c3",
              description: "Write a changelog entry from merged pull requests",
              name: "changelog-house-style",
            },
          ],
        },
        {
          logical_id:
            "skill:bd7eff7a873bbe68c86b67f6357c737eb90ab9b79b26914d4af0c7895f72ad2e",
          name: "tailwind-tokens",
          occurrences: [
            {
              content_hash:
                "dcf1da90fdb0708d99c6c526f616c363e5ac0190afdca8442d0f06b3e4a99b99",
              id: "occurrence:ee2dc8281dc6569f74399e211d32eaafdc590ff2e240556d24cf3122b27d5d67",
              kind: "directory",
              path: "/home/me/.cursor/skills/tailwind-tokens",
              resolved_path: "/home/me/.cursor/skills/tailwind-tokens",
            },
          ],
          origin: {
            kind: "machine",
          },
          physical_id:
            "skill:e6028b8e18603bbda3bfc98f028ce2a0f7535ccc10d39e00320db4b2c1a38af3",
          versions: [
            {
              content_hash:
                "dcf1da90fdb0708d99c6c526f616c363e5ac0190afdca8442d0f06b3e4a99b99",
              description: "Map design tokens to Tailwind classes",
              name: "tailwind-tokens",
            },
          ],
        },
        {
          logical_id:
            "skill:157bcc0fee879a0233e642b029f874da53a221e287dc8d5beb8655b6ad54aec1",
          name: "release-notes",
          occurrences: [
            {
              content_hash:
                "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
              id: "occurrence:105747c4b80838d99939a665a73d42e55ea24b153de35dbdb00f752f9ecf57c0",
              kind: "directory",
              path: "/home/me/.agentx/skills/release-notes",
              resolved_path: "/home/me/.agentx/skills/release-notes",
            },
            {
              content_hash:
                "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
              id: "occurrence:1ba92862ce25c32f39e05ec1f001f6225e9bf8dee45ee8c5318554155b6fc720",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/release-notes",
              resolved_path: "/home/me/.agentx/skills/release-notes",
            },
            {
              content_hash:
                "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
              id: "occurrence:3e4108e4098b88512f16dc97bb87066c9b1dc7426bd08ee07ebbd57e408502d2",
              kind: "symlink",
              path: "/home/me/.junie/skills/release-notes",
              resolved_path: "/home/me/.agentx/skills/release-notes",
            },
            {
              content_hash:
                "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
              id: "occurrence:4596a7110e6502b6067d1438ae513aa1b9329d928338c7e1223c07d37feea77f",
              kind: "symlink",
              path: "/home/me/.agents/skills/release-notes",
              resolved_path: "/home/me/.agentx/skills/release-notes",
            },
            {
              content_hash:
                "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
              id: "occurrence:69b6aa9e7b14831387fea502f000c61ba03a96e2e1a8b703885e45323e2b25c0",
              kind: "symlink",
              path: "/home/me/.claude/skills/release-notes",
              resolved_path: "/home/me/.agentx/skills/release-notes",
            },
          ],
          origin: {
            kind: "source",
            source: "https://github.com/example-dev/own-skills",
          },
          physical_id:
            "skill:f341bf34d115be5fe854ac64bb9077c31e35ce2e37462cd41da22157842c0c67",
          versions: [
            {
              content_hash:
                "6288aa1d93109dfd42ae46f322ff43992b46880f91f12c6c9d8cc7c50b497764",
              description: "Draft release notes from merged pull requests",
              name: "release-notes",
            },
          ],
        },
        {
          logical_id:
            "skill:5f48edc3ba2a712ca7b619aae8a5d35966c7f9ccd6868e806a722d7cdad87b8a",
          name: "version-bump",
          occurrences: [
            {
              content_hash:
                "af3e52a64e96b48123c164be03cc04765789369b139d3d88e3a2f89d3bd6b353",
              id: "occurrence:5525803fce00204832cc38bda01dbf0557bc3dc38542cafa1409d03b2c0842ab",
              kind: "directory",
              path: "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/skills/version-bump",
              resolved_path:
                "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/skills/version-bump",
            },
          ],
          origin: {
            kind: "plugin",
            plugin:
              "plugin:4dfed6fcaebb0a0b256ae1ec8bc0d65f5bb6221aee098e6c7af2a9d223802747",
          },
          physical_id:
            "skill:fb447fc29b3bf1bf07e2bd28fd46848f0caef01dd140043bbcd51ea6541b0957",
          versions: [
            {
              content_hash:
                "af3e52a64e96b48123c164be03cc04765789369b139d3d88e3a2f89d3bd6b353",
              description: "Bump the version in every manifest",
              name: "version-bump",
            },
          ],
        },
      ],
      sources: [
        {
          access: "writable",
          access_checked: "2026-12-28T23:18:16Z",
          added: "2026-12-28T23:18:16.068525510Z",
          commit: "3f52280cee4f84d07b9a3583a31ebeca7c35bd52",
          default_branch: "main",
          id: "589e5cbf1b5b9694",
          last_fetched: "2026-12-28T23:18:21Z",
          skills: 8,
          url: "https://github.com/acme-labs/agent-skills",
        },
        {
          access: "writable",
          access_checked: "2026-12-28T23:18:17Z",
          added: "2026-12-28T23:18:17.089783237Z",
          commit: "c62cd57dc9d697d59ddf8efeb96855f8f24f330a",
          default: true,
          id: "85299d1f4b01b55c",
          last_fetched: "2026-12-28T23:18:21Z",
          skills: 3,
          url: "https://github.com/example-dev/own-skills",
        },
        {
          access: "writable",
          access_checked: "2026-12-28T23:18:16Z",
          added: "2026-12-28T23:18:16.802866105Z",
          commit: "7bc7f0790d91d90059186c7cc2db57f2bb94da65",
          default_branch: "main",
          id: "a522f5c3730933f5",
          last_fetched: "2026-12-28T23:18:21Z",
          skills: 4,
          url: "https://github.com/paperplane-dev/skills",
        },
      ],
      type: "inventory",
      updates_checked: "2026-12-28T23:18:21Z",
      warnings: [],
    },
  ],
};
