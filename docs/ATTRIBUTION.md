# Attribution, Licensing & Redistribution

This repository inlines two Pi extensions in source form and adds a Red Panda branding and workflow layer:

- `src/starline/` originates from **pi-starline** (Starship-style status bar, pill interactions, mouse layer), with Hermes-style kawaii faces and thinking verbs in `working-indicator.ts` adapted from **hermes-agent** (`agent/display.py`).
- `src/tidy/` originates from **pi-tidy** (tool folding, rounded message frames, Bash highlighting, clean copy).
- `src/omp/` is ported and adapted from **omp (`v18.22.0`)** features suitable for the Pi `ExtensionAPI` (model roles & fallback chains, budget/duration guardrails, approval guards, motion presets, Git workflows, session stats & anonymization, TTSR steering, Advisor passive review).
- `src/cindy/` is distilled from the Cindy workflow specifications written for this project (two-stage skill catalog, delivery evidence ledger, static theme contrast check, and prompt guidelines); no third-party source files are redistributed in it.
- `src/branding/`, `src/shared/`, `src/resilience.ts`, `src/model-health.ts`, `src/index.ts`: this pack's own wiring, theming, conflict detection, retry resilience, and model health check code.

## License Status: Verified (MIT)

- The repository root provides [LICENSE](../LICENSE) (MIT License, `Copyright (c) 2026 anxiety135790`), and `package.json` declares `"license": "MIT"` and points at the repository below.
- All upstream projects have been verified to use the **MIT License** with no redistribution conflicts, and full copyright notices and license texts are included in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md):
  - **pi-starline** (`0.12.0`): MIT License (`Copyright (c) 2025-2026 Luka`, `Copyright (c) 2026 Andy`), repository `https://github.com/Andy8647/pi-starline`.
  - **pi-tidy** (`0.9.5`): MIT License (`Copyright (c) 2026 Andy8647`), repository `https://github.com/Andy8647/pi-tidy`.
  - **oh-my-pi** (`@oh-my-pi/pi-coding-agent`, port reference `18.22.0`): MIT License (`Copyright (c) 2025 Mario Zechner`, `Copyright (c) 2025-2026 Can Bölük`, `Copyright (c) 2026 Stencil Labs, Inc.`), repository `https://github.com/can1357/oh-my-pi`.
  - **hermes-agent**: MIT License (`Copyright (c) 2025 Nous Research`), repository `https://github.com/NousResearch/hermes-agent`; the MIT text is reproduced from the upstream repository's `LICENSE`.
  - **Pi host and TUI** (`@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`, `1.7.0`): MIT License (`Copyright (c) 2026 Earendil Inc.`), repository `https://github.com/earendil-works/pi`. Both are installed from npm (the host as a devDependency for typechecking and tests, the TUI with it) and are not redistributed by this project; they are listed so the runtime dependency chain is complete.
- Every copyright line and license text above was re-verified against the upstream repositories (`LICENSE` at the tag of the vendored or referenced version) and the npm registry on 2026-12-02; the version table below was re-checked on 2026-12-26.

## Vendored Baselines and Upstream Drift

Checked against the npm registry on 2026-12-26:

| Component | Vendored baseline | Synced through | Latest published | State |
| --- | --- | --- | --- | --- |
| `pi-starline` (`src/starline/`) | `0.12.0` | `0.15.0` | `0.16.1` | Fork snapshot; reviewed releases are cherry-picked |
| `pi-tidy` (`src/tidy/`) | `0.9.5` | `0.14.1` (the `0.14.2` provider glyph with it) | `0.15.1` | Fork snapshot; reviewed releases are cherry-picked |
| `oh-my-pi` (`src/omp/`) | `18.22.0` (port reference) | — | `19.8.14` | Features are ported one by one, not vendored |
| Pi host (`@earendil-works/pi-coding-agent`) | `1.12.0` (devDependency) | — | `1.12.0` | Current; typecheck and tests run against it |
| Pi TUI (`@earendil-works/pi-tui`) | `1.12.0` (transitive with the host) | — | `1.12.0` | Current |

