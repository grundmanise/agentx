# agentx desktop: design system

The design decisions of the desktop app, for the people and agents who build it: character, palette and tokens, type, layout, radii, the structure and states of components, iconography and motion. Each entry records a decision and, where it is not obvious, its reason. This file never holds UI copy: the words the app shows live in the code and the specs, and the copy rules in the README's "Rules for components".

Code uses the semantic tokens below, never a primitive or a raw value. The tokens live in `src/styles/tokens.css`, edited by hand, which is the source of truth. When you add or change a token, edit `tokens.css` and its table here in the same change. The tables use dotted names, and `tokens.css` names them like this:

- A colour token `shell.bg` is `--color-shell-bg`, a Tailwind colour (`bg-shell-bg`, `text-text-muted`). Primitives are `--gray-990` and so on, outside the Tailwind theme, so no utility class can name one.
- A tone `tone.primary` is `--color-tone-primary-fg`, `-bg` and `-border`.
- A shadow token `overlay.shadow` is `--shadow-overlay` (`shadow-overlay`).
- A radius token `card.tile-radius` is `--radius-card-tile` (`rounded-card-tile`).
- A layout token `shell.sidebar-width` is `--width-sidebar` (`w-sidebar`). §4 explains the naming and lists the class for each.
- A type token `type.page-title` is the utility `type-page-title`, which sets the face, size, weight, line height, tracking and case together.

The Tailwind theme holds only these tokens. `tokens.css` resets Tailwind's whole default theme (`--*: initial`), so no default colour, spacing step, radius, shadow, font, font size, weight, line height, tracking, breakpoint or animation exists. Besides the tokens, the theme has three font weights (`font-normal`, `font-medium`, `font-semibold`) and the spacing steps of §4. A token given as a range (`38–40`) is guidance with no variable: pick the value the component calls for, or add a token with one value when a component needs it.

## 1. Character

A dark, quiet desktop tool. One accent (lime) carries the accent and action signals; everything else is near-black and grey. Serif for page titles only; a mono face for anything technical (paths, ids, dates, commands). Surfaces are flat: elevation comes from one shade step and, on floating layers, a soft black shadow. No gradients, no emoji, no icon-per-row decoration. The page declares `color-scheme: dark`, so the system draws native controls such as scrollbars for a dark background; the app never styles a scrollbar.

## 2. Color

Two layers. **Primitives** are the raw palette and never appear in component code. **Semantic tokens** name a role and point at one primitive (`--color-shell-bg: var(--gray-990)`); the rest of this file and the app's code use semantic names only.

### 2.1 Primitives

Grey ramp (dark → light):

| Name       | Hex       |
| ---------- | --------- |
| `gray-990` | `#0b0b0c` |
| `gray-980` | `#0e0e10` |
| `gray-970` | `#121214` |
| `gray-960` | `#131315` |
| `gray-950` | `#141416` |
| `gray-940` | `#151517` |
| `gray-930` | `#17171a` |
| `gray-920` | `#18181b` |
| `gray-910` | `#1a1a1d` |
| `gray-900` | `#1c1c20` |
| `gray-890` | `#1d1d21` |
| `gray-880` | `#1f1f23` |
| `gray-870` | `#222226` |
| `gray-860` | `#232327` |
| `gray-850` | `#26262b` |
| `gray-800` | `#2c2c31` |
| `gray-700` | `#3a3a41` |
| `gray-600` | `#4a4a52` |
| `gray-400` | `#6c6c74` |
| `gray-300` | `#8b8b93` |
| `gray-250` | `#a0a0a8` |
| `gray-200` | `#b4b4bb` |
| `gray-150` | `#c9c9cf` |
| `gray-100` | `#dcdce0` |
| `gray-50`  | `#ededef` |

Hues:

| Name         | Hex       |
| ------------ | --------- |
| `lime-400`   | `#d4ff4f` |
| `lime-300`   | `#e2ff7a` |
| `amber-400`  | `#ffc15e` |
| `red-400`    | `#ff7b72` |
| `violet-400` | `#b69cff` |
| `blue-400`   | `#7cb7ff` |
| `white`      | `#ffffff` |
| `black`      | `#000000` |

Monogram tints, one hue each (§6 "Agent client logo chip, monogram"): a dark tint (`-900`, HSL lightness 22%, saturation 40%) behind a light letter (`-200`, lightness 80%, saturation 75%), ten hues spread round the colour wheel.

| Hue      | Dark                   | Light                  |
| -------- | ---------------------- | ---------------------- |
| `red`    | `red-900` `#4f2222`    | `red-200` `#f2a6a6`    |
| `orange` | `orange-900` `#4f3422` | `orange-200` `#f2c4a6` |
| `amber`  | `amber-900` `#4f4122`  | `amber-200` `#f2dba6`  |
| `lime`   | `lime-900` `#414f22`   | `lime-200` `#dbf2a6`   |
| `green`  | `green-900` `#224f31`  | `green-200` `#a6f2bf`  |
| `teal`   | `teal-900` `#224f49`   | `teal-200` `#a6f2e8`   |
| `sky`    | `sky-900` `#22414f`    | `sky-200` `#a6dbf2`    |
| `blue`   | `blue-900` `#22314f`   | `blue-200` `#a6bff2`   |
| `violet` | `violet-900` `#31224f` | `violet-200` `#bfa6f2` |
| `pink`   | `pink-900` `#4f2240`   | `pink-200` `#f2a6d9`   |

Alpha is written as `<primitive>/<percent>` and resolves to `rgba` of that primitive (e.g. `lime-400/12` → `rgba(212,255,79,.12)`, `black/55` → `rgba(0,0,0,.55)`).

### 2.2 Semantic tokens

Grouped by element. Each token points at one primitive, or at a meaning token when the value is shared by design. Two elements with a look-alike value still get their own token, so one can change without the other.

#### Meaning (accents and tones)

| Token | Primitive | Meaning |
| --- | --- | --- |
| `accent.primary` | `lime-400` | Primary action, enabled, update candidate found, success, selection |
| `accent.primary-hover` | `lime-300` | Primary button hover |
| `accent.attention` | `amber-400` | Edited, displaced, needs a look but not broken |
| `accent.danger` | `red-400` | Removed, unreachable, destructive |
| `accent.yours` | `violet-400` | Skills of this machine, your side of a diff, publish |
| `accent.theirs` | `blue-400` | The base version or update side of a diff |
| `on-accent` | `gray-990` | Text and icons on any accent or inverse fill |

Tone triples `{ fg, bg, border }` for banners, notices and icon tiles:

| Tone             | fg                 | bg            | border         |
| ---------------- | ------------------ | ------------- | -------------- |
| `tone.primary`   | `accent.primary`   | `gray-910`    | `gray-800`     |
| `tone.attention` | `accent.attention` | `amber-400/8` | `amber-400/25` |
| `tone.danger`    | `accent.danger`    | `red-400/8`   | `red-400/25`   |
| `tone.yours`     | `accent.yours`     | `gray-910`    | `gray-800`     |
| `tone.neutral`   | `gray-300`         | `gray-910`    | `gray-800`     |

#### Text (shared across elements)

| Token            | Primitive  | Element                                    |
| ---------------- | ---------- | ------------------------------------------ |
| `text.primary`   | `gray-50`  | Titles, body, values                       |
| `text.secondary` | `gray-200` | Secondary text, Details values             |
| `text.body`      | `gray-150` | Card copy, palette rows                    |
| `text.muted`     | `gray-300` | Descriptions, banner text                  |
| `text.hint`      | `gray-300` | Helper text, Details keys, overflow counts |
| `text.caption`   | `gray-300` | Chevrons, counts, meta                     |
| `text.disabled`  | `gray-600` | Disabled text and glyphs, inactive dots    |
| `text.faint`     | `gray-700` | Line numbers                               |

#### Window and shell

| Token | Primitive | Element |
| --- | --- | --- |
| `shell.bg` | `gray-990` | Window body, sidebar, startup layer |
| `shell.content-bg` | `gray-970` | Content area, both split columns, command field |
| `shell.loading-veil` | `gray-970` at 40% | The frosted pane over the kept inventory while the startup checks run (§8) |
| `shell.divider` | `gray-890` | Split column divider, section dividers, table header rule |
| `shell.scrim` | `black/50` | Behind the history sheet |
| `shell.scrim-strong` | `black/55` | Behind dialogs and the palette |
| `drop.scrim` | `gray-990/50` | The drop overlay over the whole window while folders are dragged over it (§6 "Drop overlay"): it dims the app under its blur |
| `drop.tile-bg` | `lime-400/10` | The tile behind its icon |
| `drop.icon` | `accent.primary` | Its folder icon |
| `drop.title` | `gray-50` | Its title |
| `drop.text` | `gray-300` | Its subtitle |
| `shell.nav-text` | `gray-300` | Inactive nav item; `text.primary` on hover |
| `shell.nav-active-bg` | `gray-910` | Active nav item |
| `shell.nav-active-text` | `gray-50` | Active nav item label |
| `shell.nav-count` | `gray-300` | Count at the end of a set's nav item |
| `shell.nav-drop-bg` | `lime-400/8` | A set, or New set, with dragged skills over it (§6 "Sets") |
| `shell.nav-drop-border` | `accent.primary` | Its 2px outline |
| `shell.nav-badge-bg` | `accent.primary` | Inbox count badge (digits `on-accent`) |
| `shell.topbar-text` | `gray-300` | Command field placeholder and icon (`text.secondary` on hover), publish status label |
| `shell.status-published` | `accent.primary` | Publish status dot, nothing to publish |
| `shell.status-pending` | `accent.yours` | Publish status dot, skills to publish |
| `shell.logo-mark` | `accent.primary` | The X in the product mark |
| `shell.logo-bg` | `gray-990` | Product mark tile |
| `shell.logo-ring` | `gray-860` | 1px ring around the product mark |
| `shell.focus-ring` | `accent.primary` | Keyboard focus outline on any element |
| `shell.selection-bg` | `lime-400/30` | Selected text |

#### Buttons

| Token | Primitive | Element |
| --- | --- | --- |
| `button.primary-bg` | `accent.primary` | Primary button |
| `button.primary-hover` | `accent.primary-hover` |  |
| `button.primary-text` | `on-accent` |  |
| `button.secondary-bg` | `gray-880` | Secondary button, Reset button |
| `button.secondary-hover` | `gray-850` |  |
| `button.secondary-text` | `gray-50` |  |
| `button.ghost-text` | `gray-200` | Ghost button label (or `text.muted` in quiet spots) |
| `button.ghost-bg` | `gray-50/3.5` | Ghost and icon button at rest, sort toggle, publish status |
| `button.ghost-hover` | `gray-50/7.5` | Ghost / icon button hover |
| `button.danger-text` | `accent.danger` | Danger ghost (Remove, Cancel, Restore base version) |
| `button.danger-bg` | `red-400/10` | Danger button at rest |
| `button.danger-hover` | `red-400/17` |  |
| `source-pill.bg` | `gray-910` | Source pill on Sources, inactive (label `text.secondary`) |
| `source-pill.active-bg` | `gray-50` | Source pill on Sources, active |
| `source-pill.active-text` | `on-accent` |  |
| `source-pill.count` | `gray-300` | Skill count after the name of an inactive source pill: 5.1:1 on `source-pill.bg` |
| `source-pill.active-count` | `gray-600` | Skill count on the active source pill: 7.5:1 on `source-pill.active-bg`, the one use of `gray-600` as text, on a light fill |

#### Status pills

| Token | Primitive | Element |
| --- | --- | --- |
| `pill.update-bg` | `accent.primary` | Update pill |
| `pill.update-text` | `on-accent` |  |
| `pill.update-hover` | `accent.primary-hover` | The sidebar's update pill under the pointer |
| `pill.neutral-bg` | `gray-860` | Fork pill, a skill's set, Default, Writable, Read-only |
| `pill.neutral-hover` | `gray-800` |  |
| `pill.neutral-text` | `gray-200` |  |
| `pill.removed-bg` | `red-400/12` | Removed-from-source pill |
| `pill.removed-text` | `accent.danger` |  |
| `pill.disabled-bg` | `amber-400/10` | Disabled plugin pill |
| `pill.disabled-text` | `accent.attention` |  |
| `pill.version-bg` | `gray-880` | Plugin version |
| `pill.version-text` | `gray-300` |  |

#### Inputs, switches, checkboxes

| Token | Primitive | Element |
| --- | --- | --- |
| `input.bg` | `gray-980` | Text inputs, search fields |
| `input.border` | `gray-860` |  |
| `input.border-focus` | `gray-700` |  |
| `input.border-invalid` | `accent.danger` | A field marked `aria-invalid`, focused or not |
| `input.text` | `gray-50` |  |
| `input.placeholder` | `gray-300` | Placeholder text and leading icon |
| `switch.on-track` | `accent.primary` | Switch on (full and compact) |
| `switch.on-knob` | `on-accent` |  |
| `switch.off-track` | `gray-850` | Switch off |
| `switch.off-knob` | `gray-300` |  |
| `progress.track` | `gray-800` | The progress bar's track while its run goes |
| `progress.fill` | `text.muted` | Its fill while the run goes |
| `progress.done` | `tone.primary.fg` | Once the run ended, the share that succeeded |
| `progress.failed` | `tone.danger.fg` | Once the run ended, the rest |
| `slider.track` | `gray-800` | The slider's track past its thumb |
| `slider.fill` | `accent.primary` | The track up to the thumb |
| `slider.thumb` | `gray-50` | The thumb |
| `checkbox.ring` | `gray-700` | Unchecked popover checkbox |
| `checkbox.checked-bg` | `accent.primary` |  |
| `checkbox.check` | `on-accent` |  |
| `checkbox.disabled-bg` | `gray-50` at 4% | Fill of a checkbox that cannot be checked |

#### Segmented control (Update review, agent client placement, update track)

| Token | Primitive | Element |
| --- | --- | --- |
| `segmented.track-bg` | `gray-980` | Track |
| `segmented.track-border` | `gray-870` |  |
| `segmented.text` | `gray-50` | Unselected segment |
| `segmented.yours-selected` | `accent.yours` | Your side chosen (label `on-accent`) |
| `segmented.theirs-selected` | `accent.theirs` | Base version or update side chosen |
| `segmented.both-selected` | `gray-50` | Both sides kept |
| `segmented.neutral-selected` | `gray-850` | The selected placement or update track (label `text.primary`) |
| `tabs.list-bg` | `gray-910` | Track behind the tabs |
| `tabs.text` | `gray-300` | A tab that is not active; `text.primary` on hover |
| `tabs.active-bg` | `gray-850` | The active tab |
| `tabs.active-border` | `gray-800` | 1px edge of the active tab |
| `tabs.active-text` | `gray-50` | The active tab's label |

#### Filter row (Skills toolbar)

| Token | Primitive | Element |
| --- | --- | --- |
| `filter.bg` | `gray-880` | Filter button at rest |
| `filter.text` | `gray-200` | Matches `filter.sort-text` |
| `filter.active-bg` | `lime-400/12` | Filter button with any filter applied |
| `filter.active-text` | `accent.primary` |  |
| `filter.badge-bg` | `accent.primary` | Count badge (digits `on-accent`) |
| `filter.chip-bg` | `gray-920` | Applied agent client chip |
| `filter.chip-text` | `gray-150` |  |
| `filter.chip-hover` | `gray-880` |  |
| `filter.sort-text` | `gray-200` | Sort toggle (A-Z, Z-A) |

#### Lists and rows

| Token | Primitive | Element |
| --- | --- | --- |
| `row.hover` | `gray-920` | Skills row hover |
| `row.selected-bg` | `gray-900` | Selected row of a list, and the open agent's row |
| `row.name` | `gray-50` | Row name, enabled |
| `row.desc` | `gray-300` | Description line |
| `row.edited` | `gray-300` | Pencil of an edited skill |
| `row.chip-ring` | `shell.content-bg` | 2px ring behind overlapping agent client logos in rows |
| `group.label` | `gray-100` | Source group caption |
| `group.count` | `gray-300` | Count beside the caption |
| `group.divider-label` | `gray-300` | Caption of the sub-group of skills in no agent client |
| `subgroup.label` | `gray-100` | Caption of a section toggle: a plugin's subgroup under Plugins, a source in the Update skills dialog |
| `subgroup.count` | `gray-300` | Count beside a plugin's caption |
| `subgroup.source` | `gray-600` | The marketplace at the right end of a plugin's header. Below 4.5:1 on purpose: it is a secondary hint, and the plugin's name and count stay the first things read |
| `subgroup.hover` | `gray-920` | A section toggle under the pointer: a plugin's header, a source's header in the Update skills dialog |
| `table.row-hover` | `gray-930` | Hover on Inbox update rows, server rows, agents and what an agent's sheet lists; the open agent's row |
| `table.header-text` | `gray-200` | Column titles, lighter than the text of the rows under them |
| `add-skill.row-hover` | `gray-880` | Hover on a skill row of the Add skill dialog |
| `update-skills.row-hover` | `gray-880` | Hover on a skill row of the Update skills dialog, before its run |

#### Sets

| Token | Primitive | Element |
| --- | --- | --- |
| `set.red` … `set.pink` | `red-200`, `orange-200`, `amber-200`, `lime-200`, `green-200`, `teal-200`, `sky-200`, `blue-200`, `violet-200`, `pink-200` | A set's dot, in the ten colours the CLI names. Pale, so that a set's lime is never read as the accent |
| `set.off-text` | `gray-400` | A disabled set's name, and its count in the sidebar |

#### Agent client logos and toggle rows

| Token | Primitive | Element |
| --- | --- | --- |
| `logo.bg` | `white` | Round agent client logo |
| `logo.ring` | = parent bg | 2px ring between overlapping logos (`shell.content-bg`, `overlay.bg`, `card.bg`…) |
| `monogram.0-bg` | `red-900` | Monogram tint, picked by a hash of the client name |
| `monogram.0-text` | `red-200` | Monogram letters |
| `monogram.1-bg` | `orange-900` |  |
| `monogram.1-text` | `orange-200` |  |
| `monogram.2-bg` | `amber-900` |  |
| `monogram.2-text` | `amber-200` |  |
| `monogram.3-bg` | `lime-900` |  |
| `monogram.3-text` | `lime-200` |  |
| `monogram.4-bg` | `green-900` |  |
| `monogram.4-text` | `green-200` |  |
| `monogram.5-bg` | `teal-900` |  |
| `monogram.5-text` | `teal-200` |  |
| `monogram.6-bg` | `sky-900` |  |
| `monogram.6-text` | `sky-200` |  |
| `monogram.7-bg` | `blue-900` |  |
| `monogram.7-text` | `blue-200` |  |
| `monogram.8-bg` | `violet-900` |  |
| `monogram.8-text` | `violet-200` |  |
| `monogram.9-bg` | `pink-900` |  |
| `monogram.9-text` | `pink-200` |  |
| `agent-picker.row-hover` | `gray-880` | Row hover in the agent picker |

#### Cards and banners

| Token | Primitive | Element |
| --- | --- | --- |
| `card.bg` | `gray-950` | Inbox card, file-tree card, expanded review file card, a skill's card on the Sources list, a notification |
| `card.border` | `gray-870` |  |
| `card.title` | `gray-50` |  |
| `card.tag` | `gray-300` | Mono tag beside a card title |
| `card.subrow-hover` | `gray-930` | Sub-rows inside the App card |
| `add-card.hover-border` | `gray-700` | Border of a skill's card on the Sources list while hovered (the card is `card.bg` with a `card.border`) |
| `add-card.selected-bg` | `lime-400/6` | A selected skill's card |
| `add-card.selected-border` | `lime-400/50` |  |
| `add-card.status-added` | `accent.primary` | Skill status: already added |
| `add-card.status-taken` | `gray-300` | Skill status: name taken |
| `add-card.status-remove` | `accent.danger` | Remove, in place of Added while hovered |
| `round-check.bg` | `accent.primary` | Fill of a selected round check (check `on-accent`), §6 "Round check" |
| `round-check.ring` | `gray-700` | Ring of a round check that is not selected |
| `source-card.bg` | `gray-950` | Card of the open source on Sources |
| `source-card.border` | `gray-870` |  |
| `source-card.divider` | `gray-870` | Rule above the facts strip, and between its facts |
| `source-card.name` | `gray-50` | Source name |
| `source-card.fact-label` | `gray-300` | Fact label (Skills, Branch, Commit, Fetched) |
| `source-card.fact-value` | `gray-50` | Fact value |
| `banner.title` | `gray-50` | Banner title (bg/border/tile from `tone.*`) |
| `banner.text` | `gray-300` |  |

#### Overlays (dialog, popover, palette, sheet, toast, floating bar)

| Token | Primitive | Element |
| --- | --- | --- |
| `overlay.bg` | `gray-940` | Dialog, popover, palette, toast, floating bar, tooltip |
| `floating-bar.rim` | `accent.primary` | The light on the floating bar's rim while an install runs (§8 "Progress rim"), read by its shader |
| `floating-bar.rim-flow` | `teal-200` | The colour that drifts through that light |
| `overlay.border` | `gray-800` |  |
| `overlay.chip-ring` | `overlay.bg` | 2px ring behind overlapping agent client logos in a menu |
| `overlay.shadow` | `0 40px 100px -20px black/80` | Dialog, palette, sheet |
| `popover.shadow` | `0 24px 60px -12px black/70` |  |
| `popover.row-hover` | `gray-880` |  |
| `popover.caption` | `gray-100` | Group captions |
| `menu.row-hover` | `gray-880` | Menu row pointed at or focused |
| `menu.shadow` | `0 24px 60px -12px black/70` | Menu |
| `palette.row-text` | `gray-150` |  |
| `palette.row-active` | `gray-870` |  |
| `palette.icon` | `gray-300` | Search icon and row icons |
| `palette.icon-active` | `accent.primary` | Row icon in the selected row |
| `dialog.title` | `gray-50` |  |
| `dialog.subtitle` | `gray-300` |  |
| `sheet.bg` | `gray-960` | History sheet body |
| `sheet.border` | `gray-850` |  |
| `sheet.handle` | `gray-700` | A sheet's handle on hover and while it drags |
| `toast.text` | `gray-50` | A plain toast's text |
| `toast.description` | `gray-300` | The lines under a toast's message, tinted or not |
| `toast.success-bg` | `accent.primary` 9% over `overlay.bg` | Success toast fill, solid |
| `toast.success-border` | `accent.primary` 28% over `overlay.bg` |  |
| `toast.success-text` | `tone.primary.fg` | Success toast message and icon |
| `toast.error-bg` | `accent.danger` 9% over `overlay.bg` | Error toast fill, solid |
| `toast.error-border` | `accent.danger` 28% over `overlay.bg` |  |
| `toast.error-text` | `tone.danger.fg` | Error toast message and icon |
| `toast.warning-bg` | `accent.attention` 9% over `overlay.bg` | Attention toast fill, solid |
| `toast.warning-border` | `accent.attention` 28% over `overlay.bg` |  |
| `toast.warning-text` | `tone.attention.fg` | Attention toast message and icon |

#### Code, file tree and diffs

