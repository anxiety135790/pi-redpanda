# Upstream Port Queue

What has been published upstream but not yet reviewed into Red Panda's vendored trees.
Checked against the npm registry on 2026-12-26 with `npm run upstream:check`.

| Component | Fork baseline | Synced through | Latest published | Pending |
| --- | --- | --- | --- | --- |
| `pi-starline` (`src/starline/`) | `0.12.0` | `0.15.0` | `0.16.1` | `0.16.0`, `0.16.1` |
| `pi-tidy` (`src/tidy/`) | `0.9.5` | `0.14.1` (plus the `0.14.2` provider glyph) | `0.15.1` | `0.14.0`, most of `0.14.2`, `0.15.0`, `0.15.1` |
| Pi host (devDependency) | `1.7.0` | `1.12.0` | `1.12.0` | none — typecheck and tests run green on `1.12.0` |

Upstream sources are read from the published tarballs (`npm pack pi-starline@<v>`), never copied
wholesale: Red Panda replaces the statusline chrome, settings UI, rainbow borders, pill API and
message frames with its own, so each item below is ported or adapted file by file.

## Ported

- `pi-starline` `0.15.0` (the three items under 0.15.0 below): ported as `eb49458`.
- `pi-tidy` `0.13.2` (both fixes): ported as `64c3578`, covered by `tests/background-jobs.cjs`.
- `pi-tidy` `0.14.1` (run-start group boundary) and the `0.14.2` `google-ai-ultra` glyph: ported as `17db9e6`.

Status of each section below says whether it is still waiting.

## pi-starline `0.15.0` (2026-12-15) — ported

- **Context breakdown counts compactions** (`extensions/starline/context-breakdown.ts`) — reads
  `sessionManager.getBranch()` and reports `compactions: { count, lastTokens }` for the current branch
  only. Maps onto `src/starline/context-breakdown.ts` (`ContextProbe` already takes `branch`).
  Port candidate; needs a `/starline context` row or bubble line to surface it, which is fork-local UI.
- **Model pill follows the provider** (`icons.ts`, `footer.ts`) — `PROVIDER_ICONS` maps
  openai/anthropic/deepseek/google to a Nerd Font glyph, and `icons.model` unset now means "use the
  provider's glyph" (`modelConfigured`). Pairs with pi-tidy's reply-header provider glyph, which the
  fork draws itself. Port the table, decide whether the fork's `model` default becomes provider-driven.
- **Pill bubble copies the session file path** (`pill-actions.ts`, `pill-bubble.ts`) — the top edge of
  the session/tree bubble copies the JSONL path (`copyToClipboard` + 1200 ms "copied" feedback)
  instead of the session text. Small, self-contained; good first port.

## pi-starline `0.16.0` / `0.16.1` (2026-12-23 / 2026-12-24) — waiting

These replace or extend the fork's own bubble chrome, so they get their own change rather than a
copy. The `titleAction` support ported with `0.15.0` is what the scroll work builds on.

- **New `mcp` pill** (`mcp-pill.ts` 224 lines, `mcp-view.ts` 413 lines, `config.ts`, `pill-config.ts`,
  `index.ts` wiring) — a segment that lists connected MCP servers from `pi.getAllTools()` and
  `pi.getPendingNamespaces()`, with a click-through view. No counterpart in the fork: needs a new
  segment name in `src/starline/pill-config.ts`, a `mcp` colour in `src/starline/config.ts`, and a
  renderer beside `subagent-fleet.ts` / `pull-bubble.ts`. Largest single port; gate behind the pill
  being enabled, like `subagents`.
- **Scrollable pill bubbles** (`pill-bubble.ts`, 278 changed lines, `types/pill-api` extended with
  `PillBubbleHandle`) — row budget, scrollbar thumb, scroll-into-view for the selection, rows that keep
  the bubble open, and in-place body refresh (the tree pill's `⋮ N turns` folds expand without
  reopening). The fork's `src/starline/pill-bubble.ts` predates this refactor, so this is an adapt,
  not a copy; it also changes `pill-api.d.ts`, which `docs/PILL-API.md` documents.
- **Tree pill / tree view** (`tree-pill.ts`, `tree-view.ts`, ~55 / ~64 lines) — fold rows and
  refresh-in-place ride on the bubble handle above. Only relevant if the fork ever ports the `tree`
  pill, which is currently a deliberate non-port (see `docs/ATTRIBUTION.md`).
- **Render-churn reduction** (`index.ts`) — the session timer now refreshes only when a shown
  segment's label actually changed (duration label compared, MCP fingerprint compared). Cheap and
  independent of the UI work; worth porting on its own.
- Cosmetic: `git.ts`, `mouse/capabilities.ts`, `package-version.ts`, `icons.ts` are type-style and
  formatting only (`| "REBASING"` on one line, `"a" | "b"` collapsed). No behaviour to port.