The vendored trees are forks, not copies: Red Panda's own statusline chrome, settings UI, rainbow borders, rounded frames, and branding replace the upstream ones, so an upstream release is read and ported piece by piece. `npm run upstream:check` reports the drift, and `docs/UPSTREAM-PORT-QUEUE.md` lists what each pending release contains and where it would land.

### Cherry-picked from upstream pi-starline `0.14.0`

- **Removed the cursor-marker stopgap** (`mouse/cursor-marker.ts`, which wrapped `applySelection`). Pi 1.5.1's `earendil-works/pi#9441` strips every cursor marker in `extractCursorPosition`, which pi-tui 1.7.0 still does, so the workaround was dead code; `0.14.0` deleted its own copy for the same reason.
- **`/starline` keeps its section keys on Pi 1.6 and later.** Pi now builds the settings hint from the user's keybindings (`enter/space to change · escape to cancel`), lower case and possibly rebound, so the old literal `Enter/Space` match never fired. The section keys are now injected at Pi's fixed ` to change · ` joint, inside Pi's own styling, and Pi's keys stay as Pi printed them.
- **The `N characters selected` count keeps up while a drag auto-scrolls.** Since Pi 1.6 each auto-scroll tick asks only for a view render, so the editor never re-rendered and the hint froze at the count it had when the pointer left the viewport. While the hint is showing, the tick now asks for a full render.

### Cherry-picked from upstream pi-starline `0.15.0` (2026-12-26)

- **A bubble's top edge can carry a title action** for something the bubble is about rather than a choice in it: a column-ranged target that leaves the bubble open, so its label can say what happened, and that is dropped when the bubble is too narrow for it. The context bubble uses it to copy the session JSONL's path.
- **The context breakdown counts compactions** on the current branch (`sessionManager.getBranch()`), names how full the last one left the conversation, and no longer says "no turn yet" right after a compaction dropped pi's measured count.
- **The model pill follows the provider** when `icons.model` is not configured, from the same glyph table pi-tidy's reply headers use (`icons.model: ""` still turns the icon off; ascii mode keeps no icon).

### Cherry-picked from upstream pi-tidy `0.13.2` / `0.14.1` / `0.14.2` (2026-12-26)

- `0.13.2`: a refused ending takes no exit code, signal, start or end time with it (#117), and a job that just started shortens an older job's once-a-minute tick back to a second (#118). Both are covered by `tests/background-jobs.cjs`.
- `0.14.1`: a run pi starts without a message of yours starts a group of its own, so its calls no longer join the run before it, which a fold hides (#121).
- `0.14.2`: the reply headers learn the `google-ai-ultra` provider glyph.

### Adapted to the Pi 1.6/1.7 rendering contract

- Pi 1.6 made a component's rendered rows `readonly` and cached. The vendored helpers now accept and return `readonly string[]` where they only read rows, and the one place that writes shell-integration zone markers copies Pi's rows before writing, so Pi's cached frame is never mutated.
- The Pi host devDependency moved from `1.5.2` to `1.7.0`; `@types/node` to `^26.6.11`; `typescript` stays `^7.0.2`.

### Host runtime `1.7.0` → `1.12.0` (2026-12-26)

- The Pi host devDependency moved from `1.7.0` to `1.12.0`; no source change was needed — `npm run
  check` (typecheck plus all 23 test files) is green on `1.12.0`. The installed `pi` on this machine
  was already `1.11.0`, so the pin had drifted from the runtime it describes.
- Upstream releases still pending after the `0.15.0` / `0.14.1` syncs are catalogued in
  `docs/UPSTREAM-PORT-QUEUE.md`, which also records what each one needs.

### Not ported (deliberate)

- `pi-starline` `0.13.0` editor-hint API (Red Panda draws its own editor frame and pill API) and `0.14.0` `tree` / `balance` pills (new pills with `pi-balance` replacement scope).
- `pi-tidy` `0.9.6`–`0.13.1`: the one-style (`frame`/`rail`) redesign, `/tidy settings` popup, reply copy chips, `diffContext`, nested-call records, Markdown/LaTeX previews, and the turn-cache performance work. These replace the frames, settings UI, and grouping this fork maintains, so they need their own port.

## Fonts

Nerd Font icons and CJK glyphs are provided by the terminal. This extension does not install fonts, and `/redpanda` status no longer claims that fonts are installed.