| Token | Primitive | Element |
| --- | --- | --- |
| `code.bg` | `gray-980` | Code pane, hunk block, the activity log's block of lines |
| `code.filler` | `gray-940` | The empty side of a row of the merge dialog, under the shorter side of a change |
| `code.border` | `gray-890` | Hunk block border, output block border |
| `code.line-number` | `gray-300` | Line numbers: 5.3:1 on `code.bg`. On the added tint, where it falls to 4:1, a line number takes `code.prose` |
| `code.frontmatter` | `gray-300` | Front-matter and keys |
| `code.heading` | `gray-50` | Markdown headings |
| `code.list` | `gray-150` | List items |
| `code.prose` | `gray-250` | Prose |
| `code.strong` | `gray-100` | Code in diff panes |
| `code.context` | `gray-300` | Context lines around a change |
| `markdown.code-bg` | `gray-850` | A code span in inline Markdown, such as a skill's description |
| `markdown.code-text` | `gray-200` | Its text: 7.3:1 on `markdown.code-bg` |
| `markdown.strong` | `gray-150` | Strong text in inline Markdown, brighter than the muted text around it |
| `file-row.hover` | `gray-920` | File tree row hover |
| `file-row.divider` | `gray-890` |  |
| `file-row.path` | `gray-200` | Path |
| `file-row.path-open` | `gray-50` | Path of the file whose pane is open |
| `file-row.meta` | `gray-300` | Line count or size at the row's end |
| `file-row.edited-label` | `accent.attention` | Status of a file the user changed |
| `diff.added-bg` | `lime-400/12` | Added line tint (marker `accent.primary`) |
| `diff.removed-bg` | `red-400/8` | Removed line tint (marker `accent.danger`) |
| `diff.added-word` | `lime-400/24` | Changed text of an added line, over its tint (text `code.strong`: 5.2:1) |
| `diff.removed-word` | `red-400/24` | Changed text of a removed line, over its tint (text `code.strong`: 8.3:1) |
| `diff.yours-label` | `accent.yours` | Your side's label, dot and chosen-pane ring |
| `diff.yours-bg` | `violet-400/6` | Your side's pane ground |
| `diff.theirs-label` | `accent.theirs` | Base version or update side's label, dot and chosen-pane ring |
| `diff.theirs-bg` | `blue-400/6` | Base version or update side's pane ground |
| `diff.yours-line` | `violet-400/12` | A local line that differs from the remote, in the merge dialog |
| `diff.yours-word` | `violet-400/30` | Its changed text |
| `diff.theirs-line` | `blue-400/12` | A remote line that differs from the local, in the merge dialog |
| `diff.theirs-word` | `blue-400/30` | Its changed text |
| `diff.file-pending` | `accent.attention` | File dot while changes remain |
| `diff.file-done` | `accent.primary` | File dot when every change is decided |
| `diff.file-merged` | `gray-300` | File dot of a file that merged with no conflict and no side picked |
| `diff.progress-done` | `accent.primary` | Progress segment, decided |
| `diff.progress-pending` | `gray-850` | Progress segment, pending |

#### Timeline (History)

| Token | Primitive | Element |
| --- | --- | --- |
| `timeline.connector` | `gray-800` | 1px line between the chevrons of the History sheet |
| `timeline.meta` | `gray-300` | Relative time under an entry |

#### Startup checks

| Token | Primitive | Element |
| --- | --- | --- |
| `check.pass-bg` | `lime-400/12` | ✓ mark tile |
| `check.pass-mark` | `accent.primary` |  |
| `check.fail-bg` | `red-400/12` | Failure mark tile |
| `check.fail-mark` | `accent.danger` |  |
| `check.wait-bg` | `gray-880` | Pending mark tile |
| `check.wait-mark` | `gray-300` |  |
| `check.label` | `gray-50` | Check title |
| `check.label-pending` | `gray-300` | Check title while waiting or running |
| `check.detail` | `gray-300` | Mono detail line |

#### MCP servers

| Token | Primitive | Element |
| --- | --- | --- |
| `server.command` | `gray-300` | Command / URL under the name |
| `server.tools` | `gray-200` | Tool count |
| `server.tools-auth` | `accent.attention` | A server that needs sign-in |
| `server.tools-fail` | `accent.danger` | A server whose handshake failed |
| `server.tools-none` | `gray-300` | A server not checked yet |
| `server.versions` | `accent.attention` | Version count when agent configurations disagree |

#### Evals

| Token | Primitive | Element |
| --- | --- | --- |
| `eval-graph.line` | `accent.primary` | The Runs graph: the confidence up to the runs picked, and the dot there |
| `eval-graph.rest` | `gray-600` | The confidence past them |
| `eval-graph.dot-ring` | `overlay.bg` | The gap around the dot |
| `eval-graph.bar` | `gray-870` | The cost of a number of runs |
| `eval-graph.bar-on` | `gray-600` | The same, up to the runs picked |

### Contrast rules

Every text colour token but those named below reaches at least 4.5:1 (WCAG AA) on the backgrounds it is used on: the shell, page, card, sheet, overlay (palette, dialog, popover, toast), input and code backgrounds, the row and table hover fills, and the button and pill fills. The tightest pair is `text.muted` (`gray-300`) on `palette.row-active` at 4.69:1.

- Body text is `text.primary`–`text.muted`. `text.hint` and `text.caption` are for helper text, keys, captions, counts, meta and placeholders.
- A caption, the title of a section or of a group, is lighter and heavier than the text under it: `type.caption` in `text.primary`, `group.label`, `subgroup.label` or `popover.caption`.
- `gray-300` is the darkest grey for text a person needs to read. `text.disabled` and `text.faint` (`gray-600`, `gray-700`) stay below 4.5:1, so use them only for what is disabled, such as a control, which WCAG exempts, and for line numbers and marks that are not content. `set.off-text` (`gray-400`) is between the two, at least 3:1, so a disabled set's name can be read and still tells it from an enabled one.
- Check a new pairing before you use it, and keep it at 4.5:1 or more.
- Never put alpha-muted text on accent fills.

## 3. Typography

Fonts (bundled with the app from `@fontsource` packages; the app never loads anything from the network): **Instrument Serif** 400 (titles), **Geist** 400–700 (UI), **Geist Mono** 400–600 (technical).

Each row is a type token: a role with its face, size, weight, line height, tracking and case, and a `type-*` utility in `tokens.css`. Text colour is a separate colour token (§2.2). An empty cell inherits.

| Token | Face | Size | Weight | Line height | Tracking | Case | Element |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `type.page-title` | serif | 56 | 400 | 1 | -0.02em |  | Page title |
| `type.inbox-headline` | serif | 68 | 400 |  |  |  | Inbox headline; second clause italic `text.muted` |
| `type.review-title` | serif | 52 | 400 |  |  |  | Review title |
| `type.dialog-title` | serif | 36 | 400 |  |  |  | Dialog and sheet title, the drop overlay's title |
| `type.startup-title` | serif | 48 | 400 | 1 | -0.02em |  | Startup title |
| `type.check-detail` | mono | 13 | 400 | 1.5 |  |  | Startup check detail (`check.detail`) |
| `type.check-hint` | sans | 13 | 400 | 1.5 |  |  | Startup check hint callout (`text.secondary`) |
| `type.skill-name` | sans | 28 | 500 |  | -0.01em |  | Detail pane skill name, selectable |
| `type.body` | sans | 14 | 400 |  |  |  | Body, palette rows |
| `type.input` | sans | 14 | 400 |  |  |  | Text inputs and search fields |
| `type.input-mono` | mono | 14 | 400 |  |  |  | Inputs that take a URL or a command |
| `type.row-name` | sans | 14 | 500 |  |  |  | Row name |
| `type.row-desc` | sans | 13 | 400 |  |  |  | Row description (`text.muted`, single line, ellipsis) |
| `type.secondary` | sans | 13 | 400 |  |  |  | Secondary line (`text.hint`) |
| `type.table-header` | sans | 13 | 500 |  |  |  | Column titles of every table (`table.header-text`) |
| `type.button` | sans | 14 |  |  |  |  | Buttons; the variant sets the weight (600 primary, 500 others) |
| `type.button-sm` | sans | 13 |  |  |  |  | Small buttons |
| `type.pill` | sans | 12 | 600 |  |  |  | Pills, the letter of a monogram logo |
| `type.segment` | sans | 13 | 500 |  |  |  | Segmented control labels |
| `type.caption` | sans | 13 | 500 |  |  |  | Titles of sections and groups (`text.primary`), in sentence case |
| `type.technical` | mono | 13 | 400 |  |  |  | Paths, ids, dates, commands; a skill's origin in the detail header (`text.caption`) |
| `type.technical-sm` | mono | 12 | 400 |  |  |  | Details values (`text.secondary`), file status in the History sheet, the count beside a group header |
| `type.code` | mono | 13 | 400 | 1.75 |  |  | Code pane |
| `type.markdown-code` | mono | 0.9em |  |  |  |  | A code span in inline Markdown, sized to the text around it |
| `type.brand` | sans | 14 | 600 |  |  |  | Product name in the sidebar |
| `type.machine-label` | sans | 12 | 400 |  |  |  | Machine label under the product name (`text.muted`) |
| `type.nav` | sans | 14 | 500 |  |  |  | Nav item |
| `type.command-field` | sans | 13 | 400 |  |  |  | Command field placeholder |
| `type.key-hint` | mono | 12 | 400 |  |  |  | Key hint (`esc`, `⌘K`) |
| `type.status` | sans | 13 | 500 |  |  |  | Publish status label in the title bar (`shell.topbar-text`) |
| `type.palette-input` | sans | 16 | 400 |  |  |  | Palette search input |
| `type.palette-hint` | mono | 12 | 400 |  |  |  | Hint at the end of a palette row, keys in the palette footer |
| `type.palette-footer` | sans | 12 | 400 |  |  |  | Palette footer (`text.hint`) |
| `type.detail-desc` | sans | 14 | 400 | 1.5 |  |  | Detail pane description (`text.muted`, `text-wrap:pretty`), selectable |
| `type.banner-title` | sans | 14 | 500 |  |  |  | Banner title (`banner.title`); its text is `type.secondary` in `banner.text` |
| `type.source-name` | sans | 16 | 500 |  |  |  | Source name on the card of the open source (`source-card.name`) |
| `type.timeline-entry` | sans | 13 | 400 | 20px |  |  | Timeline entry subject (`text.primary`); its line height is `timeline.line`, so the chevron beside it sits on the first line |
| `type.timeline-meta` | sans | 12 | 400 |  |  |  | Timeline entry meta (`text.caption`) |
| `type.notice` | sans | 13 | 400 | 1.5 |  |  | Stale bar text |
| `type.server-name` | sans | 14 | 500 |  |  |  | Server name in a server row (`text.primary`) |
| `type.settings-label` | sans | 14 | 500 |  |  |  | Settings section label (`text.primary`); the line under it is `type.secondary` in `text.muted` |
| `type.plugin-name` | sans | 28 | 500 |  | -0.01em |  | Detail pane plugin name, selectable |
| `type.plugin-tile` | sans | 16 | 600 |  |  |  | The letter of a plugin's monogram tile |
| `type.tab` | sans | 14 | 500 |  |  |  | Tab labels |
| `type.version-pill` | mono | 12 | 500 |  |  |  | A plugin's version pill |

Text wrapping: `text-wrap:pretty` on multi-line text. Single-line cells use `white-space:nowrap; overflow:hidden; text-overflow:ellipsis`.

## 4. Layout and spacing

Spacing is a semantic token per element, not a shared scale. Two tokens with the same step name (`button.gap`, `card.gap`) are independent values; change one without touching the other. Primitive px values are listed so the system can be audited, but code references the token.

Each token is a Tailwind theme value, and the Class column shows how code uses it. The theme variable sits in the namespace of its utility (`--width-*` for `w-*`, `--height-*` for `h-*`, `--padding-*`, `--margin-*`, `--gap-*`, `--inset-*` for `top-*` and the other sides, `--size-*`, `--max-width-*`, `--max-height-*`, `--min-height-*`, `--ring-width-*`, `--outline-width-*`, `--outline-offset-*`, `--grid-template-columns-*`) and is named after the element, so `w-command` and `h-command` are two tokens. A padding or margin with different sides is split into one theme value per value: the value most sides share takes the element's name (on a tie, the x value), and each other value adds its side (`-top`, `-right`, `-bottom`, `-left`, `-y`). A zero side uses the `0` step. Classes never read a CSS variable directly (`w-(--sidebar)`); the lint rejects it.

A size or gap inside a component that no token lists uses Tailwind's spacing steps in whole or half steps, a 2px grid (`gap-2.5` is 10px, `pb-5.5` is 22px). The steps stop at `12` (48px). Never a quarter step or an arbitrary value; a value off the grid or above 48px needs a layout token.

### Window and shell

| Token | px | Class | Element |
| --- | --- | --- | --- |
| `shell.titlebar-height` | 50 | `h-titlebar` | Title bar |
| `shell.sidebar-width` | 216 | `w-sidebar` | Sidebar |
| `shell.sidebar-padding` | 6 12 14 14 | `pt-sidebar-top pr-sidebar-right pb-sidebar pl-sidebar` | Sidebar inner padding |
| `shell.nav-height` | 36 | `h-nav` | Nav item |
| `shell.nav-gap` | 2 | `gap-nav` | Between nav items |
| `shell.nav-icon-gap` | 11 | `gap-nav-icon` | Icon → label in a nav item |
| `shell.command-width` | 460 | `w-command` | Command field |
| `shell.command-height` | 32 | `h-command` |  |
| `shell.status-height` | 30 | `h-status` | Publish status pill |
| `shell.panel-inset` | 10 | `mr-panel mb-panel` | Main panel inset from the right and bottom |
| `stale-bar.height` | 36 | `h-stale-bar` | Stale bar at the top of the main panel |
| `stale-bar.padding` | 0 16 | `px-stale-bar` |  |
| `shell.focus-ring-width` | 2 | none: `index.css` sets it on every element | Keyboard focus outline |
| `shell.focus-ring-offset` | 2 | none: as above |  |

### Pages

| Token | px | Class | Element |
| --- | --- | --- | --- |
| `page.padding` | 40 48 48 | `pt-page-top px-page pb-page` | Content pages (Inbox, Agents, MCPs, Plugins, Settings) |
| `page.title-gap` | 28 | `gap-page-title`, `-mt-page-title` | Title block → first section; the negative margin takes the gap away with the source card while it is folded |
| `page.section-gap` | 28–40 |  | Between sections |
| `page.max-width` | 1200 | `max-w-page` | Inbox |
| `split.list-width` | 420 | `w-split-list` | Skills left column |
| `split.header-padding` | 30 28 0 | `pt-split-header-top px-split-header pb-0` | Skills list header |
| `split.toolbar-padding` | 20 28 12 | `pt-split-toolbar-top px-split-toolbar pb-split-toolbar-bottom` | Search + filter row block |
| `split.toolbar-gap` | 12 | `gap-split-toolbar` | Search → filter row |
| `split.filter-gap` | 6 | `gap-split-filter` | Filter button → chip → sort |
| `split.list-padding` | 0 28 24 14 | `pt-0 pr-split-list-right pb-split-list-bottom pl-split-list-left` | Scrolling list |
| `detail.padding` | 34 40 48 | `pt-detail-top px-detail pb-detail-bottom` | Detail pane content |
| `detail.max-width` | 900 | `max-w-detail` |  |
| `detail.section-gap` | 28 | `gap-detail-section` | Header → agents → files → details/history |
| `detail.header-gap` | 12 | `gap-detail-header` | Name row (with the action row at its right end) → sets → notices → description: the warning of skills that share a name, then the banner |
| `detail.columns-gap` | 40 | `gap-detail-columns` | Details ↔ History |
| `detail.kv-gap` | 12 12 | `gap-detail-kv` | Details key/value grid (row, column) |
| `detail.kv-key-width` | 96 | `w-detail-key` |  |
| `detail.desc-max-height` | 3 lines | `max-h-detail-desc` | Description before See more |
| `settings.max-width` | 760 | `max-w-settings` | Settings cards |
| `settings.card-gap` | 16 | `gap-settings-cards` | Between two Settings cards |
| `settings.card-padding` | 20 24 4 | `pt-settings-card-top px-settings-card-x pb-settings-card-bottom` | Settings card: its title, then its rows |
| `settings.row-padding` | 16 | `py-settings-row` | Above and below each row of a Settings card, between its hairlines |
| `settings.row-gap` | 12 | `gap-settings-row` | A Settings row → what shows under it (a field, a result) |
| `settings.control-width` | 224 | `w-settings-control` | A field at the right of a Settings row, such as the machine label |

### Lists and rows

| Token | px | Class | Element |
| --- | --- | --- | --- |
| `row.padding` | 12 12 12 14 | `py-row pr-row-right pl-row-left` | Split list row |
| `row.gap` | 12 | `gap-row` | Plugin tile → text |
| `row.line-gap` | 2 | `gap-row-line` | Name row → description |
| `row.tags-gap` | 6 | `gap-row-tags` | Between the sets on a row |
| `row.tags-top` | 4 | `pt-row-tags-top` | Above the line of sets, besides `row.line-gap` |
| `row.tag-max-width` | 130 | `max-w-row-tag` | A set on a row that shows several; one alone takes the line |
| `row.inline-gap` | 8 | `gap-row-inline` | Name → pills → chips |
| `row.spacing` | 2 | `gap-rows`, `pt-rows` | Between rows; `pt-rows` on a row of the Skills list, which places each row itself |
| `row.off` | 50% | `opacity-row-off` | Opacity of a row in no agent client, and of a disabled plugin's row on Plugins: washed out, unless the skill has an error |
| `group.padding` | 4 14 8 | `pt-group-top px-group pb-group-bottom` | Group header |
| `group.spacing` | 16 | `pt-group-spacing` | Above each group but the first, outside its pinned header |
| `group.header-height` | 30 | `min-h-group-header`, `top-group-header` | Least height of a group header; a plugin's header pins this far down, under its group's |
| `group.gap` | 8 | `gap-group` | Label → count |
| `subgroup.padding` | 6 14 | `py-subgroup-y px-subgroup-x` | A section toggle: a plugin's header under Plugins, a source's header in the Update skills dialog |
| `subgroup.spacing` | 8 | `pt-subgroup-top` | Above a plugin's header, but the first in its group |
| `subgroup.indent` | 20 | `pl-subgroup-indent` | Left inset of one level of nesting under a section toggle: a group's rows and plugin headers in the Skills list, and a source's rows in the Update skills dialog |
| `subgroup.nested` | 40 | `pl-subgroup-nested` | Left inset of two levels of nesting: a plugin's rows |
| `table.header-height` | 40 | `h-table-header` | Sticky header (servers, agents) |
| `table.row-padding` | 16 | `p-table-row` | Server rows, agents |
| `table.col-gap` | 24 | `gap-x-table-col` |  |
| `server.columns` | 1fr 170 130 120 | `grid-cols-server` | The columns of the server header row and rows: MCP · Transport · Tools · Agents |
| `agents.columns` | 1.9fr 72 72 72 1.1fr (at least 92) 1.1fr (at least 108) 76 | `grid-cols-agent` | The columns of the Agents table |
| `agents.option-columns` | 1.5fr 1fr 150 32 | `grid-cols-agent-option` | The columns of an agent's options |
| `agents.change-columns` | 1fr 150 104 84 | `grid-cols-agent-change` | The columns of an agent's history |
| `agents.skill-columns` | 1fr 1.6fr 0.8fr | `grid-cols-agent-skill` | The columns of an agent's skills |
| `agents.server-columns` | 1fr 110 130 | `grid-cols-agent-server` | The columns of an agent's MCP servers |
| `agents.plugin-columns` | 1.2fr 1fr 110 | `grid-cols-agent-plugin` | The columns of an agent's plugins |
| `agents.option-change-columns` | 1fr 150 104 84 | `grid-cols-agent-option-change` | The columns of one option's changes |
| `agents.search-width` | 260 | `w-agent-search` | Search field over an agent's options |
| `agents.view-width` | 220 | `w-agent-view` | Changed and All beside it |
| `agents.placement-width` | 170 | `w-agent-placement` | Symlink and Copy |
| `agents.name-width` | 130 | `w-agent-name` | An agent's name in the list of agents that read the universal instructions |

### Buttons, pills, controls

| Token | px | Class | Element |
| --- | --- | --- | --- |
| `button.primary-height` | 38–40 |  |  |
| `button.primary-padding-x` | 20 | `px-button-primary` |  |
| `button.secondary-height` | 34–38 |  | 34 in the detail pane, 36–38 elsewhere |
| `button.secondary-padding-x` | 14–16 |  |  |
| `button.ghost-height` | 28–36 |  |  |
| `button.ghost-padding-x` | 12–16 |  |  |
| `button.icon-size` | 24–38 |  | Square icon buttons |
| `button.gap` | 8 | `gap-button` | Between sibling buttons (6 in the detail action row) |
| `button.icon-gap` | 7–8 |  | Icon → label inside a button |
| `pill.height` | 18–22 |  | 20 in list rows, 22 in the detail header |
| `pill.padding-x` | 7–10 |  |  |
| `switch.size` | 36 22 | `w-switch h-switch` | Track w h |
| `switch.padding` | 3 | `p-switch` |  |
| `switch.knob` | 16 | `size-switch-knob` |  |
| `switch.compact-size` | 30 18 | `w-switch-compact h-switch-compact` | Inside agent client toggle rows |
| `switch.compact-knob` | 14 | `size-switch-compact-knob` |  |
| `checkbox.size` | 16 | `size-checkbox` |  |
| `segmented.padding` | 2–3 |  | Track padding |
| `segmented.gap` | 2 | `gap-segmented` |  |
| `segmented.height` | 24–28 |  | Segment |
| `segmented.padding-x` | 10–12 |  |  |
| `filter.height` | 30 | `h-filter` | Filter button and agent client chip |
| `tabs.list-height` | 36 | `h-tabs-list` | Track of the tabs |
| `tabs.list-padding` | 3 | `p-tabs-list` | Track around the tabs |
| `tabs.gap` | 12 | `gap-tabs` | Tabs → the active tab's content |
| `filter.badge` | 16 | `size-filter-badge` | Count badge |
| `agent-toggle.height` | 30 | `h-agent-toggle` | Agent client toggle row |
| `agent-toggle.padding` | 8 | `px-agent-toggle` |  |
| `agent-toggle.gap` | 8 | `gap-agent-toggle` | Logo → name → switch |
| `logo.overlap` | −6 to −8 |  | Negative margin between stacked logos |
| `logo.ring` | 2 | `ring-logo` | Ring width |
| `logo.padding` | 3–5 |  | Inner padding by size (3 at 20px, 4 at 24–26, 5 at 28) |
| `logo.padding-sm` | 3 | `p-logo-sm` | 16 and 20px logos |
| `logo.padding-lg` | 5 | `p-logo-lg` | 28px logos; a 24px logo takes the `1` spacing step (4px) |
| `logo.padding-xl` | 8 | `p-logo-xl` | 44px logos |

### Inputs

