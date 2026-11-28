# agentx desktop

The desktop app: a Tauri 2 window with a React and TypeScript frontend. Today it is the app shell with placeholder screens, the startup checks, and the CLI supervisor and transport the screens will use. By design it will only render what the `agentx` CLI reports and run CLI commands for every action; it never reads the machine, runs git or opens a network connection itself. See [ADR 0001](../../docs/adr/0001-go-cli-owns-machine-and-account-tauri-renders.md).

## What is here

| Path | What it holds |
| --- | --- |
| [`DESIGN.md`](DESIGN.md) | The design system: the design decisions and the colour, type, spacing and radius tokens, components, iconography and motion. It never holds UI copy, which lives in the code |
| `src/styles/tokens.css` | The tokens as Tailwind theme values and `type-*` utilities, edited by hand. It also resets Tailwind's default theme, so only these tokens exist |
| `src/styles/index.css` | The CSS entry: Tailwind, the fonts, the tokens and the base styles |
| `src/app` | The app shell: title bar, sidebar, main panel, command palette, and the startup layer |
| `src/startup` | The launch sequence: it resolves the CLI, runs `version` and `doctor` at the same time, then starts `serve`, and again when a command exits with code 8. The startup layer shows only when a check fails; Settings › Run checks shows the checks in a dialog (`src/app/checks-dialog.tsx`). Until the checks pass, the main panel shows the kept inventory under a frosted pane with a spinner that takes every click, and the sidebar, the title bar's controls and ⌘K are out of reach; a launch with no kept inventory says that it loads in the empty panel, and from 5 seconds into a check, how much longer that check keeps trying (`src/app/launch-progress.tsx`). `checks.ts` reads the five checks and the report from the CLI's output |
| `src/store` | The app's data from the CLI, in one zustand store (`store.ts`). `feed.ts` applies the serve child's events by `docs/spec/inventory-ordering.md`, records serve's starts, exits, failures and warnings in the activity log (`activity-log.ts`) in the CLI's own words, and asks serve to scan again. `runner.ts` is the one way a control runs a command: it shows the command as pending, reports the outcome by exit code as a toast, and asks for a refresh after any command that may change something; a command that exits 0 with warnings gets an attention toast. The transport records every command and how it ended in the activity log. `settle.ts` keeps a control pending from its command through the inventory that follows it. `launch-cache.ts` keeps the last inventory applied, with the slices loaded at start, in the browser's `localStorage`, and fills the store from it before the first render of the next launch. `loaders.ts` fills settings, sources and the adoption preview from one-shot reads, and reads a skill's history and files once per version of the skill when it is selected, the SKILL.md of a source's skill once per tree when its row on Sources opens, and `machine` for where agentx keeps its files |
| `src/screens` | The screens; today one placeholder |
| `src/components` | Shared components; `ui` holds the shadcn/ui-based primitives (`button.tsx`, `accordion.tsx` for the file list of the Skills detail pane and the skill list of Sources, `dropdown-menu.tsx` for a menu under a button, `table.tsx` for the table of what each agent sees, `hover-card.tsx` for the card that shows it, `kbd.tsx` for a key hint, `spinner.tsx` for a control whose command runs, `alert.tsx` for the detail pane's banner, the notice under AGENTS and the stale bar). `code-pane.tsx` is the Code pane of DESIGN.md §6: it renders a file's lines, and a file with the tints of the unified diff git wrote for it, from closed props, so that another diff renderer could take its place without a screen changing |
| `src/vendor` | Code copied from another project instead of a package, each folder with a README that names its source, its license and every change made to it. `vscode-diff` is VS Code's own diff, which the Code pane runs to mark the changed text of a change. The lint and the formatter skip this folder; `pnpm check` runs tsc, which checks it |
| `src/lib` | Small helpers: `cn()` in `utils.ts`, `navigate.ts`, which lets code outside React change the route, `reveal.ts`, the one way a screen shows a file in Finder (the file manager on Linux), through Tauri's opener plugin, and the file manager's name for each platform, `open-url.ts`, the one way a screen opens an https page in the browser, through the same plugin, and `platform.ts`, the one place that asks which platform the app runs on and whether it runs in the app or in a browser (`inApp`). In a browser, which has no Tauri runtime, `open-url.ts` opens a new tab, `reveal.ts` and `editor.ts` copy the file's path and say why nothing opened, and `file-dialog.ts` and saving the editor say they need the app |
| `src/cli/transport.ts` | The one way to the CLI: runs whose events arrive as they are written, cancel, and the serve child's events, log lines, exits and requests. Every run is a JSON-RPC request to serve (`rpc-client.ts`): over the serve child's stdin and stdout, which the Rust supervisor relays, in the window (`tauri-wire.ts`), and over serve's WebSocket door in a browser (`socket-wire.ts`) |
| `src/cli/events.gen.ts`, `src/cli/commands.gen.ts` | The types of the CLI's events and exit codes, and the commands and flags the CLI takes, generated from the CLI's own code. Do not edit them: after changing an event or a command in `apps/cli`, run `go test ./internal/cli -run 'TestEventTypes\|TestCommandTypes' -update` there. Those tests fail while a file is stale |
| `src/assets` | Illustrations; today the product mark, also the source of the app icons in `src-tauri/icons` |
| `e2e` | The end-to-end tests: [Playwright](https://playwright.dev) drives the frontend in Chromium on the Vite dev server. `e2e/harness/cli.ts` is the mocked CLI they run against |
| `src/screens/skills` | The Skills screen. `projection.ts` turns the inventory and the store's slices into rows and groups, pure functions every later change reads a skill through; `banners.ts` is the ordered table of detail banners and `details.ts` the DETAILS per kind. `skills-screen.tsx` holds the selection (the route, so `open.ts` can select a skill from any screen) and the keyboard; `skill-list.tsx`, `skill-row.tsx` and `filter-popover.tsx` are the left column, `skill-detail.tsx`, `files.tsx` (FILES: every file of the skill from `skill files`, and for a modified skill its edits from `skill diff`, both reads cached per version) and `history.tsx` (HISTORY and its sheet, where the origin's name in the subject of the commit that created a fork links to the page it came from) the right pane. `placements.ts` says what the AGENTS chips, the banners and the Remove dialog read from a skill's placements and a command's result, and which `adopt` command line adopts an unmanaged skill (`adoptArgs`); `agents-section.tsx` is the chips, `banner-view.tsx` the banner with its button, `actions.tsx` the banners' buttons (Update, Add to agents, Import, Reconnect with its Replace dialog, Add source; a banner's Fork is `ForkButton` from `fork-dialog.tsx`), `remove-dialog.tsx` the Remove dialog. `updates.ts` runs Check updates, which opens the Update skills dialog when it finds an update, the Update of one skill from its banner, and the run of the Update skills dialog (one `skill update <name>...` for every skill selected), and words their toasts from what the CLI emitted; `update-dialog.tsx` is the Update skills dialog, which the update pill beside Skills in the sidebar and Check updates open: the skills with an update, all selected, in a section per source that collapses, under one select-all row, each with See changes; then the selected ones with their state, and once the run ended those with a conflict, an error or a warning; `update-sheet.tsx` is the What's new sheet that See changes on an update's banner, or on a row of that dialog, opens (`actions.tsx` holds the banner's button): what the update changes, from `skill diff <name> --update`, one block per file with its patch in the Code pane, or for an update from another machine the files alone |
| `src/screens/sources` | The Sources screen, nested under Skills in the sidebar at `/sources`. `projection.ts` turns the Sources slice, a source's listing, your skills on the hub or a search answer into pills, the open source's facts and cards, each card's state from the inventory's library and where `source read` finds its SKILL.md, and builds the `skill add` command lines a selection produces; `sources-screen.tsx` holds the open source, the selection, the search and the install run; `use-fetched-listings.ts` reads the listing of each fetched source for its count; `open-source.tsx` is the open source's card (`source-detail.tsx`) with Refresh and the Remove dialog (`remove-source-dialog.tsx`), which runs `skill remove` for each skill from the source when chosen, then `source remove`; `skill-list.tsx` is the skills as one list, a card per skill that opens to a link to the skill on its source's web page and its SKILL.md, from `source read`, and only the cards near what shows in the document; `skill-rows.tsx` is the skills as rows to check in the Add skill dialog; `source-row.tsx`, `select-all-row.tsx`, `action-bar.tsx` and `add-source-dialog.tsx` are its other parts, and `agent-targets.tsx` the install targets of the bar ("Add to", the logos and the agent picker in `agent-picker-dialog.tsx`), with `useAgentTargets`, which holds the choice; the Add skill dialog shows them too |
| `src/screens/servers` | The MCP servers screen, read-only. `projection.ts` turns the inventory's server nodes into one row per logical server (name, URL or command, transports, versions, tool count, the agents that declare it and the plugin that provides it) and the handshake failures of the last check into failure words; `servers-screen.tsx` is the title, Check tools, the header row, the rows and the footnote, `server-row.tsx` one row, and `check-tools.ts` runs `scan --handshake --json` as a one-shot whose inventory is not applied |
| `src/screens/agents` | The Agents page: `agents-screen.tsx` is the cards and their Enabled switch, `counts.ts` the counts read from the inventory's edges and the library's path |
| `src/screens/settings` | The Settings page. `settings-screen.tsx` is the title and the ordered list of sections, with a slot for each section still to come; `section.tsx` is the section frame (label, the line under it, content) every section renders. One file per section: `this-machine.tsx` (the label, `config set label`, and the machine id), `hub.tsx` (set, change or detach the hub with `source add <url> --hub` and `source remove <url>`, each change after its warning), `comparing-edits.tsx` (Ignore system files), `storage.tsx` (the paths and the store's size from `machine`) and `command-line.tsx` (the versions and Run checks); `source-rows.ts` is what the hub shows from the Sources slice |
| `src/assets/logos` | The agent client logos, one SVG per client slug, shown by `src/components/agent-logo.tsx`; a client with none gets a monogram. The app never loads a logo from the network |
| `container`, `e2e/presets`, `scripts/preset.ts` | The app in a browser against the real serve inside a container, for screenshots and recordings: the image, the compose file that runs it, and the machine presets its home is built from. See [Screenshots and recordings in a container](#screenshots-and-recordings-in-a-container) |
| `e2e/fixtures` | Inline inventories and events shared by several tests, typed by the generated event types |
| `oxlint.config.ts`, `oxfmt.config.ts` | The lint and the formatter: [Ultracite](https://www.ultracite.ai)'s presets for oxlint and oxfmt, plus the design-system lint built on [`@shadcn/lint`](https://github.com/shadcn-ui/lint) and one rule of [`eslint-plugin-better-tailwindcss`](https://github.com/schoero/eslint-plugin-better-tailwindcss) |
| `src/screens/skills/fork.ts`, `src/screens/skills/fork-dialog.tsx` | Fork on the Skills screen. `fork.ts` says which skills offer Fork, how `skill fork` names one and how the dialog differs per kind of skill; `fork-dialog.tsx` is the Fork button of the action row (`ForkButton`) and the Fork dialog, which `ForkDialogs` in `skills-screen.tsx` shows so that it outlives the pane of the skill forked |
| `src/screens/skills/sights.ts`, `src/screens/skills/sights-view.tsx` | What each agent sees, in AGENTS of the detail pane. `sights.ts` reads from the inventory the places that hold a skill of the selected skill's name (the library, a plugin, an agent's own folder) and the agents that see each, and words the notice and builds the table from them; `sights-view.tsx` is the notice under the chips when an agent sees more than one, and the hover card its Details opens, a table of agents by place (`src/components/ui/table.tsx`) |
| `src-tauri` | The Rust side: the window and the CLI supervisor, which reads the login shell's environment, finds the CLI and keeps the serve child open, relaying the JSON-RPC lines of its stdin and stdout |
| `src/screens/skills/create-dialog.tsx`, `src/lib/skill-name.ts` | The Create skill dialog, which the Skills header and the palette open: a name, checked against the CLI's name grammar in `skill-name.ts`, and a one-line description, which `skill new` turns into one of your skills. The new skill is selected once the inventory that follows lists it; a name the CLI refuses shows its message under Name |
| `src/screens/skills/add-skill-dialog.tsx` | The Add skill dialog, which Add in the Skills header and the palette open: a link to a repository, a folder of skills or one skill. Find skills runs `source skills <link>`, a read that adds nothing, and lists the skills under the link as rows to check (`SkillRows` in `src/screens/sources/skill-rows.tsx`, with the select-all row of Sources), a skill the library holds marked as on the Sources cards; under them the agents to add to, the Sources bar's `AgentTargets`. Install runs one `skill add <link> --name <a> --name <b>`, with `--to` as the Sources bar gives it (`linkAdd()` in `src/screens/sources/projection.ts`), which adds the source and installs them; closing the dialog before Install runs nothing. The first skill installed is selected once the inventory that follows lists it; a refusal of either step shows under the field, its hint in the app's words, and a source git cannot reach as the Add source dialog says it (`linkProblem()` in `add-source-dialog.tsx`, which both use) |
| `src/lib/problem-text.ts`, `src/components/problem-text.tsx` | A CLI refusal as the app says it: `problemSentence()` joins the message and the hint into one sentence-cased paragraph, and `ProblemText` shows it under a dialog's field; the error toast uses the same sentence |
| `src/screens/settings/save-snapshot.tsx`, `src/screens/settings/apply-snapshot.tsx`, `src/screens/settings/confirm.tsx` | The Save snapshot and Apply snapshot sections of Settings, the last two, after Activity log. Save snapshot runs `snapshot save <name>`, which writes `<name>.json` to the library, and `--force` once the user confirms replacing a file of that name; Apply snapshot asks the user to confirm the snapshot picked in the open dialog, runs `snapshot apply <file> --yes`, then `source add` for each source `source list` reports as not downloaded, one after another and without asking (`transfer.ts`), and shows the skills its `import_skill` events installed, updated and skipped, and the sources it could not reach. `confirm.tsx` is the confirm dialog both use |
| `src/lib/file-dialog.ts` | The one native dialog: the open dialog in which the user picks a snapshot to apply, through Tauri's dialog plugin. It returns the path, which the app passes to the CLI; the app reads and writes no file. The mocked CLI answers it with the path a test gives `answerOpenDialog()` |
| `src/lib/editor.ts`, `src/screens/settings/editor.tsx`, `src/screens/skills/edit.ts`, `src-tauri/src/editor.rs`, `src-tauri/src/preferences.rs` | The editor a skill opens in ([ADR 0013](../../docs/adr/0013-the-app-keeps-its-own-preferences-and-opens-a-skill-in-the-users-editor.md)). `editor.ts` is the one way a screen reads or saves the Editor preference, lists the editors found on this machine and opens a file: the system default through the opener plugin's open, a found editor or a custom command through the Rust side's `editor_open`, which takes the file alone, reads the editor from the preferences and refuses a file outside the library and agentx home, and on a failure the toast with Show in Finder (Show in file manager on Linux). `editor.tsx` is the Editor section of Settings; `edit.ts` says which skills offer Edit in the detail pane and which file opens. `editor.rs` finds the editors (bundles on macOS, programs on the login shell's `PATH` on Linux), splits a custom command line without a shell, checks that the file is inside the library or agentx home (`AGENTX_LIBRARY` and `AGENTX_HOME` from the login environment, compared as canonical paths) and starts the editor; `preferences.rs` reads and writes `preferences.json` in the app's config directory. The mocked CLI answers detection with `answerEditors()`, keeps the preferences across a reload, records every open in `editorOpens`, and fails them after `failEditorOpens()`; `runAsMac()` runs a test as on macOS, where the suite otherwise runs as Linux |
| `src/app/publish-status.tsx`, `src/components/status-button.tsx`, `src/components/sync-list.tsx`, `src/screens/skills/publish.ts`, `src/screens/skills/rows.ts` | The sync status at the right of the title bar: how this machine stands with the hub, from the inventory's library, the Sources slice and the update candidates. It counts hub skills to publish (edited since they were published, or never published, as the Skills screen's banners judge them) and hub skills changed on your other machines, and opens a popover that lists both, with Publish all, and says when the hub was last checked (`lastChecked` in the store, from serve's `update_check` events and `skill check-updates`). It runs no check itself. `publish.ts` is Publish all, one `skill publish <name>…` naming every skill to publish, and the wording the Publish dialog of one skill shares with it. `status-button.tsx` draws the pill, its dot and its tooltip; `sync-list.tsx` the popover's groups, rows and footer. `rows.ts` gives the title bar and the palette the Skills screen's rows, from the same projection |
| `src/components/ui/button-group.tsx`, `src/components/split-button.tsx`, `src/components/icons/more.tsx` | shadcn's Button Group, and `SplitButton`, an action with a menu of related actions built on it: the action's button, the group's separator and a three-dots trigger. Show in Finder on a file row and Add in the Skills header use it |
| `src/app/command-palette.tsx` | The ⌘K palette: ACTIONS (Publish all, Add skill and Create skill, which open their dialogs, Check skills for updates, which runs Check updates, Rescan this machine, which sends serve one `refresh` request through `rescan()` in `src/store/feed.ts` and waits for its `refresh_complete`, and Show activity log), GO TO and SKILLS, every skill with its origin |
| `src/screens/skills/adopt.ts`, `src/screens/skills/adopt-dialog.tsx`, `src/screens/settings/adopt-skills.tsx` | Adopting every skill another tool installed. `adopt.ts` says which tools have skills to adopt (the adoption preview's candidates), runs `skill import --from <tool> --all` for each tool in turn, and keeps each skill's state and result from the run's `progress` and `adoption` events, and the warnings it logs that no row says; `adopt-dialog.tsx` is the dialog that lists the skills, runs the adoption and shows each result; the Import skills section of Settings and the Unmanaged group header's Import all open it; the app says Import for adopt throughout. One unmanaged skill is adopted from its banner or from the toast of its locked AGENTS chips, with the command line `adoptArgs` in `placements.ts` gives for it: `skill import <name>` for a skill another tool recorded that the CLI can adopt, and for a skill no tool recorded, in the library or in an agent client's own skills directory. A skill whose record the CLI refuses has no command line, so neither offers Import for it |
| `src/components/ui/badge.tsx` | shadcn's Badge, the status pills (DESIGN.md §6 "Pills (status)"): `Badge` for one that only shows, such as Not published on a skill row or a plugin's version and Disabled, or a count badge, on the Filter button and the agent picker's "+n" button, and `BadgeButton`, the Badge on a button, for the fork pill, the sidebar's update pill and the agent picker's Universal pill, whose Tooltip the picker composes around it |
| `src/components/ui/toggle-group.tsx`, `src/components/filter-controls.tsx` | shadcn's Toggle Group, one of, with one choice always kept (DESIGN.md §6 "Segmented control"), and the controls of a list's filter row and its Filter popover composed of the ui primitives: the Filter button, the chips, the SHOW pills and the segmented controls (`ToggleGroup`), the AGENTS rows (`Checkbox`) and the sort and expand toggles (`Button`). The placement on an agent client card is the same segmented control |
| `src/components/ui/collapsible.tsx`, `src/components/section-toggle.tsx` | shadcn's Collapsible: a section that one trigger opens and closes, with `aria-expanded` and `aria-controls` on the trigger. `section-toggle.tsx` is the header of a list's section that collapses, its chevron, caption, count and detail drawn on a `CollapsibleTrigger`: the groups and plugins of the Skills list, the groups of the Plugins list and the sources of the Update skills dialog. An entry of the History sheet and the refused skills of the adopt dialog use the Collapsible with a plain inline `Button` as the trigger |
| `src/components/ui/tooltip.tsx` | shadcn's Tooltip, with its provider around the app in `src/main.tsx`: the name of an icon-only button for the pointer, such as Check updates in the Skills header, or the full text of a shortened label, such as a source group's URL |
| `src/store/activity-log.ts`, `src/app/activity-log.tsx`, `src/screens/settings/activity-log.tsx` | The activity log. `activity-log.ts` keeps, in memory and oldest first, the last 500 lines: one line for every one-shot run, which `transport.ts` records from its start to its end whoever ran it, and one for what the serve child reported, which `feed.ts` records. A line beyond the limit removes the oldest one, so the log takes the same memory however long the app runs. Only a run that failed keeps output, its last 5 lines, under its line. It makes the text safe as it records it (a URL's user and password replaced as the CLI does and the values of its query parameters that name a credential, an inventory as counts, a file's content and a patch as their length, long values and lines cut). While its Debug output switch is on, the transport adds `--verbose` to every run, whose last 50 debug lines go under its line, and the supervisor's `serve_verbose` restarts the serve child with it. The sheet's Open serve.log button shows the serve log file in the file manager, at the path the supervisor's `serve_log_path` gives (`serveLogPath()` in `feed.ts`). `src/app/activity-log.tsx` is the sheet, which the Settings section and the palette's Show activity log open |

## Develop

You need:

- Node 26 or later. `.node-version` at the repository root names it for version managers.
- pnpm 12. The root `package.json` pins the exact version in `packageManager`.
- Rust, and on Linux the WebKitGTK development packages ([Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)).

```sh
pnpm install                            # from the repository root
cd apps/desktop
pnpm exec playwright install chromium   # once, for the end-to-end tests
pnpm tauri dev                          # the app in its window
pnpm dev                                # the frontend alone, at http://localhost:1420
pnpm dev:serve                          # the frontend in a browser against agentx serve, at http://localhost:1430
```

A release build runs only the `agentx` next to its executable: the CLI of its own release, built from the same commit. A debug build (`pnpm tauri dev`) also looks on the `PATH` your login shell sets, so put a CLI there, for example with `go build -o ~/go/bin/agentx .` in `apps/cli`.

### How a release build gets its CLI

The Release workflow ([`.github/workflows/release.yml`](../../.github/workflows/release.yml)) builds the app once per platform, in the `desktop` job for macOS and the `desktop-linux` job for Linux, after the `build` job has built the CLI. Each job downloads the CLI build of its platform, unpacks it as `dist/agentx-<target triple>` at the repository root, and runs `tauri build` with a `--config` that sets the release version and `bundle.externalBin` to that file. Tauri treats the file as a sidecar: it copies it next to the app's executable, as `agentx`, and on macOS signs it with the app.

| Platform | The app's executable | The CLI next to it |
| --- | --- | --- |
| macOS | `agentx.app/Contents/MacOS/agentx-desktop` | `agentx.app/Contents/MacOS/agentx` |
| Linux `.deb` | `/usr/bin/agentx-desktop` | `/usr/bin/agentx`, on `PATH` |
| Linux AppImage | `usr/bin/agentx-desktop` inside the image | `usr/bin/agentx` inside the image |

`tauri.conf.json` keeps version `0.0.0` and lists no `externalBin`, so `pnpm tauri dev` needs no sidecar and nothing in the repository changes per release. To build a release-like app yourself, put a CLI at `dist/agentx-<target triple>` and pass the same config:

```sh
# from the repository root; the target triple is `rustc -vV | sed -n 's/^host: //p'`
go build -C apps/cli -o "../../dist/agentx-$(rustc -vV | sed -n 's/^host: //p')" .
cd apps/desktop
pnpm tauri build --config "{\"bundle\":{\"externalBin\":[\"$PWD/../../dist/agentx\"]}}"
```

The workflow checks, before it uploads, that the CLI inside each package reports the release version, and on macOS that the app passes `codesign --verify`, and `spctl` and `stapler validate` when it was notarized. [`RELEASING.md`](../../RELEASING.md) describes the release and its secrets.

The serve child's stderr goes to `~/Library/Logs/agentx/serve.log` on macOS and `$XDG_STATE_HOME/agentx/logs/serve.log` (`~/.local/state/agentx/logs` by default) on Linux, in at most 5 files of 5 MB. Its warnings also reach the app, which lists them in the activity log; its debug lines, which it writes only while the activity log's Debug output switch is on, are only in the log file, which the activity log shows in the file manager.

Run these in `apps/desktop`:

| Command | What it does |
| --- | --- |
| `pnpm check` | Checks without changing files (`ultracite check`): oxlint with Ultracite's rules, the type-aware rules, a type check and the design-system lint, plus the oxfmt format check. The lint covers the generated files in `src/cli`, which Ultracite skips by default, so the type check covers them too |
| `pnpm fix` | Applies the lint's safe fixes, formats, then lists what is left (`ultracite fix`) |
| `pnpm test` | Runs the end-to-end tests in Chromium. It starts the dev server, or reuses a running one outside CI |
| `pnpm build` | Builds the frontend into `dist` with Vite. It does not check types: `pnpm check` does, and `pnpm tauri build` runs `pnpm check` first |
| `pnpm dev:serve` | Runs the frontend in a browser against `agentx serve --listen` on this machine ([ADR 0016](../../docs/adr/0016-serve-is-the-backend-of-the-app-and-of-the-frontend-in-a-browser.md)), at the first free port from http://localhost:1430. See [The frontend against serve](#the-frontend-against-serve) |
| `pnpm preview:serve` | The same with the built bundle: builds into `dist` and serves it at the first free port from http://localhost:1431, so that a bug only the build has shows too |

From the repository root, `make check-desktop` runs what CI runs for the desktop app: `pnpm install --frozen-lockfile`, then `check`, `test` and `build`, then `cargo fmt --check`, Clippy and `cargo test` for the Rust side. `cargo test` drives the supervisor against a stub CLI script.

### The frontend against serve

`pnpm dev:serve` and `pnpm preview:serve` (`scripts/serve.ts`) build the CLI from `apps/cli` into `node_modules/.cache/agentx`, so you need Go too; set `AGENTX_CLI` to an `agentx` to use that one instead. They start Vite on the first free port from 1430 or 1431, then `agentx serve --json --listen 127.0.0.1:0` with that port's origins, `http://localhost:<port>` and `http://127.0.0.1:<port>`, and read the address and token from its `listening` event. Vite answers `GET /agentx-serve.json` with `{"url", "token"}`, so the bundle holds no token and one build works with any serve. The page reads it on load once the frontend's WebSocket wire is in; until then it uses the Tauri wire. Ctrl-C stops both.

Serve uses your shell's environment, so it serves the agentx home of `HOME`, or `AGENTX_HOME` when set. Only one serve runs per home: while the desktop app or another `dev:serve` is open on it, the command exits with code 6. To run one per worktree, give each its own home, such as `AGENTX_HOME=/tmp/wt2/.agentx pnpm dev:serve`; set `HOME` to a temporary folder too to keep it off your agent folders.

### Screenshots and recordings in a container

`container/compose.yaml` runs the app in a browser against the real `agentx serve` inside a Docker container, on a home built from a machine preset, with [agent-browser](https://agent-browser.dev) beside it. It needs only Docker (Docker Desktop, OrbStack or colima on a Mac), and touches nothing on your machine: the container has no network, no host folder and no published port, runs as a user other than root, and gets its own home. Give each worktree its own project name, so worktrees run side by side.

From the repository root:

```sh
export COMPOSE_FILE=apps/desktop/container/compose.yaml COMPOSE_PROJECT_NAME=agentx-$(basename "$PWD")
PRESET=typical docker compose up --build --force-recreate --wait   # build the image from this worktree, build the home, start the app
docker compose exec app agent-browser skills get core              # agent-browser's own guide, for its installed version
docker compose exec app agent-browser open http://localhost:1431
docker compose exec app agent-browser screenshot /tmp/out/skills.png
docker compose cp app:/tmp/out .browser                            # copy the shots to .browser/ in the worktree
docker compose down
```

`up --build --force-recreate` builds the image from the worktree as it is, edits included, and starts a fresh home, so run it again after a change or to switch presets. `PRESET` names the preset, `typical` when unset. The presets are in `e2e/presets`: `empty`, `typical`, `heavy` and `hostile`. `scripts/preset.ts` builds one, and refuses to run outside the container. Behind a TLS-intercepting proxy, the build goes through `HTTPS_PROXY` and trusts the CA bundle `SSL_CERT_FILE` names.

Use the mocked e2e tests only for a state the real serve cannot reach.

### The pnpm workspace

The app is a package of the pnpm workspace at the repository root. `pnpm-workspace.yaml` lists the packages (`apps/desktop` and `packages/*`) and holds the pnpm settings, and `pnpm-lock.yaml` sits next to it.

- Dependencies are pinned to exact versions, and `pnpm add` saves them that way.
- pnpm installs a version only once it has been published for a day.
- Install scripts run only for the packages `allowBuilds` lists. Today it lists none.

### Tests

- The tests in `e2e` find elements by role and accessible name, as a person using a screen reader would, never by class.
- Code the app does not reach yet, such as a component on its own or a `notify()` call, runs from a module in `e2e/harness`. A test loads it into the dev server's page with `page.addScriptTag`; the app never imports it.
- To use a Chromium already on your machine instead of Playwright's download, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its path.
- The dev server has no Tauri runtime. A test that imports `test` from `e2e/harness/cli.ts` runs against the mocked CLI: the app's own `transport` module talks to it as it would to the Rust supervisor. Every test that loads the app imports it, since the app checks the machine on launch: the mock starts with a passing launch (`version` and `doctor` replies, and a serve child that writes its first inventory), which a test replaces with `register()` and `onServeStart()`. The test registers a reply per command line (a few events, typed by `events.gen.ts` with only the fields it checks, and an exit code), can hold a run open to see a pending state or a cancel, plays serve events, log lines and exits, and reads back every command line, cancel and serve request.
- The mock answers `serve_log_path` with `serveLogPath` and records each `serve_verbose` in `serveVerbose`. The mock refuses a command line the CLI would refuse, by `commands.gen.ts`: an unknown command or flag, a flag that takes a value given none, or a boolean flag given one. A refused line, or one with no registered reply, fails the test.

## Rules for components

These rules are for anyone writing a component, people and coding agents alike.

### Tokens

- Style with the semantic tokens through their Tailwind names: colours (`bg-shell-content-bg`), radii (`rounded-card`), shadows (`shadow-overlay`), layout tokens (`w-sidebar`, `pt-page-top px-page pb-page`; `DESIGN.md` §4 lists the class for each) and type roles (`type-page-title`, then a colour such as `text-text-primary`).
- The tokens live in `src/styles/tokens.css`, edited by hand, and `DESIGN.md` documents them. When the design needs a value no token holds, add the token to `tokens.css` and to its table in `DESIGN.md` in the same change, then use it. Do not reuse another element's token because the value matches.
- The Tailwind theme holds only our tokens. `tokens.css` resets the default theme (`--*: initial`), so Tailwind's default colours, spacing, radii, shadows, fonts, font sizes, line heights, tracking and breakpoints do not exist.
- Spacing steps go from `0` to `12` in half steps, a 2px grid (`gap-2.5`, `h-9.5`). A larger or off-grid value needs a layout token.
- A class never reads a CSS variable (`w-(--sidebar)`): every value is a theme token with its own class.

### Components

- Our components (anything imported from `src`) take no `className` and no `style`. Every visual choice is a closed, typed prop: `Button`'s `variant` and `size`, an icon's `size` (`DESIGN.md` §7 lists the sizes), `AgentxMark`'s `size`, which also sets its radius. To place a component, wrap it in an element or use `gap` on the parent.
- When no prop fits, add a variant to the component with `cva()`, not a prop that takes free values.
- Use `cva()` for a variant with several values, such as a `tone` or a `size`. Classes picked by a boolean go in `cn()` at the element: `cn("flex", open && "rotate-90")`.
- Native `<button>`, `<input>`, `<textarea>` and `<select>` are allowed only in `src/components`. Screens and the app shell use `Button` and the other components there; add a component, or a variant, when none fits.
- UI primitives come from [shadcn/ui](https://ui.shadcn.com). A primitive shadcn offers (a dialog, sheet, popover, command list, switch, checkbox, badge, input, tooltip, and so on) is added with `pnpm dlx shadcn@latest add <name>` into `src/components/ui/`. It keeps shadcn's compound parts (`Dialog`, `DialogContent`, `DialogTitle`, …) and their `data-slot` attributes, and is then adapted to these rules before it is committed: its classes mapped to tokens, `className` and `style` removed from its props (`OwnProps` in `src/lib/utils.ts`), a free value such as a padding or a placement turned into a `cva()` variant, and its lucide icons swapped for `src/components/icons`. Its animation classes stay as shadcn wrote them (`data-[state=open]:animate-in`, `fade-in-0`, `zoom-in-95`, `duration-200` and so on): [tw-animate-css](https://github.com/Wombosvideo/tw-animate-css), the plugin shadcn uses, provides them. `lucide-react` is not installed on purpose: an icon left unswapped fails the type check.
- A component in `src/components/` is allowed only when shadcn has no equivalent (the agent client logo, the skill glyph, a list row). Never write a wrapper directly on `radix-ui` or `cmdk`: only `src/components/ui` imports them.
- Import from `src` with the `#/` prefix and the file's extension: `import { SearchIcon } from "#/components/icons/search.tsx"`. `#/` is a Node subpath import declared in `package.json` (`"imports"`), so TypeScript, Vite and the lint resolve it the same way, and like Node they need the extension.
- Show only what the CLI reports. A screen never predicts the result of a command.
- React Compiler (`vite.config.ts`) memoizes components and hooks, so code needs no `useMemo`, `useCallback` or `memo()` for speed. Keep them only where the compiler does not reach: a component it skips (the lint reports those, such as the two skill lists on TanStack Virtual), a row such a component renders, and a `use` function that calls no other hook, which the compiler does not treat as a hook (`useRailHeader`).
- Read CLI data from `useAppStore` (`src/store/store.ts`) with a selector, and run a command with `agentx` (`src/store/runner.ts`), never with the transport directly. Pass `sideEffect: false` for a command that only reads. The screen redraws from the inventory that follows the command.

### Copy

The words the app shows live in the code. `DESIGN.md` records design decisions and tokens and never holds UI copy.

- Use plain verbs: Add, Remove, Update, Fork, Publish, Reconnect, Import, Check updates. The app says Import for adopting a skill, as the CLI does (`agentx skill import`), and Save and Apply for a snapshot (`agentx snapshot save`, `agentx snapshot apply`).
- Use the terms in [`GLOSSARY.md`](../../GLOSSARY.md) and never a word it lists under _Avoid_. Where a glossary term names the thing, use it; the glossary wins.
- One exception: the Agents screen name, its nav label and the AGENTS captions keep "Agents", although the glossary avoids "agent" for an agent client.
- Keep copy short and plain, in the present tense except in toasts.
- In rows, show dates over ids; in Details, ids with dates.
- A toast says what happened, in the past tense, and offers Undo when there is one.
- A toast about one skill names it as "{name} skill".
- A toast that follows an action which did nothing says that it did not happen, and why.
- A hint never names a CLI flag or an `agentx` command; it names the app's own control.
- Captions are uppercase mono; everything else is sentence case. No trailing period in titles, pills or buttons.
- Name the file manager for the platform: Finder on macOS, the file manager on Linux. `src/lib/reveal.ts` words it; a screen never checks the platform itself.

### What the checks catch

`pnpm check` rejects:

- a `className` or `style` on our components, at every call site
- a value outside a closed prop, such as `variant="link"` on `Button` or `size={16}` on an icon (the type check)
- arbitrary values (`text-[13px]`, `bg-[#fff]`), a class that reads a CSS variable (`w-(--sidebar)`), raw palette colours (`bg-red-500`) and classes Tailwind does not know (`p-13`)
- inline styles, and native controls outside `src/components`
- class strings the lint cannot read. It reads classes in `className`, `cn()`, `cva()` and same-file variables, so a class string anywhere else (such as a library's `classNames` option) goes through `cn()`.

It misses these, so check for them in review:

- alpha modifiers on colours (`bg-card-bg/50`), `rounded-full` and `leading-none`, which need no theme value
- a token reused for an element it was not made for
