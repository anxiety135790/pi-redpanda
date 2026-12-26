# Pi Red Panda

An integrated display and workflow enhancement extension for [Pi](https://github.com/earendil-works/pi-coding-agent): bundles **Starline** (Starship-style status bar, editor border, pill interactions, and mouse support) and **Tidy** (tool output folding, rounded message frames, Bash syntax highlighting, and clean copy), alongside Red Panda startup visuals, staged running status indicators, model health checks and network retry resilience, model roles, budget guardrails, approval guards, Git workflows, and more.

## Features

- **Unified Visuals & Editor Enhancements**: Random Red Panda startup mascots, optional `/rainbow` decoration, rounded message frames, tool folding, clean copy mode, and conflicting extension detection (`border-status-editor.ts`).
- **Staged Running Status Indicator**: Displays the current phase on the top editor border in real time (Hermes-style kaomoji faces and thinking verbs, waiting for model response, 30s congestion warning, thinking/streaming, tool execution, and elapsed time).
- **Network Resilience & Model Health**: Validates default model configuration on startup and auto-repairs redundant `provider/` prefixes; provides `/resilience` for one-step retry policy injection and stale cache cleanup.
- **Model Roles, Guardrails & Safety**: Supports `modelRoles` switching and `fallbackChains` failover, session cost/duration budget guardrails, tool approval guards, motion presets, Git workflow helpers, TTSR stream rule steering, and Advisor passive review.
- **Workflow & Delivery Verification**: Supports two-stage skill catalog search, a delivery evidence ledger (`PASS` / `FAIL` / `STALE` / `NOT_RUN` / `UNKNOWN`), and static theme HEX contrast validation.
- **Pill Bridge for Other Extensions**: Starline publishes a `version: 1` bridge on `globalThis` so another extension's `ctx.ui.setStatus()` pill becomes clickable and opens the same popover Starline uses, from the mouse or from `/starline <key>`; see [docs/PILL-API.md](docs/PILL-API.md).

## Commands

### Appearance & Status

| Command | Description |
| --- | --- |
| `/starline` | Open Starline settings menu (includes the `Rainbow theme` toggle) |
| `/rainbow` | Open settings menu when called without arguments; `/rainbow on\|off\|toggle` idempotently toggles rainbow decoration and persists it |
| `/tidy` | Toggle one turn's fold (expand or fold its process): `/tidy turn [number\|last]` (requires `tidy.collapseTurns`) |
| `/redpanda` / `/status` | View integrated status; supports `/redpanda disable-border-editor` and `enable-border-editor` to toggle conflicting extensions |
| `/reload` | Reload source modifications |

### Resilience & Model Health

| Command | Description |
| --- | --- |
| `/resilience` | Inspect retry policy and default model health status |
| `/resilience apply` | Preview the managed `retry`/`retry.provider` changes, confirm, refresh the pre-write backup, and atomically write; `--dry-run` previews without writing and `--yes` writes without a dialog; it never repairs the default model (use `fix-model`) |
| `/resilience fix-model` | Sync default model configuration and clean stale `models-store.json` cache; both commands resolve `<agent-dir>` through `PI_CODING_AGENT_DIR` |

### Roles, Guardrails & Session Utilities

| Command | Flag | Description |
| --- | --- | --- |
| `/role` | `--smol`, `--slow`, `--prewalk` | `/role <smol\|slow\|plan>` switches the session model through `modelRoles`, `/role set <role> <provider/modelId>` maps a role, and `/role prewalk on\|off\|toggle` / `/role fallback on\|off\|toggle` manage `prewalk` auto-switch and `fallbackChains` failover |
| `/budget` | `--warn-cost`, `--max-cost`, `--max-time` | Session cost and duration budget guardrails; `/budget warn <usd>`, `/budget max <usd>` and `/budget time <600\|10m\|1h>` set limits, `/budget clear` drops the persisted limits, and `/budget reset` restarts this session's spend and timer |
| `/approval` | `--approval-mode` | Tool call approval mode (`yolo` / `write` / `always-ask` / `always-ask-cached`) and `/approval clear-cache`; fails closed when a dialog cannot be shown, and the cached mode remembers only `read`/`grep`/`find`/`ls` per session, cwd and full input |
| `/motion` | `--motion` | Motion preset (`full` / `reduced` / `none`) applied to Pi's working indicator, plus `hiddenThinkingLabel` from `<agent-dir>/redpanda-omp.json`; no argument reports the current preset |
| `/commit` | — | Git commit helper |
| `/worktree` | — | Git branch worktree management |
| `/stats` | — | Current session usage statistics |
| `/anonymize` | — | Export a whitelisted summary (fixed category labels, aggregate counts and usage, validated ISO timestamps, cwd placeholder) with no model/provider names, tool names or message content; `/anonymize --detailed [path]` exports structured redacted entries (keys and values) and asks for manual review |
| `/ttsr` | — | Time-Traveling Stream Rules (TTSR) steering & blocking; `/ttsr status\|on\|off\|toggle`, `/ttsr add <id> <regex> <message>`, `/ttsr remove <id>` |
| `/advisor` | `--advisor` | Advisor passive side-channel review; `/advisor on\|off\|toggle\|status` |

### Catalog, Evidence & Theme Check

| Command | Description |
| --- | --- |
| `/skill-catalog` | Build or search the two-stage skill catalog (`<agent-dir>/skill-catalog.jsonl`); supports `rebuild` and `search <keywords>` |
| `/evidence` | View the delivery verification ledger for the current session (`PASS` / `FAIL` / `STALE` / `NOT_RUN` / `UNKNOWN`); `reset` starts a new epoch and discards in-flight probes |
| `/theme-check` | Statically validate Red Panda theme HEX contrast and mascot assets |

## Configuration Paths

`<agent-dir>` defaults to `~/.pi/agent` (overridable via `PI_CODING_AGENT_DIR`):

- **Starline**: `<agent-dir>/starline.json` (including `features.rainbow`, etc.)
- **Tidy / Retry Policy**: `tidy`, `retry`, and `defaultModel` in `<agent-dir>/settings.json`
- **Roles & Guardrails**: `<agent-dir>/redpanda-omp.json`
- **Skill Catalog**: `<agent-dir>/skill-catalog.jsonl`

> Fonts (Nerd Font icons, CJK glyphs) are provided by your terminal; this extension does not install any system fonts.

## Approval and Export Safety

- `/approval` fails closed: print/JSON mode, a missing `confirm`, or a throwing dialog blocks the call instead of running it. RPC keeps the normal confirmation dialog.
- `write` covers `bash`, the optional `powershell` tool, `write` and `edit`. The cached mode only remembers `read`, `grep`, `find` and `ls`, keyed by session, working directory, tool and the complete input; every other tool asks each time.
- A missing approval config uses the default and reports `unconfigured`; an explicit `yolo` is reported as explicit; a corrupt file or invalid `approval.mode` fails closed to `always-ask`. An invalid `--approval-mode` override is blocked: blank, missing-value (Pi stores a bare flag as `true`), and unknown values block every tool call with a blocked result instead of falling back to the configured mode.
- `/anonymize` writes a whitelisted summary (fixed entry/role category labels, aggregate counts, model/tool-call counts, usage totals, validated ISO timestamps, cwd placeholder) with no model/provider names, tool names or message content. `/anonymize --detailed [path]` performs structured key and value redaction of credentials (including GitLab and npm tokens), credential-bearing URLs, private keys and paths, never exports an unparsed raw transcript, and warns that the result still needs manual review. Only an exact `--detailed`/`-d` token enables detailed mode; similarly named output paths stay summary exports.
- Git workflows keep a bounded timeout. Pi 1.7.0 exposes `ctx.signal` only during an active turn, so `/commit` and `/worktree` (idle command handlers) have no supported user-cancellation signal and do not claim one.

## Architecture: Vendored Core & Upstream Syncing

Red Panda embeds and directly maintains `pi-starline` and `pi-tidy` within `src/starline/` and `src/tidy/` (Vendored architecture). This ensures complete runtime stability, immunity from upstream breaking changes, and preserves Red Panda's native customizations (Hermes kaomoji faces, thinking verbs, timing statistics, `/rainbow` borders, and rounded transparent message frames).

Upstream keeps releasing (`pi-starline` 0.16.1 and `pi-tidy` 0.15.1 at the time of writing) while the fork keeps its reviewed baselines (`pi-starline` 0.12.0, `pi-tidy` 0.9.5) and has cherry-picked up to `pi-starline` 0.15.0 / `pi-tidy` 0.14.1. `oh-my-pi` has also moved on (19.8.14 published while `src/omp/` references 18.22.0); its features are ported one by one, not vendored. Further releases are cherry-picked, not copied wholesale: a port that would replace Red Panda's own frames, settings UI, or rainbow borders waits for its own change — `docs/UPSTREAM-PORT-QUEUE.md` lists what each pending release holds and where it would land. The host runtime is not cherry-picked; it is pinned in `devDependencies` and kept current (`1.12.0`), because the vendored code is typechecked and tested against the Pi that runs it.

To inspect published releases from upstream authors on demand without risking runtime regressions, run:

```bash
npm run upstream:check            # text report, includes the pinned Pi host version
node scripts/check-upstream.mjs --json   # machine-readable report
```

## Development & Testing

`npm run check` runs the typecheck and every regression file. CI runs the same command on Windows and Linux (`.github/workflows/ci.yml`).

```bash
npm ci               # Install the locked devDependencies (npm install works too)
npm run typecheck    # Run tsc -p tsconfig.json
npm test             # Run tests/run.cjs (currently covers 23 test files)
npm run check        # Run typecheck followed by test
```

- Tests load TypeScript source and Pi components via `jiti`; set `PI_TEST_MODULES=<pi node_modules>` to point to the host Pi dependency directory.
- Tests read and write configs in temporary directories by default and do not modify your real `<agent-dir>/starline.json`.

## Directory Structure

```text
src/
  index.ts               # Extension entry: module initialization, command registration, lifecycle & guideline injection
  resilience.ts          # /resilience command and retry policy injection
  model-health.ts        # Default model validation, prefix repair, and stale cache cleanup
  branding/              # Startup header, mascot loader, status panel, and conflict management
  shared/                # Theme token / HEX painting utilities
  starline/              # Embedded Starline: status bar, editor border, Hermes running indicator, mouse support
  tidy/                  # Embedded Tidy: tool folding, message frames, and clean copy
  omp/                   # Model roles, budget guardrails, approval, motion, Git, session tools, TTSR, Advisor
  cindy/                 # Skill catalog, delivery evidence ledger, theme check, and prompt guidelines
  red-panda-library/     # Startup ASCII mascot assets
scripts/
  check-upstream.mjs     # On-demand upstream version checker
tests/                   # Automated test suite (23 test suites)
docs/                    # ATTRIBUTION.md (provenance), PILL-API.md (pill bridge), UPSTREAM-PORT-QUEUE.md (pending upstream releases)
types/                   # pill-api.d.ts: the shape other extensions compile against
```

## Attribution & Acknowledgements

This project inlines, ports, or adapts source code and specifications from the following upstream open-source projects/extensions; the original authors and upstream projects retain all their respective copyrights and license rights:

- **pi-starline** (`src/starline/`): Starship-style status bar, pill interactions, and mouse support.
- **pi-tidy** (`src/tidy/`): Tool output folding, rounded message frames, and clean copy.
- **omp** (`src/omp/`, referencing `v18.22.0`): Model roles & fallback chains, budget/duration guardrails, approval guards, motion presets, Git workflows, session utilities, TTSR, and Advisor features.
- **hermes-agent** (`src/starline/working-indicator.ts`): Kawaii spinner faces and thinking verbs for the top-border running status indicator.
- **Pi (`@earendil-works/pi-coding-agent` / `@earendil-works/pi-tui`)**: Extension runtime host and core TUI components.

See [docs/ATTRIBUTION.md](docs/ATTRIBUTION.md) for detailed module provenance, upstream baselines and license verification, [docs/UPSTREAM-PORT-QUEUE.md](docs/UPSTREAM-PORT-QUEUE.md) for what pending upstream releases contain, and [docs/PILL-API.md](docs/PILL-API.md) for the bridge other extensions use to make their pills clickable.

## License

This project is open-sourced under the [MIT License](LICENSE) (declared as `"license": "MIT"` in `package.json`).

All included or adapted third-party open-source components (`pi-starline`, `pi-tidy`, `oh-my-pi`, `hermes-agent`) are licensed under the **MIT License** with no redistribution conflicts; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [docs/ATTRIBUTION.md](docs/ATTRIBUTION.md) for original copyright notices and full license texts. The Pi host runtime and TUI (`@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`) are MIT-licensed dependencies provided by the installed Pi and are not redistributed here.