| Token | px | Class | Element |
| --- | --- | --- | --- |
| `input.height` | 42 | `h-input` | Dialog and settings inputs |
| `input.padding-x` | 14 | `px-input` |  |
| `input.search-height` | 36 | `h-input-search` | List search field |
| `input.search-padding` | 0 14 0 34 | `py-0 pr-input-search-right pl-input-search-left` | Room for the icon |
| `input.label-gap` | 8 | `gap-input-label` | Label → field |
| `input.textarea-height` | 88 | `h-textarea` | Create dialog description |
| `input.inline-height` | 30 | `h-7.5` | An option's value on the Agents page |
| `add-search.height` | 40 | `h-add-search` | Search field of the Sources screen, across the page |
| `eval-form.max-width` | 720 | `max-w-eval-form` | The New eval form |
| `eval-side.width` | 150 | `w-eval-side` | A side's column in the tables of an eval |
| `eval-graph.height` | 96 | `h-eval-graph` | The graph of the Runs popover |

### Cards, banners, tiles

| Token | px | Class | Element |
| --- | --- | --- | --- |
| `card.padding` | 16–18 |  | Inbox card |
| `card.gap` | 12 | `gap-card` | Between Inbox cards |
| `card.header-gap` | 14 | `gap-card-header` | Icon tile → text → actions |
| `card.tile` | 34 | `size-card-tile` | Icon tile |
| `drop.tile` | 64 | `size-drop-tile` | The drop overlay's icon tile |
| `card.row-padding` | 10 0 | `py-card-row px-0` | Sub-rows inside the App card |
| `banner.padding` | 14 16 14 14 | `py-banner pr-banner-right pl-banner` |  |
| `banner.gap` | 14 | `gap-banner` | Tile → text → actions |
| `banner.text-width` | 240 | `min-w-banner-text basis-banner-text` | The narrowest an alert banner's text gets; narrower, its buttons wrap under it |
| `banner.tile` | 32–34 |  |  |
| `banner.text-gap` | 3 | `gap-banner-text` | Title → text |
| `agent.logo` | 44 | `size-agent-logo` | The logo beside an agent's name in its sheet |
| `plugin.tile` | 40 | `size-plugin-tile` | Plugin icon or monogram tile in the detail pane |
| `plugin.row-tile` | 28 | `size-plugin-row-tile` | Plugin icon or monogram tile in a Plugins list row |
| `plugin-details.gap` | 12 40 | `gap-y-plugin-details-y gap-x-plugin-details` | Between the details under a plugin's name (row, column) |
| `plugin.name-col` | 200 | `w-plugin-name-col` | The name column of a plugin's Skills, MCPs and Hooks tables |
| `add-card.spacing` | 6 | `pt-add-card` | Between the skills' cards of the Sources list: on each card after the first of its source, which the list places itself |
| `source-card.rows` | 1fr, 0fr | `grid-rows-source-card`, `grid-rows-source-card-folded` | The source card's one grid row, shown and folded while a search shows, so its height can move |

### Overlays

| Token | px | Class | Element |
| --- | --- | --- | --- |
| `dialog.width` | 480 | `w-dialog` |  |
| `dialog.cta-min-width` | 120 | `min-w-dialog-cta` | A dialog's one button whose label changes with its run (Button size `dialog-cta`), such as Import, then Done: wider than each of its labels, so it keeps its width |
| `dialog.padding` | 32 | `p-dialog` |  |
| `dialog.gap` | 22 | `gap-dialog` | Between dialog blocks |
| `dialog.window-inset` | 32 | `inset-dialog-window`; part of `dialog.max-height` | The least gap between a dialog and the window's top and bottom; a `fullscreen` dialog's gap to every window edge, such as the merge dialog |
| `dialog.max-height` | the window's height, less `dialog.window-inset` above and below | `max-h-dialog` | A block of the dialog that scrolls, such as the Remove dialog's agents, gives up the room; the rest stays |
| `popover.width` | 360 | `w-popover`, `min-w-popover` | Filter popover: room for three choice pills in a row; the least width of a popover that fits its content |
| `popover.padding` | 8–14 |  | 8 for row lists, 14 for grouped content |
| `popover.gap` | 16 | `gap-popover` | Between groups |
| `popover.row-height` | 32–34 |  |  |
| `popover.offset` | 8 | none: a number passed to the popover's `sideOffset` | Gap from its anchor |
| `popover.window-inset` | 10 | none: a number passed to the popover's, hover card's and menu's `collisionPadding` | The least gap between the popover, hover card or menu and the window's edges |
| `popover.max-height` | the room from its anchor to the window's edge, less `popover.window-inset` | `max-h-popover` | Radix measures it, so it is a utility in `tokens.css` with no theme value; the popover scrolls past it |
| `popover.max-width` | the room the window has across, less `popover.window-inset` on each side | `max-w-popover` | Radix measures it, so it is a utility in `tokens.css` with no theme value; a popover that fits its content (`width="fit"`, the sync popover) widens up to it |
| `popover.origin` | the point of the popover nearest its anchor | `origin-popover` | Radix measures it, so it is a utility in `tokens.css` with no theme value; the popover zooms in and out from it |
| `menu.min-width` | 240 | `min-w-menu` | Menu |
| `menu.max-height` | the room from its trigger to the window's edge, less `popover.window-inset` | `max-h-menu` | Radix measures it, so it is a utility in `tokens.css` with no theme value; the menu scrolls past it |
| `menu.max-width` | the window's width, less `popover.window-inset` on each side | `max-w-menu` | Radix measures it, so it is a utility in `tokens.css` with no theme value; a long path wraps |
| `menu.padding` | 6 | `p-menu` | Around the menu's rows |
| `menu.offset` | 4 | none: a number passed to the menu's `sideOffset` | Gap from its trigger |
| `tooltip.offset` | 6 | none: a number passed to the tooltip's `sideOffset` | Gap from its trigger |
| `tooltip.title-delay` | 2000 ms | none: a number passed to the tooltip's `delayDuration` | A section toggle's caption tooltip, such as a source group's URL |
| `spinner.delay` | 200 ms | none: a number in `useSlow` (`src/lib/use-slow.ts`) | How long a change of a set runs before its `Spinner` shows |
| `hover-card.max-height` | the room from its trigger to the window's edge, less `popover.window-inset` | `max-h-hover-card` | Radix measures it, so it is a utility in `tokens.css` with no theme value; the hover card scrolls past it |
| `tooltip.text-max-width` | 280 | `max-w-tooltip-text` | A tooltip that explains a term (`size="text"`); past it the sentence wraps |
| `sheet.width` | the width the user dragged the sheet to, else 1120 | `w-sheet-dragged` | Every sheet: History, What's new and Activity log. The drag sets the variable on the sheet, so it is a utility in `tokens.css` that falls back to the theme value `--width-sheet` |
| `sheet.beside-width` | the width the user dragged the sheet to, else 65% of the window | `w-sheet-beside-dragged` | A sheet beside the page, the same way, with `--width-sheet-beside` |
| `sheet.min-width` | 420 | `min-w-sheet` | The narrowest a sheet drags to |
| `sheet.max-width` | 90% of the window | `max-w-sheet` | The widest a sheet drags to, and opens at in a narrow window |
| `sheet.handle-width` | 8 | `w-sheet-handle` | The drag handle on a sheet's left edge |
| `sheet.inset` | 10 | `top-sheet right-sheet bottom-sheet` | From top/right/bottom |
| `sheet.slide` | its width + `sheet.inset` | `slide-in-from-right-sheet slide-out-to-right-sheet` | How far a sheet slides in and out (§8) |
| `sheet.padding` | 28 32 | `py-sheet-y px-sheet` |  |
| `palette.width` | 640 | `w-palette` |  |
| `palette.input-height` | 60 | `h-palette-input` |  |
| `palette.top` | 112 | `top-palette` | From the window top |
| `palette.list-max-height` | 420 | `max-h-palette-list` | Palette result list |
| `adopt.list-max-height` | 420 | `max-h-adopt-list` | The adopt dialog's list of skills: it grows with its rows, so a reason under a skill shows whole, and scrolls past this |
| `progress.height` | 6 | `h-progress` | The progress bar (§6 "Progress bar") |
| `progress.value` | how far the bar is, 0 to 1, which it sets on itself | `w-progress-value` | The bar's fill. It changes with each step of the run, so it is a utility in `tokens.css` with no theme value |
| `agent-picker.list-max-height` | 320 | `max-h-agent-picker-list` | The agent picker's list; it scrolls past it |
| `add-skill.list-max-height` | 264 | `max-h-add-skill-list` | The Add skill dialog's lists of skills found and of agents; they scroll past it |
| `add-skill.search-width` | 224 | `w-add-skill-search` | The search field beside the Add skill dialog's select-all row |
| `update-skills.list-max-height` | 400 | `max-h-update-skills-list` | The Update skills dialog's list of skills; it scrolls past it |
| `filter-tags.width` | 264 | `w-filter-tags` | The agent filter chip's panel of tags: from the chip to the sort toggle's right edge |
| `filter-tags.max-height` | 112 | `max-h-filter-tags` | The tags in that panel: three rows and half of a fourth, cut through its names at the panel's bottom edge; they scroll past it |
| `agent-list.max-height` | 240 | `max-h-agent-list` | The list of agents in an agent list card, running to the card's top and bottom edges; it scrolls past it |
| `set-picker.list-max-height` | 272 | `max-h-set-picker-list` | The set picker's list; it scrolls past it |
| `eval-skills.max-height` | 320 | `max-h-eval-skills` | The skills of the New eval form's picker; they scroll past it |
| `set-choices.max-height` | 112 | `max-h-set-choices` | The sets of the Create skill dialog; they scroll past it |
| `set-choice.max-width` | 200 | `max-w-set-choice` | A set's name there |
| `drag-card.width` | 200 | `w-drag-card` | A card of the stack at the pointer while several skills are dragged |
| `drag-card.max-width` | 260 | `max-w-drag-card` | The card of a single dragged skill, else as wide as its name |
| `key-hint.padding` | 3 8 | `py-key-hint-y px-key-hint` | Key hint (`esc`, `⌘K`) |
| `key-hint.gap` | 2 | `gap-key-hint` | Between the keys of a combination (`⌘` `K`) |
| `toast.offset` | 24 | none: `--inset-toast`, passed to Sonner's `offset` in `Toaster` (`src/components/ui/sonner.tsx`) | Below the title bar (`shell.titlebar-height` + `toast.offset` from the top edge) and from the right edge |
| `floating-bar.offset` | 24 | `bottom-floating-bar` | From the bottom edge |
| `floating-bar.height` | 56 | `h-floating-bar` |  |
| `notification.width` | 340 | `src/styles/index.css` | A notification (§6 "Notification") |
| `notification.offset` | 60 24 | `NotificationToaster` | From the window's bottom and left edges |

### Code, diff, timeline, startup

| Token | px | Class | Element |
| --- | --- | --- | --- |
| `code.padding-y` | 14 | `py-code` | Pane top/bottom |
| `code.gutter` | 48 12 | `grid-cols-code` (with the text column) | Line-number and marker columns |
| `code.gap` | 12 | `gap-x-code` | Between gutter and text |
| `code.max-height` | 340 | `max-h-code` | The pane scrolls past it |
| `code.min-height` | 200 | none: part of `file.open-min-height` | The least height a long patch's pane in What's new gives up to |
| `file.open-min-height` | `file-row.height` + `code.min-height` + 2 | `min-h-file-open` | An open file's block in What's new: its row, its pane and its borders |
| `code.height` | 340 | `h-code` | The SKILL.md pane while the files are read, at the pane's full height |
| `code.loading-blur` | 8 | `blur-code-loading` | The stand-in SKILL.md under the spinner while the files are read |
| `shell.panel-loading-blur` | 12 | `backdrop-blur-panel-loading` | The frosted pane over the kept inventory while the startup checks run (§8) |
| `drop.blur` | 8 | `backdrop-blur-drop` | The app under the drop overlay (§6 "Drop overlay") |
| `file-row.height` | 44 | `h-file-row` | File tree row |
| `file-row.padding-x` | 16 | `px-file-row`, `right-file-row` for the control at the row's end |  |
| `hunk.gap` | 12 | `gap-hunk` | Between hunk blocks |
| `hunk.header-padding` | 8 8 8 16 | `py-hunk-header pr-hunk-header pl-hunk-header-left` |  |
| `hunk.pane-margin` | 4 8 | `my-hunk-pane-y mx-hunk-pane` | Around the two panes |
| `diff.segment` | 56 4 | `w-diff-segment h-diff-segment` | Progress segment w h |
| `diff.segment-gap` | 4 | `gap-diff-segment` |  |
| `timeline.line` | 20 | `h-timeline-line` | The box the chevron is centred in: the line height of `type.timeline-entry` |
| `timeline.indent` | 22 | `pl-timeline-indent` | The meta line and files of a History sheet entry, past its chevron: the `xs` icon (14) plus `button.icon-gap` (8) |
| `timeline.entry-gap` | 16–20 |  | Bottom padding per entry |
| `log.time-width` | 8ch | `w-log-time` | Time column of an activity log line, which a line of output leaves empty |
| `check.column-width` | 392 | `w-check-column` | Startup column, centred in the window, everything at its left edge: as wide as its widest usual line, the CLI's path, so the block looks centred |
| `check.block-gap` | 36 | `gap-check-block` | Logo/title → checks → actions |
| `check.row-gap` | 22 | `gap-check-row` | Between checks |
| `check.details-min-height` | 1 or 2 detail lines | `min-h-check-details-1`, `min-h-check-details-2` | Room a check keeps under its label while it runs (`reservedLines`) |
| `check.mark` | 20 | `size-check-mark` | Status circle |
| `check.mark-gap` | 14 | `gap-check-mark` | Mark → text |
| `merge.columns` | 48 1fr 48 1fr | `grid-cols-merge` | The merge dialog's rows: local number and text, remote number and text |
| `merge.side-columns` | 48 1fr | `grid-cols-merge-side` | One side alone, when the other has no text |
| `merge.rail-width` | 240 | `w-merge-rail` | The merge dialog's list of files |

## 5. Radii

Radii are scoped the same way. Same-named steps across elements are independent.

| Token | px | Element |
| --- | --- | --- |
| `button.radius` | 10 | All buttons, the filter chip, source pills, choice pills |
| `button.icon-radius` | 6 or 50% | Small icon buttons |
| `pill.radius` | 6 | Status pills, version pill, the tags of the filter chip's panel |
| `switch.radius` | 9999 | Track and knob |
| `checkbox.radius` | 50% | Popover checkbox |
| `segmented.radius` | 10 | Track |
| `segmented.segment-radius` | 8 | A segment |
| `tabs.list-radius` | 10 | Track of the tabs |
| `tabs.trigger-radius` | 8 | A tab |
| `logo.radius` | 50% | Agent client logo |
| `logo.toggle-radius` | 9999 | The ring of a logo toggle |
| `progress.radius` | 9999 | Progress bar |
| `slider.radius` | 9999 | The slider's track |
| `slider.thumb-radius` | 50% | The slider's thumb |
| `agent-picker.row-radius` | 10 | Row of the agent picker |
| `add-skill.row-radius` | 10 | Skill row of the Add skill dialog |
| `update-skills.row-radius` | 10 | Skill row of the Update skills dialog |
| `shell.nav-radius` | 10 | Nav item |
| `set.dot-radius` | 50% | A set's dot |
| `drag-card.radius` | 10 | A card of the stack at the pointer while skills are dragged |
| `shell.logo-radius` | 8 | Sidebar product mark |
| `shell.status-radius` | 10 | Publish status |
| `shell.status-dot-radius` | 50% | The publish status dot (`rounded-shell-status-dot`) |
| `shell.command-radius` | 10 | Command field |
| `shell.panel-radius` | 14 | Main panel |
| `input.radius` | 10 | Inputs and search fields |
| `textarea.radius` | 12 | Text area |
| `row.radius` | 12 | Split list rows |
| `table.row-radius` | 14 | Server rows |
| `popover.row-radius` | 10 | Popover rows, Reset button |
| `menu.radius` | 12 | Menu |
| `menu.row-radius` | 8 | Menu rows |
| `card.radius` | 18 | Inbox cards, review file cards, Settings cards |
| `card.tile-radius` | 10 | Icon tile |
| `file-card.radius` | 16 | File tree card |
| `banner.radius` | 18 |  |
| `add-card.radius` | 16 | A skill's card on the Sources list, and its row's focus outline |
| `round-check.radius` | 50% | Hit area and focus outline of a round check |
| `source-card.radius` | 18 | Card of the open source on Sources |
| `hunk.radius` | 14 | Hunk block |
| `hunk.pane-radius` | 10 | Yours / theirs panes (outer corners only) |
| `diff.segment-radius` | 4 | Progress segment |
| `merge.frame-radius` | 12 | The merge dialog's frame of files and versions |
| `merge.dot-radius` | 50% | A file's dot and a side's dot in the merge dialog |
| `popover.radius` | 16 |  |
| `dialog.radius` | 24 |  |
| `drop.tile-radius` | 18 | The drop overlay's icon tile |
| `sheet.radius` | 20 |  |
| `log.output-radius` | 10 | The activity log's block of lines |
| `palette.radius` | 20 |  |
| `palette.row-radius` | 12 | Palette rows |
| `key-hint.radius` | 6 | Key hint |
| `toast.radius` | 12 | Sonner's `--border-radius` |
| `floating-bar.radius` | 16 |  |
| `check.mark-radius` | 50% | Startup status circle |
| `check.hint-radius` | 8 | Startup check hint callout (`tone.danger` for a failure, `tone.attention` for a warning: bg + 1px border) |
| `startup.logo-radius` | 12 | Product mark on the startup layer |
| `tooltip.radius` | 8 | Tooltip |
| `markdown.code-radius` | 4 | A code span in inline Markdown |

## 6. Components

Each entry gives a component's structure, tokens and states, and the reason for a choice that is not obvious. What a component says, and which command a control runs, is in its code.

A control that runs a command is pending from the command until the inventory that follows it arrives: `aria-busy`, a `Spinner` in or beside it, and no input. A button whose `Spinner` goes inside it is a morph button (§6 "Buttons"), so it widens and narrows for the spinner instead of jumping. It keeps the state the last inventory reported, so the screen never shows the outcome ahead of the CLI. Everything the command ends with shows in the frame that inventory does: the lists change, the control is no longer pending, the toast appears, the dialog closes and the new or renamed skill is selected. A change of a set ends almost at once, so its controls show their `Spinner` only after `spinner.delay`. An action that runs several commands changes the screen once, in the frame of the inventory that follows its last command; until then only its own progress shows, such as the rim of the action bar.

Finder in this file means the platform's file manager. `src/lib/reveal.ts` names it for the platform `src/lib/platform.ts` reads; a screen never checks the platform itself.

### Values

