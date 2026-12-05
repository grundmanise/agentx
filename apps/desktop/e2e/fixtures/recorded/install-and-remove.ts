// What serve sent the page in e2e/serve/install-and-remove.spec.ts. Generated: do not edit. To record it
// again, run in apps/desktop:
//   RECORD_FIXTURES=1 pnpm test:serve --project=chromium e2e/serve/install-and-remove.spec.ts
import type { Recording } from "../../harness/recorder.ts";

export const recording = {
  listings: [
    {
      commit: "3f52280cee4f84d07b9a3583a31ebeca7c35bd52",
      instance_id: "8441c2610b91d5310890af59ae50b7c8",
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
      instance_id: "8441c2610b91d5310890af59ae50b7c8",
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
          schema_version: 5,
          type: "version",
        },
        {
          ok: true,
          schema_version: 5,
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
          schema_version: 5,
          status: "ok",
          type: "doctor",
        },
        {
          check: "fork_merges",
          detail: "upstream changes can be merged into hub skills",
          schema_version: 5,
          status: "ok",
          type: "doctor",
        },
        {
          check: "commit_identity",
          detail: "commits get the same id on every machine",
          schema_version: 5,
          status: "ok",
          type: "doctor",
        },
        {
          check: "home",
          detail: "/home/me/.agentx is writable",
          schema_version: 5,
          status: "ok",
          type: "doctor",
        },
        {
          check: "lock",
          detail: "no other agentx command is running",
          schema_version: 5,
          status: "ok",
          type: "doctor",
        },
        {
          check: "mutations",
          detail: "no interrupted changes",
          schema_version: 5,
          status: "ok",
          type: "doctor",
        },
        {
          check: "settings",
          detail: "/home/me/.agentx/settings.json is valid",
          schema_version: 5,
          status: "ok",
          type: "doctor",
        },
        {
          check: "store",
          detail: "/home/me/.agentx/store.git opens",
          schema_version: 5,
          status: "ok",
          type: "doctor",
        },
        {
          check: "source_remotes",
          detail: "3 source remotes the settings name",
          schema_version: 5,
          status: "ok",
          type: "doctor",
        },
        {
          check: "staged_imports",
          detail: "no import is left staged",
          schema_version: 5,
          status: "ok",
          type: "doctor",
        },
        {
          check: "library",
          detail: "/home/me/.agents/skills is writable",
          schema_version: 5,
          status: "ok",
          type: "doctor",
        },
        {
          check: "client:antigravity",
          detail: "Antigravity: /home/me/.gemini/antigravity",
          schema_version: 5,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:claude-code",
          detail: "Claude Code: /home/me/.claude",
          schema_version: 5,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:cline",
          detail: "Cline: /home/me/.cline",
          schema_version: 5,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:codex",
          detail: "Codex: /home/me/.codex",
          schema_version: 5,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:cursor",
          detail: "Grok Build: /home/me/.cursor",
          schema_version: 5,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:devin",
          detail: "Devin: /home/me/.config/devin",
          schema_version: 5,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:gemini-cli",
          detail: "Gemini CLI: /home/me/.gemini",
          schema_version: 5,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:github-copilot",
          detail: "GitHub Copilot: /home/me/.copilot",
          schema_version: 5,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:junie",
          detail: "Junie: /home/me/.junie",
          schema_version: 5,
          status: "info",
          type: "doctor",
        },
        {
          check: "client:opencode",
          detail: "OpenCode: /home/me/.config/opencode",
          schema_version: 5,
          status: "info",
          type: "doctor",
        },
        {
          check: "clients",
          detail: "10 of 73 registered clients detected",
          schema_version: 5,
          status: "info",
          type: "doctor",
        },
        {
          ok: true,
          schema_version: 5,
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
          access_checked: "2026-12-05T12:02:07Z",
          added: "2026-12-05T12:02:06Z",
          commit: "a9882655f9e4379eaa58cb3de361fac1fe93e8b9",
          default_branch: "main",
          id: "165047049ccd1f36",
          last_fetched: "2026-12-05T12:02:07Z",
          schema_version: 5,
          skills: 2,
          type: "source",
          url: "https://github.com/northwind/skills",
        },
        {
          ok: true,
          schema_version: 5,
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
          access_checked: "2026-12-05T12:02:07Z",
          added: "2026-12-05T12:02:06Z",
          commit: "a9882655f9e4379eaa58cb3de361fac1fe93e8b9",
          default_branch: "main",
          id: "165047049ccd1f36",
          last_fetched: "2026-12-05T12:02:07Z",
          schema_version: 5,
          skills: 2,
          type: "source",
          url: "https://github.com/northwind/skills",
        },
        {
          current: 1,
          phase: "blobs",
          schema_version: 5,
          subject: "pr-summary",
          total: 4,
          type: "progress",
        },
        {
          current: 2,
          phase: "import",
          schema_version: 5,
          subject: "pr-summary",
          total: 4,
          type: "progress",
        },
        {
          current: 3,
          phase: "install",
          schema_version: 5,
          subject: "pr-summary",
          total: 4,
          type: "progress",
        },
        {
          current: 4,
          phase: "rescan",
          schema_version: 5,
          total: 4,
          type: "progress",
        },
        {
          base_hash:
            "834b4cff1c17fd30536ebbd6b96154503905da1ab34235ade033f636e9e09a1e",
          content_hash:
            "834b4cff1c17fd30536ebbd6b96154503905da1ab34235ade033f636e9e09a1e",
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
          schema_version: 5,
          source: "https://github.com/northwind/skills",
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
          upstream_commit: "a9882655f9e4379eaa58cb3de361fac1fe93e8b9",
          upstream_time: "2026-10-01T09:00:00Z",
        },
        {
          ok: true,
          schema_version: 5,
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
          schema_version: 5,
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
          schema_version: 5,
          type: "source",
          url: "https://github.com/northwind/skills",
        },
        {
          ok: true,
          schema_version: 5,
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
            "configuration:5ee9544505ad9f69a183e4a382618e88baf84f8fceb52d4743c29fd4f2c3fea4",
          name: "Antigravity",
          path: "/home/me/.gemini/antigravity",
          physical_id:
            "configuration:5ee9544505ad9f69a183e4a382618e88baf84f8fceb52d4743c29fd4f2c3fea4",
          placement: "symlink",
          reads_library: false,
        },
        {
          client: "claude-code",
          enabled: true,
          id: "claude-code",
          logical_id:
            "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          name: "Claude Code",
          path: "/home/me/.claude",
          physical_id:
            "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          placement: "symlink",
          reads_library: false,
        },
        {
          client: "cline",
          enabled: false,
          id: "cline",
          logical_id:
            "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          name: "Cline",
          path: "/home/me/.cline",
          physical_id:
            "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          placement: "library",
          reads_library: true,
        },
        {
          client: "codex",
          enabled: true,
          id: "codex",
          logical_id:
            "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          name: "Codex",
          path: "/home/me/.codex",
          physical_id:
            "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          placement: "library",
          reads_library: true,
        },
        {
          client: "cursor",
          enabled: true,
          id: "cursor",
          logical_id:
            "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          name: "Grok Build",
          path: "/home/me/.cursor",
          physical_id:
            "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          placement: "library",
          reads_library: true,
        },
        {
          client: "devin",
          enabled: true,
          id: "devin",
          logical_id:
            "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          name: "Devin",
          path: "/home/me/.config/devin",
          physical_id:
            "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          placement: "library",
          reads_library: true,
        },
        {
          client: "gemini-cli",
          enabled: true,
          id: "gemini-cli",
          logical_id:
            "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          name: "Gemini CLI",
          path: "/home/me/.gemini",
          physical_id:
            "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          placement: "library",
          reads_library: true,
        },
        {
          client: "github-copilot",
          enabled: true,
          id: "github-copilot",
          logical_id:
            "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          name: "GitHub Copilot",
          path: "/home/me/.copilot",
          physical_id:
            "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          placement: "library",
          reads_library: true,
        },
        {
          client: "junie",
          enabled: true,
          id: "junie",
          logical_id:
            "configuration:f5c1f644dbb54211b97e5c4b079db9531546cda8018399b2fb054ba3bf109266",
          name: "Junie",
          path: "/home/me/.junie",
          physical_id:
            "configuration:f5c1f644dbb54211b97e5c4b079db9531546cda8018399b2fb054ba3bf109266",
          placement: "copy",
          reads_library: false,
        },
        {
          client: "opencode",
          enabled: true,
          id: "opencode",
          logical_id:
            "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          name: "OpenCode",
          path: "/home/me/.config/opencode",
          physical_id:
            "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          placement: "library",
          reads_library: true,
        },
      ],
      edges: [
        {
          from: "c66dc8a40450e68e8e67066cda2dfaee",
          to: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
        },
        {
          from: "c66dc8a40450e68e8e67066cda2dfaee",
          to: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
        },
        {
          from: "c66dc8a40450e68e8e67066cda2dfaee",
          to: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
        },
        {
          from: "c66dc8a40450e68e8e67066cda2dfaee",
          to: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
        },
        {
          from: "c66dc8a40450e68e8e67066cda2dfaee",
          to: "configuration:5ee9544505ad9f69a183e4a382618e88baf84f8fceb52d4743c29fd4f2c3fea4",
        },
        {
          from: "c66dc8a40450e68e8e67066cda2dfaee",
          to: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
        },
        {
          from: "c66dc8a40450e68e8e67066cda2dfaee",
          to: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
        },
        {
          from: "c66dc8a40450e68e8e67066cda2dfaee",
          to: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
        },
        {
          from: "c66dc8a40450e68e8e67066cda2dfaee",
          to: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
        },
        {
          from: "c66dc8a40450e68e8e67066cda2dfaee",
          to: "configuration:f5c1f644dbb54211b97e5c4b079db9531546cda8018399b2fb054ba3bf109266",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:031551131dc4ae0d1cb4754785fa2d4a632aaa6c05674e3b9ab59941c09f68dd",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:0a8dcbec7a62582c93ddb6a51891eca779c081c89597d36024981287958ee2d1",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:228df0176213035ff1f1ad57be1c4fffc600bf96072bdf2efb4279a3b74885b2",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:473fafc968f828d9770f5ea6fe72a8887f5287715b884876a2059cf569bc51ed",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:6032d3097f24f7b4756c4b038eff5aef664b8f2e8032d95c510dc16dcd69abca",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:6704168ded4a8b08c27437589919591cd9120c40366fe11afd984f05bb2a6ca9",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:7b08b2f2f5296c1243b3c2c5d8a2fa6509c7c9accbeda133c80282a71d6ec402",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:9c647d632fb1dcdd509adaeaccea5e460d05fa8bbdb818ffbeaec3bc56d00d6b",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:a3b0546abdbf471405848d88376bad3f97d1fd1292d32799dce1c03b40da04ab",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:b55832acd36a0caca2f99b1d0b41a2db0f891d9e63ba05a9f752a68f1ca8246b",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:c68b44ebebda8445e7c0ef1b3e41646d5764bb94d7c71ad742e2e93528aa3656",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:d98ad4ddde0236248fb9731620b50a72229334c5ac5c46180eec7bf3bb5a7b30",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:e4f6f96d26ba47f3f727dfd99c897088853ca31776e1918d4ea528dcd67d299f",
        },
        {
          from: "configuration:05e0c2952d0b8bd97c0baa7e75e3145508ccd8123f1b366cd66a504b0fad2460",
          to: "skill:e787591d48044d30b05a40a5bcde90b421568279f179cbff168806559f4e9c82",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "server:09c424d9a15beb0ca84e9a23539962a3ae9afe19764d730e01961c2952b597d1",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "server:93c6b0866771fa6ac5c0bac59f408a7b2e180980324e68a150db3150251ac7df",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:031551131dc4ae0d1cb4754785fa2d4a632aaa6c05674e3b9ab59941c09f68dd",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:0a8dcbec7a62582c93ddb6a51891eca779c081c89597d36024981287958ee2d1",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:228df0176213035ff1f1ad57be1c4fffc600bf96072bdf2efb4279a3b74885b2",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:473fafc968f828d9770f5ea6fe72a8887f5287715b884876a2059cf569bc51ed",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:6032d3097f24f7b4756c4b038eff5aef664b8f2e8032d95c510dc16dcd69abca",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:6704168ded4a8b08c27437589919591cd9120c40366fe11afd984f05bb2a6ca9",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:7b08b2f2f5296c1243b3c2c5d8a2fa6509c7c9accbeda133c80282a71d6ec402",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:9c647d632fb1dcdd509adaeaccea5e460d05fa8bbdb818ffbeaec3bc56d00d6b",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:a3b0546abdbf471405848d88376bad3f97d1fd1292d32799dce1c03b40da04ab",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:b55832acd36a0caca2f99b1d0b41a2db0f891d9e63ba05a9f752a68f1ca8246b",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:c68b44ebebda8445e7c0ef1b3e41646d5764bb94d7c71ad742e2e93528aa3656",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:d98ad4ddde0236248fb9731620b50a72229334c5ac5c46180eec7bf3bb5a7b30",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:e4f6f96d26ba47f3f727dfd99c897088853ca31776e1918d4ea528dcd67d299f",
        },
        {
          from: "configuration:121022989710ebc70d8e8bb1b93437dc7bd12ef2f1f477cb15a541e577f8441e",
          to: "skill:e787591d48044d30b05a40a5bcde90b421568279f179cbff168806559f4e9c82",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:031551131dc4ae0d1cb4754785fa2d4a632aaa6c05674e3b9ab59941c09f68dd",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:0a8dcbec7a62582c93ddb6a51891eca779c081c89597d36024981287958ee2d1",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:228df0176213035ff1f1ad57be1c4fffc600bf96072bdf2efb4279a3b74885b2",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:473fafc968f828d9770f5ea6fe72a8887f5287715b884876a2059cf569bc51ed",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:6032d3097f24f7b4756c4b038eff5aef664b8f2e8032d95c510dc16dcd69abca",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:6704168ded4a8b08c27437589919591cd9120c40366fe11afd984f05bb2a6ca9",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:7b08b2f2f5296c1243b3c2c5d8a2fa6509c7c9accbeda133c80282a71d6ec402",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:9c647d632fb1dcdd509adaeaccea5e460d05fa8bbdb818ffbeaec3bc56d00d6b",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:a3b0546abdbf471405848d88376bad3f97d1fd1292d32799dce1c03b40da04ab",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:b55832acd36a0caca2f99b1d0b41a2db0f891d9e63ba05a9f752a68f1ca8246b",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:c68b44ebebda8445e7c0ef1b3e41646d5764bb94d7c71ad742e2e93528aa3656",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:d98ad4ddde0236248fb9731620b50a72229334c5ac5c46180eec7bf3bb5a7b30",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:e4f6f96d26ba47f3f727dfd99c897088853ca31776e1918d4ea528dcd67d299f",
        },
        {
          from: "configuration:195f3c8e89b9e01b8bf789f996365d866d3d07a66736d4a436fc48fb7dafe081",
          to: "skill:e787591d48044d30b05a40a5bcde90b421568279f179cbff168806559f4e9c82",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:031551131dc4ae0d1cb4754785fa2d4a632aaa6c05674e3b9ab59941c09f68dd",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:0a8dcbec7a62582c93ddb6a51891eca779c081c89597d36024981287958ee2d1",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:228df0176213035ff1f1ad57be1c4fffc600bf96072bdf2efb4279a3b74885b2",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:473fafc968f828d9770f5ea6fe72a8887f5287715b884876a2059cf569bc51ed",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:6032d3097f24f7b4756c4b038eff5aef664b8f2e8032d95c510dc16dcd69abca",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:6704168ded4a8b08c27437589919591cd9120c40366fe11afd984f05bb2a6ca9",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:7b08b2f2f5296c1243b3c2c5d8a2fa6509c7c9accbeda133c80282a71d6ec402",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:9c647d632fb1dcdd509adaeaccea5e460d05fa8bbdb818ffbeaec3bc56d00d6b",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:a3b0546abdbf471405848d88376bad3f97d1fd1292d32799dce1c03b40da04ab",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:b55832acd36a0caca2f99b1d0b41a2db0f891d9e63ba05a9f752a68f1ca8246b",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:c68b44ebebda8445e7c0ef1b3e41646d5764bb94d7c71ad742e2e93528aa3656",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:d98ad4ddde0236248fb9731620b50a72229334c5ac5c46180eec7bf3bb5a7b30",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:e4f6f96d26ba47f3f727dfd99c897088853ca31776e1918d4ea528dcd67d299f",
        },
        {
          from: "configuration:5cd122346c95537174074d8ee38d56cd38d63eceb14f3c7785f6719ce66c0ceb",
          to: "skill:e787591d48044d30b05a40a5bcde90b421568279f179cbff168806559f4e9c82",
        },
        {
          from: "configuration:5ee9544505ad9f69a183e4a382618e88baf84f8fceb52d4743c29fd4f2c3fea4",
          to: "skill:031551131dc4ae0d1cb4754785fa2d4a632aaa6c05674e3b9ab59941c09f68dd",
        },
        {
          from: "configuration:5ee9544505ad9f69a183e4a382618e88baf84f8fceb52d4743c29fd4f2c3fea4",
          to: "skill:228df0176213035ff1f1ad57be1c4fffc600bf96072bdf2efb4279a3b74885b2",
        },
        {
          from: "configuration:5ee9544505ad9f69a183e4a382618e88baf84f8fceb52d4743c29fd4f2c3fea4",
          to: "skill:6032d3097f24f7b4756c4b038eff5aef664b8f2e8032d95c510dc16dcd69abca",
        },
        {
          from: "configuration:5ee9544505ad9f69a183e4a382618e88baf84f8fceb52d4743c29fd4f2c3fea4",
          to: "skill:6704168ded4a8b08c27437589919591cd9120c40366fe11afd984f05bb2a6ca9",
        },
        {
          from: "configuration:5ee9544505ad9f69a183e4a382618e88baf84f8fceb52d4743c29fd4f2c3fea4",
          to: "skill:7b08b2f2f5296c1243b3c2c5d8a2fa6509c7c9accbeda133c80282a71d6ec402",
        },
        {
          from: "configuration:5ee9544505ad9f69a183e4a382618e88baf84f8fceb52d4743c29fd4f2c3fea4",
          to: "skill:9c647d632fb1dcdd509adaeaccea5e460d05fa8bbdb818ffbeaec3bc56d00d6b",
        },
        {
          from: "configuration:5ee9544505ad9f69a183e4a382618e88baf84f8fceb52d4743c29fd4f2c3fea4",
          to: "skill:a3b0546abdbf471405848d88376bad3f97d1fd1292d32799dce1c03b40da04ab",
        },
        {
          from: "configuration:5ee9544505ad9f69a183e4a382618e88baf84f8fceb52d4743c29fd4f2c3fea4",
          to: "skill:c68b44ebebda8445e7c0ef1b3e41646d5764bb94d7c71ad742e2e93528aa3656",
        },
        {
          from: "configuration:5ee9544505ad9f69a183e4a382618e88baf84f8fceb52d4743c29fd4f2c3fea4",
          to: "skill:d98ad4ddde0236248fb9731620b50a72229334c5ac5c46180eec7bf3bb5a7b30",
        },
        {
          from: "configuration:5ee9544505ad9f69a183e4a382618e88baf84f8fceb52d4743c29fd4f2c3fea4",
          to: "skill:e787591d48044d30b05a40a5bcde90b421568279f179cbff168806559f4e9c82",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:031551131dc4ae0d1cb4754785fa2d4a632aaa6c05674e3b9ab59941c09f68dd",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:0a8dcbec7a62582c93ddb6a51891eca779c081c89597d36024981287958ee2d1",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:228df0176213035ff1f1ad57be1c4fffc600bf96072bdf2efb4279a3b74885b2",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:473fafc968f828d9770f5ea6fe72a8887f5287715b884876a2059cf569bc51ed",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:6032d3097f24f7b4756c4b038eff5aef664b8f2e8032d95c510dc16dcd69abca",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:6704168ded4a8b08c27437589919591cd9120c40366fe11afd984f05bb2a6ca9",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:7b08b2f2f5296c1243b3c2c5d8a2fa6509c7c9accbeda133c80282a71d6ec402",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:9c647d632fb1dcdd509adaeaccea5e460d05fa8bbdb818ffbeaec3bc56d00d6b",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:a3b0546abdbf471405848d88376bad3f97d1fd1292d32799dce1c03b40da04ab",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:b55832acd36a0caca2f99b1d0b41a2db0f891d9e63ba05a9f752a68f1ca8246b",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:c68b44ebebda8445e7c0ef1b3e41646d5764bb94d7c71ad742e2e93528aa3656",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:d98ad4ddde0236248fb9731620b50a72229334c5ac5c46180eec7bf3bb5a7b30",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:e4f6f96d26ba47f3f727dfd99c897088853ca31776e1918d4ea528dcd67d299f",
        },
        {
          from: "configuration:983a85f48b4927fc018925c3a491be2abf7107b1da2a8c93ddaf9eb93eef0f01",
          to: "skill:e787591d48044d30b05a40a5bcde90b421568279f179cbff168806559f4e9c82",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:031551131dc4ae0d1cb4754785fa2d4a632aaa6c05674e3b9ab59941c09f68dd",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:0a8dcbec7a62582c93ddb6a51891eca779c081c89597d36024981287958ee2d1",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:228df0176213035ff1f1ad57be1c4fffc600bf96072bdf2efb4279a3b74885b2",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:473fafc968f828d9770f5ea6fe72a8887f5287715b884876a2059cf569bc51ed",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:6032d3097f24f7b4756c4b038eff5aef664b8f2e8032d95c510dc16dcd69abca",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:6704168ded4a8b08c27437589919591cd9120c40366fe11afd984f05bb2a6ca9",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:7b08b2f2f5296c1243b3c2c5d8a2fa6509c7c9accbeda133c80282a71d6ec402",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:9c647d632fb1dcdd509adaeaccea5e460d05fa8bbdb818ffbeaec3bc56d00d6b",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:a3b0546abdbf471405848d88376bad3f97d1fd1292d32799dce1c03b40da04ab",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:b55832acd36a0caca2f99b1d0b41a2db0f891d9e63ba05a9f752a68f1ca8246b",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:c68b44ebebda8445e7c0ef1b3e41646d5764bb94d7c71ad742e2e93528aa3656",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:d98ad4ddde0236248fb9731620b50a72229334c5ac5c46180eec7bf3bb5a7b30",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:e4f6f96d26ba47f3f727dfd99c897088853ca31776e1918d4ea528dcd67d299f",
        },
        {
          from: "configuration:db51d9ca87682673f321efcdfbf3b3a694441c55b080b9b7215c5830007a0480",
          to: "skill:e787591d48044d30b05a40a5bcde90b421568279f179cbff168806559f4e9c82",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "server:09c424d9a15beb0ca84e9a23539962a3ae9afe19764d730e01961c2952b597d1",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "server:d1cc5d71748d829555c935baf5b3c1887bcc7a06647cad1b5846cb488a550b41",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:031551131dc4ae0d1cb4754785fa2d4a632aaa6c05674e3b9ab59941c09f68dd",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:0a8dcbec7a62582c93ddb6a51891eca779c081c89597d36024981287958ee2d1",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:228df0176213035ff1f1ad57be1c4fffc600bf96072bdf2efb4279a3b74885b2",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:473fafc968f828d9770f5ea6fe72a8887f5287715b884876a2059cf569bc51ed",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:59573cc373c726144532670fb0721f8424eb82d2f12129cc1350c3ef137be734",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:6032d3097f24f7b4756c4b038eff5aef664b8f2e8032d95c510dc16dcd69abca",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:6704168ded4a8b08c27437589919591cd9120c40366fe11afd984f05bb2a6ca9",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:7b08b2f2f5296c1243b3c2c5d8a2fa6509c7c9accbeda133c80282a71d6ec402",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:9c647d632fb1dcdd509adaeaccea5e460d05fa8bbdb818ffbeaec3bc56d00d6b",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:a3b0546abdbf471405848d88376bad3f97d1fd1292d32799dce1c03b40da04ab",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:b55832acd36a0caca2f99b1d0b41a2db0f891d9e63ba05a9f752a68f1ca8246b",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:c68b44ebebda8445e7c0ef1b3e41646d5764bb94d7c71ad742e2e93528aa3656",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:d98ad4ddde0236248fb9731620b50a72229334c5ac5c46180eec7bf3bb5a7b30",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:e4f6f96d26ba47f3f727dfd99c897088853ca31776e1918d4ea528dcd67d299f",
        },
        {
          from: "configuration:dbb82edf69457f5140b9aea690588953301379fddc971670155c126cbf9dbd8d",
          to: "skill:e787591d48044d30b05a40a5bcde90b421568279f179cbff168806559f4e9c82",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "plugin:67a2ec9dd2ae6261c84abeee7a594944908a0bb8b281aebcc3821f7840907bbd",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "server:09c424d9a15beb0ca84e9a23539962a3ae9afe19764d730e01961c2952b597d1",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "server:0ded6f0645f91dd52d087f311d06391d44d6050fcb0b9a317670c2b9ea3f5509",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "server:4bc36e0f92f6d1a453a2180506859718d52c729b7f59aa52e8398daf0949f333",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "server:6af34e964c8d92b6a641cd3f9103123834d73f9431b2d02fa58e460f41672cae",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:031551131dc4ae0d1cb4754785fa2d4a632aaa6c05674e3b9ab59941c09f68dd",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:0a8dcbec7a62582c93ddb6a51891eca779c081c89597d36024981287958ee2d1",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:0c9152d5e1c6bbd5475154582d65da45eb37ec75688c94b9eac41e1007fb91de",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:228df0176213035ff1f1ad57be1c4fffc600bf96072bdf2efb4279a3b74885b2",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:28c8a7e5310194a2e6c4f40410c27f2db55e47a246938943bf2a9fe537189cb2",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:473fafc968f828d9770f5ea6fe72a8887f5287715b884876a2059cf569bc51ed",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:6032d3097f24f7b4756c4b038eff5aef664b8f2e8032d95c510dc16dcd69abca",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:6704168ded4a8b08c27437589919591cd9120c40366fe11afd984f05bb2a6ca9",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:7b08b2f2f5296c1243b3c2c5d8a2fa6509c7c9accbeda133c80282a71d6ec402",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:9c647d632fb1dcdd509adaeaccea5e460d05fa8bbdb818ffbeaec3bc56d00d6b",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:a3b0546abdbf471405848d88376bad3f97d1fd1292d32799dce1c03b40da04ab",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:bce2d67dd3876d48ce89a8643fd6c75d0c686da288b14af57100ce3d7c667715",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:c68b44ebebda8445e7c0ef1b3e41646d5764bb94d7c71ad742e2e93528aa3656",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:c9931e3106a5b429c8c00541e1845639ae70c8c64352db38286d03b741ccdfec",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:d98ad4ddde0236248fb9731620b50a72229334c5ac5c46180eec7bf3bb5a7b30",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:e4f6f96d26ba47f3f727dfd99c897088853ca31776e1918d4ea528dcd67d299f",
        },
        {
          from: "configuration:e4568de703a7a535c993135aec876f5a32ddfcfe66864d91151c41f25fb7c145",
          to: "skill:e787591d48044d30b05a40a5bcde90b421568279f179cbff168806559f4e9c82",
        },
        {
          from: "configuration:f5c1f644dbb54211b97e5c4b079db9531546cda8018399b2fb054ba3bf109266",
          to: "skill:031551131dc4ae0d1cb4754785fa2d4a632aaa6c05674e3b9ab59941c09f68dd",
        },
        {
          from: "configuration:f5c1f644dbb54211b97e5c4b079db9531546cda8018399b2fb054ba3bf109266",
          to: "skill:228df0176213035ff1f1ad57be1c4fffc600bf96072bdf2efb4279a3b74885b2",
        },
        {
          from: "configuration:f5c1f644dbb54211b97e5c4b079db9531546cda8018399b2fb054ba3bf109266",
          to: "skill:6032d3097f24f7b4756c4b038eff5aef664b8f2e8032d95c510dc16dcd69abca",
        },
        {
          from: "configuration:f5c1f644dbb54211b97e5c4b079db9531546cda8018399b2fb054ba3bf109266",
          to: "skill:6704168ded4a8b08c27437589919591cd9120c40366fe11afd984f05bb2a6ca9",
        },
        {
          from: "configuration:f5c1f644dbb54211b97e5c4b079db9531546cda8018399b2fb054ba3bf109266",
          to: "skill:7b08b2f2f5296c1243b3c2c5d8a2fa6509c7c9accbeda133c80282a71d6ec402",
        },
        {
          from: "configuration:f5c1f644dbb54211b97e5c4b079db9531546cda8018399b2fb054ba3bf109266",
          to: "skill:9c647d632fb1dcdd509adaeaccea5e460d05fa8bbdb818ffbeaec3bc56d00d6b",
        },
        {
          from: "configuration:f5c1f644dbb54211b97e5c4b079db9531546cda8018399b2fb054ba3bf109266",
          to: "skill:a3b0546abdbf471405848d88376bad3f97d1fd1292d32799dce1c03b40da04ab",
        },
        {
          from: "configuration:f5c1f644dbb54211b97e5c4b079db9531546cda8018399b2fb054ba3bf109266",
          to: "skill:c68b44ebebda8445e7c0ef1b3e41646d5764bb94d7c71ad742e2e93528aa3656",
        },
        {
          from: "configuration:f5c1f644dbb54211b97e5c4b079db9531546cda8018399b2fb054ba3bf109266",
          to: "skill:d98ad4ddde0236248fb9731620b50a72229334c5ac5c46180eec7bf3bb5a7b30",
        },
        {
          from: "configuration:f5c1f644dbb54211b97e5c4b079db9531546cda8018399b2fb054ba3bf109266",
          to: "skill:e787591d48044d30b05a40a5bcde90b421568279f179cbff168806559f4e9c82",
        },
        {
          from: "plugin:67a2ec9dd2ae6261c84abeee7a594944908a0bb8b281aebcc3821f7840907bbd",
          to: "server:0ded6f0645f91dd52d087f311d06391d44d6050fcb0b9a317670c2b9ea3f5509",
        },
        {
          from: "plugin:67a2ec9dd2ae6261c84abeee7a594944908a0bb8b281aebcc3821f7840907bbd",
          to: "skill:28c8a7e5310194a2e6c4f40410c27f2db55e47a246938943bf2a9fe537189cb2",
        },
        {
          from: "plugin:67a2ec9dd2ae6261c84abeee7a594944908a0bb8b281aebcc3821f7840907bbd",
          to: "skill:c9931e3106a5b429c8c00541e1845639ae70c8c64352db38286d03b741ccdfec",
        },
      ],
      installs: [
        {
          added: "2026-12-05T12:01:55Z",
          fork_id: "9407aacc-dd6e-4857-87f9-3f121885857d",
          name: "changelog-house-style",
        },
        {
          added: "2026-12-05T12:01:55Z",
          fork_id: "c2c7aefa-7aa2-45d2-80f5-76e2b992d046",
          name: "standup-summary",
        },
        {
          added: "2026-12-05T12:01:55Z",
          fork_id: "d4abe535-9871-47a5-833d-6ce8ac16fcc5",
          name: "release-notes",
        },
        {
          added: "2026-12-05T12:01:54Z",
          name: "api-docs",
          source: "https://github.com/acme-labs/agent-skills",
          subpath: "skills/api-docs",
        },
        {
          added: "2026-12-05T12:01:53Z",
          name: "changelog-writer",
          source: "https://github.com/acme-labs/agent-skills",
          subpath: "skills/changelog-writer",
        },
        {
          added: "2026-12-05T12:01:53Z",
          name: "meeting-notes",
          source: "https://github.com/acme-labs/agent-skills",
          subpath: "skills/meeting-notes",
        },
        {
          added: "2026-12-05T12:01:53Z",
          name: "pdf-forms",
          source: "https://github.com/acme-labs/agent-skills",
          subpath: "skills/pdf-forms",
        },
        {
          added: "2026-12-05T12:01:54Z",
          name: "slide-outline",
          source: "https://github.com/acme-labs/agent-skills",
          subpath: "skills/slide-outline",
        },
        {
          added: "2026-12-05T12:01:53Z",
          name: "spreadsheet-cleanup",
          source: "https://github.com/acme-labs/agent-skills",
          subpath: "skills/spreadsheet-cleanup",
        },
        {
          added: "2026-12-05T12:01:54Z",
          name: "test-plan",
          source: "https://github.com/acme-labs/agent-skills",
          subpath: "skills/test-plan",
        },
        {
          added: "2026-12-05T12:02:09Z",
          name: "pr-summary",
          removed: "2026-12-05T12:02:13Z",
          source: "https://github.com/northwind/skills",
          subpath: "skills/pr-summary",
        },
        {
          added: "2026-12-05T12:01:54Z",
          name: "code-review-checklist",
          source: "https://github.com/paperplane-dev/skills",
          subpath: "skills/code-review-checklist",
        },
        {
          added: "2026-12-05T12:01:54Z",
          name: "commit-message",
          source: "https://github.com/paperplane-dev/skills",
          subpath: "skills/commit-message",
        },
        {
          added: "2026-12-05T12:01:54Z",
          name: "dependency-audit",
          source: "https://github.com/paperplane-dev/skills",
          subpath: "skills/dependency-audit",
        },
      ],
      instance_id: "8441c2610b91d5310890af59ae50b7c8",
      library: [
        {
          base_hash:
            "c9112eb2a6d4494e97ab8d49b3f0f6c0c13fcc083022ee2cf017500014f6bdef",
          content_hash:
            "c9112eb2a6d4494e97ab8d49b3f0f6c0c13fcc083022ee2cf017500014f6bdef",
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
          upstream_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          upstream_time: "2026-10-01T09:00:00Z",
        },
        {
          base_hash:
            "209b56b4c1263b35f04b8e20e79c5f8e1f6294e09676dd77fec8646a4bdd9340",
          candidate: {
            content_hash:
              "49a8fb5de94ea645f5278bbe60f6a814a3cdc1891f404ae5be032bb48494e0da",
            upstream_commit: "3f52280cee4f84d07b9a3583a31ebeca7c35bd52",
            upstream_time: "2026-10-15T09:00:00Z",
          },
          content_hash:
            "6a37880f6e27550e14eeadf26b6540b6be08a81b1644d33e9510c13f849671cf",
          fork_id: "9407aacc-dd6e-4857-87f9-3f121885857d",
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
          upstream_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          upstream_subpath: "skills/changelog-writer",
          upstream_time: "2026-10-01T09:00:00Z",
        },
        {
          base_hash:
            "209b56b4c1263b35f04b8e20e79c5f8e1f6294e09676dd77fec8646a4bdd9340",
          candidate: {
            content_hash:
              "49a8fb5de94ea645f5278bbe60f6a814a3cdc1891f404ae5be032bb48494e0da",
            upstream_commit: "3f52280cee4f84d07b9a3583a31ebeca7c35bd52",
            upstream_time: "2026-10-15T09:00:00Z",
          },
          content_hash:
            "209b56b4c1263b35f04b8e20e79c5f8e1f6294e09676dd77fec8646a4bdd9340",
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
          upstream_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          upstream_time: "2026-10-01T09:00:00Z",
        },
        {
          base_hash:
            "1b01cdd709b7ff5c706187de3884ccd24f0b28cf314045892fa34a8cdbf73461",
          content_hash:
            "1b01cdd709b7ff5c706187de3884ccd24f0b28cf314045892fa34a8cdbf73461",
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
          upstream_commit: "7bc7f0790d91d90059186c7cc2db57f2bb94da65",
          upstream_time: "2026-10-01T09:00:00Z",
        },
        {
          base_hash:
            "495daac2f7705cbfcc8a0cae4d6b301e473e0b95f78963366018208228725592",
          content_hash:
            "495daac2f7705cbfcc8a0cae4d6b301e473e0b95f78963366018208228725592",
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
          upstream_commit: "7bc7f0790d91d90059186c7cc2db57f2bb94da65",
          upstream_time: "2026-10-01T09:00:00Z",
        },
        {
          base_hash:
            "09f51171572a3a598707247ea5980b4f1487492ee0b4db19240bff3664aa1297",
          content_hash:
            "09f51171572a3a598707247ea5980b4f1487492ee0b4db19240bff3664aa1297",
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
          upstream_commit: "7bc7f0790d91d90059186c7cc2db57f2bb94da65",
          upstream_time: "2026-10-01T09:00:00Z",
        },
        {
          base_hash:
            "790ed6f61f690b0fd8036ad2a86a374d227e89182678d8755bea24173c160878",
          content_hash:
            "790ed6f61f690b0fd8036ad2a86a374d227e89182678d8755bea24173c160878",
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
          upstream_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          upstream_time: "2026-10-01T09:00:00Z",
        },
        {
          base_hash:
            "db9e3fff3854ee20a411f2574bf93e7989e191d9d652ad4e3eda3874a7ce5c31",
          candidate: {
            content_hash:
              "7e9b4f36ec9d1dc6e675979d0c7a37c2e7dd67e2b9c15c4203797bf741fa9de8",
            upstream_commit: "3f52280cee4f84d07b9a3583a31ebeca7c35bd52",
            upstream_time: "2026-10-15T09:00:00Z",
          },
          content_hash:
            "db9e3fff3854ee20a411f2574bf93e7989e191d9d652ad4e3eda3874a7ce5c31",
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
          upstream_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          upstream_time: "2026-10-01T09:00:00Z",
        },
        {
          content_hash:
            "4ef9ebece2199e0f183fefc6738f545e49ccc7b801775338a651b76e6ea035ed",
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
            "0631831c0ab5a784f46edfa8217cb4908bc8751b59cb467b72565be8f07d00f2",
          fork_id: "d4abe535-9871-47a5-833d-6ce8ac16fcc5",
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
          base_hash:
            "6ef9b999c797a3579f8b69507504a007ed705aeb86c78dd535ddbdfeb5f8005f",
          content_hash:
            "6ef9b999c797a3579f8b69507504a007ed705aeb86c78dd535ddbdfeb5f8005f",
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
          upstream_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          upstream_time: "2026-10-01T09:00:00Z",
        },
        {
          base_hash:
            "ec6bf07d781cbe634699ed3552848d6023fd44bb351e27c17edf4fc36ad9007d",
          content_hash:
            "ec6bf07d781cbe634699ed3552848d6023fd44bb351e27c17edf4fc36ad9007d",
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
          upstream_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          upstream_time: "2026-10-01T09:00:00Z",
        },
        {
          content_hash:
            "5bbc4a111f7d40d2b68674de7b4cbfc13a58ef1e7a944578b76b32ca26d7a2a2",
          fork_id: "c2c7aefa-7aa2-45d2-80f5-76e2b992d046",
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
          base_hash:
            "4073ffe6169a330b8b19ab72ac6cbd10b327fcc05903dd6b5cd52b5646aeaa84",
          content_hash:
            "4073ffe6169a330b8b19ab72ac6cbd10b327fcc05903dd6b5cd52b5646aeaa84",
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
          upstream_commit: "354187c571a83563d9d91268905b9a88d531df9d",
          upstream_time: "2026-10-01T09:00:00Z",
        },
      ],
      machine: {
        derivation: "platform",
        home: "/home/me/.agentx",
        id: "c66dc8a40450e68e8e67066cda2dfaee",
        label: "laptop",
        library: "/home/me/.agents/skills",
        settings_file: "/home/me/.agentx/settings.json",
      },
      mcp_servers: [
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
              id: "occurrence:2c1fc790f2211fa9be53054602c3abdfd38e4d029252673fc2738a38b2ff88b5",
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
              id: "occurrence:bbf2e0e28fcf214905884356d96c3f15b2ef4cdefef6fc27c64b7b19f0cd8e33",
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
              id: "occurrence:e8cfb9b8f8affb20102266914b334796b553653f906583cdce14834b64f3a259",
              name: "docs-search",
              signature: "none",
              transport: "stdio",
              url: "",
            },
          ],
          physical_id:
            "server:09c424d9a15beb0ca84e9a23539962a3ae9afe19764d730e01961c2952b597d1",
          versions: [],
        },
        {
          logical_id:
            "server:255ab5b0d548af84514d8ac292daa5a419113449605f58df83215d17aa248832",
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
              id: "occurrence:335bceab93f79f760ba7d28148f7f25c4fa9bbf1a4aa453df170560fbd68e2ac",
              name: "release-api",
              plugin: "release-kit",
              signature: "none",
              transport: "stdio",
              url: "",
            },
          ],
          physical_id:
            "server:0ded6f0645f91dd52d087f311d06391d44d6050fcb0b9a317670c2b9ea3f5509",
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
              id: "occurrence:23b33f03543d57f7d4e7d386fcbca353b6799ac231561ac37c9f00ed82d6cf58",
              name: "postgres",
              signature: "none",
              transport: "stdio",
              url: "",
            },
          ],
          physical_id:
            "server:4bc36e0f92f6d1a453a2180506859718d52c729b7f59aa52e8398daf0949f333",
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
              id: "occurrence:80cb1cd0b67249719ebf6fc72e3401ac67a5270d2e7a5fe50916fa18279fa625",
              name: "issue-tracker",
              signature: "none",
              transport: "streamable-http",
              url: "https://mcp.example.com/issues",
            },
          ],
          physical_id:
            "server:6af34e964c8d92b6a641cd3f9103123834d73f9431b2d02fa58e460f41672cae",
          versions: [],
        },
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
              id: "occurrence:beb95da2453368894b54f7ac600a856f5d7530d5c51248420e4b68362fb0e074",
              name: "web-fetch",
              signature: "none",
              transport: "stdio",
              url: "",
            },
          ],
          physical_id:
            "server:93c6b0866771fa6ac5c0bac59f408a7b2e180980324e68a150db3150251ac7df",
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
              id: "occurrence:8d81ae2ba4fc6276ecdcddc7a460c51f54c8c207937323b9a3197b7f0de857eb",
              name: "design-tokens",
              signature: "none",
              transport: "streamable-http",
              url: "https://mcp.example.com/design-tokens",
            },
          ],
          physical_id:
            "server:d1cc5d71748d829555c935baf5b3c1887bcc7a06647cad1b5846cb488a550b41",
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
            "plugin:67a2ec9dd2ae6261c84abeee7a594944908a0bb8b281aebcc3821f7840907bbd",
          url: "https://github.com/acme-labs/claude-plugins",
          version: "1.3.0",
        },
      ],
      scan_counter: 6,
      schema_version: 5,
      settings: {
        ignore_system_files: true,
        telemetry: "off",
      },
      skills: [
        {
          content_hash:
            "790ed6f61f690b0fd8036ad2a86a374d227e89182678d8755bea24173c160878",
          description:
            "Summarize a meeting transcript into decisions and action items",
          logical_id:
            "skill:424255df90d0a8283f29d8956b307465c83ab7072b65057b1f7c141c452ae71a",
          name: "meeting-notes",
          occurrences: [
            {
              configuration: "claude-code",
              id: "occurrence:32d1662cbc36a5457a987a14471716c1434681fbde0ccbeff527b762a6b068e8",
              kind: "symlink",
              path: "/home/me/.claude/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
              scope: "user",
            },
            {
              configuration: "cursor",
              id: "occurrence:58f623def3585d5d46bbba004d76c32127b50a46eaffa1e7a2023f242a6e3b12",
              kind: "directory",
              path: "/home/me/.agents/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:5c55930369330f18f54593ca5bec0ba22d9fd964637985f8b38629b975106ba3",
              kind: "directory",
              path: "/home/me/.agents/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
              scope: "user",
            },
            {
              configuration: "codex",
              id: "occurrence:7fbd40c834fa9de1286466f7fd99a0f7b927b721c820785f69013ad562924aab",
              kind: "directory",
              path: "/home/me/.agents/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
              scope: "user",
            },
            {
              configuration: "cline",
              id: "occurrence:8c8a4a1b05b947ee48ae077139c2177ff407d17e9f394bc3e0205ceb298a4684",
              kind: "directory",
              path: "/home/me/.agents/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
              scope: "user",
            },
            {
              configuration: "opencode",
              id: "occurrence:8e9f0a9974f75d578d153cafd764047aab682ccb6c4ad2f8f6f4869902ed7a0a",
              kind: "directory",
              path: "/home/me/.agents/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
              scope: "user",
            },
            {
              configuration: "junie",
              id: "occurrence:8ed99142e1b5b4bd1968a58f8b05f0143ab7308e55be69f5b36bee9317e82d9a",
              kind: "symlink",
              path: "/home/me/.junie/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
              scope: "user",
            },
            {
              configuration: "gemini-cli",
              id: "occurrence:9c0355137623fd7db6fa677f95806f586a5b20bb21fc8463467f36e56d61811a",
              kind: "directory",
              path: "/home/me/.agents/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
              scope: "user",
            },
            {
              configuration: "antigravity",
              id: "occurrence:ba4a14f1395f1e6f9fdbc3136f7511111f7deec615a9f9d4475810dd0321f0e2",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
              scope: "user",
            },
            {
              configuration: "github-copilot",
              id: "occurrence:d6f1a0f13adda9590064c141e94adbd535b054be41fe5a5c426bbd4c112d6722",
              kind: "directory",
              path: "/home/me/.agents/skills/meeting-notes",
              resolved_path: "/home/me/.agents/skills/meeting-notes",
              scope: "user",
            },
          ],
          physical_id:
            "skill:031551131dc4ae0d1cb4754785fa2d4a632aaa6c05674e3b9ab59941c09f68dd",
        },
        {
          content_hash:
            "c9112eb2a6d4494e97ab8d49b3f0f6c0c13fcc083022ee2cf017500014f6bdef",
          description: "Write reference docs for an HTTP API from its routes",
          logical_id:
            "skill:47c3f9720774e7d09f6a859daefa5f2657f45d6e6b36e715c56c85fabd71f173",
          name: "api-docs",
          occurrences: [
            {
              configuration: "claude-code",
              id: "occurrence:0c507bbe83193fbd71f96669e3091b4bf0b61ceb5d586a9ac53c8420629a61c3",
              kind: "symlink",
              path: "/home/me/.claude/skills/api-docs",
              resolved_path: "/home/me/.agents/skills/api-docs",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:48f125989841abc7f95a553f252a418162121ba5f49f5aaa1e2e29f934ef98ab",
              kind: "directory",
              path: "/home/me/.agents/skills/api-docs",
              resolved_path: "/home/me/.agents/skills/api-docs",
              scope: "user",
            },
            {
              configuration: "cursor",
              id: "occurrence:676d53ef8825bc4733e1e54640a6ad260e94d9c444003dfc853cee8be5a57b4a",
              kind: "directory",
              path: "/home/me/.agents/skills/api-docs",
              resolved_path: "/home/me/.agents/skills/api-docs",
              scope: "user",
            },
            {
              configuration: "cline",
              id: "occurrence:721dd01ec801ce87b02bce7e7f84ab342894542ff376db1200cfb8579b26b458",
              kind: "directory",
              path: "/home/me/.agents/skills/api-docs",
              resolved_path: "/home/me/.agents/skills/api-docs",
              scope: "user",
            },
            {
              configuration: "codex",
              id: "occurrence:84d5613cab7346295c1bb671c708062da59e356db14d23366387c2bb26bffec1",
              kind: "directory",
              path: "/home/me/.agents/skills/api-docs",
              resolved_path: "/home/me/.agents/skills/api-docs",
              scope: "user",
            },
            {
              configuration: "github-copilot",
              id: "occurrence:dd55afe1b47bb5538a6e72d7f08a0b10c529b6814aaf4f32b5fef879712702fa",
              kind: "directory",
              path: "/home/me/.agents/skills/api-docs",
              resolved_path: "/home/me/.agents/skills/api-docs",
              scope: "user",
            },
            {
              configuration: "gemini-cli",
              id: "occurrence:eb8fff43f61d752a6d7d3317c1a51b8f011d1baa96840ff561da3014435c340a",
              kind: "directory",
              path: "/home/me/.agents/skills/api-docs",
              resolved_path: "/home/me/.agents/skills/api-docs",
              scope: "user",
            },
            {
              configuration: "opencode",
              id: "occurrence:f6ea1d96207969a892aecce70c191c1ec68fa66c5f36e00e1fc5f12d9da777b4",
              kind: "directory",
              path: "/home/me/.agents/skills/api-docs",
              resolved_path: "/home/me/.agents/skills/api-docs",
              scope: "user",
            },
          ],
          physical_id:
            "skill:0a8dcbec7a62582c93ddb6a51891eca779c081c89597d36024981287958ee2d1",
        },
        {
          content_hash:
            "52e2b6da61b55c3d70f846d22cb971bf32a68c0215b598fe7df2b28bfbdba57d",
          description: "Find the commit that broke a test with git bisect",
          logical_id:
            "skill:069ad25b4a72a64ddf0234e703fee8b44876f2bed1a2740667cbf516abbe7366",
          name: "git-bisect-helper",
          occurrences: [
            {
              configuration: "claude-code",
              id: "occurrence:a18150b4675a16d84a4e4ced3d298fd97a3c3b5e8a70b3a3a151f1c97a1d73cf",
              kind: "directory",
              path: "/home/me/.claude/skills/git-bisect-helper",
              resolved_path: "/home/me/.claude/skills/git-bisect-helper",
              scope: "user",
            },
          ],
          physical_id:
            "skill:0c9152d5e1c6bbd5475154582d65da45eb37ec75688c94b9eac41e1007fb91de",
        },
        {
          content_hash:
            "1b01cdd709b7ff5c706187de3884ccd24f0b28cf314045892fa34a8cdbf73461",
          description: "Check a pull request against a review checklist",
          logical_id:
            "skill:a0296a78d43205e1ce52987ff24eb515a5751507f09e52a906594b7466d5d87c",
          name: "code-review-checklist",
          occurrences: [
            {
              configuration: "opencode",
              id: "occurrence:19fbfe69a1e322c0ba6c9444aac44ac24a4a02a1c0d81e1a61d66c73d3b132bb",
              kind: "directory",
              path: "/home/me/.agents/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
              scope: "user",
            },
            {
              configuration: "gemini-cli",
              id: "occurrence:2a6727f3bd3a7118b2f6742844d4da1f9fa341c1c16e9f6d86fb755379c2827e",
              kind: "directory",
              path: "/home/me/.agents/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
              scope: "user",
            },
            {
              configuration: "antigravity",
              id: "occurrence:43d7be4394bbfe0ae484ecb9b8c5fc856cf8b468704f808b66a2d848919397b1",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
              scope: "user",
            },
            {
              configuration: "cline",
              id: "occurrence:464bae6d95647e881c98363d51ad0d5d154390bac18bcfaf00d9f0d2e5e0f115",
              kind: "directory",
              path: "/home/me/.agents/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
              scope: "user",
            },
            {
              configuration: "junie",
              id: "occurrence:476d36a787a4127f577e6bf6bbacc5e9cc3c85a438fd6be25e1fdcdadd68cb90",
              kind: "symlink",
              path: "/home/me/.junie/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
              scope: "user",
            },
            {
              configuration: "claude-code",
              id: "occurrence:6ab40e9c4ed6f2a56c4b1af9240bb8bfd45300487685e50c8e3719d9656c11ba",
              kind: "symlink",
              path: "/home/me/.claude/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:8753820af5a77a3bef62d3eb083a05ac2749415e2c8a6c393c42ce58f51c1bff",
              kind: "directory",
              path: "/home/me/.agents/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
              scope: "user",
            },
            {
              configuration: "github-copilot",
              id: "occurrence:88c96c72f2bdead6ccce41cb3e2434e70c3a62a50e75fb8a0fd754cbda31badc",
              kind: "directory",
              path: "/home/me/.agents/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
              scope: "user",
            },
            {
              configuration: "codex",
              id: "occurrence:8f29663f1ada1d2b8f82c5ff64341d3f02aa2c1049b741184dd33bd6fbd6c71c",
              kind: "directory",
              path: "/home/me/.agents/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
              scope: "user",
            },
            {
              configuration: "cursor",
              id: "occurrence:f6f0ed41424d80bcb3db6fd1fd2aa5896ecbc2021a1007b8856e7efd4f9d6006",
              kind: "directory",
              path: "/home/me/.agents/skills/code-review-checklist",
              resolved_path: "/home/me/.agents/skills/code-review-checklist",
              scope: "user",
            },
          ],
          physical_id:
            "skill:228df0176213035ff1f1ad57be1c4fffc600bf96072bdf2efb4279a3b74885b2",
        },
        {
          content_hash:
            "8809ff0dce5483d7e75f5aa32b468d2933593a6a5f9c03943b018146f72d4b0c",
          description: "Bump the version in every manifest",
          logical_id:
            "skill:096cd9a0627dd7f08b55c996e1ccaa56f57a1c43f0cf92ac90856636c232c1f5",
          name: "version-bump",
          occurrences: [
            {
              configuration: "claude-code",
              id: "occurrence:fc4137422d9652fc9d15e5f1f131ce7756627b3af8e3bcf9b0ca3ba4c7a7074f",
              kind: "directory",
              path: "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/skills/version-bump",
              plugin: "release-kit",
              resolved_path:
                "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/skills/version-bump",
              scope: "user",
            },
          ],
          physical_id:
            "skill:28c8a7e5310194a2e6c4f40410c27f2db55e47a246938943bf2a9fe537189cb2",
        },
        {
          content_hash:
            "4ef9ebece2199e0f183fefc6738f545e49ccc7b801775338a651b76e6ea035ed",
          description: "Tighten a README: install steps, usage and badges",
          logical_id:
            "skill:b36dfd8fee979e2979eb243dfa8b091d296bccc6ede522569e0efb612986f71c",
          name: "readme-polish",
          occurrences: [
            {
              configuration: "opencode",
              id: "occurrence:000310416d21268311a768a9f841ffdc3bdfebba2af4f8eed1b3d9c32bc5d5b9",
              kind: "directory",
              path: "/home/me/.agents/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
              scope: "user",
            },
            {
              configuration: "claude-code",
              id: "occurrence:0817b843c76ddedf7cc97809fda1d406cb6525ad39600812ee3afd6aaef48dc3",
              kind: "symlink",
              path: "/home/me/.claude/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
              scope: "user",
            },
            {
              configuration: "cline",
              id: "occurrence:238d7f3dd3e4b0e857610659530e1d25a3e7eecc462a3b0723b1e73c290a67c8",
              kind: "directory",
              path: "/home/me/.agents/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
              scope: "user",
            },
            {
              configuration: "codex",
              id: "occurrence:25c2f226b433a60b08eb2b2a261fca1c4312a71c63fbc5fa54deff61bd7ba976",
              kind: "directory",
              path: "/home/me/.agents/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:6d1570299abc2be9e8b5ccf7983ceba9e6395679c810ff4e0156ec45b8c686a3",
              kind: "directory",
              path: "/home/me/.agents/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
              scope: "user",
            },
            {
              configuration: "gemini-cli",
              id: "occurrence:a0ced0d1be416d038047cea1598808a97da44b1b8542fed2bc127a0b00cf6cf7",
              kind: "directory",
              path: "/home/me/.agents/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
              scope: "user",
            },
            {
              also_at: ["/home/me/.cursor/skills/readme-polish"],
              configuration: "cursor",
              id: "occurrence:b795908494a01083863c12fa387ad1a7f5ac521db526438455bc7eaf9fadfeed",
              kind: "directory",
              path: "/home/me/.agents/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
              scope: "user",
            },
            {
              configuration: "github-copilot",
              id: "occurrence:e697c22048fc4be29a40b095ba9a7915dbe8013d965112608dd443c0f9aac605",
              kind: "directory",
              path: "/home/me/.agents/skills/readme-polish",
              resolved_path: "/home/me/.agents/skills/readme-polish",
              scope: "user",
            },
          ],
          physical_id:
            "skill:473fafc968f828d9770f5ea6fe72a8887f5287715b884876a2059cf569bc51ed",
        },
        {
          content_hash:
            "9a34c3545c1e64d35fa814fc118d969a78f59d3d9ea526092ba71282202c60aa",
          description: "Map design tokens to Tailwind classes",
          logical_id:
            "skill:450d81e6ff7f1418a4f87eaec02ba5d6c7a21e26a823c88d9651899f7c09df26",
          name: "tailwind-tokens",
          occurrences: [
            {
              configuration: "cursor",
              id: "occurrence:2a3816f6637a654ed8c97d49908968dd8efda11220b339e6c1425e9605408415",
              kind: "directory",
              path: "/home/me/.cursor/skills/tailwind-tokens",
              resolved_path: "/home/me/.cursor/skills/tailwind-tokens",
              scope: "user",
            },
          ],
          physical_id:
            "skill:59573cc373c726144532670fb0721f8424eb82d2f12129cc1350c3ef137be734",
        },
        {
          content_hash:
            "495daac2f7705cbfcc8a0cae4d6b301e473e0b95f78963366018208228725592",
          description:
            "Write a conventional commit message for the staged changes",
          logical_id:
            "skill:4f6b347251ffb62d892dc1befcf0dd5568913065604db9f069c50cafa8159dc3",
          name: "commit-message",
          occurrences: [
            {
              configuration: "claude-code",
              id: "occurrence:1848eed2fecb63a9fd014f27628b10bc4a94777d423f4c3d82d4b9d4a4ff8b8f",
              kind: "symlink",
              path: "/home/me/.claude/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
              scope: "user",
            },
            {
              configuration: "cursor",
              id: "occurrence:4766bf415c5c46d66db9466e65b7ba9e5817d4d61fa11820afac6069f4cb78fd",
              kind: "directory",
              path: "/home/me/.agents/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
              scope: "user",
            },
            {
              configuration: "gemini-cli",
              id: "occurrence:732b56ce865a9f022a54459678af6a8eb24dc7347a78b80f41ff9234ae4bbc88",
              kind: "directory",
              path: "/home/me/.agents/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
              scope: "user",
            },
            {
              configuration: "antigravity",
              id: "occurrence:97823cf35148fa8294d17f84114601682e4a57df8e2cd463c7d0407f331ed308",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
              scope: "user",
            },
            {
              configuration: "github-copilot",
              id: "occurrence:ab3bebbab98587652100717f6fd2897fef6f3ff5ceb039454b91a09ee5002177",
              kind: "directory",
              path: "/home/me/.agents/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
              scope: "user",
            },
            {
              configuration: "opencode",
              id: "occurrence:bfc8884baf98cf9f1cd41e942ae5beceb5ba0e7ab33a48ea33f617a29bc4efd2",
              kind: "directory",
              path: "/home/me/.agents/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:dcbc7919b45f9ed845126315a39fc562eb44919559baabc077bdfa1d2fbf6b1d",
              kind: "directory",
              path: "/home/me/.agents/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
              scope: "user",
            },
            {
              configuration: "codex",
              id: "occurrence:e1c9b7826e80d44baadcbfb71b0572e5cb3448102f900c53c2c3bc0f28a68b70",
              kind: "directory",
              path: "/home/me/.agents/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
              scope: "user",
            },
            {
              configuration: "cline",
              id: "occurrence:f81c977ea95dcc1b2e29014383ec6eafa7c7d10e68e014558238479051b28614",
              kind: "directory",
              path: "/home/me/.agents/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
              scope: "user",
            },
            {
              configuration: "junie",
              id: "occurrence:fe68acd6a72c4ce54a88d47cfb6e06b9a2557f7158f6fdf1c38dc1eac985f06a",
              kind: "symlink",
              path: "/home/me/.junie/skills/commit-message",
              resolved_path: "/home/me/.agents/skills/commit-message",
              scope: "user",
            },
          ],
          physical_id:
            "skill:6032d3097f24f7b4756c4b038eff5aef664b8f2e8032d95c510dc16dcd69abca",
        },
        {
          content_hash:
            "ec6bf07d781cbe634699ed3552848d6023fd44bb351e27c17edf4fc36ad9007d",
          description: "Tidy messy spreadsheets: headers, types and duplicates",
          logical_id:
            "skill:2c3e4c425b4d7f2f6f6c38848d5701ce810a33e0776b96492238a91448a4e958",
          name: "spreadsheet-cleanup",
          occurrences: [
            {
              configuration: "github-copilot",
              id: "occurrence:0a2e582bc6519e1566945eff67567b47547afce2c85dcc03bf520b3fbc614263",
              kind: "directory",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:1ceaf094b9b8361d914cb4441b51d4f86a5e3058dc11f3a83fd9c4fab1d935e8",
              kind: "directory",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
              scope: "user",
            },
            {
              configuration: "cursor",
              id: "occurrence:68b51a517db42aa5f4b82559c89608e5e83c5988e4aba6da377844e43ab74985",
              kind: "directory",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
              scope: "user",
            },
            {
              configuration: "junie",
              id: "occurrence:7f1878bffffea318064234db16702a2a102c737d50e31bb28c89dd4174f81ecc",
              kind: "symlink",
              path: "/home/me/.junie/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
              scope: "user",
            },
            {
              configuration: "gemini-cli",
              id: "occurrence:94aef692c095b92030771f6e371840ddb06485959e127448cc06f6b0f402e225",
              kind: "directory",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
              scope: "user",
            },
            {
              configuration: "codex",
              id: "occurrence:aca4f1399630c96a846dd9e3e676a52d33f74e327476d49e666036a3e5491700",
              kind: "directory",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
              scope: "user",
            },
            {
              configuration: "cline",
              id: "occurrence:dc95173c00923a2bc51d01945e2b670ee6274da262e77390f4db0431aa449af3",
              kind: "directory",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
              scope: "user",
            },
            {
              configuration: "antigravity",
              id: "occurrence:e8b7de6b95e0e2d3fb2730f2ce2ef692e24ee634867525964e601f88990829c1",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
              scope: "user",
            },
            {
              configuration: "opencode",
              id: "occurrence:fe94530d6b23305aecdcc14881c3b29469b514399ba83b95e63bed19f6a16734",
              kind: "directory",
              path: "/home/me/.agents/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
              scope: "user",
            },
            {
              configuration: "claude-code",
              id: "occurrence:ff8391dff9e831d06bd8b859872f371a1ba9883a7b4ca442dcf0ae204d2939c8",
              kind: "symlink",
              path: "/home/me/.claude/skills/spreadsheet-cleanup",
              resolved_path: "/home/me/.agents/skills/spreadsheet-cleanup",
              scope: "user",
            },
          ],
          physical_id:
            "skill:6704168ded4a8b08c27437589919591cd9120c40366fe11afd984f05bb2a6ca9",
        },
        {
          content_hash:
            "6a37880f6e27550e14eeadf26b6540b6be08a81b1644d33e9510c13f849671cf",
          description: "Write a changelog entry from merged pull requests",
          logical_id:
            "skill:f78fdf8daa0dcf5e1a07a181b8379fa16abe351744e3df449b6ba296dc80d914",
          name: "changelog-house-style",
          occurrences: [
            {
              configuration: "claude-code",
              id: "occurrence:5b805cbb4721dff5a95d7b241cbccbecfca65ddbf7d0c8758369bf002447fa4d",
              kind: "symlink",
              path: "/home/me/.claude/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
              scope: "user",
            },
            {
              configuration: "cline",
              id: "occurrence:5da85f33abee1ffeee761fcc781e4272276ceda6426bfde0591ce28d893c436f",
              kind: "symlink",
              path: "/home/me/.agents/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
              scope: "user",
            },
            {
              configuration: "gemini-cli",
              id: "occurrence:60b7f9bc9c9c12dbf3a322359a51dcb0cb5bc0f1845c1490e299c07d00739093",
              kind: "symlink",
              path: "/home/me/.agents/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
              scope: "user",
            },
            {
              configuration: "opencode",
              id: "occurrence:6d1e2fb0c0618fcb8a4bb1a47a687ff5ed792494f0c00941f310ce0830a43c64",
              kind: "symlink",
              path: "/home/me/.agents/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
              scope: "user",
            },
            {
              configuration: "codex",
              id: "occurrence:a4defe4b7c0bac072179ca9a66884a45a12d01435ee9fa2fa9baf0b9cf3af2b3",
              kind: "symlink",
              path: "/home/me/.agents/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:a88ba9ac6c8539b8cfa54ba75ff630afa07899c5d1c32f15a9efefdcc27cb7b9",
              kind: "symlink",
              path: "/home/me/.agents/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
              scope: "user",
            },
            {
              configuration: "antigravity",
              id: "occurrence:b997a9d33c0167ec11250e4688518fdc4d53b95e461b2cd5cc9479d800ea4656",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
              scope: "user",
            },
            {
              configuration: "github-copilot",
              id: "occurrence:e06b33001fcd540f129cdd17996399a5b61a3de82645bd344fa60c63135a5d58",
              kind: "symlink",
              path: "/home/me/.agents/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
              scope: "user",
            },
            {
              configuration: "cursor",
              id: "occurrence:e1acc14d48ece6d37c02017c8afaea6ab5ca1247c3f37f463fd9996f93ce0e75",
              kind: "symlink",
              path: "/home/me/.agents/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
              scope: "user",
            },
            {
              configuration: "junie",
              id: "occurrence:f9e748d0431345da00ee3393d78ad00f43bae43709da36103b97a5b89fa5273a",
              kind: "symlink",
              path: "/home/me/.junie/skills/changelog-house-style",
              resolved_path:
                "/home/me/.agentx/worktrees/changelog-house-style/changelog-writer",
              scope: "user",
            },
          ],
          physical_id:
            "skill:7b08b2f2f5296c1243b3c2c5d8a2fa6509c7c9accbeda133c80282a71d6ec402",
        },
        {
          content_hash:
            "09f51171572a3a598707247ea5980b4f1487492ee0b4db19240bff3664aa1297",
          description:
            "List outdated and vulnerable dependencies with upgrade notes",
          logical_id:
            "skill:76eecc9a16b1006b048a366b532f2a7d968ab864f8d405b5feddcff4a4cd8241",
          name: "dependency-audit",
          occurrences: [
            {
              configuration: "cline",
              id: "occurrence:0150cc1ed7b0b8061c91457e1a5efd50f10b4ca09466528e920b5c5c56575c26",
              kind: "directory",
              path: "/home/me/.agents/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
              scope: "user",
            },
            {
              configuration: "codex",
              id: "occurrence:0b32f864c0f1db86864f400b052c9ac5376904a08baf3ab7008f78d38d2d9c52",
              kind: "directory",
              path: "/home/me/.agents/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
              scope: "user",
            },
            {
              configuration: "junie",
              id: "occurrence:623c6522c0b0c7e055ff213877bb5c076b09e6c418ff36f4585262a29197b531",
              kind: "symlink",
              path: "/home/me/.junie/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
              scope: "user",
            },
            {
              configuration: "antigravity",
              id: "occurrence:7fd78b3cf1b7aba34d2155e7a2cdf18bb39e575cbd641d8a7af0ee9e150d89d9",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
              scope: "user",
            },
            {
              configuration: "github-copilot",
              id: "occurrence:8a35658c26672a9848b04f1e827d2fd1e0d19cb9920440f8c98e1927e2f64936",
              kind: "directory",
              path: "/home/me/.agents/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
              scope: "user",
            },
            {
              configuration: "cursor",
              id: "occurrence:b187b584623118d37c07c88aba06966e5c28f80afdf6d55059e4519832bd5b06",
              kind: "directory",
              path: "/home/me/.agents/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
              scope: "user",
            },
            {
              configuration: "opencode",
              id: "occurrence:d726abd269d4f650cd7047cb800105623e5fe4cfe25b5e84eeea25ca1c536db1",
              kind: "directory",
              path: "/home/me/.agents/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:e4aec1d2195bdcbc62bad29424bb34f6f1920229b521eb920cc04670a88fba68",
              kind: "directory",
              path: "/home/me/.agents/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
              scope: "user",
            },
            {
              configuration: "gemini-cli",
              id: "occurrence:e82fc57fed3e25bf28b4a5fbbcb5b3b4d39ceb1ba4d4f1630169e4fb5aab8eab",
              kind: "directory",
              path: "/home/me/.agents/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
              scope: "user",
            },
            {
              configuration: "claude-code",
              id: "occurrence:f85ecbc90c576722369af3269d3a5037421f12ebc8a267b585f50e83952057bd",
              kind: "symlink",
              path: "/home/me/.claude/skills/dependency-audit",
              resolved_path: "/home/me/.agents/skills/dependency-audit",
              scope: "user",
            },
          ],
          physical_id:
            "skill:9c647d632fb1dcdd509adaeaccea5e460d05fa8bbdb818ffbeaec3bc56d00d6b",
        },
        {
          content_hash:
            "209b56b4c1263b35f04b8e20e79c5f8e1f6294e09676dd77fec8646a4bdd9340",
          description: "Write a changelog entry from merged pull requests",
          logical_id:
            "skill:af992d2732a5f240e9817428c3876009782f69fee6bb3396a6309116bbe615ac",
          name: "changelog-writer",
          occurrences: [
            {
              configuration: "github-copilot",
              id: "occurrence:02c6206613062db214c42747088a29e5ee7034c890f0f917fb20b18c79f878eb",
              kind: "directory",
              path: "/home/me/.agents/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
              scope: "user",
            },
            {
              configuration: "junie",
              id: "occurrence:146fc0f03f8bdb1d9e3865ea10a28afec5bcf11413f31768352e8b6fea538aeb",
              kind: "symlink",
              path: "/home/me/.junie/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
              scope: "user",
            },
            {
              configuration: "gemini-cli",
              id: "occurrence:2cf228694e188ef6d6ef0e12493099505d3cffc64dc92d27ec742da725030b7c",
              kind: "directory",
              path: "/home/me/.agents/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
              scope: "user",
            },
            {
              configuration: "claude-code",
              id: "occurrence:4a361d796db66e81ca214fb280046cd9cb1a698354b77fbfba0e4b9f347d11d6",
              kind: "symlink",
              path: "/home/me/.claude/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
              scope: "user",
            },
            {
              configuration: "codex",
              id: "occurrence:4b0e717fde4ae1fe202e6518d8d1650621d510abfb6a42eef077cd48ea16e2b0",
              kind: "directory",
              path: "/home/me/.agents/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
              scope: "user",
            },
            {
              configuration: "cline",
              id: "occurrence:6760328fc4c0b71cd6e0b5bf69e86f7158a8c7c5a63f68ba9b1850fe71ad3eee",
              kind: "directory",
              path: "/home/me/.agents/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
              scope: "user",
            },
            {
              configuration: "cursor",
              id: "occurrence:678bbf77e1653718aa7884207a06f17315110a6f6aefbee050209b370b2b038b",
              kind: "directory",
              path: "/home/me/.agents/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
              scope: "user",
            },
            {
              configuration: "antigravity",
              id: "occurrence:6d0763a4c84992378c75267524e549dd97acef03e73dd88cb058ab563fd4e7eb",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
              scope: "user",
            },
            {
              configuration: "opencode",
              id: "occurrence:b51ddd333533972d52ee3e69914797001142f737adfcc1063aa4e7555bcbc011",
              kind: "directory",
              path: "/home/me/.agents/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:e7a87c11aa8ac67ce458608da7232e743cb4e2878da2c626ec120b38e73f0cd5",
              kind: "directory",
              path: "/home/me/.agents/skills/changelog-writer",
              resolved_path: "/home/me/.agents/skills/changelog-writer",
              scope: "user",
            },
          ],
          physical_id:
            "skill:a3b0546abdbf471405848d88376bad3f97d1fd1292d32799dce1c03b40da04ab",
        },
        {
          content_hash:
            "4073ffe6169a330b8b19ab72ac6cbd10b327fcc05903dd6b5cd52b5646aeaa84",
          description: "Draft a test plan for a feature, with edge cases",
          logical_id:
            "skill:571e1c284bd63a29f7e4158d889b09e6fc705f641578ce8621d4c4672079c955",
          name: "test-plan",
          occurrences: [
            {
              configuration: "gemini-cli",
              id: "occurrence:2e9c81ed3d540c2911be3f20ee7c80a6c70915a1b4dd55de9bc83aaf310e2d8c",
              kind: "directory",
              path: "/home/me/.agents/skills/test-plan",
              resolved_path: "/home/me/.agents/skills/test-plan",
              scope: "user",
            },
            {
              configuration: "cursor",
              id: "occurrence:6c820c9f0867a1586fd7ea276cc497608d028f3626f5e2560a3dae32dc07f753",
              kind: "directory",
              path: "/home/me/.agents/skills/test-plan",
              resolved_path: "/home/me/.agents/skills/test-plan",
              scope: "user",
            },
            {
              configuration: "cline",
              id: "occurrence:76947675a349f853daac512ff4c799f3c1ca289f9c919b094e7282408171c46a",
              kind: "directory",
              path: "/home/me/.agents/skills/test-plan",
              resolved_path: "/home/me/.agents/skills/test-plan",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:7d9f3eabde1848670b04f725335d02c39c527ba218388e3aeecbdd839bcc9da3",
              kind: "directory",
              path: "/home/me/.agents/skills/test-plan",
              resolved_path: "/home/me/.agents/skills/test-plan",
              scope: "user",
            },
            {
              configuration: "opencode",
              id: "occurrence:a33150771b98578433df9a1557197911ec69ee1e5fd9d7738077e9c149bc076a",
              kind: "directory",
              path: "/home/me/.agents/skills/test-plan",
              resolved_path: "/home/me/.agents/skills/test-plan",
              scope: "user",
            },
            {
              configuration: "github-copilot",
              id: "occurrence:b2982261ecc991e23edf7c286dc33ba2481b433b29482d23e47d6423c509b1c0",
              kind: "directory",
              path: "/home/me/.agents/skills/test-plan",
              resolved_path: "/home/me/.agents/skills/test-plan",
              scope: "user",
            },
            {
              configuration: "codex",
              id: "occurrence:fb319a1a169fb3932ee7f8317b2756ecf8b2820613b0c18a98de0c632830acb4",
              kind: "directory",
              path: "/home/me/.agents/skills/test-plan",
              resolved_path: "/home/me/.agents/skills/test-plan",
              scope: "user",
            },
          ],
          physical_id:
            "skill:b55832acd36a0caca2f99b1d0b41a2db0f891d9e63ba05a9f752a68f1ca8246b",
        },
        {
          content_hash:
            "4dbe47868f62102a4c1613038406783df25fa4b5843103e4d1268ccc41bd4a6a",
          description: "Notes on the team's coding conventions",
          logical_id:
            "skill:581358fc3fdd32bcb56bdc1913c929a7ee2c75c34e2eb023973e52bf9a9bee8e",
          name: "team-conventions",
          occurrences: [
            {
              configuration: "claude-code",
              id: "occurrence:fb0c152732282b45abf490ad75ddb20e3f614bc7bcdc2418b2e774f6ba456539",
              kind: "directory",
              path: "/home/me/.claude/skills/team-conventions",
              resolved_path: "/home/me/.claude/skills/team-conventions",
              scope: "user",
            },
          ],
          physical_id:
            "skill:bce2d67dd3876d48ce89a8643fd6c75d0c686da288b14af57100ce3d7c667715",
        },
        {
          content_hash:
            "5bbc4a111f7d40d2b68674de7b4cbfc13a58ef1e7a944578b76b32ca26d7a2a2",
          description: "Summarize yesterday's work for the daily standup",
          logical_id:
            "skill:6dffb5ca840393c8d669d3bf0bb241a99c52979a11fad453c4262753620cec62",
          name: "standup-summary",
          occurrences: [
            {
              configuration: "github-copilot",
              id: "occurrence:00d3da385e3667a7c8ff096a98482dc2a793dfe0edb73a3529b6a9a118c72138",
              kind: "symlink",
              path: "/home/me/.agents/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
              scope: "user",
            },
            {
              configuration: "gemini-cli",
              id: "occurrence:08872ac7bddff8bc6b82e2daf68433da5bfb28b659d87208a2c47dad5fb3f3f6",
              kind: "symlink",
              path: "/home/me/.agents/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
              scope: "user",
            },
            {
              configuration: "cline",
              id: "occurrence:5ee066c5af92d26260a7359b437855855af41863290219ee0021a0079a418fa9",
              kind: "symlink",
              path: "/home/me/.agents/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
              scope: "user",
            },
            {
              configuration: "claude-code",
              id: "occurrence:9af55d9afdbd8843f9dea09278d359739cdc174144e9b0e56ad42d8656f946cd",
              kind: "symlink",
              path: "/home/me/.claude/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
              scope: "user",
            },
            {
              configuration: "opencode",
              id: "occurrence:9d663050d7f54223bddf48219753c6a28b879788c4ffd483f58cbdd142d3742d",
              kind: "symlink",
              path: "/home/me/.agents/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
              scope: "user",
            },
            {
              configuration: "antigravity",
              id: "occurrence:a5de7395cc9fd6744ac21be922b65897cb02425184e98477e9fbca1c1b353ef9",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
              scope: "user",
            },
            {
              configuration: "junie",
              id: "occurrence:c0bcd36063af26efc3e3821bc866b9b515e6fa2092b94558f284461508a37414",
              kind: "symlink",
              path: "/home/me/.junie/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
              scope: "user",
            },
            {
              configuration: "cursor",
              id: "occurrence:cca0c2975b64eac93efa0a423ab2f7c5faec3dacf6dae7c8191e6ed977266edd",
              kind: "symlink",
              path: "/home/me/.agents/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
              scope: "user",
            },
            {
              configuration: "codex",
              id: "occurrence:d8034db6830221b08d814311f5fd0c41ce8561257eb3bff06c38995b43b3fab8",
              kind: "symlink",
              path: "/home/me/.agents/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:f2e3d62d9e84d3d0bc52654e598492e29262c74d3bfd151dbbf438ff4be43da3",
              kind: "symlink",
              path: "/home/me/.agents/skills/standup-summary",
              resolved_path:
                "/home/me/.agentx/worktrees/standup-summary/standup-summary",
              scope: "user",
            },
          ],
          physical_id:
            "skill:c68b44ebebda8445e7c0ef1b3e41646d5764bb94d7c71ad742e2e93528aa3656",
        },
        {
          content_hash:
            "bbdc84f027e02df107e8ca173fff93469dba8f00ca69ac84f035ad921e780543",
          description: "Run the pre-release checklist",
          logical_id:
            "skill:309961646424207bb6f242483b3bfbfcf4bdb8448d342ea66ed436d7ef4ddf72",
          name: "ship-checklist",
          occurrences: [
            {
              configuration: "claude-code",
              id: "occurrence:2aff1c6d137bbc1c5eb2367b5af5feca1d934f872c2353e598ff59085033a5b8",
              kind: "directory",
              path: "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/skills/ship-checklist",
              plugin: "release-kit",
              resolved_path:
                "/home/me/.claude/plugins/cache/acme-labs/release-kit/1.3.0/skills/ship-checklist",
              scope: "user",
            },
          ],
          physical_id:
            "skill:c9931e3106a5b429c8c00541e1845639ae70c8c64352db38286d03b741ccdfec",
        },
        {
          content_hash:
            "0631831c0ab5a784f46edfa8217cb4908bc8751b59cb467b72565be8f07d00f2",
          description: "Draft release notes from merged pull requests",
          logical_id:
            "skill:e9cc3e0185d8df289eeb14c185957da7b589266f73ba501ec6f5fddafffcd66e",
          name: "release-notes",
          occurrences: [
            {
              configuration: "codex",
              id: "occurrence:12ff9677bff147d0b893b0a9dcbd7494f89735c032db3591791efd7f25d0add4",
              kind: "symlink",
              path: "/home/me/.agents/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
              scope: "user",
            },
            {
              configuration: "opencode",
              id: "occurrence:1cb357e5efe4b130117253389bfec51a718f194d27bf1c6a23cb3be9533807f9",
              kind: "symlink",
              path: "/home/me/.agents/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
              scope: "user",
            },
            {
              configuration: "antigravity",
              id: "occurrence:319f3da8d8ba218ac32b1a7c0014eda43b3e9b88e1fc50f1672c13c3181a038c",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
              scope: "user",
            },
            {
              configuration: "github-copilot",
              id: "occurrence:51f50dc4d4f60eef8825f96c0d76f4f8b3630832c6f297fc954c5f69219b99c9",
              kind: "symlink",
              path: "/home/me/.agents/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
              scope: "user",
            },
            {
              configuration: "cursor",
              id: "occurrence:5865e8f3a134dd82903ce1680ccb59f689366af4a017512a3d05711a613cedc8",
              kind: "symlink",
              path: "/home/me/.agents/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
              scope: "user",
            },
            {
              configuration: "gemini-cli",
              id: "occurrence:6ed3ea9e5cb7673a4a09388e25b699801fa9393e15f72cafbafecba6e8a42fa0",
              kind: "symlink",
              path: "/home/me/.agents/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
              scope: "user",
            },
            {
              configuration: "claude-code",
              id: "occurrence:7dc6b54d35f8c057b3a6ce174f3a0ef2c939f54327caf835d8282e7a515782da",
              kind: "symlink",
              path: "/home/me/.claude/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
              scope: "user",
            },
            {
              configuration: "cline",
              id: "occurrence:99ef833d1de9e4331f204c441d44f5b89fb3c45f718ad9318729bdd04be7d101",
              kind: "symlink",
              path: "/home/me/.agents/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
              scope: "user",
            },
            {
              configuration: "junie",
              id: "occurrence:e5f5527220f299253e6d439a710f31af64e7ec913ed0ea373ca8a728a3efa348",
              kind: "symlink",
              path: "/home/me/.junie/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:fbbbd9c31d4c579267499d874ebd4ff60c614abfdcb4c3261fc138d7775d4382",
              kind: "symlink",
              path: "/home/me/.agents/skills/release-notes",
              resolved_path:
                "/home/me/.agentx/worktrees/release-notes/release-notes",
              scope: "user",
            },
          ],
          physical_id:
            "skill:d98ad4ddde0236248fb9731620b50a72229334c5ac5c46180eec7bf3bb5a7b30",
        },
        {
          content_hash:
            "6ef9b999c797a3579f8b69507504a007ed705aeb86c78dd535ddbdfeb5f8005f",
          description:
            "Turn notes into a slide outline with one idea per slide",
          logical_id:
            "skill:cef4fcc0e4dde6196cfdd8359d7112fe11c7af19b646a1cea39909e31ff8f066",
          name: "slide-outline",
          occurrences: [
            {
              configuration: "cursor",
              id: "occurrence:158b6d28af48c2b845967d0d92d9184bbc9c4a93730c46998b3847f76a223366",
              kind: "directory",
              path: "/home/me/.agents/skills/slide-outline",
              resolved_path: "/home/me/.agents/skills/slide-outline",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:18d1998b84941ad5e59df519dd5741fbdffeaef52e56d730f10f35c8fb4f9603",
              kind: "directory",
              path: "/home/me/.agents/skills/slide-outline",
              resolved_path: "/home/me/.agents/skills/slide-outline",
              scope: "user",
            },
            {
              configuration: "cline",
              id: "occurrence:1deba576c2a5345668afbb454450f8c52011290c032140fcc4d6b7ebf2d6ca2a",
              kind: "directory",
              path: "/home/me/.agents/skills/slide-outline",
              resolved_path: "/home/me/.agents/skills/slide-outline",
              scope: "user",
            },
            {
              configuration: "claude-code",
              id: "occurrence:2dbf561900ecf681d513ddfb871acd45f778c6ce726a912510a9f6f3a99ba264",
              kind: "symlink",
              path: "/home/me/.claude/skills/slide-outline",
              resolved_path: "/home/me/.agents/skills/slide-outline",
              scope: "user",
            },
            {
              configuration: "github-copilot",
              id: "occurrence:62a806208273eda7c6b76065a350bf62e924c785e44166dae27989305d39751e",
              kind: "directory",
              path: "/home/me/.agents/skills/slide-outline",
              resolved_path: "/home/me/.agents/skills/slide-outline",
              scope: "user",
            },
            {
              configuration: "codex",
              id: "occurrence:9846e00a7e1a0b8de76adce68f7f804d14d3dc42a51423d27fb07ffdca8b3688",
              kind: "directory",
              path: "/home/me/.agents/skills/slide-outline",
              resolved_path: "/home/me/.agents/skills/slide-outline",
              scope: "user",
            },
            {
              configuration: "opencode",
              id: "occurrence:b318d6b38ce4055e16a3ee4c870b7f57c14ce1efe57e0faa64f49fb5ad2cd4c6",
              kind: "directory",
              path: "/home/me/.agents/skills/slide-outline",
              resolved_path: "/home/me/.agents/skills/slide-outline",
              scope: "user",
            },
            {
              configuration: "gemini-cli",
              id: "occurrence:ef0681aac3d840273dede8d373935c0a73a30184e5475a5969f52d0c2062a941",
              kind: "directory",
              path: "/home/me/.agents/skills/slide-outline",
              resolved_path: "/home/me/.agents/skills/slide-outline",
              scope: "user",
            },
          ],
          physical_id:
            "skill:e4f6f96d26ba47f3f727dfd99c897088853ca31776e1918d4ea528dcd67d299f",
        },
        {
          content_hash:
            "db9e3fff3854ee20a411f2574bf93e7989e191d9d652ad4e3eda3874a7ce5c31",
          description: "Read, fill and flatten PDF forms",
          logical_id:
            "skill:780d0602f1abf0217409f2f3127fa11b86c5dd571cc4d4790431b62f8447ce4f",
          name: "pdf-forms",
          occurrences: [
            {
              configuration: "antigravity",
              id: "occurrence:266e88969f69ae1c3ab83483bbadfdfc4cc6765ac1e2772d5b28c1f46e7ed084",
              kind: "symlink",
              path: "/home/me/.gemini/config/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
              scope: "user",
            },
            {
              configuration: "devin",
              id: "occurrence:375aa059a468470c84efd9cacf57dafdb1ef4d40edbfae7e3ca6f17d06961ca9",
              kind: "directory",
              path: "/home/me/.agents/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
              scope: "user",
            },
            {
              configuration: "codex",
              id: "occurrence:3d2963ee051141d2e9ece4626ef78512857433682a4e6fbe8016f2989920296f",
              kind: "directory",
              path: "/home/me/.agents/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
              scope: "user",
            },
            {
              configuration: "cursor",
              id: "occurrence:5e6b0aa1844e31e6d2baf9465c5e7dc3bc23af0ac19140e2ab83603d98c7846e",
              kind: "directory",
              path: "/home/me/.agents/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
              scope: "user",
            },
            {
              configuration: "gemini-cli",
              id: "occurrence:7171f8ce80aecfaa5ec7188371484a1443828120d8cdbbb6055f22c1938d0743",
              kind: "directory",
              path: "/home/me/.agents/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
              scope: "user",
            },
            {
              configuration: "junie",
              id: "occurrence:80144108585da2c433a5b814750c348ed72a5966ff3eefa85a32432b53bf0b24",
              kind: "symlink",
              path: "/home/me/.junie/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
              scope: "user",
            },
            {
              configuration: "opencode",
              id: "occurrence:b99240eb6a6f97a3b9711da031141eac44985ed203e84dd6cafa6837df423d3c",
              kind: "directory",
              path: "/home/me/.agents/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
              scope: "user",
            },
            {
              configuration: "claude-code",
              id: "occurrence:ba6f1f92e0bbac388a849aa0e0dbeb05e805225d29109abc0712ddbcb5ab83d0",
              kind: "symlink",
              path: "/home/me/.claude/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
              scope: "user",
            },
            {
              configuration: "github-copilot",
              id: "occurrence:d264c6b9dff6a96f0be7d019f2387b777c597f31bbff1cdabc00c6296ab3ddf9",
              kind: "directory",
              path: "/home/me/.agents/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
              scope: "user",
            },
            {
              configuration: "cline",
              id: "occurrence:df5a2565ccc9ba63a1a935246670d212cbf16737627d80814649f53016aeaa94",
              kind: "directory",
              path: "/home/me/.agents/skills/pdf-forms",
              resolved_path: "/home/me/.agents/skills/pdf-forms",
              scope: "user",
            },
          ],
          physical_id:
            "skill:e787591d48044d30b05a40a5bcde90b421568279f179cbff168806559f4e9c82",
        },
      ],
      sources: [
        {
          access: "writable",
          access_checked: "2026-12-05T12:01:53Z",
          added: "2026-12-05T12:01:53Z",
          commit: "3f52280cee4f84d07b9a3583a31ebeca7c35bd52",
          default_branch: "main",
          id: "589e5cbf1b5b9694",
          last_fetched: "2026-12-05T12:01:58Z",
          skills: 8,
          url: "https://github.com/acme-labs/agent-skills",
        },
        {
          access: "writable",
          access_checked: "2026-12-05T12:01:54Z",
          added: "2026-12-05T12:01:54Z",
          hub: true,
          id: "67bd7c5771037eaa",
          last_fetched: "2026-12-05T12:01:58Z",
          skills: 3,
          url: "https://github.com/example-dev/agentx-hub",
        },
        {
          access: "writable",
          access_checked: "2026-12-05T12:01:54Z",
          added: "2026-12-05T12:01:54Z",
          commit: "7bc7f0790d91d90059186c7cc2db57f2bb94da65",
          default_branch: "main",
          id: "a522f5c3730933f5",
          last_fetched: "2026-12-05T12:01:58Z",
          skills: 4,
          url: "https://github.com/paperplane-dev/skills",
        },
      ],
      type: "inventory",
      updates_checked: "2026-12-05T12:01:58Z",
      warnings: [],
    },
  ],
} satisfies Recording;