## pi-tidy `0.13.2` (2026-12-07) — ported

- **Background-job row attribution** (`src/tools/background-jobs.ts` in upstream; the fork keeps
  `src/tidy/tools/background-jobs.ts`) — a finished job no longer takes the exit code, signal and
  times of a later answer that contradicted its ending (#117).
- **Job spinner starts on its first second** instead of waiting for the once-a-minute tick (#118).
  Both are small, direct ports into the fork's job rows; both are bug fixes users can see.

## pi-tidy `0.14.0` (2026-12-08) — waiting

The upstream rename (`background-jobs.ts` → `launched-work.ts` + `work-rows.ts`) and the shared row
kind would replace the job rows this fork maintains; port it as its own change.

- **`details.backgroundJob` / `details.backgroundJobs` from any extension** (#114) — a foreign
  extension can now drive a job row, and a text report for that job stops being drawn as a block.
  Upstream renamed `background-jobs.ts` → `launched-work.ts` and added `work-rows.ts`; the fork would
  need the same split plus its own frame styling. Medium effort, real value (pi-processes,
  sub-agents and other background tools then look alike).
- **One row kind for every background start** — a `process start` call keeps its own row and the job
  row sits under it; failed sub-agents no longer hold a row in a folded group; a turn summary counts
  failed jobs beside failed sub-agents; clicking an opened row's text no longer closes it.
- **Fixed:** pi-processes 0.14 notifications hidden under their job's row again.

## pi-tidy `0.14.1` / `0.14.2` (2026-12-15) — `0.14.1` ported, rest waiting

`0.14.1` landed. The `◐ waiting` row, the `thinking` row that keeps spinning on a provider-side
thought, and `foldedReplyGap` all sit on upstream's turn layout (`stepGap`, `GAP_PART`, thinking
events), which this fork replaces with its own frames and working indicator — they need a port in
that shape.

- **`◐ waiting  12s` row** above the editor while a request has no answer yet, and the `thinking` row
  keeps spinning while the provider holds a thought open (summary-only reasoning providers). Both land
  in the fork's working-indicator / turn state, which already owns those rows.
- **`foldedReplyGap`** setting (blank row between a folded run's summary and its reply, off by
  default) — a config key in `src/tidy/config.ts` plus a gap in `turn-view.ts`.
- Fixed runs that started without a user message opening to an empty line (#121).

## pi-tidy `0.15.0` (2026-12-24) — waiting

New `/tidy` settings surface; the fork keeps its own settings UI, so this waits on that decision.

- **`foldNotices` / `foldMessages` / `foldPrompts`** (#116) — fold what other extensions add to a run
  (info notices, `customType` messages, messages sent in your name) into the run's summary, with the
  card drawn where it arrived when opened. New config keys and turn bookkeeping; the fork's
  `turn-extras.ts`-equivalent does not exist yet (upstream renamed `delegate-notices.ts` →
  `turn-extras.ts`).
- **`thinkingOpen`** (#124) — start thinking blocks open instead of folded.
- Fixed folded runs that lost their reply when an extension kept the run going (#122).

## pi-tidy `0.15.1` (2026-12-24) — waiting

Upstream restructures `patchContainerBoxes` and discovers `CustomEntryComponent` through
`InteractiveMode.addCustomEntryToChat`; this fork patches the same components in its own style
(`src/tidy/messages/message-frame.ts`, `tests/message-frames-hex.cjs`), so the capability has to be
added there rather than copied.

- **`registerEntryRenderer` entries framed** — display-only session entries (e.g. pi-memory-folders'
  startup summary) were unstyled under pi's filled `customMessageBg`; upstream discovers
  `CustomEntryComponent` via `InteractiveMode.addCustomEntryToChat` and frames it like custom
  messages. Directly relevant to the fork's `src/tidy/messages/message-frame.ts`.
- Removed WezTerm from the OSC 22 pointer-shape list (`hover.ts`).

## Suggested order for what is left

1. pi-tidy `0.14.2` waiting + thinking rows, in this fork's working-indicator shape.
2. pi-tidy `0.15.1` entry-renderer framing, then `0.14.0` background-job unification.
3. pi-starline `0.16.x`: scrollable bubble body first, `mcp` pill after it (the pill's click-through
   view wants the scrolling body).
4. pi-tidy `0.15.0` fold-the-extension-noise set — biggest config surface, needs its own `/tidy`
   settings discussion because the fork keeps its own settings UI.

`pi-starline` `0.16.x` also carries a render-churn change in `index.ts` (the session timer only
repaints when a shown label actually changed); the fork already compares the duration label before
repainting, so only the MCP fingerprint half is missing, and it arrives with the pill.