The value of a label/value pair (a `<dd>`: the skill's Details, Settings › Storage) is selectable, so it can be copied; its label is not. A value that is a link (`src/components/selectable-link.tsx`) opens on a click, while a drag across it selects its text and opens nothing.

### Buttons (height / padding / colours)

- **Primary** – `button.primary-height` / 0 `button.primary-padding-x` / `button.primary-bg`, `button.primary-text`, 600; hover `button.primary-hover`. Disabled: `opacity:.3` and inert, never a grey fill.
- **Secondary** – `button.secondary-height` / 0 `button.secondary-padding-x` / `button.secondary-bg`, `button.secondary-text`, 500; hover `button.secondary-hover`.
- **Ghost** – `button.ghost-height` / 0 `button.ghost-padding-x` / `button.ghost-bg`, `button.ghost-text` (or `text.muted`); hover `button.ghost-hover`, `text.primary`.
- **Small, wrapping** – for a label that may wrap, such as Show all under History: at least 34 high, 6 `button.ghost-padding-x`, left-aligned; the label wraps in `timeline.line` lines and the button grows with them, never clipped or scrolled.
- **Plain, inline** – no fill, no padding, no radius, as tall as its text; `button.ghost-text`, hover `text.primary`. For a line of text that expands, such as an entry of the History sheet; small (`sm`) with its padding, a toast's action (§6 "Toast action").
- **Accent, inline** – the plain inline shape in `accent.primary`, 500, hover `accent.primary-hover`. Only for the call to action at the end of a list's group header, such as Import all, so it sits apart from the plain inline buttons, and for See more at the end of a long description in the detail pane.
- **Group label, inline** – the plain inline shape in `group.label`, 500, hover `text.primary`. Only for an action a list's group header shows on hover, such as View source, so it reads as part of the header.
- **Link, inline** – the plain inline shape in `text.secondary`, 500, hover `text.primary` and underlined. Only for a link-like action inside a line of text that opens something, such as See changes on a row of the Update skills dialog.
- **Danger** – ghost in `button.danger-text` on `button.danger-bg`; hover `button.danger-hover`. For the confirm of a dialog.
- **Quiet danger** – secondary at rest; hover `button.danger-text` on `button.danger-hover`. For a button that opens such a dialog, such as Remove.
- **Icon** – `button.icon-size` square, `button.radius` or `button.icon-radius`, `button.ghost-bg`; hover `button.ghost-hover`.
- **Morph button** – a button that turns into another (`MorphButton`, `src/components/morph-button.tsx`, on `useMorph` in `src/lib/use-morph.ts`, which the title bar's app update pill uses too): when the state it shows changes, its width and colours ease from the old look to the new over `.2s`, ease-out, instead of jumping. The new label shows at once, clipped while the width catches up; a change in the middle of an ease starts from where it is. Reduced motion changes at once. For a button whose label, spinner or variant follows a state, such as the App section's update button (§6 "Settings") and a pending button whose spinner goes inside it (§6).
- **Filter row** – the controls of a list's filter row (§2.2 "Filter row"), `Button` variants: the Filter button (`filter`, `filter.height` / 12 / `filter.bg`, `filter.text`, 500; hover `text.primary`; `filter-active` with `filter.active-bg`, `filter.active-text` while a filter is applied, its count a `Badge`, §6 "Pills (status)"); the sort toggle (`filter-toggle`, 28 / 8) and the expand toggle (`filter-toggle`, a 28 square) in `filter.sort-text` on `button.ghost-bg`, hover `button.ghost-hover`, `text.primary`, disabled at 50% like a pending segmented control; a filter chip's cross (`filter-chip`, a 22 square inside the chip, no fill of its own, hover `filter.chip-hover`, `text.primary`).
- **Toast action** – the app's small plain button (Undo, Retry, Cancel), in place of Sonner's: no fill, `button.ghost-text`, hover `text.primary`. It is never the toast's tint, so it does not read as a CTA. A toast's Dismiss stays Sonner's corner close button: app buttons are for actions.

Every button but the inline ones and a filter chip's cross has a resting fill with the button radius, so it reads as a button on every surface. The fills keep three levels: primary (accent), secondary (solid grey), ghost (the quietest). Ghost and danger fills are light tints rather than solid greys, so they hold on the page, cards, toned banners, dialogs, sheets, popovers and toasts alike.

Two buttons side by side: `button.gap`, primary on the right.

### Run button

A primary button whose command can be stopped, such as Add on the Add skills bar (`src/components/run-button.tsx`). Disabled, when there is nothing to run, it dims like a primary button. While its command runs it keeps its size: its label stays in place but hidden, under a `sm` `Spinner` in `button.primary-text`, and pointing at it or focusing it swaps the spinner for Stop; a click stops the command. The pointer that clicked it shows Stop only after it leaves and comes back, so a click shows the spinner first. It is always as wide as the wider of its label and Stop, so neither the start nor a hover moves it. While it runs it is `aria-busy` and named by what a click does, such as Stop adding.

### Stop pill

A source pill whose command runs, such as a source being added (`src/components/stop-pill.tsx`): `source-pill.bg`, `button.radius`, `type.button-sm` `text.secondary`, a `sm` `Spinner` before its label. Pointing at it or focusing it swaps the spinner for an `xs` cross in the same cell, so nothing moves; a click stops the command. It is `aria-busy` and named by what a click does, such as Stop adding acme/skills.

### Pills (status)

shadcn's Badge (`src/components/ui/badge.tsx`); a pill that is a button is `BadgeButton`, the Badge on a `<button>`. Height `pill.height`, padding 0 `pill.padding-x`, `pill.radius`, `type.pill`; a plugin's version takes `type.version-pill`. The same Badge draws the Filter button's round count badge (`filter-count`: `filter.badge`, `filter.badge-bg`), `type.key-hint` `on-accent`.

- Update: `pill.update-*`. A skill with an update to apply. The one pill a skill row carries.
- Disabled (plugin): `pill.disabled-*`.
- Version (plugin): `pill.version-*`.
- Fork: `pill.neutral-*`, hover `pill.neutral-hover`, "Forked as" and the fork's name. In the detail header of the original of a fork made under a new name, one per fork; it opens the fork.
- Update (sidebar): `pill.update-*`, hover `pill.update-hover`, 20 high, the `2xs` arrow-up icon then how many updates the app offers. §6 "Sidebar" places it.

An edited skill has a `PencilIcon` (`xs`) in `row.edited` right after its name on the row, titled Edited locally: one that holds edits its source lacks, the `modified` of its `state`, whatever its source. The last thing after the name and the Update pill is an `AlertTriangleIcon` (`xs`), when something is wrong with the skill: in `tone.danger.fg` when its banner (§6 "Banner (detail pane)") has tone `danger`, such as Folder missing, else in `tone.attention.fg`, when the banner has tone `attention` or an agent sees the skill beside another of the same name, the one each SKILL.md gives (Duplicate). Its accessible name and tooltip are the banner's title, Duplicate, or both. The banner tile keeps the circled `AlertIcon`. Nothing else puts a mark on the row: a fork and a skill of this machine say so in the detail pane.

### Switch

`switch.size`, `switch.padding`, `switch.radius`; round knob `switch.knob`. On: `switch.on-track`, `switch.on-knob`, knob at the end. Off: `switch.off-track`, `switch.off-knob`. Compact variant `switch.compact-size` (knob `switch.compact-knob`) inside agent client toggle rows. In a row with a label, the whole row is the hit target. Pending: disabled at 50% opacity with a `Spinner` beside it.

### Caption toggle

The heading of a detail pane section that collapses (`src/components/caption-toggle.tsx`), the trigger of a shadcn Collapsible: the caption in `type.caption` `text.primary`, its count in `type.technical-sm` `text.hint`, then a `2xs` chevron in `text.caption`, `group.gap` apart. Its 8px padding hangs out on the left, so the caption lines up with the pane's other captions. `row.radius`, `subgroup.hover` under the pointer. The chevron points down, and up while the section is open, with no transition.

### Agents (detail pane Agents)

A caption toggle (§6 "Caption toggle") with the count of agent clients that see the skill out of all of them, so the count matches the logos. It starts collapsed on every skill.

Collapsed, a line under the caption shows the logos of the clients that see the skill: 20px, `logo.overlap` apart, each overlapping the one before it. Bundled logos come before monograms; among the bundled logos, Universal's clients come first; each part runs by name. At most 30 logos; a "+n" in `type.technical-sm` `text.hint` stands for the rest, and its hover card lists them (§6 "Hover card"). In a narrow pane the logos wrap. Each logo names its client in a Tooltip and, pointed at, rises 4px above its neighbours, like an icon in the Dock; the box that takes the pointer stays in place. Nothing shows under the caption when no client sees the skill.

Open, the logos give way to a list in three columns, inset the same way: Universal first, then every other client by name, the same order on every skill whatever is on. The clients that read Universal's folder have no row of their own: Universal's row stands for them. Each is a toggle row (`src/components/agent-toggle.tsx`): one button, `agent-toggle.height`, `agent-toggle.padding`, `agent-toggle.gap`, `row.radius`; a 16px logo (Universal's first three clients, stacked), the name in `type.secondary`, a compact switch at the end.

| State | Look |
| --- | --- |
| Off | name in `text.muted` |
| On | name in `text.primary` |
| Hover | `subgroup.hover` |
| Pending | `cursor:wait`, a `Spinner` in place of the switch |
| Locked | 45% opacity, `cursor:not-allowed`; a click toasts the reason, with the Import action when importing the skill unlocks its rows |
| Displaced | on, with an `AlertTriangleIcon` (`xs`) in `tone.attention.fg` after the name; inert |
| Inert | the switch at 50% opacity, `cursor:default`, no hover fill; a click runs nothing, and the Tooltip (§6 "Tooltip") says why and how to change it. The row keeps focus, so the keyboard opens the Tooltip too |

The Universal row places the skill in Universal's folder, `~/.agents/skills`, or takes it out, as any other row does in its agent's folder; the skill stays in the library either way. The clients that read that folder see the skill while Universal's row is on, and their logos show under the caption then.

### Agent picker (Add skills bar)

The install targets in the floating bar of the Add skills screen are "Add to" in `type.secondary` `text.muted`, then round 28px logo toggles (`Toggle` `kind="logo"`), at most five, with the chosen ring (2px `accent.primary`, offset 2px) while chosen: Universal first, chosen or not, then the chosen ones, then the rest, in inventory order. Universal's logo is the logos of the first three clients that read its folder, stacked. The order is fixed when the bar appears and again when the agent picker closes, so a logo stays in place while it is toggled. The choice starts as every configuration that takes a placement, less those left out of the last install, which the app keeps in localStorage, so a new agent starts chosen (`src/screens/sources/agent-targets.tsx`). With more than six configurations that take a placement, a 28px secondary button "+n" (`Button` `size="target"`) comes last, n being how many it hides; with six or fewer, the bar shows them all. When chosen targets are among the hidden ones, n counts those instead, and the button has the chosen ring of the logos (`variant="secondary-chosen"`). Each logo shows the client's name in a Tooltip; Universal's shows a hover card (§6 "Hover card") instead, titled Universal, that lists every client that reads its folder, a 16px logo beside each name. The bar does not count the selected skills: its Add button does, and it is disabled while no target is chosen. While the install runs, Add is a Run button (§6 "Run button") and the install's progress runs on the bar's rim (§8 "Progress rim"); the bar shows no text for it.

The "+n" button opens the agent picker, a dialog (§6 "Dialog") titled by where the skills go, with no count. Its subtitle asks for the agents and words the skills as one or several. Then a search field (§6 "Inputs") that filters by name, then every configuration that takes a placement, Universal first, then by name, in a list that scrolls past `agent-picker.list-max-height`. A row has a 28px logo and the name in `type.body` `text.primary` over the configuration's path in `type.technical-sm` `text.caption`. Universal's logo is its first three clients' logos, stacked, and "+n" (§6 "Agent client logo chip"), whose hover lists the rest, and its checkbox names them all to a screen reader; the search finds Universal by its clients' names too. The row is the whole hit target, `agent-picker.row-radius`, hover `agent-picker.row-hover`, with the round checkbox (§6 "Checkbox (popover)") at the right; it toggles the same targets as the bar. The footer has a ghost Clear, which unchecks every target, and a primary Done, which closes the dialog. The search field has the focus when the dialog opens.

### Checkbox (popover)

shadcn's Checkbox (`src/components/ui/checkbox.tsx`). 16×16 round, inset ring 1.5px `checkbox.ring`; checked: `checkbox.checked-bg` fill, `checkbox.check` mark; mixed, for a box that stands for several of which some are checked: the same fill with a `checkbox.check` dash. In a dialog the same mark sits beside a `type.body` `text.primary` label, with a `type.secondary` `text.muted` line under it when the choice needs explaining. A row of the Filter popover's Agents is the label of its checkbox, so the whole row is the hit target and shows the focus ring.

### Radio group

One choice among a few (`src/components/ui/radio-group.tsx`): a column of rows `gap-2.5` apart, each the round mark of §6 "Checkbox (popover)", checked on the one chosen, then the label in `type.body` `text.primary`, `gap-2.5` between them. The whole row is the hit target, and the arrow keys move the choice.

### Segmented control

shadcn's Toggle Group (`src/components/ui/toggle-group.tsx`), one of: the segments are radios, Tab reaches the chosen one, the arrow keys move between them and Space or Enter chooses. One segment is always chosen: a click on the chosen one does nothing. Track `segmented.track-bg`, `segmented.track-border`, `segmented.radius`, `segmented.padding`, `segmented.gap`. Segments `segmented.height`, `segmented.segment-radius`, `type.segment`. The selected segment fills with its meaning colour (`segmented.*-selected`) and `on-accent`; the others are transparent in `segmented.text`.

A control whose command runs is pending like a switch (§6 "Switch"): disabled at 50% opacity, `aria-busy`, with a `Spinner` beside its label, until the inventory that follows arrives.

### Agent client logo chip

Round, `logo.bg`, inner padding by size (`logo.padding*`), the image contained. Sizes: 16 (filter chip), 20 (list rows, popover, collapsed Agents), 24 (server rows), 44 (an agent's sheet, alone, never in a stack). Stacked logos overlap by `logo.overlap` with a `logo.ring` ring in the parent's background. Every logo names its client on hover in the Tooltip (§6 "Tooltip"), which opens at once. A logo whose control already shows the name or carries its own Tooltip (a toggle row, a logo toggle) shows none.

- The logos are bundled (`src/assets/logos`) and never fetched. Each is the client's official mark as the vendor publishes it, never one drawn for the app.
- A logo is never dimmed or greyed. A client that is off says so in text and in the title, and a server row shows only the agents that have the server on.

- A stack that hides some clients ends with "+n" in `type.technical-sm` `text.hint`, 4px after the last logo (6px for 24 and 28px logos). Pointing at the stack opens an agent list card (`AgentListCard`): a hover card (§6 "Hover card") that lists every client, drawn and hidden, a 16px logo beside each name in `type.secondary` `text.primary`, in two columns that scroll past `agent-list.max-height`. The card is as wide as the list, at most `popover.width`, so the list sits 14px inside every edge: the first logo 14px from the top, the longest name 14px from the right. The list runs to the card's top and bottom edges: its 10px padding (plus the row's own 5px above its logo) sits inside the scroll, at its start and end, so a scrolled row is cut at the card's edge, and a row cut at the bottom says the list scrolls. Its logos then name no client in a Tooltip of their own. It opens below the stack, ending at its right edge; for a stack inside a menu, it opens beside the menu instead, so it covers none of the menu's rows. Like a tooltip, a hover card stacks over a menu.

### Agent filter chip

The chip after the Filter button echoes the agent filter (`FilterTagsChip`). One agent: its logo and name, with a cross that clears it. Several: at most three 16px logos and how many tags its panel has, such as "12 selected", with no cross. Pointing at the chip, or tabbing into it, opens a panel from the chip's own place, over the list and pushing nothing: the search field's surface (`input.bg`, 1px `input.border`) with `popover.radius` and `popover.shadow`, `filter-tags.width` wide. The same logos and count head it, and one tag per chosen agent follows, Universal first, then in the order they were chosen: a 24px pill in `filter.chip-bg`, the agent's 16px logo and name in `type.secondary` `text.secondary`, hover `filter.chip-hover` and `text.primary`. The tags start where the summary's logos do, 8 from the panel's edge. They wrap and scroll past `filter-tags.max-height`, and run to the panel's bottom edge with no padding below them, so a tag cut there says the list scrolls; their bottom padding comes only at the end of the scroll. A tag is a button that takes its agent off the filter; pointing at it or focusing it shows a cross over the end of its name, on a fade of the hover fill. The panel has no close control: it goes when the pointer or the focus leaves it.

### Agent client logo chip, monogram

A client with no bundled logo shows two letters of its name, drawn as an image like every other logo: the initials of its first two words when the name has more than one (words split at spaces, hyphens and underscores), or its first letter and the next for one word. They are semibold, on a round tint that fills the logo's box with no padding: `monogram.N.bg` behind, `monogram.N.text` for the letters, read from the tokens as the page has them, where N comes from a hash of the name, so a client keeps its hue everywhere and on every launch. Ten hues tell more clients apart than one white tile with a letter did, and the dark tint sits with the app's surfaces where a white tile would glare.

### Sets

A set is its dot and its name wherever it shows (`src/components/set-tag.tsx`): the dot is 6px in a pill, 8 in the sidebar and a picker, 12 as a swatch and by the title of an open set. The name alone tells one set from another, so the colour is never the only sign. Of a disabled set's dot only a 1px ring is left, in the set's colour, and its name is in `set.off-text`, wherever it shows; so is its count in the sidebar, where the name brightens when pointed at, as any nav item.

- **On a row**, among every skill: one line of pills under the description (`pill.neutral-*`, `pill.radius`, 20 high, `type.row-desc`), at most three sets, then "+n" with the rest in its tooltip. A click on a pill selects the skill, as anywhere on the row. A row in no set has no such line. The pills are not washed out with their row (`row.off`): each shows whether its set is disabled. Inside an open set no row shows its sets.
- **In the detail pane**: the same pills, 22 high, each of which opens its set, between the name and the notices, with a 10px `CloseIcon` that lies over the dot, on the pill's own fill, while the pill is pointed at or the cross has the focus, so nothing moves; it takes the skill out of the set. Then a ghost icon button as tall that opens the picker; with no set, a ghost button with a label.
- **The picker** (`src/screens/skills/set-picker.tsx`): a popover with 8px padding, a list search field, a checkbox row per set and, for a name no set has, a row that makes it. A row whose command runs longer than `spinner.delay` ends with a `Spinner`.
- **Disable or Enable**: a small secondary morph button before the menu's while a set is open, Disable itself disabled when no agent has a library skill of the set. While its command runs longer than `spinner.delay`, the menu button beside it shows a `Spinner`, so the title keeps its width.
- **The menu of a set**, under a `MoreIcon` button in the place of the Skills header's actions while the set is open, and on a right-click on the set in the sidebar: Rename, Disable set or Enable set, the ten colours as a radio group of swatches in one row, the set's ringed, and Delete in `tone.danger.fg`. Delete asks nothing, since no skill goes and the toast has Undo.

**Dragging.** A row drags its skill, a picked row every picked one, and a group's or plugin's header the skills listed under it, onto a set in the sidebar or onto New set. A press is a drag once the pointer has moved 6px, so a click still selects. A card with the skill's name follows the pointer, on the menu's surface; several skills are a stack of cards, the pressed one on top, two more showing under it and the count in a pill at its corner (`src/screens/skills/drag-stack.tsx`, §8 "Drag stack"). The item under it takes `shell.nav-drop-bg` and `shell.nav-drop-border`, and the list of sets scrolls while the pointer is at its top or bottom edge. Escape gives up. The screens take no pointer meanwhile, so nothing tints or opens under a drag, and a move of the pointer renders nothing but the two items the target leaves and enters. The picker does the same without dragging.

**Several at once.** The list picks rows as the system's own lists do (`src/lib/multi-select.ts`, which any list can use). Cmd on macOS or Ctrl on Linux with a click picks a row, or drops it again. Shift with a click picks every row from the last one clicked, and Cmd or Ctrl with Shift adds that range to the picks. Cmd or Ctrl held while the pointer is pressed and moved picks every row it goes over, and the list scrolls at its edges (`src/lib/sweep.ts`); without the key the same press drags. The first pick takes the skill the user opened with it. A drag or a right-click of a picked row is for every picked one. While any is picked, `row.selected-bg` marks the picked rows alone. A click without a key, or j, k or an arrow, opens a skill and clears the picks, and so does opening another set.

### Sort and expand toggles

Sort toggle, at the right end of the filter row: the list always sorts by name within each group, whatever the state, and the toggle always shows it in `filter.sort-text` on `button.ghost-bg`, so it never reads as unselected. A-Z with the arrow at first; each click flips between A-Z and Z-A (the arrow turned). Disabled skills sort with the rest and read as washed out.

Expand toggle, just before the sort toggle: a 28px icon button in `filter.sort-text` on `button.ghost-bg`, like the sort toggle, with its name in a tooltip. It opens or closes every section of the list at once, groups and plugins' subgroups alike. Collapse all (two chevrons pointing together) while any group is open: it collapses every group to its header, and the detail pane keeps the selected skill. Expand all (two chevrons pointing apart) while all are collapsed: it opens every group and every plugin's subgroup the filters list. Disabled while the filters list no skill.

### Group header (lists)

Every group's header is a section toggle (`src/components/section-toggle.tsx`, `level="group"`), the trigger of a shadcn Collapsible (`src/components/ui/collapsible.tsx`) that holds the group, like a plugin's below but with `group.padding` and the group's colours: `type.caption` in `group.label`, on the Default source's group the neutral pill Default (`Badge`), the count in `group.count`, then a `2xs` chevron in `text.caption` that points down, and up while the group is open. A click collapses or expands the group's rows (`aria-expanded`, with `aria-controls` naming the rows); a collapsed group keeps its header and count, and j/k skip its rows. Every group is open when the app starts, and the list keeps which are collapsed while another screen shows. A skill selected in a collapsed group, such as one another screen opens, opens its group. A source's group shows only the source's short form, so its label shows the source's full URL in a tooltip (§6 "Tooltip"), above the label and aligned to its start, after `tooltip.title-delay`. `group.padding`, with `group.spacing` above each group but the first, and at least `group.header-height` tall. A header can end with one control at its right edge: the Unmanaged group's Import all, an accent inline button (§6 "Buttons") in `type.button-sm`, as tall as its text, while the group holds a skill `skill import` can take. It opens the adopt dialog (§6 "Adopt dialog") for every such skill, whichever tool installed it, or none. A source's group ends with View source, a group label inline button (§6 "Buttons"), shown only while its header is pointed at or holds the focus, and keeping its space while hidden. It opens Sources with that source's pill open and no search. No header holds a control to open or close every section: the expand toggle in the filter row does that for the whole list.

Nesting: what a group holds is inset by `subgroup.indent`, so its text stands 20px further in than the group's caption, and a plugin's rows one level further (`subgroup.nested`). The inset alone says what is in a group: no line runs beside the rows, and none runs between them. Any other grouped list with section toggles uses the same pattern.

The Plugins group holds one subgroup per plugin, A to Z by the plugin's name; a plugin installed in several agent clients is one subgroup. Its header (`src/components/section-toggle.tsx`) is a flat, full-width row, not a button with a fill: `subgroup.padding`, `row.radius`, no fill at rest and `subgroup.hover` under the pointer; the plugin's name in `type.caption` `subgroup.label`, the count in `type.technical-sm` `subgroup.count`, then the chevron, `group.gap` apart. The plugin's marketplace sits at the header's right end in `type.technical-sm` `subgroup.source`, in the space the name and count leave: it truncates first when the column is narrow and disappears when no space is left, and its tooltip shows it in full. The plugin's name truncates only once the marketplace is gone. It tells apart two plugins of one name from two marketplaces, which are two subgroups. The version is left out: one subgroup can hold several agent clients' installs, each at its own version. It sits `subgroup.indent` in from its group's header, so its name lines up with the names of the skills in other groups. `subgroup.spacing` above each header but the first in its group, outside its pinned header. The plugin's rows are inset by `subgroup.nested`, so the rows read as inside its section; their hover and selected fill start at the inset. A click collapses or expands the plugin's rows (`aria-expanded`); the chevron points up while they show, with no transition. A collapsed subgroup keeps its header and count, and j/k skip its rows. Every subgroup is collapsed when the app starts, and the list keeps which are open while another screen shows. The subgroup of a skill that is selected while collapsed, such as one another screen opens, opens so the list shows the skill. Collapsing it again keeps it collapsed. Each row's place (`aria-posinset`, `aria-setsize`) is among its plugin's rows.

The section toggle also heads a source in the Update skills dialog (§6 "Update skills dialog"), with no count, and once its run ended, the skills skipped. There it can end with one control at its right end, `subgroup.padding` from the edge, beside the toggle and outside it, so a click on the control toggles nothing; the whole row then takes `subgroup.hover`.

### Alert

shadcn's Alert (`src/components/ui/alert.tsx`): `Alert` with its `tone` (`attention`, `danger`, `neutral`, `primary`, `yours`, and `card`, on `card.bg` with a 1px `card.border` and a `tone.neutral.fg` tile, for a notification), `AlertTile`, `AlertContent` holding `AlertTitle` and `AlertDescription`, and `AlertAction`. In its `banner` layout, a box: `banner.radius`, `banner.padding`, `tone.*.bg` with a 1px `tone.*.border`; a `banner.tile` icon tile in `tone.*.fg` (the `RefreshIcon` for an update, the `StethoscopeIcon` for the telemetry prompt, the `AlertIcon` otherwise); title `type.banner-title` `banner.title`, text `type.secondary` `banner.text`; its buttons on the right, vertically centred, wrapping to a line of their own under the text, still on the right, when they would leave the text narrower than `banner.text-width` (240px). That wrap is why the box is a wrapping flex row and not shadcn's grid. The detail pane's banner, the notice under Agents when an agent sees more than one skill of a name (with Remove duplicate when one of them is a copy agentx does not manage beside a skill it does) and each notification are alert banners; nothing else draws a box like it.

A banner's role is `note`, named by its title, not shadcn's `alert`: a screen reader would announce an alert each time a skill opens. In its `bar` layout, the stale bar (§6 "Stale bar"), it is an `<output>`, a polite status region.

### Banner (detail pane)

An alert banner (§6 "Alert").

- The detail pane shows one banner, the first that applies in the ordered table in `src/screens/skills/banners.ts`, under the name row and above the description, after the warning of skills that share a name. The header shows no status pills: the banner is the status.
- The description shows at most three lines (`detail.desc-max-height`). One that needs more is cut, to the character, where an ellipsis and See more, an accent inline button (§6 "Buttons"), just fit at the end of the third line, so no gap comes before the ellipsis; it is cut again when the pane's width changes. See more shows the whole description, with no way back to three lines until another skill opens. A description that fits has no See more.
- A banner that says where the skill came from sets `coversOrigin`, and the header then leaves out the origin text beside the name. Today only the banner of a skill another tool added does.
- The origin text beside the name of a source's skill, or of a fork of one, is a link when its source has an https page, the page Source or Forked from in Details opens: `text.caption`, `text.secondary` and underlined on hover, the URL as its tooltip.

| Banner, by what it reports                                   | Tone        |
| ------------------------------------------------------------ | ----------- |
| A skill whose skill folder is missing                        | `danger`    |
| An update that conflicts with local edits                    | `attention` |
| An update                                                    | `primary`   |
| A client that holds its own copy instead of the library's    | `attention` |
| A skill another tool added                                   | `neutral`   |
| An unmanaged skill no tool recorded, which the CLI can adopt | `neutral`   |
| A source that is gone, or a skill gone from its source       | `danger`    |
| A skill in no agent                                          | `neutral`   |
| A skill of this machine                                      | `yours`     |
| A skill of a source the user can write to, edited            | `yours`     |
| A skill of any other source, edited                          | `neutral`   |

### Banner actions and dialogs (detail pane)

- A banner's actions are small buttons on its right, one command or one dialog each: ghost by default, primary for the action that applies the update, danger ghost for one that discards work. A destructive action opens a confirm dialog first.
- Adopt and Update are banner buttons only: a skill row carries no call-to-action pill. Every unmanaged skill has a banner. One the CLI can adopt has the adopt action, whether another tool recorded it or not. One it cannot adopt, a skill whose record the CLI refuses, a skill of a project, a symlink in a client's skills directory or a folder whose name the library holds another skill under, has a banner that says why, in the CLI's words for a refused record, and the chips' toast offers no action. When a library skill is in the way, the banner's action opens it.
- The banner of a skill of a source edited locally only informs, with a publish action when this machine can write to the source. It has no fork action: Fork is in the action row.
- The banner of a skill whose skill folder is missing comes first, with Relink…, a ghost button that opens the native open dialog for a folder, starting in the folder that held the skill's, then runs one command. The pane leaves out Files and History, which read the folder, and Details shows where the folder was, as text with no link.
- The banner of a skill gone from its source only informs. It has no fork action either: Fork is in the action row.
- A command refused because the target folder holds another version opens a confirm dialog, with the path in `type.technical` `text.caption` and a primary confirm: replacing it is what the banner asks for.
- The action row sits on the title row, pushed to its right end (`margin-left:auto`), centred on the row and wrapping when it is full, with `button.gap` 6 between its buttons. Remove is a danger ghost button, last but for the menu of a skill that can move (§6 "Move dialog (detail pane)"); its dialog lists the agents the skill leaves in `type.body` `text.secondary`, then, in a line of the same style, the agents that still see it through a link or a folder under another name, which Remove leaves, with a danger confirm. Remove takes every folder of the skill under its name, so a skill only agents' own folders hold has Remove too; it takes that skill's links under its name as well, and a last line in the same style names the folder they lead to, which stays. For a skill of a source the user can write to, a checkbox, unticked, offers to delete it from that source too. Past `dialog.max-height`, only that list scrolls; the title, the consequence and the buttons stay.
- The Remove dialog of several skills names each in `type.body` `text.primary`, by name, with what is lost with it under the name in `type.secondary` `text.muted`; under the list, in `type.body` `text.secondary`, are the picked skills that cannot be removed, which stay. Only the list scrolls. It asks once, removes the skills one after another and shows them gone together; one toast counts them as they go and says how it went. It never deletes from a source.

### Dialog

`dialog.width`, `dialog.padding`, `dialog.radius`, `overlay.bg` with 1px `overlay.border` and `overlay.shadow`, over `shell.scrim-strong`; blocks `dialog.gap` apart, at most `dialog.max-height` high. Title `type.dialog-title` `dialog.title`, subtitle `type.secondary` `dialog.subtitle`. The footer ends with a ghost cancel and the confirm button (primary, or danger for what cannot be undone, unless it is the step the app asks for); Enter confirms. While its command runs, the confirm shows a `Spinner` and the dialog stays open; Cancel stays enabled, and closing the dialog stops the command (`stopOnClose` in `src/store/runner.ts`). A dialog whose run is long (Import, Update skills) ignores Escape and a click outside while it runs, so only Cancel stops it. A dialog that says how its run stands does so at the footer's left side, in `DialogStatus` (`src/components/ui/dialog.tsx`): `type.secondary` `text.hint`, the same in every dialog. A confirm before a command that deletes or replaces work (Remove, Replace, Detach) is an alert dialog (`src/components/ui/alert-dialog.tsx`): it looks and moves the same, but a click outside does not close it, Cancel takes the focus on open, and assistive technology announces it as an alert. A field label is `type.secondary`, `input.label-gap` above the field; a hint under it is `type.secondary` `text.hint`. A refusal of what a field holds shows under the field (§6 "Refusal under a field"), and a change to the form clears it.

### Merge dialog (detail pane)

Resolve, the primary button of a pending merge's banner beside its More menu, opens it (`src/screens/skills/merge-dialog.tsx`). A Dialog of kind `fullscreen`, `dialog.window-inset` from every window edge. Under the title, one frame (`code.bg`, 1px `code.border`, `merge.frame-radius`):

- The rail of files, `merge.rail-width`, when the update changes more than one file: the files that conflict first, then those that merged, each by path. It is vertical Tabs, variant `side` (§6 "Tabs"), one tab per file: a dot (`diff.file-pending` until a side is picked, `diff.file-merged` for a merged file, `diff.file-done` once a side is picked), the path, truncated, and the side picked, or Merged, in `type.technical-sm` `text.caption`. The open file is the active tab, and arrow keys move between files.
- Two columns, Local on the left and Remote on the right, each headed by its dot (`diff.yours-label`, `diff.theirs-label`), its name and a caption. The two versions' lines are aligned in one scroll with VS Code's diff (`src/screens/skills/side-by-side.ts`): a change has as many rows as its longer side, `code.filler` under the shorter one. A line that differs is tinted `diff.yours-line` or `diff.theirs-line`, its changed words `diff.yours-word` or `diff.theirs-word`. Lines wrap. A side with no file says so in `text.hint`, centred, and so does a binary file.
- Under each column, its Keep button: secondary, primary with a check once picked. Picking a side dims the other column to 35% and opens the next file that conflicts with no side yet; pressing the picked side again takes the pick back.

The footer: how many files that conflict have a side, in `DialogStatus`, when there are several; Cancel; Apply update, primary, enabled once every file that conflicts has a side. Apply update runs one `skill update` with the side of every file picked and closes the dialog when it succeeds.

### Fork dialog (detail pane)

Fork is a secondary small button in the action row, before Remove, for a skill of a source and a plugin's skill. No banner carries it. An unmanaged skill is adopted from its banner. The title is a question. The dialog holds a switch row (§6 "Switch") to fork under a new name; with it on, a mono Name field appears and takes the focus, its naming rule under it in `text.hint` while the name breaks it, and the confirm is disabled while the field holds no valid name. For a plugin's skill the switch starts on, with `my-<name>` in the field, selected, so Fork works at once: a fork under the plugin's own name leaves two skills of that name for the agents with the plugin. Turned off, one `type.secondary` `text.muted` line under the switch says so. A fork that succeeds closes the dialog and selects the fork; no dialog follows it.

### Rename dialog (detail pane)

Rename is a secondary small button in the action row, before Remove, for a skill of this machine or of a source the user can write to. The title is a question. A mono Name field holds the skill's name, selected, so typing replaces it; its naming rule shows under it in `text.hint` while the name breaks it, and the confirm is disabled until the field holds another valid name. A rename that succeeds closes the dialog and selects the skill under its new name.

### Move dialog (detail pane)

A ghost three-dots icon button ends the action row of a skill of a source the user can write to, while another such source exists. Its menu holds Move to another source, which opens the dialog (`src/screens/skills/move-dialog.tsx`). The title is a question, and the one sentence under it says what the skill leaves and what people who installed it from there keep. A radio group (§6 "Radio group") lists the sources it can go to by their short form in `type.technical`, with the neutral pill Default on that one; a single source is picked already. A refusal shows under the group (§6 "Refusal under a field").

### What each agent sees (detail pane Agents)

Where the agents find a skill of the selected skill's name, from the inventory alone: which places hold one, and which agents see each. It never says which of two skills an agent uses, since that is the agent's own rule.

- When some agent sees more than one skill of the name, an alert banner (§6 "Alert") under the chips in `attention`: its title says how many skills of the name there are, and its line that agents seeing more than one may pick the wrong skill, ending with Details: the line's type and colour with a dashed underline, plain text that opens a hover card (§6 "Hover card") on hover. Copies with the same content outside a plugin are one skill, so an agent that sees only such copies sees one; a plugin's skill is a skill of its own, whatever its content. The banner has no button, and the hover card only explains: Rename is in the action row. With no agent seeing more than one, Agents shows nothing of this.
- The hover card: its title in `type.secondary` `text.primary` 500, then a table (`src/components/ui/table.tsx`). A column for each place, the library first, then each plugin, then each agent's own folder, its caption in `table.header-text`; a check in `tone.primary.fg` where the row's agents see the skill, an en dash in `text.hint` where they do not. The agents that see more than one skill come first, a row each on `tone.attention.bg`; then the agents that see one, a row for those that see the same one, their names joined. Rows are `type.secondary` `text.secondary`, a 1px `shell.divider` rule above each. While some row is highlighted, a `text.muted` line under the table says what the highlight means.

### Edit (detail pane)

Edit is a secondary small button, first in the action row, for a skill the user may write to (`canEdit` in `src/screens/skills/edit.ts`). An unmodified skill of a source the user cannot write to has none, because its first edit would quietly turn it into one an update has to merge with. Edit opens the skill's `SKILL.md` as its path does (§6 "Path").

### Path

A path on this machine, a file's or a folder's, is a link that opens it in the editor chosen in Settings (`src/components/path-link.tsx`), wherever it shows: a file of a skill, a place of a skill or a plugin, an agent's configuration and instructions files. Only a skill has a button that does the same (§6 "Edit (detail pane)"). It is in `text.secondary`, or the colour of the row it stands in, and underlined under the pointer. In a row that opens, the path takes its own clicks and the rest of the row opens it. When the editor cannot be opened, a toast says so, with Show in Finder as its action.

### Publish dialog (detail pane)

For a skill of this machine the title names the skill, and the sources it can be published to come first, in the radio group of the Move dialog, with the Default picked. With no Default, a switch row (§6 "Switch") under them offers to make the one picked the default. With no source the user can write to, the dialog says so in one sentence, and its one action is Add source, which opens the dialog of that name and then comes back.

Then, or under the subtitle, an optional message field and Files (`type.caption` `text.primary`): one row per changed file, the path in `type.technical` `text.secondary` and its status in `type.technical-sm` `file-row.edited-label`. While the files are read, or when there are none or they cannot be read, one line in `type.secondary` `text.hint` takes their place. While the publish runs the field is disabled and the footer's left side shows its progress in `type.secondary` `text.hint`; the dialog closes when the command ends and its outcome is a toast.

Opened by Edit in the publish popover (§6 "Publish status (title bar)"), it is the same but for its button, Done, and the switch, which is left out: Done runs nothing, keeps the source and the message for the publish of the popover and checks the skill there.

### Adopt dialog

A bulk adopt, Import in the app's words, confirms in a dialog titled "Import N skills", with no subtitle (`src/screens/skills/adopt-dialog.tsx`). Import all in the Unmanaged group's header and Import in Settings cover every unmanaged skill `skill import` can take and runs `skill import --all`. The list grows with its rows, so a reason under a skill shows whole, up to `adopt.list-max-height`; it scrolls past that, and gives up room when the window is short, so the dialog stays inside the window. The rows are as tall as a mark, so the dialog keeps its size while the run goes; once it ends, the list fits the reasons it shows. Its groups are 8 apart and its rows have 6 above and below. Its groups follow the grouped list pattern (§6 "Group header (lists)"): a section toggle with its caption and count, its rows inset under it, each row's content a further 14 in (`pl-row-left`, the left of `row.padding`), as in the Skills list. Each row is the skill's name in `type.body` `text.primary`, and where it is from at its right end in `type.technical-sm` `text.caption`: its record's source in short form, the agent whose folder holds it, or Library. Every group starts open, and keeps the open state it has through the three phases.

The dialog changes only between three phases, since the run reports steps, not skills, and says how each skill ended only once it ends:

- Before the run: one group per origin, Skills CLI, Skillshare, then Other. The first row of a tool's group is an `InfoIcon` (`sm`) and "Imports the latest versions. Custom edits will be lost." in `type.secondary` `text.hint`; Other's skills keep their files, so its group has none. The skills `skill import` cannot take come last, under "Can't be imported", each with why under it in `type.secondary` `text.hint`. The footer holds one primary button, Import, at least `dialog.cta-min-width` wide (Button size `dialog-cta`); there is no Cancel, so Escape or a click outside closes the dialog.
- While it runs: the list stays as it was. The footer's left side (`DialogStatus`) shows "Importing x of N", x the skills the run is done with, each counted once its install step ends or, for a skill imported as it is, once it lands, over a progress bar (§6 "Progress bar") filled to x of N, which creeps toward the next skill while the run works on it. Import shows a `Spinner` and is disabled, at the same width. Nothing closes the dialog: Escape and a click outside do nothing.
- Once it ended: the same groups. Each origin's count becomes "k of N", the skills it imported of its own, and a mark before its caption says how the group went: a check in `tone.primary.fg` when it imported all, a cross in `tone.danger.fg` when it imported none, an `AlertTriangleIcon` in `tone.attention.fg` when it imported some. Each row gets a check or a cross before the name, with why under the name of one that failed, in `type.secondary` `text.hint`: "No longer in source", "Couldn't reach source" or the CLI's reason; the row shows the source, so the reason leaves it out. "Can't be imported" and its rows take no mark: it was known before the run that they would not be imported. A mark's title and accessible name say what it means. The footer says "Imported k of N" over the bar, which shows the imported share in `progress.done` and the rest in `progress.failed`. The button turns into Done, at the same width, and closes the dialog.

Folders dropped on the window (§6 "Drop overlay") open the same dialog, its title about adding to the library, over the drop overlay's blur and `drop.scrim` in place of `shell.scrim-strong`, there at once with no fade, so the drop and the dialog read as one step, on what adding them would do, which `skill import --dry-run` says without changing anything. While it reads them, the rows are the folders dropped, by name, with no group header; the footer's left side says it collects the skills, and the footer holds Cancel and Add, pending (§6) and disabled. Then the rows are the skills Add would add: first, with no group header, the skills whose folders stay where they are; then a group for each other thing that becomes of a folder: it moves to the skills folder, the skill installs from its source, or the installed skill replaces it; each skill by name with the folder that holds its skill folder at the right end, `~` for the home folder, and, for a folder that moves or a skill installed from its source, where to or from on a line under it in `type.secondary` `text.hint`. The folders it would not add come last, in a group of their own, each with why in the app's words, a command the CLI names left out. Add, a morph button (§6 "Morph button") at least `dialog.cta-min-width` wide, names the count of skills and runs `skill import` over those skill folders; the dialog then follows the run as above, from its second phase, its status counting the skills added, without Cancel. Cancel, Escape or a click outside before Add closes the dialog and changes nothing. When nothing can be added, or the CLI could not say, the footer holds Close alone, secondary, with the refusal paragraph for the latter.

It shows the result, so no toast does; the activity log (§6 "Sheet (Activity log)") has the run's command and how it ended. A run that fails before it reports any skill is a refusal paragraph (§6 "Refusal under a field") above the footer, the list as before the run, and Done. The dialog never shows the CLI's warnings as they are: a skill's own shows as why under its row, and a warning about no skill of the dialog stays in the activity log.

### Drop overlay

While files or folders are dragged over the app's window, `src/app/drop-skills.tsx` covers the whole window above everything, the whole window its drop zone, with no edge: the app blurred by `drop.blur` under `drop.scrim`, and centred on it, 20 apart, a `FolderAddIcon` (`xl`) in `drop.icon` on a `drop.tile` tile of `drop.tile-bg` with `drop.tile-radius`, then the title in `type.dialog-title` `drop.title`, with 8 under it the subtitle in `type.body` `drop.text`. It fades in (`animate-fade-in`) as its icon and words settle in (`animate-drop-zone`, §8), takes no pointer events, and goes when the drag leaves the window or drops. A drop opens the adopt dialog (§6 "Adopt dialog") on what adding the folders would do. It shows only once the startup checks pass, and never in a browser, which gives a page no path.

### Progress bar

`src/components/ui/progress.tsx`, on shadcn's Progress (Radix): a bar `progress.height` high, `progress.radius`, as wide as its slot, such as the import dialog's footer. While its run goes, `progress.fill` grows over `progress.track` as far as the run is, the same share as the count beside it says. While it waits for the next step, it creeps toward it, slower as it gets closer, and stops at 90% of the way: it never shows more than the count. Each new value resets the creep from there. With reduced motion it does not creep. Once the run ended, it shows at once the share that succeeded in `progress.done` and the rest in `progress.failed`. It sets its value on itself (`progress.value`), so a solid bar reads the same for 2 skills or 200.

### Update skills dialog

`src/screens/skills/update-dialog.tsx`, which the sidebar's update pill opens (§6 "Sidebar"), and so does Check updates (§6 "Skills header", §6 "Command palette") when the check ends with an update offered: its progress toast then goes, so no toast and the dialog show together. It lists every skill the last update check found an update for, all selected; a skill with a pending merge is left out, since its banner finishes the merge first. Its structure: title, subtitle, the select-all row of Sources (§6 "Sources screen") when the list holds two skills or more, the list, the footer.

- The list scrolls past `update-skills.list-max-height`. It groups the skills by where the update comes from, the upstream for a fork, else the skill's source, one group per URL even when two share a short form, A to Z by the source's short form, the rows of each A to Z by name. Each group is a section that collapses: its header is the section toggle (§6 "Group header (lists)", `src/components/section-toggle.tsx`), the short form in `type.caption` `subgroup.label` and the chevron, the full URL as its tooltip, no count. A click on it collapses or expands the group's rows (`aria-expanded`); every group is open when the dialog opens, and Update opens them all again. The header has no Select all or Deselect all: the select-all row above the list selects every skill, and the rows one by one. The rows sit `subgroup.indent` in from the header, as a plugin's rows do under theirs, so they read as inside their source's section; their hover starts at the inset. Groups sit 12 apart.
- A row is the whole hit target, `update-skills.row-radius`, hover `update-skills.row-hover`. Its first line opens with a 16 slot, centred on the name and `gap-2` before it (`button.icon-gap`, as an icon before a label): before the run it holds the round checkbox (§6 "Checkbox (popover)"), and in the run the row's state takes its place, so no name or note moves when the run starts. Then the name in `type.body` `text.primary`, then, `·` apart in `type.secondary` `text.caption`, when the newer version was published in `type.secondary` `text.hint` (relative within a month, its full date and time as the tooltip; left out when the CLI dates it not) and See changes, a link inline button (§6 "Buttons"). A row is two lines at most, so it keeps its height through the run: under the first, one `type.notice` line at most, starting under the name, truncated with an ellipsis and its full text as the native tooltip. Before and during the run, a skill with local edits says there that the update merges with the edits, in `tone.attention.fg`.
- The name is a label of the checkbox whose hit area covers the row; See changes and the checkbox sit above it, so a click on See changes toggles nothing. It opens the What's new sheet (§6 "Sheet (What's new)") of that update, on the dialog's layer and above it: Escape closes the sheet first, then the dialog. The sheet has no trigger, so on close it puts the focus back on that See changes, or on the confirm when the row is gone.
- The footer's left side says when the last check ran, in `type.secondary` `text.hint`. The confirm counts the selection: "Update all N" when every one of two or more is selected, else the number of skills, and plain and disabled at none. Enter confirms; on open the confirm has the focus.
- The run stays in the dialog: one `skill update <name>...` for every selected skill, which the CLI updates in one run. The rows left out leave the list, and a group with none selected goes with them. In each selected row the state replaces the checkbox in its slot before the name, and the slot stays while the state shows nothing, so the names keep their place and one column. The state is nothing while the row waits, a `Spinner` in `text.muted` on every selected row from the start of the run until the run is done with it, then a check in `tone.primary.fg` when it is updated, merged with its edits or was up to date already with no warning, an `AlertIcon` in `tone.attention.fg` when the merge conflicts with its edits or the CLI logged a warning for it, or a cross in `tone.danger.fg`. A warning is not a clean success, so it takes the conflict's mark; the footer still counts the skill as updated, since it was. A screen reader hears the state before the name, "with a warning" added for one. Once the run finished with it, the row's note says what the user must act on, the first that applies: the conflict and where to resolve it in `tone.attention.fg`, or the CLI's reason in `tone.danger.fg`; then the first warning the CLI logged for it, such as a placement it skipped, in `tone.attention.fg`, every warning in the tooltip; the note on local edits goes. Once the run ended, the title says "Skills updated" when every selected skill updated, else "Some skills not updated", and the subtitle goes. Every selected row stays, under its group, and each group's header shows, before its caption, a `sm` mark of its skills: a check in `tone.primary.fg` when all updated, a cross in `tone.danger.fg` when none did, else an `AlertTriangleIcon` in `tone.attention.fg`, as the Import dialog's origin groups do. A group where a skill did not update adds a comma to its caption and the count of those skills in `subgroup.count`: "acme/skills, 2 skipped"; a group whose skills all updated shows no count. A conflict opens no skill. On close, the focus goes back to the pill, or to Skills once no update is left and the pill is gone.
- The footer's left side counts the run, the skills done plus the one under way ("Updating 2 of 4…"), then says how many of the selected skills it updated. While it runs, Cancel stops it and closes the dialog; one primary Done closes it afterwards. It shows the result, so no toast does; the activity log has the run's command and how it ended. A run that ended with no word from the CLI stops, the skills it did not reach waiting again, with its problem as a refusal paragraph (§6 "Refusal under a field") above the footer. The lock, the store and a cancel are the runner's to say, and put the dialog back as it was before the run.

### Create skill dialog

`src/screens/skills/create-dialog.tsx`. Two fields, each with its label in `type.secondary` `text.secondary` and its rule as a hint under it: Name, mono and focused on open, and Description. A hint whose rule the field breaks turns `tone.danger.fg`, the field is `aria-invalid` and the confirm is disabled. A name the CLI refuses shows the refusal under Name in place of the rule; any other refusal shows under Description. The dialog stays pending until the inventory that follows lists the new skill; it then selects the skill. The Created toast carries Open editor, which opens its `SKILL.md` in the editor. With Open editor after creating a skill on (Settings, Editor), the file opens by itself once the skill is selected, and the toast has no action. Once there is a set, the last row holds the sets as choice pills, any of, each with its dot, and the open set picked.

### Add skill dialog

`src/screens/skills/add-skill-dialog.tsx`, which Add in the Skills header and the palette open. It works in two steps in one dialog, each titled for itself. The first, Add skill, only reads: `source skills` lists the skills under the link, from the network for a source not added, and adds nothing, and the user picks skills. Next moves to the second, Where to install, where the user picks agents and Install adds the source and installs the skills checked in one `skill add`. Closing the dialog before Install, by Cancel, Escape or a click outside, runs nothing, so a source is added only when a skill from it is installed.

- One mono field for a link to a repository, a folder of skills or one skill, named by its placeholder and focused on open, with a secondary Find skills at its right, `gap-2` apart; a hint under them in `type.secondary` `text.hint`. The button keeps its place by the field because it acts on the field alone, and Find skills says what it does, a lookup, where Continue would say nothing of it and an Add verb would claim a change the lookup does not make. Enter in the field also runs it; it is disabled while the field is empty, and pending (§6) while `source skills` runs, Next being disabled meanwhile. Once the skills are found the button goes, as the field has nothing more to find; a change to the field brings it back.
- What it found shows under the field. When several can be picked, the select-all row of Sources (§6 "Sources screen") with a search field (§6 "Inputs") at its right, `add-skill.search-width` wide, `gap-3` apart; then the skills in a list that scrolls past `add-skill.list-max-height`. The search filters the rows by name and description, and the select-all row then counts and checks the rows it shows; a check it hides stays. When nothing matches, "No skills match" in `type.secondary` `text.muted`, centred. A row is the whole hit target, `add-skill.row-radius`, hover `add-skill.row-hover`: the round checkbox (§6 "Checkbox (popover)") in a 16 slot, centred on the name and `gap-2` before it, as in the Update skills dialog, then the name in `type.body` `text.primary`, and under the name, starting where it starts, the description in `type.secondary` `text.muted`, two lines at most. The select-all row is inset as the rows are, so its checkbox heads their column. A skill this machine holds already is not selectable: its row has no hover, its checkbox is disabled, on `checkbox.disabled-bg`, and it shows its card status (`add-card.status-*`, the words of the Add skills cards) at the right, the selectable rows first. One skill found is checked; of several, none is. A skill is matched to the library by its source's canonical URL and its subpath, since a source not added has no id.
- When none of the skills found can be installed for a reason other than being installed already, a line in `type.secondary` `text.hint` says so in place of the select-all row, above the rows and their statuses. Skills that are all installed already need no line: their rows say Added.
- The first step's footer: a ghost Cancel and a primary Next, disabled while no skill is checked or a lookup runs.
- The second step: a search field over the agents that take a placement, its placeholder counting them, focused when the step opens; the select-all row, counting and checking the agents the search shows; then their rows in the agent picker's order, the agent picker's rows (§6 "Agent picker"), in a list that scrolls past `add-skill.list-max-height`. When nothing matches, "No agents match" in its place. The choice starts as on the Add skills bar, and an install here is remembered there too. Install is disabled while no agent is chosen.
- The second step's footer: a ghost Back, which keeps the skills checked, and a primary Install that counts them, "Install n". Install runs one `skill add` for the skills checked. The dialog stays pending until the inventory that follows lists them; it then closes and selects the first, and the toast names what was installed and its source. `skill add` changes the machine, so the sources are read again after it and Sources lists the source it added.
- A change to the field clears what was found and any refusal, so Find skills looks the new link up. A refusal of the lookup shows under the field, of Install under the agents (§6 "Refusal under a field"), a source git cannot reach as the Add source dialog words it.

### Refusal under a field

A CLI refusal of what a field holds shows under the field as one paragraph, the message then the hint, in `type.notice` `tone.danger.fg`, as an alert (`src/components/problem-text.tsx`). `src/lib/problem-text.ts` sentence-cases each part and ends it with a full stop, and changes nothing else: commands, paths and the skill names the field knows keep the CLI's spelling. When the CLI's hint names a flag or a command, the field shows a hint in the app's own words that names its own control (`src/lib/app-hint.ts`). The error toast says a refusal the same way.

### Agents table (Agents page)

Every agent configuration in one table, one row each, Universal, the folder other agents read, among them: by how many skills, MCP servers and plugins they have in total, the most first; of agents that tie, Universal is first and the others stand by `src/lib/agent-popularity.ts`. A column title sorts them (§6 "Column title"): a dash goes last whichever way a column sorts, and an agent with no changes yet counts as the oldest. The page title with the number of agents after it, `type.technical` `text.caption`. The columns are `agents.columns`: Agent, Skills, MCPs, Plugins, Instructions, Last change, and Remove. The rows reach `table.row-padding` past the title, so their text lines up with it.

- A row: the 28px logo, the name in `type.row-name` over the folder in `type.technical-sm` `text.caption`, the counts, the agent's first instructions file and how many more, and when one of its files changed last, under who when that was an option. "–" stands where a value does not apply or cannot be read, so 0 is a real zero. A count but 0 opens its screen with the agent filter set to that agent alone; Instructions and Last change open the agent at that tab.
- A click anywhere else on the row, or Enter on the name (`src/components/row-button.tsx`), opens the agent beside the table (§6 "Sheet (agent)"). The open agent's row has `row.selected-bg`, and the table scrolls it into view.
- Remove, a quiet danger button, shows while the row is pointed at or holds the focus. Universal has none: the CLI refuses to remove it. It opens a confirm dialog with the directory that is deleted in `type.technical` `text.caption`, a ghost cancel and a danger confirm. The dialog closes at once and the button is disabled until the inventory that follows arrives, which takes the row away.

### Column title

A column title that sorts its table (`src/components/sort-head.tsx`), in every table but the hover card's: `type.table-header` `table.header-text`, `text.primary` under the pointer. The column the table is sorted by has a 12px arrow after its title, down for the newest, the most or Z first. The first click on a text sorts A to Z, on a date the newest first and on a count the most first; the next turns it around and the third goes back to the order the table starts in (`src/lib/table-sort.ts`). A table starts sorted, its arrow showing: by its first column, A to Z, and History by date, the newest first. The agents table starts with the agent that has the most in total, an order no column holds, so it shows an arrow once a title is clicked. A row with nothing in the column goes last both ways, but for the numbers and dates of the agents table. The order stays, in memory, from one agent, tab or page to the next.

A column that filters its table (`src/components/filter-head.tsx`) has the filter icon after its title, which opens a popover (§6 "Popover (Filter)"), `menu.min-width` wide, with a checkbox row for each value. All are checked at first; the rows of an unchecked one hide. While one is unchecked, the button is the active Filter button's, `filter.active-bg`.

### Round check

A 20px ring in `round-check.ring`, filled with `round-check.bg` and an `on-accent` check when selected (`src/components/round-check.tsx`), in a 32px `Toggle` hit area (`round-check.radius`) that draws its focus outline inside. It selects a skill card on Sources (`kind="check"`).

### Tabs

shadcn's Tabs (`src/components/ui/tabs.tsx`) with its default look on our tokens: a `tabs.list-bg` track, `tabs.list-radius`, `tabs.list-height`, `tabs.list-padding`, as wide as its tabs; each tab `type.tab` in `tabs.text`, `tabs.trigger-radius`; the active one on `tabs.active-bg` with a 1px `tabs.active-border` edge and `tabs.active-text`. The active tab's content follows `tabs.gap` below. A tab can end with a count in `type.technical-sm` `text.hint`. With `fill` on `Tabs` and on each `TabsContent`, the tabs take the rest of the column's height and pass it to the content; what scrolls is the content's own child, such as a `Table` with `scroll`. A tall panel with no such child is clipped, not scrolled.

Variant `side` is vertical tabs: a column of one-line rows beside the content, `type.technical` in `file-row.path`, `button` radius, `file-row.hover` under the pointer and on the active tab, whose text is `file-row.path-open`. The merge dialog's files use it (§6 "Merge dialog").

### Empty

shadcn's Empty (`src/components/ui/empty.tsx`): what a tab of an agent shows in place of its content. Centred across the top of the room it has, close under the tabs, an `xl` icon in `text.hint` in a tile (`card.bg`, 1px `card.border`, `card.radius`) over one line in `type.row-name`. A list that only its search or filter empties keeps a plain line where its rows were.

### Slider

`src/components/ui/slider.tsx`, on shadcn's Slider (Radix): a track 4 high in `slider.track`, `slider.fill` up to the thumb, and a 16px thumb in `slider.thumb` that stays inside the track. It has one value and moves by drag, click, the arrow keys, Home and End. What is drawn over the track, such as the Runs graph, is a part of it: it shares the track's scale and drags with it.

### Evals screen

The Evals screen (`src/screens/evals`), under Skills after Sources, is a split as Plugins is: the evals on the left, newest first, and on the right the one the route names (`/evals/<id>`), or the form of a new one (`/evals/new`).

- An eval's row: the skill, and at the right end the points the skill adds to the score, signed, or "Running…" while it runs; under them the prompt, on one line, and the agent's logo. Scores are 0 to 100. A difference is in `tone.primary.fg` or `tone.danger.fg` from 80% confidence up, else in `text.muted`: no word judges the skill.
- The form: Skill, a popover with a search over the installed skills, then those of the sources; Prompt; Checks; Agent, Model, Effort and Runs, two to a row; Folder; then Run eval and what it uses, or why it cannot run. What is typed stays while another eval or screen shows.
- Runs opens a popover (`popover.width`): three figures in `type.dialog-title`, Confidence in `accent.primary`, then Time and Cost (Tokens for an agent that does not say what a run costs), each over its name in `type.secondary` `text.muted`. Under them the slider, 1 to 10, with its graph: the confidence as a line with a dot at the runs picked, over the cost of each number of runs as bars. The figures, the line and the bars follow the thumb. An estimate has a "~" before it.
- While it runs: the prompt, a progress bar (§6 "Progress bar") with "x of n runs done", and a table of the runs, each side with its score and time, or its state. Stop ends it. It runs on while another screen shows; a toast then says it finished, with Open.
- The result: one card with four figures, With skill, Without skill, Difference and Confidence, whose tip says what it means. Under it, in `tone.attention.fg`, that the agent never used the skill, or that runs failed. Then two tables, the checks with how many runs of each side passed, and what a run took on average, the better side in `text.primary`. Then the answers of one run of each side, side by side: the text, the files it changed (§6 "Code pane") and each check with its evidence. Details come last.

### Plugins screen

The Plugins screen (`src/screens/plugins`) is a split, as Skills is: the list column on the left, the open plugin, which the route names (`/plugins/<key>`), on the right. It is read-only: nothing on it installs, removes, enables or disables a plugin.

- The list column: the serif title and the plugin count, the search field (§6 "Inputs"), then the filter row: the Filter button, whose popover holds Agents, the agent configurations that hold a plugin, each its own choice with no Universal (§6 "Popover (Filter)"), the agents chip while any is checked, the expand toggle and the sort toggle (§6 "Skills list"). The expand toggle reads Collapse all while any group is open and collapses every group to its header, with the open plugin kept in the detail pane; it reads Expand all while all are collapsed and opens every group. It is disabled while the filters list no plugin. The sort toggle is A-Z by name at first, and each click flips between A-Z and Z-A. Disabled plugins sort with the rest and read as washed out.
- The plugins, one row per plugin in one agent configuration in one version, are grouped by agent configuration, A to Z by its name. A group header is a section toggle (§6 "Group header (lists)", `level="group"`): the configuration's 16px logo, its name, count and the chevron. It pins to the top while its group shows, and a click collapses or expands the group. Every group is open at first; a plugin opened from Also installed in opens its group. The rows follow the nesting pattern there: inset by `subgroup.indent`. A row (`src/components/list-row.tsx`) holds the `plugin.row-tile` tile, the name, the Disabled pill when the client turned the plugin off, and the version at the right end in `type.technical-sm` `text.hint`; under them, how many skills, servers and hooks it brings, in `type.row-desc`. A disabled plugin's name and counts are at `row.off`; its tile is not.
- The detail pane: the `plugin.tile` tile, the name in `type.plugin-name`, the version pill and the Disabled pill. Under them, one row of details that wraps, `plugin-details.gap` apart, each a `type.secondary` `text.hint` label over its value in `type.technical-sm` `text.secondary`: the agent, always with its logo; the marketplace; the path, after a `xs` folder icon in `text.caption`, a link that opens the plugin's directory in the editor (§6 "Path"); and, when other agents hold the same plugin from the same marketplace, each of them with its logo and version, a link that opens it.
- Then the tabs (§6 "Tabs"): Skills, MCPs and Hooks, each with its count, and only those the plugin has; a plugin with none has no tabs. Each tab is a table (`src/components/ui/table.tsx`): a skill and its description, a server and its transport, a hook and its event. A skill's name opens it in Skills, a server's in MCPs; a hook opens nothing. The name column is `plugin.name-col` wide and the other column takes the rest. A name wraps to at most 2 lines: a longer one ends in an ellipsis, and pointing at it shows the whole name in a tooltip. A description renders its inline Markdown (§6 "Inline Markdown"), shows at most 2 lines and ends in an ellipsis past them, with no tooltip.
- Only the table scrolls. The title, the details and the tabs stay in place, and the table's column captions pin to its top on `shell.content-bg`, so rows pass under them.
- The tile is the plugin's own icon from the inventory, or the name's first letter in `type.plugin-tile` on `button.secondary-bg`.

### Copy button

`src/components/copy-button.tsx`: a ghost button with the copy icon before its label, such as Copy in the activity log and Copy report on the startup layer. Once the text is on the clipboard, the icon is a check in `tone.primary.fg` for 2s and a screen reader hears Copied; no toast shows, as the button answers itself. A copy that fails is an error toast.

### Toast

A toast reports what happened; it asks for nothing. A control the user is expected to use, such as the Add skills bar (§6 "Agent picker"), is a floating bar at the bottom instead, so the two never cover each other.

shadcn's Sonner toast (`src/components/ui/sonner.tsx`), as wide as its content up to Sonner's width (a running command's toast keeps that width, so its progress count does not move it), with its own padding, type and shadow, its corner close button, the app's button for its action (§6 "Buttons", "Toast action") and the app's colours: Sonner's colour variables are set from the toast tokens in `src/styles/index.css`, where shadcn sets them with `style`. `toast.offset` below the title bar and from the right edge of the window, so a toast never covers the title bar or its publish status (§6 "Publish status (title bar)"); `overlay.bg`, `overlay.border`, `toast.radius`; text `toast.text`.

Its kind (`ToastKind` in `src/components/toast.tsx`) sets its icon and its tint, Sonner's rich colours: the fill, the border, the message and the icon take the kind's toast tokens.

| Kind | Icon | Colours | For |
| --- | --- | --- | --- |
| Success | `CircleCheckIcon` | `toast.success-*` | A command that succeeded, such as "Added 2 skills" |
| Error | `CircleXIcon` | `toast.error-*` | A command that failed, or something the app tried that failed, such as "Couldn't open …" |
| Warning | `AlertTriangleIcon` | `toast.warning-*` | A command that succeeded with warnings, or one that needs the user first |
| Progress | `Spinner` | plain | A command that runs, with its Cancel |
| Plain | none | plain | A report with no outcome, such as Stopped, or an action that did nothing |

- Lines under the message, such as an error's details, are Sonner's description in `toast.description`; a warning among them in `tone.attention.fg`.
- An action, such as Undo or a progress toast's Cancel, is a small plain button (§6 "Buttons", "Toast action") at the end of the row; clicking it also takes the toast away.
- One toast at a time: a new one replaces the one showing.
- It goes after 2.6s, or 5s with an action.
- A toast for a command that runs, with its cancel, stays until the command ends and the toast of its outcome replaces it. Progress changes its text in place, the count in `tabular-nums`: Check updates says "Checking for updates…", then "Checking for updates… 1/10".

### Notification

A message that floats over the screens and waits for an answer, such as the telemetry prompt: a toast in a second Sonner toaster (`NotificationToaster`, `src/components/ui/sonner.tsx`), in the bottom-left corner of the window, `notification.offset` from its bottom and left edges, so that it stands above Settings in the sidebar, `notification.width` wide. The toast is the app's own card, `toast.custom`: an Alert (§6 "Alert") in the `card` tone with its icon tile and `popover.shadow`. It stays until it is answered (no timeout, no swipe), slides in as Sonner's toasts do, and takes no focus, so the rest of the app stays live. The toaster has no hotkey, so Alt+T stays the toasts'. Its region is named Notifications; the toasts' region is named Messages. Its buttons never read as a call to action. A report that needs no answer is a toast (§6 "Toast"), not a notification.

### Telemetry prompt

The question about usage data and crash reports (`src/app/telemetry-prompt.tsx`): a notification (§6 "Notification") with the `StethoscopeIcon`. Its text ends with the What is sent link; its buttons are No thanks (plain) and Allow (ghost). Either answer runs `config set telemetry` and the notification goes. It also goes while the Usage data switch in Settings runs that command.

### Attention toast

A command that exited 0 and logged warnings: a warning toast with the success text, each warning the CLI logged under it, its action when it has one, and Sonner's close button, named Dismiss. It goes after 5s.

### Error toast

A command that fails for a reason the app does not handle itself (`src/store/runner.ts`): an error toast with the CLI's message and hint as one paragraph (§6 "Refusal under a field"), the lines that say more under it, as the CLI wrote them, then each warning; its action when it has one, and Sonner's close button, named Dismiss. It stays until dismissed when it has a hint, and goes after 5s without one.

### Stale bar

A bar across the top of the main panel while the screens show an inventory that may be out of date (`src/app/stale-bar.tsx`), the Alert's `bar` layout (§6 "Alert"), an `<output>`: `stale-bar.height`, `stale-bar.padding`, a 1px bottom border, text `type.notice` `text.secondary`. While serve restarts: `tone.attention` with a `Spinner`. When a scan fails or serve cannot be reached: `tone.danger`, the reason on one line with an ellipsis, and a small ghost retry on the right. Nothing shows while the inventory is fresh.

### Machine label

Under the product name in the sidebar: `type.machine-label`, `text.muted`, one line with an ellipsis.

### Timeline (history)

A list of entries, no dots or connector. Subject `type.timeline-entry` `text.primary`, meta `type.timeline-meta` `timeline.meta`. In the subject of the commit that created a fork, the origin's name (the plugin or the skill) is a link when the CLI knows its https page: same type and colour, always underlined, the URL as its tooltip; it opens the page in the browser. For a fork of a source's skill, the fork's name after "Fork" is the link instead, to the skill's folder in the source, as Forked from opens it; the source is text. The rest of the subject is text. In the history of a source, the meta line names each commit's author after the date. The meta line counts the files a commit changed, and leaves the count out when it changed none. When the list is cut short, the last item is a ghost button that opens the History sheet, its label aligned with the subjects.

### Menu

A list of actions under a button (`src/components/ui/dropdown-menu.tsx`), or at the pointer on a right-click (`src/components/ui/context-menu.tsx`): `menu.min-width`, `menu.radius`, `overlay.bg` with 1px `overlay.border` and `menu.shadow`, `menu.padding`, `menu.offset` below its trigger and aligned to its end, or to its start for a value in a table, `popover.window-inset` from the window's edges. It flips above its trigger when there is more room there, is at most `menu.max-height` high and scrolls past it, and is at most `menu.max-width` wide. A row is `menu.row-radius`, `menu.row-hover` when pointed at or focused, with a `type.body` `text.primary` line over a `type.technical-sm` `text.caption` line such as a path. In Show in Finder's menu, a place's first line starts with its agent's 20px logo; a place of several agents, such as symlinks that lead to one place, is one row, its line the agents' logos stacked (ringed in `overlay.chip-ring`), at most four, then "+n" for the rest, which opens an agent list card (`AgentListCard`) to the menu's left. Universal is the logos of the agents that read its folder, first in the menu and in the stack; while none does, it is its own logo and name. A symlink's caption is a neutral pill (§6 "Pills (status)") at the right of its first line, centred on it: Symlink, or Library when it leads into the library. Escape, its trigger or a click outside closes it. The menu is not modal: the page under it stays live, so a click outside also acts on what it hits, as with a popover. A modal menu makes the whole page inert while it is open, which costs a style recalculation of every element when it opens and again when it closes, so it lags on a long list. No animation.

### Button group

shadcn's Button Group (`src/components/ui/button-group.tsx`): ghost buttons side by side with no gap, read as one filled shape rounded on its outer corners only, with a 1px separator between them that has no fill, so the surface behind the group shows through as a thin dark line. An action with a menu of related actions (`src/components/split-button.tsx`) is the action's button, the separator, then a square icon button with the `MoreIcon` that opens the menu (§6 "Menu"); the trigger has its own accessible name, Enter, Space and ArrowDown open the menu, and Escape closes it and returns the focus to the trigger. The buttons keep their own sizes, as shadcn's do: a labelled action is a small button (`sm`) with a square `icon-sm` trigger, as Add in the Skills header; an icon action is an `icon` button with an `icon` trigger, as Show in Finder on a file row. Only the action shows when there is nothing to choose.

### Skills header

The Skills list column's header: the page title and the skill count on the left; on the right, `button.gap` apart, Check updates and Add, a button group whose action opens the Add skill dialog and whose menu opens the Create skill dialog (§6 "Button group"). The menu holds Create skill alone, as Sources sits under Skills in the sidebar. Check updates is a ghost `icon-sm` button with the refresh icon, as tall as the group, named by its label, which its tooltip shows (§6 "Tooltip"), over a `text.muted` line that says when the sources were last checked ("Last checked 5 minutes ago"), which is when serve's last update check ended well, or Check updates reached every source or all but some; until either, the line is left out; while the check runs it is pending (§6): `aria-busy`, with a `Spinner` in the refresh icon's place until the check ends, in the same square and ghost fill. Its progress is a toast with Cancel; when the check ends with an update the app offers, the toast goes and the Update skills dialog opens (§6 "Update skills dialog"), else a toast says there is none. Icon-only keeps the header controls inside the header's right padding, ending where the filter row ends, with room for a three-digit count at every window size, down to the minimum window. While a set is open, the title is its name, truncated, with the count of its skills, and its menu (§6 "Sets") is the one control on the right.

### Skills list

The rows of the Skills list column, in their groups (§6 "Group header"). Only the headers and rows near the part of the list that shows are in the document, so a machine with hundreds of skills scrolls as one with a dozen. The list places each drawn header and row at its own offset, with the heights and `row.spacing` the tokens give; the library that does this (`@tanstack/react-virtual`) writes the offsets and the list's height on the elements itself. A group's label carries its full count, and each row its place in its group (`aria-posinset`, `aria-setsize`). The selected row comes into view below the pinned headers when the selection changes: by a key, a click, or a route another screen opened.

A right-click on a row opens a menu (§6 "Menu") with Remove in `tone.danger.fg`: for every picked skill, with their count, when the row is one of them, else for its own skill, whose row is marked as picked while the menu is open. It is disabled when none of them can be removed. While the list scrolls, the header of the group that shows at the top stays pinned there with `position: sticky`, on `shell.content-bg`, and in Plugins the header of the plugin pins `group.header-height` under it. Each stays pinned while its group or plugin shows; the next header pushes it out, and a plugin's header slides under its group's. A click on a pinned plugin's header collapses or expands it and keeps it at the top.

### Tooltip

shadcn's Tooltip (`src/components/ui/tooltip.tsx`) names an icon-only button for the pointer, shows the full text of a shortened label, such as a source group's URL, or says why an inert agent toggle row does nothing: `tooltip.radius`, `overlay.bg` with 1px `overlay.border`, one `type.secondary` `text.primary` line with shadcn's padding, `tooltip.offset` from its trigger, on the side with room. It opens at once on hover or focus, as shadcn's provider sets, but for a section toggle's caption, which waits `tooltip.title-delay`; it closes on leave, Escape or a click. No arrow and no animation, like the app's other overlays. The button keeps its own accessible name; the tooltip adds no text a screen reader needs, but for an inert agent toggle row, whose reason it describes.

An info tip (`src/components/info-tip.tsx`) explains a label, such as a row's name in Settings or a key in a skill's Details: an `InfoIcon` (`sm`) in `text.hint` 6px after the label, `text.secondary` on hover, a button named "About <label>" that does nothing on a click. It shows only while its row (an Item, or an element with the `group/info-row` class) is pointed at or holds the focus, and keeps its space while hidden, so nothing moves when it shows. Its tooltip opens above it, aligned to its start, and takes `size="text"`: the sentence wraps past `tooltip.text-max-width`. Running text never takes an info tip.

### Hover card

shadcn's Hover Card (`src/components/ui/hover-card.tsx`) shows rich content, such as the table of what each agent sees, while the pointer rests on a word in running text. Its frame is the popover's (§6 "Popover (Filter)"): `popover.width`, `popover.radius`, `overlay.bg` with 1px `overlay.border` and `popover.shadow`, 14px padding (none at the top and bottom for a list that scrolls to the card's edges, `padding="list"`, which also fits the card to the list's width), `popover.gap` between its blocks, `popover.offset` below its trigger, at most `hover-card.max-height` high and scrolling past it. It opens `hover-card.open-delay` after the pointer reaches the trigger, so a pointer passing over the text opens nothing, and closes `hover-card.close-delay` after it leaves the trigger and the card, so the pointer can cross the gap into it. Escape closes it. Its trigger is a word with a dashed underline. No arrow and no animation.

### Popover (Filter)

`popover.width`, `popover.radius`, `overlay.bg` with 1px `overlay.border` and `popover.shadow`, 14px padding, `popover.gap` between groups, `popover.offset` below its anchor. Each group opens with a caption in `popover.caption`: a row of choice pills that wraps (Toggles, `kind="choice-pill"`: `type.secondary`, count `type.technical-sm` `text.caption`; a pressed one `button.secondary-bg`, `text.primary`), any of, the first standing for no choice and clearing the others, and agent rows of `popover.row-radius` with the round checkbox, a 20px logo and the name. A ghost reset shows while a filter is applied. A click outside or Escape closes it.

- SHOW has a choice for the skills in no set, among every skill, once there is a set.
- The popover never leaves the window: it is at most `popover.max-height` high and scrolls inside that.
- Agents lists Universal first, then every other agent by name. A machine can have dozens of agent configurations, so the group shows six rows, plus every row that is checked or was since the popover opened, and a small ghost button under them that shows the rest and hides them again. With seven rows or fewer it shows them all and no button.

### Sheet

Every sheet has the same frame. The modal ones (History, What's new, Activity log) share a default width.

- `sheet.width`, `sheet.inset` from the top, right and bottom, `sheet.bg` with 1px `sheet.border`, `sheet.radius`, `overlay.shadow`, `sheet.padding`, over `shell.scrim`. Title `type.dialog-title`, the subject's name under it in `type.technical` `text.caption`, a ghost close at the top right; Escape closes it too.
- A `sheet.handle-width` handle on its left edge drags its width between `sheet.min-width` and `sheet.max-width`. The handle shows `sheet.handle` on hover and while it drags, and `shell.focus-ring` on focus. A double click or Home brings back the default. Each sheet keeps the width the user left it at in localStorage, so it opens at that width after the app restarts too.
- `kind="beside"` is a sheet beside the page (the agent's on Agents), `sheet.beside-width` wide with no scrim: the page stays readable and live. It takes the focus itself on opening, so no control in it shows a focus ring or a tooltip unasked. A click on the page closes it, except where the caller keeps it open, such as on a row that switches what it shows; a click on what lies over it (a toast, a menu, a dialog) does not. Escape closes it, except in a field, where the field takes it.

### Sheet (History)

The sheet frame (§6 "Sheet"). Content scrolls down only: a long line wraps, never clips or scrolls sideways. Each entry is a Collapsible (`src/components/ui/collapsible.tsx`) whose trigger is a plain inline button (no fill, no padding, no radius): a chevron and the subject, which expands it to the files its commit changed, one row each: status and path in `type.technical-sm`, `text.caption` and `text.secondary`. The chevron hangs outside the entry: the meta line and the files start under the subject, `timeline.indent` in. A 1px `timeline.connector` runs from under each chevron, 4px below its line, to 4px above the next entry's chevron, so the entries read as one history. An entry whose subject holds a link (§6 "Timeline (history)") keeps the chevron alone in its button, and the subject follows it.

### Sheet (What's new)

The sheet frame (§6 "Sheet"), for what an update changes before the user takes it. Opened from the Update skills dialog, it and its scrim take the dialog's layer, later in the document, so they sit above the dialog.

- An open file's pane is as high as its lines, with no `code.max-height`: no empty pane under them. When the blocks overflow the sheet, a patch with more lines than fit in `code.min-height` gives up height, in proportion to its own, down to `file.open-min-height`, and scrolls inside; a shorter one keeps all its lines. Past that, the sheet's content scrolls. The card's items lay out in the sheet's column, each drawing its part of the card's border.
- While the changes are read, every file the update check lists has its row, open unless the user closed it, over the loading pane of the File list (§6 "File list"), as high as its stand-in, with the spinner in the first one only. When the patches come in, the stand-ins fade out over them, so the blocks keep their place.
- A patch with no lines to show and a failed read each say so in `type.secondary` `text.hint`; a failed read adds the CLI's message in `type.technical-sm` `text.caption` and raises no error toast.

### Sheet (agent)

An agent of the Agents page, in a sheet beside the page (§6 "Sheet"): the table stays readable and live, and a click on another row shows that agent in the same sheet. The `agent.logo` logo and the name with Remove after it. Two ghost icon buttons, `gap-1` apart so that they read as a pair, before Close go to the agent above and below in the table, and so do the arrow keys, unless a field, a menu, a tab list, a segmented control or a dialog takes them. The tab stays while the agent changes. Then the tabs Skills, MCPs and Plugins, these three with their counts, Instructions, Config and History. Every agent has all of them, so none moves from one agent to the next, but for Universal, which has Skills, Instructions and History only; on a tab it does not have, it shows its first, and the tab comes back with the next agent. A count is 0 when there is nothing, and there is none where agentx does not read them. A tab with nothing to show is an Empty (§6 "Empty") with its own icon.

- Skills, MCPs and Plugins each list what the agent has, as it alone has it, in a table A to Z whose captions pin to its top: a skill, its description and where it comes from (`agents.skill-columns`); a server over its URL or command, its transport and its tools, or "Turned off" (`agents.server-columns`); a plugin with its tile, what it brings and its version (`agents.plugin-columns`). They are read-only: a click anywhere on a row opens the skill, the server or the plugin on its own screen, which drops a filter that hides it.
- Over the skills, how the agent holds them, in a block of its own (`card.bg`, 1px `card.border`, `card.radius`): its name in `type.row-name` over what the choice means in `type.secondary` `text.hint`, and at the right a segmented control of Symlink and Copy. An agent that reads Universal's folder has no such control: it sees what Universal holds. A change of the control converts the skills already there too, but for a copy edited in place, and the toast that confirms it says how many it kept.
- Every change is one command, saved as it is made, with a toast that names the file and offers Undo. There is no Undo for a file that did not exist. What a command changed shows when the inventory after it arrives, with the toast, once.
- What is typed and not saved is kept per agent, in memory, and shows again with its field: no change of agent, tab or page asks about it or loses it.
- Config lists the options the file sets, or all the agent has; the search looks through all of them. At the right of the search is the path of the file in `type.technical-sm` (§6 "Path"). Options are in the groups the file has them in, to any depth. A group is a row like the others: how many options it holds in place of a value, with a chevron after it as after a value that opens, and its last change, that of any option in it. A click anywhere on it opens it, and it stays open for the agent until the app quits. What it holds stands 20px further in; the other columns keep their places. A `shell.divider` line stands between the options and groups at the top alone, so an open group reads as one block. The search shows what matches with its groups open. `agents.option-columns`: the name, as the file has it, in `type.technical` over what it does in `type.row-desc`, the value, who changed it last. A value is edited in place: a switch, a menu of its choices, or a field (§6 "Inputs"), which saves on Enter or as it is left and takes back what was typed on Escape. A list, an object or a long text shows its size and opens a text area under its row, with Save. An option that is not set shows its default, dimmed. An empty text that is set says so, dimmed. One that goes against the agent's schema has a 12px triangle in `accent.attention` after its name, with no tooltip, and so does a closed group that holds one; it is saved all the same. A credential shows as it is, or covered (§6 "Covered value"). The last row, which stays in view under the options that scroll, is Add option: a click anywhere on it turns it into fields in the columns of the table, for a name and a value, with a menu of Text, Number and Group before the value, and Cancel and Add; a group takes no value and shows open. A group stands among the options beside it, and the options in it are sorted too. An open group ends in the same row in `type.secondary` `text.hint`, which adds to that group. The value goes to the file as it was typed. The changes of an option open under its row, each with Undo or Restore.
- A configuration file that does not parse shows an attention alert (§6 "Alert") with where, and Open in editor, in place of the options.
- Instructions shows its files in one card, a row each, open, over the Code pane, as a skill's files are (§6 "File list"), each named by its path (§6 "Path"). At the end of a row, always shown: when the file changed last. A file that is not there has a card with its place and Create file, which makes it and opens it in the editor. Above the files is a row with a switch that makes the agent read the universal instructions and says what that changes. Universal lists every agent with that switch. A switch that would replace a file with a text has that file beside it, and asks first in a confirm dialog. One the CLI cannot change is disabled, with its reason. Under the list, a neutral Alert (§6 "Alert") holds a prompt for any other agent, with a Copy button.
- History lists every change, the newest first, `agents.change-columns`: the change, who, when, and Undo, or Restore for a change a later one replaced, while the row is pointed at or holds the focus. A change is one line: an option's name in `type.technical`, what went, struck through, and what came, cut at the end of the line and whole on hover; or an instructions file's name with how many lines came, in `tone.primary.fg`, and went, in `tone.danger.fg`, however large the edit is, which opens the lines in a Code pane under the row. The Who column has a filter (§6 "Column title").
- Who made a change of an option is "You" in `text.secondary`, for one made in agentx, or "Outside agentx" in `text.hint`, whose tooltip says who that can be. A change of an instructions file has "–" there.

### Sheet (Activity log)

The sheet frame (§6 "Sheet") (`src/app/activity-log.tsx`): the last lines of the commands the app ran and how each ended, and what went wrong with the background scan: each start and stop of it, a scan or update check that failed, an error it reported and a warning it logged. What the CLI wrote shows in its own words, a message or hint as it is, and an event with no words as its JSON; the app words only the starts and stops of the scan. A sheet, since the log is looked at beside the screen whose action it explains, and from any screen; Settings and the palette open it.

- One block of lines, oldest first: `code.bg` with 1px `code.border`, `log.output-radius`, `type.technical-sm`, long lines wrapped. A line is its time in a `log.time-width` column, its text, and a note at the right: how long a command ran, and how it ended when it did not succeed. No rows to open, no dots and no filter: the log is read as a terminal is. Its text is selectable, so any part of it can be copied.
- Two colours: red means failed, `tone.attention.fg` means succeeded with warnings. A command that failed is `tone.danger.fg` with its last 5 lines of output under it, in the same colour and with no time. A command that succeeded with warnings, such as an import that could not take every skill, is `tone.attention.fg`, its note counting them ("3 warnings"), with its warnings under it, up to 50, in the same colour and with no time. A command that succeeded otherwise keeps its line only, in `text.secondary` with its time and note in `text.caption`. The background scan's lines that are no failure and a command's debug lines are `text.caption`, so the commands stand out. A scan the app restarts on purpose is no failure.
- The view stays at the end while lines arrive, and a view the user scrolled up stays where it is.
- The log keeps a fixed number of lines, each cut at a fixed length, and a line beyond the limit removes the oldest one: the app runs for days, and the log takes the same memory throughout. Under the block, one `type.technical-sm` `text.caption` line counts the lines kept and dropped, and at the right the failures, `tone.danger.fg` when there is one.
- Under the header, a switch row (§6 "Switch") that makes later commands and the serve child log at debug level. Off by default: debug lines cost an event per git call and fill the serve log's 25 MB within a few scans of a large library, so the user turns them on to look into one action. A command's debug lines go under its line; the scan's stay in its log file.
- Above the block, two small ghost buttons `button.gap` apart: one copies the lines as plain text, one shows the serve log file in the file manager. The sheet never reads that file: it is large, and a text editor reads it better.
- The log shows text made safe when it is recorded: a URL's credentials replaced, an inventory as counts, a file's content left out, long values and lines cut.

### Code pane

`code.bg`, `type.code`, grid `code.gutter 1fr`: line number in `code.line-number`, right-aligned · marker · text. Front matter and keys `code.frontmatter`, headings `code.heading`, list items `code.list`, prose `code.prose`. Diff tints: an added line on `diff.added-bg`, a removed line on `diff.removed-bg` with no number. On a tinted line, front matter takes `code.prose` so it keeps 4.5:1, and so does the line number of an added line. The text is selectable, so it can be copied; the line numbers and markers are not, so a copy holds only the file's text.

- Changed text: within a change, the text that differs between its removed lines and its added lines is marked as VS Code's diff editor marks it, with VS Code's own diff (copied into `src/vendor/vscode-diff`): a character diff of the whole change, extended to whole words where most of a word changed, with short kept runs between two changes joined into them. The changed text sits on `diff.removed-word` and `diff.added-word` in `code.strong`, since a line's own tone falls under 4.5:1 on those tints. White space counts, so a change of indentation is marked.
- A change with one side, only removed or only added lines, has its line tint alone. So does a change that takes longer than 100 ms to compare.

### Inline Markdown

A skill's description is one line of Markdown from its SKILL.md, so wherever it shows (a Skills row, the detail header, the Sources rows, the Add skill dialog) it renders its inline Markdown with `InlineMarkdown` (`src/components/inline-markdown.tsx`), read by marked's inline lexer. It renders inline elements only, so the line keeps its own type, colour, truncation or line clamp. A code span is `type.markdown-code` in `markdown.code-text` on `markdown.code-bg`, `markdown.code-radius`, 4px side padding; strong text is 600 in `markdown.strong`; emphasis is italic and strikethrough is struck. A link shows its text, as the line sits in a row that opens on a click. Block syntax stays as written. Accessible names and descriptions use the text without its Markdown (`markdownText`).

### File list (detail pane Files)

A `card.bg` card, `file-card.radius`, 1px `card.border`, one row per file: `file-row.height`, `file-row.padding-x`, a 1px `file-row.divider` between rows, `file-row.hover` on hover or focus.

- A row: a chevron (turns 90° when open), the path in `type.technical` (`file-row.path`, `file-row.path-open` while open), a `file-row.edited-label` status for a file the user changed, and the meta (line count, binary, or size) in `file-row.meta` at the right. An open row shows the file in the Code pane below it.
- SKILL.md comes first and open; the rest follow by path, a file the user removed among them.
- While the files are read, the card shows the SKILL.md row alone, open and with no meta, over a Code pane at `code.height` that holds a stand-in SKILL.md, blurred by `code.loading-blur` like frosted glass, with a `md` (20px) `Spinner` in `text.muted` at its centre. When the files come in, the stand-in fades out over the real SKILL.md, which fades in from the same blur to sharp (§8). Every skill has a SKILL.md, so the list keeps its place when the files come in. The stand-in is hidden from assistive technology; the spinner's status says the files are being read.
- The path of a file on disk opens it in the editor (§6 "Path"), at the same place as the button below.
- A file on disk has a Show in Finder button group (§6 "Button group") over the meta, beside the trigger, never inside it. While the row is hovered, focused or has its menu open, the meta fades out and the button fades in at the same spot. The meta stays laid out, so the row never shifts, and the button stays in the tab order throughout. A removed file has no button.
- The button opens the file at the skill's first place: the library when it holds the skill, else the first placement in the row's agent order. The chevron's menu lists every other placement, the path as the inventory carries it. A skill with one place has no chevron.

### Key hint

A key or key combination such as `esc` or `⌘K` (`KbdGroup` and `Kbd`, `src/components/ui/kbd.tsx`): `KbdGroup` is the hint, `key-hint.padding`, `key-hint.radius`, `button.secondary-bg`, `type.key-hint` `text.muted`. Each key of a combination is its own `Kbd` in it, `key-hint.gap` apart, so `⌘K` and `Ctrl K` space their keys the same way. `⌘` is the `3xs` command-key icon (§7), since the mono font lacks the glyph and each system draws its fallback at its own size and height.

### Inputs

`input.height`, `input.bg`, `input.border`, `input.radius`, padding 0 `input.padding-x`, `type.input`; focus `input.border-focus`. `type.input-mono` for URLs and commands. Search fields are shadcn's Input Group (`src/components/ui/input-group.tsx`): the magnifier on the left, in `input.placeholder` like the placeholder. List search field (Input `list-search`): `input.search-height`, `input.radius`, `input.search-padding`, `type.secondary`, the `xs` magnifier. Sources search (Input `search`): `add-search.height`, the same radius and padding, `type.input`, the `sm` magnifier. The name of a set in the sidebar (Input `nav`): 32 high, `shell.nav-radius`, `type.nav`, its text where the nav item's label is.

- An option's value in a row (Input `inline`): `input.inline-height`, `type.technical-sm`, no border and no fill until it is pointed at (`input.border`) or holds the focus (`input.bg`), so a list of fields reads as a list of values.
- A text of several lines (`src/components/ui/textarea.tsx`): `input.bg`, `input.border`, `textarea.radius`, `type.code`, as tall as its `rows`, the same focus and danger borders. Prose (Textarea `kind="prose"`), such as an eval's prompt, is in `type.input`.
- A field that opens a menu or a popover (`src/components/field-button.tsx`): a button that reads as an input, with the value, an icon before it if it has one, and the `xs` chevron at its end. Its name for a screen reader is the field's label and the value.

### Covered value

A value that holds a credential, while Hide sensitive values is on (§6 "Settings"): an agent's option in Config and History, and the URL or command of an MCP server. It shows as dots (`text-covered`), also while its field holds the focus. While it is pointed at or holds the focus, an `xs` eye follows the last dot (`src/components/reveal-button.tsx`): a click shows the value, and a click on the crossed-out eye covers it again.

### Settings

The Settings page (`src/screens/settings`): the serif page title, then one card per area, `settings.card-gap` apart and at most `settings.max-width` wide: This machine, Presentation, Skills, Editor, App, Snapshot.

- A card is shadcn's Card (`src/components/ui/card.tsx`, `SettingsCard` in `src/screens/settings/section.tsx`): `card.bg` with a 1px `card.border` and `card.radius`, padded `settings.card-padding`: its title in `type.settings-label` `text.primary`, then its rows, a 1px `card.border` hairline between two of them. A card with nothing to show is left out.
- A row is shadcn's Item (`src/components/ui/item.tsx`, `SettingsRow`), `settings.row-padding` above and below: the setting's name in `type.body` `text.primary` over its line in `type.secondary` `text.muted` at the left, its control at the right (a switch, small buttons, a value), up to three fifths of the row. What shows under the row, such as a field, a hint or a result, comes `settings.row-gap` below it. A switch row is a label, so a click anywhere on it toggles the switch (§6 "Switch").
- Inputs are `input.height`; a field at the right of a row is `settings.control-width` wide. Paths and ids are `type.technical`, ids in `text.hint`.
- A failure under a field is a refusal under a field (§6 "Refusal under a field").
- Presentation holds Hide sensitive values, off by default, which covers every value that holds a credential (§6 "Covered value"). It is about the screen alone; nothing else changes.
- This machine: the label field, the machine id, then where the library is and how much the store takes. The store is measured each time Settings shows, and its value says so until the measurement ends.
- Editor holds an app preference, not a machine setting (ADR 0013): it runs no command and saves the moment it changes. A radio group (§6 "Radio group") lists the editors found on this machine, and one chosen before that is gone since, so the choice still shows. A custom command is a mono input under the group, saved on Enter or when it loses focus, with a hint under it in `type.secondary` `text.hint`. Under them, the Open editor after creating a skill switch, off by default, another app preference.
- App holds app preferences too (ADR 0013, ADR 0019). Its first row is the app's name and version, then under it when the app last checked, as a date and time ("Last checked Dec 1 at 09:42"; Not checked yet before a check), then two inline links: Release notes, this version's GitHub release (none for a build that is no release, 0.0.0), and All releases, the releases page. At the right one button: Check for updates, secondary, which reads Checking… and is pending (§6) while it runs; with no update, a plain toast says so. Once a check finds an update, the line says it is available, Release notes becomes What's new, both until the app restarts, and the button follows the title bar (§6 "App update (title bar)"): Update, primary; Installing with the percent from 0%, `aria-busy`, the percent in a slot as wide as "100%" as on the pill; Restart to update, primary. It is one button through every phase, from Check for updates on: a morph button (§6 "Morph button"), so its width and colours ease to the next phase's. Either the pill or this button starts the install, and both show its phases; the download shows on the pill's rim alone. Then Update track, a segmented control (§6 "Segmented control", on the card) of Stable and Nightly, Nightly by default in a nightly build and Stable in a release; a change checks again in the background, so the title bar follows it. Then the Automatic update checks switch row, on by default. On macOS the last row is Terminal command: where `agentx` runs from in a terminal, with Install, which links the app's CLI as `~/.local/bin/agentx` and, when the login shell's `PATH` lacks that folder, adds it in the shell's startup file (no administrator's password), or Remove once that link is there. Another `agentx` that comes first on `PATH` is named with its path, and the row has no button: Install would not run, and the app's own link, if there, stays until the other one is removed. Install replaces only the app's own link or a link to nothing, never another `agentx`. A browser has no app, so there the card is left out. The wording is in `src/screens/settings/app.tsx`.
- Skills holds Import skills, Default skills folder, List new skills to publish, on by default (§6 "Publish status (title bar)"), then Ignore system files. Default skills folder shows the folder in `type.technical` `text.secondary`, or Library in `type.body`, then Use library (ghost, only while a folder is set) and Choose… (secondary), small morph buttons (§6 "Morph button") that show a `Spinner` while their command runs. Choose… opens the native open dialog for a folder. Import skills has one small secondary button, Import, which opens the adopt dialog (§6 "Adopt dialog") for every unmanaged skill, as the Unmanaged group's Import all does. With none to import, a line in `text.hint` under the row says so.
- This machine ends with Diagnostics (Run checks); App ends with Anonymous analytics and crash reporting, then Activity log (Show activity log). Run checks runs the startup checks again in a dialog over Settings (`src/app/checks-dialog.tsx`): the title says what runs, the first failure or You're all set, then the same check list as the startup layer, then Copy report (ghost, disabled while the checks run) and Done (primary, focused on open). Each check keeps room for its detail lines (`reservedLines` in `src/startup/checks.ts`), so the dialog keeps its size while the checks run. A check that fails after Done shows the startup layer.
- A choice that replaces something (an existing snapshot file on Save snapshot, the machine's settings on Apply snapshot) opens a confirm dialog with a danger confirm; a picked file's path shows in `type.technical` `text.caption`.
- The result of Apply snapshot is one `type.secondary` line per outcome: what it installed or updated in `text.secondary`, then the warnings in `tone.attention.fg` after an `AlertTriangleIcon` (`xs`). A skipped skill's name has a dotted underline and the CLI's reason as its tooltip. When nothing changed, the one line is `text.muted`.

### Back and Forward (title bar)

Two ghost icon buttons (§6 "Buttons") with arrows, 4 apart (`src/app/history-buttons.tsx`), at the main panel's left edge: clear of the traffic lights on macOS, and of a sheet beside the page. They step through the routes shown, as a browser does: a screen, a skill, a set, an agent, a server or a plugin that was opened is one step each. The route shown, opened again, is none, and a renamed or removed item gives its place to what shows after it. A button with nowhere to go is disabled. Each has a tooltip with its key.

- ⌘[ and ⌘], or ⌘← and ⌘→ outside a text field, on macOS; Alt+← and Alt+→ on Linux; and a keyboard's own Back and Forward keys. They do nothing while a menu, a popover, a dialog or a sheet over the page is open. The mouse's back and forward buttons step too. In a browser, its own keys do.
- Hidden while the startup layer shows, and out of reach until the startup checks pass, as the command field is.

### Publish status (title bar)

At the right end of the title bar (`src/app/publish-status.tsx`, drawn by `src/components/status-button.tsx`): a pill `shell.status-height` high, `shell.status-radius`, with the ghost button's fill (`button.ghost-bg`, hover `button.ghost-hover` with the label in `text.secondary`), since it is a button and every button has a resting shape. An 8px dot (`shell.status-dot-radius`) in a 16px box, then the label in `type.status` `shell.topbar-text`, with tabular figures so a count or percent that changes keeps its width. It shows how this machine stands with the sources the user can write to, and is about publishing alone: what there is to pull shows on the sidebar's update pill (§6 "Sidebar").

- States, from the inventory's library and its sources: something to publish (`shell.status-pending`), and All published, nothing to publish (`shell.status-published`). Both open the popover. With no source the user can write to, the pill is not there.
- The label counts the edited skills of the sources the user can write to, with the predicate the Skills screen's banners use (`hasEditsToPublish` in `src/screens/skills/writable.ts`), so the title bar and the Skills screen never disagree, and the skills of this machine, never published. List new skills to publish in Settings, off, leaves the skills of this machine out of the count and the popover.
- No tooltip. The pill keeps its label as its accessible name.
- Beside the pill, never inside it, a visually hidden polite live region (an `output`, whose role is `status`: `StatusAnnouncement`) holds the summary label, so a screen reader announces a change a background check brings. It never holds the publish's progress.
- The popover (§6 "Popover (Filter)" for its frame, `popover.padding` for grouped content) opens below the pill, aligned to its end. A group for each source something goes to, captioned To and its short form in `popover.caption`; a skill of this machine is in the group of the source its first publish goes to, the Default or the only one, and with neither, in a last group until the user picks one. A row, `popover.row-radius`, `popover.row-hover` on hover, holds the round checkbox (§6 "Checkbox (popover)"), the skill's name in `type.secondary` `text.primary`, a neutral New pill (§6 "Pills (status)") when it was never published, and Edit, a link in `type.secondary`, at its right end. A click anywhere on the row but on Edit checks the skill. Every skill that has a source to go to starts checked. Edit opens the Publish dialog (§6 "Publish dialog (detail pane)") over the popover, which stays open. The groups scroll when the window has no room for them all. In the footer, at the right, a small primary Publish publishes the checked skills, one command after another, and closes the popover; it is disabled while none is checked. With nothing to publish, one `type.secondary` `text.muted` line says so, and there is no footer. The popover is at least `popover.width` and widens to fit its content, up to `popover.max-width`.
- While the publish runs, and until the inventory that follows arrives, the label counts its progress and the pill is `aria-busy`; so is Publish, with a `Spinner`. The run's progress also runs on the pill's rim, the `sm` progress rim (§8 "Progress rim").
- Hidden while the startup layer shows, and until the inventory and the sources are read, so it never guesses a state.

### App update (title bar)

Left of the publish status, `button.gap` apart (`src/app/app-update-status.tsx`, which holds its wording): the same pill (§6 "Publish status (title bar)"), with the `ArrowUpIcon` (`2xs`, `accent.primary`) in the dot's box. It shows only while a check found an update of the app (ADR 0019), and never in a browser. It has three phases, and its width eases from one to the next as a morph button's does (§6 "Morph button"), without clipping its rim:

- Available: Update to latest version, whatever the version, so the pill stays short; its tooltip names the version the click downloads and installs.
- Installing, with the download's percent, 0% until the server gives a size: `aria-busy`, the percent right-aligned in a slot as wide as "100%" (`CountSlot`), so it never moves "Installing" or resizes the pill, no tooltip, and the download on the pill's rim, the `sm` progress rim (§8 "Progress rim"), wherever the install started. A failed install says so in a failure toast and the pill goes back to available. A check that finds a newer update replaces the one offered, with no notice; an install installs the newest update the checks found, so when one found a newer version after the pill showed, that is the version installed.
- Installed: Restart to update, with the tooltip "Restart agentx to finish the update"; a click restarts the app into the new version. The app never restarts on its own.
- A visually hidden polite live region beside the pill (`StatusAnnouncement`) holds the phase, never the percent.
- The command field always stays centred in the title bar at its full width. When the pills have too little room beside it, `button.gap` apart, this pill alone narrows and cuts its label with an ellipsis; the publish status keeps its width.
- The app checks after the startup checks pass, never during them, and once a day while it runs, unless Automatic update checks is off in Settings (§6 "Settings").
- On macOS the app menu holds Settings… (⌘,) and Check for Updates… under About, as Mac apps place them (`src-tauri/src/app_menu.rs`, `src/app/app-menu.ts`). Check for Updates… checks at once, as Check for updates in Settings does. ⌘, (Ctrl+, on Linux) opens Settings from the app too, once the startup checks pass.

### Sidebar

The nav items in sidebar order, `shell.nav-gap` apart, with Settings at the bottom of the sidebar. A nav item can have a submenu under it: the screens nested under it, such as Sources and Evals under Skills, and what else belongs there, each with its icon under the parent's label, 32 high. A submenu shows only while its parent or one of its nested screens does, and folds open and closed (§8). A parent is active on its own routes and not on its nested screen's: Skills is active on a skill and on Update review, Sources alone on its page.

The sets (§6 "Sets") come after Evals, under a line in `shell.divider` as wide as the items' contents (`Separator`), by name, each 32 high with its dot in the icon's place and the count of its skills at the end, a `Spinner` once a command has been changing the set for `spinner.delay`. Then comes New set, there with no set too. When the window has no room for them all, the sets alone scroll, and the open one is brought into view. An open set is the active item, in place of Skills. A double click on a set renames it, and a right-click opens its menu. New set, and a set that is renamed, turns into a field in its own place (Input `nav`): Enter or leaving it saves, Escape cancels, and it stays, pending, until the inventory with the name arrives. The dot of a set that is renamed is a ghost `chip` button that opens the ten colours in a menu; the one picked shows on the dot at once, is saved with the name, and gives the focus back to the field.

While the last update check found an update the app offers (one with no pending merge), the Skills item shows the update pill (§6 "Pills (status)") at its right end, 8 in and centred on it. The pill is a sibling of the link laid over it, never inside it, so a click opens the Update skills dialog (§6 "Update skills dialog") and goes nowhere. It goes once no update is left.

### Sources screen

The Sources screen (`src/screens/sources`), under Skills: the serif page title with Refresh all and Add source, the search field, the source pills, the card of the open source, then the select-all row and the skill list.

- The header: the page title, and at its right, `button.gap` apart, Refresh all and Add source, both secondary. Refresh all runs one `source fetch --all`; until it ends it is pending (§6): `aria-busy` and disabled, with a `Spinner` in the refresh icon's place, so it keeps its size. It is disabled while there is no source.
- A source pill (`source-pill.*`, `button.radius`) holds the accent dot (`tone.primary.fg`; the pill's text colour on the active pill) of a source with new skills the user has not seen, the source's short name, and its skill count in `type.technical-sm` (`source-pill.count`, `source-pill.active-count` on the active pill), which the inventory gives for every fetched source, so every pill's count shows and changes in the same frame. The open source's skills come from serve's `listing`, which serve answers from memory for the commit the inventory gives the source.
- The pills: the sources in the order they were added. The first one is open until another pill is opened.
- Add source opens a dialog with one mono field. Add closes it at once, and `source add` runs while the user goes on: each link being added is a Stop pill (§6 "Stop pill") after the source pills, the place its source's pill will take, so nothing moves when the source's own pill replaces it. The new source then opens with every skill selected, unless another pill was opened meanwhile. A failure is an error toast in the CLI's words, a source git cannot reach as "Couldn't reach {link}".
- Search looks across every source (serve's `search`). While its answer shows, each pill counts its matches in place of its skills, 0 included. The list holds the open source's matches, and a click on another pill shows that source's matches. Clearing the field ends the search, and so do Refresh all and a source added with Add source; opening the Add source dialog does not.
- The card of the open source: `source-card.bg`, a 1px `source-card.border`, `source-card.radius`. The name in `type.source-name`, then neutral pills: Default on the source a first publish goes to, and Writable or Read-only once the access is known; and under them the full URL with its `#pin` in `type.technical-sm` `text.muted`, a link that opens the repository in the browser, underlined on hover; at its right, Refresh (secondary), Remove (quiet danger) and, on a source the user can write to, a ghost three-dots menu with Make default or Stop using as default, `button.gap` apart. Under it, after a 1px `source-card.divider` rule, a strip of four facts, each a `type.secondary` `source-card.fact-label` label over a `type.technical-sm` value in `source-card.fact-value`, a never-fetched source's Fetched in `tone.attention.fg`; an empty source has no branch and no commit to show. The name, the URL and the facts' values are selectable, so they can be copied; a drag across the URL selects it and opens nothing. While a search's answer shows, the card folds away (§8 "Sources search") and the matches take its place. A source that holds no skill yet says so in the list's place, and one the user can write to that Skills is where to publish to it.
- The select-all row: one checkbox (§6 "Checkbox (popover)"), checked, mixed or not as the selection is, its label in `type.secondary` `text.secondary` counting the selection. In Sources the selection spans sources: opening another pill keeps it, the row counts the open list's part, the floating bar counts the whole, and clearing the row deselects only the open list's cards. Add runs one `skill add` per source, `--all` for each source whose listing was selected whole. In Sources it sits at the right: the label, then the checkbox, centred over the round checks of the cards. The Add skill and Update skills dialogs keep the checkbox first, at the left, over their column of checkboxes.
- The new-skills toggle (`Toggle`, `kind="new-skills"`): after the count in the source card's Skills fact, while the source holds new skills, how many, such as "2 new". `pill.height`, `pill.radius`, `type.pill`, `accent.primary` on `button.ghost-bg`; on, `pill.update-*`. A click lists only the new skills, and the select-all row then counts and selects those; another click lists every skill again, and so does opening a source.
- The skill list: one column, a card per skill, `add-card.spacing` apart, A to Z by name whatever their state, so a card keeps its place when its skill is added or removed. Each card is an accordion item (`src/components/ui/accordion.tsx`, variant `list`): `card.bg`, a 1px `card.border`, `add-card.radius`, `add-card.hover-border` on hover; a selected skill's card `add-card.selected-bg` and `add-card.selected-border`.
- A closed card is one row of `file-row.height`, `file-row.padding-x`: a chevron in `file-row.meta` (turns 90° when open, as in the File list), the name in `type.row-name` `text.primary`, then one line of the description in `type.row-desc` `text.muted`, both truncated, the description filling the rest of the row. At the end, the round check (§6 "Round check"). A skill this machine holds already has its status there instead, in `type.secondary` 500: Added (`add-card.status-added`), Name taken (`add-card.status-taken`) when another skill holds its name. When this machine recorded it in the inventory's installs (a source's skill by its source and subpath), Added reads Added on and the date its skill was last added, all in `add-card.status-added`, and a card that can be selected shows the date its skill was last removed before the check, in `type.technical-sm` `file-row.meta`, as the row's meta, so the check keeps its place. An open Name taken card says under its row what holds the name and how to free it, for example "Your library has xlsx skill from zeta/tools. Remove or rename it to add this skill.", the name of that library skill a `text.primary` underlined link that opens it on the Skills screen.
- Added is a button (`src/components/remove-swap.tsx`) in a 32px high hit area that ends where the check's ring would. While it is hovered or focused, Remove takes its place at once, in `type.secondary` 500 `add-card.status-remove`, with no fill; both words share one cell, so nothing moves. Remove opens the Remove dialog of Skills (§6 "Banner actions and dialogs"), which lists every agent that sees the skill; its Remove runs `skill remove <name>`, which takes the skill out of the library and every placement agentx made, Universal's included, so every agent loses it at once, with every folder of it in an agent's skills folder that holds the same files. A folder of the same name that holds other files stays. Remove stays shown, disabled, until the inventory after the command arrives.
- The row opens and closes on a click anywhere but the check, and several can be open at once; only the check selects. The row and the check each draw the focus outline inside the card. A row whose SKILL.md is not read yet stays closed while it is read: a `sm` `Spinner` in `text.muted` takes the description's place, with no text, as the read is often too quick to read it; its tooltip (§6 "Tooltip") and its status say Loading skill…, and the row is `aria-busy`; it opens when the read ends, so the card grows once, to its full content. A click while it waits cancels the open. While open, the row's description line hides, since the frontmatter of SKILL.md holds it, and the skill's path (its folder in the source, or the source for a skill at its root) sits beside the name in the same row, on the name's baseline, an inline link in `type.secondary` `text.secondary`, `text.primary` and underlined on hover, truncated from its start when long, with the `2xs` external-link icon after it, which opens the skill's directory on its source's web page at the commit the source was fetched at (GitHub's `/tree/` page, GitLab's `/-/tree/`; no link for another host). The trigger lies under the whole row, so the link takes its own clicks and every other click opens or closes the row. The list keeps its scroll as a row opens, so the content shows below the row, below the fold if need be. Under the row come, for a skill that cannot be selected, why in `type.secondary` `text.hint`, wrapped, `file-row.padding-x` in then the skill's SKILL.md in the Code pane, edge to edge. When it cannot be read, one `type.secondary` `text.hint` line on `code.bg` takes its place.
- Only the cards near what shows are in the document, so a source of thousands of skills stays quick; the list scrolls with the screen, and an open card takes its measured height.
- Remove opens a dialog (§6 "Dialog") with no line under its title. When this machine has skills from the source, a checkbox offers to remove them too, unticked, their names listed under it in `type.technical` `text.muted`; the confirm is a danger button.

### Command palette

The ⌘K palette (`src/app/command-palette.tsx`): Actions, Go to, Skills, in that order, each under its caption. A row is its icon in `palette.icon`, its label in `type.body` and an optional hint in `type.palette-hint`; typing keeps the rows whose label holds the text.

- Actions shows an action only when it has something to act on: Publish while skills are checked in the publish status's popover, for those skills, with how many. The palette's check for updates is Check updates of the Skills header (§6 "Skills header"). The action that opens the activity log is last.
- Skills lists every skill in the Skills list's order, its origin as the hint; while nothing is typed, only the first four, so the actions and screens stay in view.

## 7. Iconography

Stroke icons on a 24 grid, `stroke-width` 1.75–2.25, round caps and joins. No fills. No icon fonts, no emoji.

An icon is a hand-written React component that takes the text colour; an illustration (such as the agentx mark) is an SVG file in `src/assets` shown as `<img>`.

Sizes: `3xs` 10px (in a key hint), `2xs` 12px (in a pill), `xs` 14px, `sm` 15px, `md` 16px (the default), `lg` 18px, `xl` 28px (in the drop overlay's tile).

The product mark is `shell.logo-mark` on `shell.logo-bg` with a 1px `shell.logo-ring` ring: 30px with `shell.logo-radius` in the sidebar (the height of the product name and machine label beside it), 40px with `startup.logo-radius` on the startup layer. Its SVG is also the source of the app icons: after changing it, run `pnpm tauri icon src/assets/agentx-mark.svg` and keep only the files `src-tauri/tauri.conf.json` lists. The SVG holds the two colours as hex values (`lime-400`, `gray-990`); change them together with the tokens.

## 8. Motion

Nothing loops forever, and nothing waits on purpose. Two things loop, each only while something runs. The `Spinner` of a pending control (§6), of a running check, or of a read the screen waits on, such as a skill's files, turns only while its command runs and stops when the command ends. A progress rim (below), on the Add skills bar or the sync pill, draws only while its command runs, and stops once it has faded.

- Reduced motion: when the system asks for reduced motion, every CSS animation and transition ends at once (in 1ms, so its end still lands), in `src/styles/index.css`. The `Spinner` still turns. The morph button and the progress rim, which animate from script, check it themselves (below).
- Coming back to a screen: it shows as the user left it, with no motion. An open sheet or dialog, a floating bar and whatever else enters with an animation are in their place at once (`src/app/kept-screens.tsx`).
- Hover and background changes: no transition, or at most `.2s`.
- Switches: the track changes colour in `.2s`; the knob moves with no transition.
- File list chevron: `rotate(90deg)` in `.15s`. The History sheet's chevron turns with no transition.
- File row: the meta and the Show in Finder button swap by opacity in `.15s`.
- Files read (`animate-code-reveal`, `animate-code-loading-out`): when a skill's files come in, the blurred stand-in SKILL.md and its spinner fade out while the real SKILL.md fades in, its blur going from `code.loading-blur` to none, both `.3s ease-out`. A skill whose files are already read shows them at once.
- Dialogs and the palette: shadcn's own open and close classes (tw-animate-css). The content fades and zooms from 95% in `.2s`, and back the same way when it closes; its `shell.scrim-strong` fades in and out in `.15s`.
- Sheets: shadcn's own open and close classes for a sheet on the right side (tw-animate-css), in the one `Sheet` (`src/components/ui/sheet.tsx`). The sheet slides in from past the window's right edge (`sheet.slide`: its width plus `sheet.inset`) in `.5s`, and back out in `.3s`, `ease-in-out`, and takes no clicks on the way out. The `shell.scrim` of a modal one fades in and out with it.
- Popovers (the publish status, the Filter popovers): shadcn's own open and close classes. The popover fades in and zooms from 95% at `popover.origin`, sliding 8px in from its trigger's side, in `.15s`; it fades and zooms out the same way when it closes, and takes no clicks on the way out.
- Floating bar (`animate-floating-bar`, `animate-floating-bar-out`): it slides up from below the window's bottom edge (its height plus `floating-bar.offset`) as it fades in, `.28s` ease-out, when it appears. Once nothing is selected and no install runs, it slides back down below the edge as it fades out, `.22s` ease-in, still showing what it last showed, and takes no clicks on the way out (`src/screens/sources/action-bar.tsx`, `FloatingActionBar`). Selected again before it is gone, it stays.
- Progress rim (`src/components/progress-rim/progress-rim.tsx`, `rim-progress.ts`, `rim-shader.ts`): the progress of a long command on the rim of a bar, along its corners. While `skill add` runs, two arcs of light grow on the floating bar's border from its bottom centre, up each side, and meet at the top. A WebGL shader draws them on a canvas 26px larger than the bar on each side: a thin line in `floating-bar.rim` with `floating-bar.rim-flow` drifting through it, a soft glow outward that breathes, light that is faint at the tail and brightest at the head, and a 42px soft leading edge. The rim fades in over `.5s`. It never shows the CLI's steps as they come, since they arrive in bursts (three per skill and a rescan): it creeps toward 90% on its own, as a browser's loading bar does, and the steps only raise the floor it eases toward, at most 16% a second, so it never jumps and never reads as done before the run is. When the run ends, the end takes `1.79s`, and each phase is a share of it, so the whole end gets longer or shorter at once: the rim eases into 100% over the first 67% and the two arcs join from 33.5% to 83.8%; from 67% to 90.5% a bright band sweeps from the top centre back down both sides (smootherstep), its light rising fast and falling away; from 92.2% the rim fades out (smootherstep). Only then does the bar close if no skill is selected. A stopped or failed run drains back toward the bottom centre fast (`8` a second) and fades as it goes: it takes `.31s`, and fades from 16% of it (smootherstep). Reduced motion turns the sweep into one brief brightening of the whole rim. Reduced motion keeps the light still; the progress itself still grows. When the pill changes size, the rim is drawn again at the new size before the pill is shown, so it never blinks out. Without WebGL nothing is drawn and the bar keeps the same timing. The same rim, `sm`, runs on the title bar's sync pill while a publish of several skills runs (§6 "Publish status (title bar)"): a canvas 14px larger than the pill, with a glow and head at 0.45 of the size and 0.55 of the brightness, so it reads as a hint beside the label, which still counts the skills. On so small a pill the joined ring would outshine the sweep, so as its arcs join the ring turns faint (its line at 0.45 of the light and 0.8 of the width, its glow at 0.15) and the band, unchanged, stands out from it.
- Sidebar submenu (`animate-submenu-open`, `animate-submenu-close`, on shadcn's `Collapsible`): its height goes from 0 to full in `.2s` ease-out as it opens, and back as it closes. Its contents keep their full height and are cut at its bottom edge, and the items below move with it. A submenu that is open at launch does not animate.
- Drop overlay (`animate-fade-in`, `animate-drop-zone`): the overlay fades in in `.2s` while its icon and words fade in from 98% scale, `.24s` `cubic-bezier(0.22, 1, 0.36, 1)`; it goes at once.
- Drag stack (`src/screens/skills/drag-stack.tsx`): as a drag of skills starts, a card leaves each row and lands in the stack at the pointer, `.34s` `cubic-bezier(0.22, 1, 0.36, 1)`, each 22ms after the one above it. Dropped on a set, the stack shrinks into it as it fades, `.18s` ease-in; given up, the cards fly back to their rows, `.24s`. The dragged rows are dimmed meanwhile. Reduced motion shows the stack in place and takes it away at once.
- Startup check running (`animate-check-spin`): the status ring turns once a second, linear, until the check settles.
- Pending controls (`Spinner` in `src/components/ui/spinner.tsx`, `animate-check-spin`): the same ring, once a second, linear, for the whole command; a control with a leading icon, such as Check updates or Check tools, shows it in the icon's place, so a long check reads as busy past its first second.
- Screens fade in (`animate-fade-in`): opacity 0 → 1 over `.2s ease-out` when they mount, once the startup checks pass; a passing launch shows no startup layer.
- A launch with a kept inventory shows its screens with the first frame, with no fade, under a frosted pane: `shell.loading-veil` with a `shell.panel-loading-blur` backdrop blur, and on top the launch progress of an empty panel (the `Spinner`, Starting the app…, and from 5 seconds how much longer the check keeps trying). The pane takes every click and key, the screen under it is inert, and a screen's own shortcuts, such as the arrows of the skill list, wait for the checks, so nothing in the main panel starts before they pass. The sidebar, the command field and the publish status look as always but are inert, and ⌘K opens nothing, until the checks pass; the title bar still drags the window. This holds on a launch with no kept inventory too. When the checks pass, the pane fades out in `.3s` (`animate-code-loading-out`).
- A launch with no kept inventory shows, from its first frame, a `Spinner` and a status line (`type.secondary`, `text.muted`) in the empty panel, faded in the same way. The line says only that the app loads, not which check runs. From 5s into a check, a countdown line under it (`type.row-desc`, `text.hint`).
- Sources search: when a search's answer comes in, the source card fades out (`.15s`) while its room closes, its one grid row going from `1fr` to `0fr` (`source-card.rows`) with its `page.title-gap`, `.3s` `ease-in-out`. The card is not clipped: the select-all row and the list sit over it on the page's background, so the matches move up over the fading card and it is never seen cut. Once folded it is hidden. The list stays mounted, so the matches replace the listing with no blank frame. Clearing the search turns it back: the room opens and the card fades in together, `.3s`. Reduced motion shows each state at once.
- Diff pane choice: `opacity .2s, box-shadow .2s`.
- Hover card: `hover-card.open-delay` .2s after the pointer reaches its trigger, so a pointer passing over the text opens nothing; `hover-card.close-delay` .3s after it leaves, so it can cross into the card. Each is a number passed to the hover card (`openDelay`, `closeDelay`). It appears and goes with no transition.
- Button enable and disable, every variant: `opacity .2s`.
