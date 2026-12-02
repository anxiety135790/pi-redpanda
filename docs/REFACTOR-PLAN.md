# Pi Red Panda Refactoring Plan & Execution Checklist

Status: P0, P1, P2, and P3 are fully executed and passing automated tests; P4 documentation and packaging scope are complete, while the manual terminal matrix remains pending. File classification is complete.

## 1. Goals & Boundaries

Goal: Preserve the confirmed transparent user message rounded frames, tool folding, Starline status bar, and mouse support; make commands verifiable, configuration valid, reloads reliable, and source code maintainable.

Principles: Establish a baseline first, then fix bugs, then adjust structure; keep bug fixes and pure refactors in separate batches. Keep `src/index.ts` as the entry point and preserve existing config locations; do not rewrite the entire rendering system, and do not introduce a DI framework, event bus, or a second component library. Do not split files solely because of line count.

Out of scope for this round: automatic font installation, animated rainbow, web UI, new plugin system, wholesale replacement of inlined Starline/Tidy.

## 2. Current Classification

| Path | Category | Runtime Package |
| --- | --- | --- |
| package.json | Pi extension manifest | Required |
| src/index.ts | Integration entry | Required |
| src/starline/ | Editor, status bar, config & interactions | Required |
| src/tidy/ | Message/tool display, folding, copy | Required |
| src/red-panda-library/*.txt | 16 startup mascots | Recommended; built-in fallback if missing |
| tests/ | Regression verification | Dev-only; optional at runtime |
| docs/ | Architecture, operations & refactor notes | Dev docs |
| archive/artwork/art.txt | Unreferenced raw mascot asset | Not needed |
| archive/artwork/variants-sheet-ref.jpg | Mascot reference image | Not needed |
| archive/misc/legacy-nul.txt | Original root `nul` file, safely renamed | Not needed |

External configs: `tidy` section of `~/.pi/agent/settings.json`; `~/.pi/agent/starline.json`. Respects `PI_CODING_AGENT_DIR`. Migration only backs up relevant configs and never packages auth, sessions, cookies, or machine-private paths.

## 3. Observed Issues & Risks

### Confirmed

- User message frame passed HEX color values to `theme.fg`, throwing and falling back to native background: fixed user frame path, regression test added, display verified by user.
- `normalizeUiFeatures` in `src/starline/config.ts` forced `copyFriendly` to `false`, ignoring saved user option.
- Header cache in `src/index.ts` only considered `theme` and omitted the rainbow toggle state.
- `/rainbow` both toggled the mode and opened the general settings menu; opening it twice flipped the state back, violating stable menu expectations.
- `rainbowModeActive` and `toggleRainbowMode` were unused dead code; rainbow is a static per-character color gradient, not a dynamic animation or continuous gradient.
- The `pathDepth` branch in `settings-command.ts` used `maxSegments`, whereas the config type field is `depth`. Needs fix after testing save and re-read.
- Other message types in `message-frame.ts` still had `theme.fg(borderColor, ...)` calls; HEX support must cover all relevant display paths.
- Tests relied on `PI_TEST_MODULES` pointing to local Pi installation without a standard `npm test`/`typecheck` workflow.
- Root directory lacked Git metadata, README, and `tsconfig`; no version rollback or typecheck guard before large edits.

### Unverified (No Fix Claimed Yet)

- Whether global slots, prototype patches, closures, and menu handlers read new state or double-wrap after `/reload`.
- Compatibility when multiple extensions simultaneously take over the editor or message rendering.
- Header narrow-screen overflow, system info refresh strategy, consistency between session CWD and `process.cwd`.
- Whether init exceptions cause misleading "active" status notifications.
- Whether claims about fonts and visual assets match actual installed detection.
- Whether mouse clicks, text selection, and OSC 133 markers remain accurate after frame changes.

## 4. Recommended Target Structure

Keep existing Starline/Tidy subdirectories and only adjust unclear integration responsibilities:

```text
package.json
README.md
tsconfig.json              # Added in tooling phase
src/
  index.ts                 # Wiring and initialization only
  branding/
    header.ts              # Startup header component, width & cache
    mascot.ts              # Random asset loader & fallback
    status.ts              # Startup notice & status display
  appearance/
    rainbow.ts             # Rainbow painting & single state entry (migrate after verification)
  shared/
    paint.ts               # Migrated from existing paint.ts; no duplicate implementation
    theme-access.ts        # Shared theme interface/access, migrated by consumers
  starline/                # Keep original modules; extract by responsibility incrementally
  tidy/                    # Keep original modules; extract by responsibility incrementally
  red-panda-library/       # Keep asset paths unchanged first
tests/
docs/
archive/
```

When migrating `paint`/`theme`/`rainbow`, all call sites, type imports, and tests must be updated. One-way dependency target: integration entry -> `branding`/`appearance`/`starline`/`tidy`; feature modules -> `shared`; `shared` never imports feature modules. Do not move all source files at once just for directory aesthetics.

## 5. Phased Execution Checklist

### P0: Establish Safe Baseline (Done)

- [x] Initialize Git repository and save baseline commit (`baseline: red panda theme pack as confirmed by user`).
- [x] Back up source and relevant external configs: `backups/` (gitignored) contains `starline.json`, `settings.json` snapshots, and restore notes.
- [x] Read Pi extension/TUI docs and host types (`ExtensionUIContext`, jiti aliases).
- [x] Record supported Pi (`1.7.0`) and Node (`v26`) versions; runtime still resolves `@earendil-works/*` from host, local copy only for typecheck/tests. (Pi was `1.5.2` until 2026-12-02, when the host devDependency moved to `1.7.0`.)
- [x] Provide devDependencies and lockfile: `typescript`, `@types/node`, `@earendil-works/pi-coding-agent@1.7.0`, `package-lock.json`.
- [x] Add `npm run typecheck`, `npm test`, `npm run check`; `tsconfig.json` + missing `types/pill-api.d.ts`, and fix two pre-existing typecheck-blocking errors.
- [x] Add real Pi import/command registration smoke test (`tests/extension-load.cjs`).

Acceptance: `npm run check` runs in a fresh environment; 5 test files pass; entry syntax/load errors fail the check.

### P1: Fix Correctness Bugs (Done)

- [x] Restore `copyFriendly` to user config (`tests/config-roundtrip.cjs` covers `true`/`false` round-trip).
- [x] Unify `pathDepth` writes to `depth`, and fix runtime exceptions caused by two undefined functions (`isPathDepthPreset`/`isBranchLengthPreset`) in the menu; tests cover `3` and out-of-bounds `5`.
- [x] Audit `theme.fg`: route HEX colors through `paint`; cover compaction/branch/skill/custom/notice in message frames (`tests/message-frames-hex.cjs`).
- [x] Add width, theme, and rainbow state to header cache; clip narrow screens with `truncateToWidth` (`tests/header.cjs`).
- [x] `/rainbow` without arguments only opens the menu without toggling; `on|off|toggle` is idempotent (`tests/rainbow-command.cjs`).
- [x] Rainbow only affects editor decoration/startup header; bash-mode border takes precedence over rainbow, preserving warning style.
- [x] Persist rainbow to `features.rainbow` in `starline.json` and provide a "Rainbow theme" toggle on the Features page of the settings menu.
- [x] Remove unused `rainbowModeActive`; align notification text with actual effect.

Acceptance: `npm run check` passes completely.

### P2: Converge Integration Entry (Extraction Completed)

- [x] Extract `branding/header.ts`, `branding/mascot.ts`, `branding/status.ts` from `src/index.ts`; entry only handles initialization, registration, and lifecycle.
- [x] Status page reflects actual initialization results and clarifies that fonts are provided by the terminal.
- [x] Single state entry for rainbow: `rainbow-state.ts` reads/writes `features.rainbow`, and settings menu syncs via `setUiFeatures`.
- [x] Migrate shared painting/theme access to `src/shared/paint.ts` and `src/shared/theme-access.ts`; all call sites updated.
- [x] Header width constraint: truncate by visible width rather than string length.
- [x] Replace remaining `any` in entry with explicit types such as `ExtensionContext` (no `any` in entry).

### P3: Split High-Coupling Modules on Demand (Done)

- [x] `settings-command.ts`: separate argument parsing (`settings-args.ts`), item building (`settings-items.ts`), and menu display (`settings-menu.ts`); replace module-global menu closure with per-instance callbacks.
- [x] `starline/config.ts`: separate normalization and atomic persistence (`config-persistence.ts`), preserving safe writes and `starline.json` structure; add full read/write, migration, and corrupt-fallback regression tests.
- [x] `starline/ui.ts`: separate pure border layout & coordinate protocol (`editor-frame.ts`) from editor host adapter (`ui.ts`); coordinate protocol unchanged and verified by tests.
- [x] `message-frame.ts`: separate user frame (`user-frame.ts`) and custom notice/component (`custom-frame.ts`); preserve OSC 133 markers, mouse mapping, cache, and fallback; add mouse coordinate conversion tests.
- [x] `tool-frame`/`tool-group-view`: extract standalone layout (`group-layout.ts`: column alignment, path shortening, border gutter, summary line formatting); do not rewrite folding state machine yet.
- [x] Organize prototype patch install/update/dispose rules, reusing existing registry/`liveSlot`; do not build another patch framework.
- [x] Preserve original timeout, cancellation, and caching semantics for external commands/Git queries (`GIT_COMMAND_TIMEOUT_MS`, `GIT_READ_ENV`, `FORGE_TIMEOUT_MS`).

Acceptance: tests pass before and after each extraction; no duplicate subscriptions, timers, or prototype wraps; feature splits correspond to independent commits. All 10 test files pass.

### P4: Documentation, Release & Final Acceptance (Partially Complete)

- [x] README covers installation, commands, palette, external config, dev scripts, and troubleshooting entry points.
- [x] Added `docs/ATTRIBUTION.md`: documents inlined provenance and license verification.
- [x] Added `files` to `package.json` so publish preview only includes `src`, `types`, `README.md`, `docs`; all 16 mascots included, no `archive`/`backups`/`tests`.
- [x] Verified package contents with `npm pack --dry-run`.
- [ ] Real terminal acceptance matrix (light/dark, 256-color, narrow window, mouse, `/reload`, coexistence with other rendering extensions) not yet completed item-by-item.
- [ ] Save changelog and rollback point before release (Git commits and `backups/` exist; formal release note still needed).

## 6. Minimum Test Matrix

Automated:
- [ ] Transparent user frame: short text, long text, CJK, Emoji, Markdown, HEX/token colors, theme switching.
- [ ] Layout: narrow screen, multiline, right-alignment, long paths; visible width never overflows.
- [ ] Config: missing file, invalid values, corrupt JSON, preserving existing fields, `true`/`false` and `depth` round-trips.
- [ ] Commands: registration success, menu cancellation, `on`/`off` idempotency, no popup in headless mode.
- [ ] Lifecycle: repeated init, reload, shutdown disposal; no duplicate patches or subscriptions.
- [ ] Preserve clean-copy, OSC 133, tool expand/collapse, result error handling.

Manual Terminal:
- [ ] Light/dark, Truecolor/256-color, 80/120 columns, and narrow windows.
- [ ] Input, paste, multiline, completion, Vim hints, bash warnings, selection/copy, mouse scroll.
- [ ] `/rainbow`, `/starline`, `/tidy`, `/reload`, and startup failure recovery.
- [ ] Coexistence with other installed rendering extensions.

## 7. Execution Order & Rollback

Order: P0 -> P1 -> P2 -> P3 -> P4. P3 is subdivided only as module dependencies and tests allow, without requiring everything in one shot.

Suggested independent change units: file classification; test baseline; HEX display completion; config fixes; rainbow interaction fix; entry extraction; shared paint migration; settings menu split; lifecycle cleanup; docs & release.

Per unit: failing test first (for bug fixes) -> minimal change -> automated checks -> terminal verification if visual -> independent save. If acceptance fails, roll back that unit rather than stacking speculative patches. Config migrations must be reversible without rewriting the user's entire `settings.json`.

Rollback points: baseline commit in `git log`; external config snapshots in `backups/`.

## 8. Execution Log

### Round 1 (P0 + P1 + P2 Extraction)

- Archived `art.txt`, reference JPG, and `nul` file without discarding original content.
- Initialized Git and committed baseline; `backups/` holds external config snapshots (gitignored).
- Established `npm run check` = typecheck + 6 test files; added `types/pill-api.d.ts`.
- Fixed: `copyFriendly` forced `false`; `pathDepth` wrong field and two undefined functions; message frame HEX color throwing in `theme.fg`; header cache missing rainbow state and width clipping; `/rainbow` menu accidentally toggling.
- Persisted rainbow mode to `starline.json` `features.rainbow` and added it to the Features page of the settings menu.
- Structure: entry reduced to wiring only; added `src/branding/` (`header`, `mascot`, `status`) and `src/shared/` (`paint`, `theme-access`), with all call sites migrated.

### Round 2 (P3 Completion & P4 Packaging Baseline)

- All P3 modules split and landed:
  - `src/starline/settings-args.ts`, `src/starline/settings-items.ts`, `src/starline/settings-menu.ts`, `src/starline/settings-command.ts`
  - `src/starline/config-persistence.ts`, `src/starline/config.ts`
  - `src/starline/editor-frame.ts`, `src/starline/ui.ts`
  - `src/tidy/messages/user-frame.ts`, `src/tidy/messages/custom-frame.ts`, `src/tidy/messages/message-frame.ts`
  - `src/tidy/tools/group-layout.ts`, `src/tidy/tools/tool-frame.ts`, `src/tidy/tools/tool-group-view.ts`
- Automated tests expanded to 10 files, all passing (`npm run check`).
- P4 attribution/licensing (`docs/ATTRIBUTION.md`), publish scope (`package.json` `files`), and pack dry-run verified.

### Subsequent Evolution (On Top of P0–P4 Baseline)

- Added conflicting extension detection & toggling (`src/branding/conflicts.ts`, `/redpanda disable-border-editor|enable-border-editor`).
- Added network retry resilience and default model health check / prefix auto-repair (`src/resilience.ts`, `src/model-health.ts`, `/resilience`).
- Completed OMP feature porting (`src/omp/`, see [docs/OMP-PORT-PLAN.md](OMP-PORT-PLAN.md)).
- Added Cindy workflow (`src/cindy/`: `/skill-catalog`, `/evidence`, `/theme-check`, and prompt guidelines).
- Automated tests expanded to 18 files (`npm run check` passing).

### Pending / Manual Items

- Real terminal acceptance matrix (light/dark, 256-color, narrow window, mouse, `/reload`, coexistence with other rendering extensions) not yet manually tested item-by-item.
- Toggling `/rainbow` relies on the next redraw (triggered by `notify`) to update the header; no extra forced redraw is sent.
