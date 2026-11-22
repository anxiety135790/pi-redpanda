# OMP Feature Porting Plan for `pi-redpanda`

Status: Implementation and automated verification complete (all 9 modules in `src/omp/` are wired into `src/index.ts`, and all `tests/omp-*.cjs` pass).

This plan ports high-value features from `omp v18.22.0` suitable for the Pi extension layer (`ExtensionAPI`) into `pi-redpanda` in stages.

## 1. Module Plan (`src/omp/`)

| Module | Ported Feature | Command / Flag | Key Hooks |
| --- | --- | --- | --- |
| `src/omp/config.ts` | Unified config store (`redpanda-omp.json`) | — | Respects `PI_CODING_AGENT_DIR` |
| `src/omp/model-roles.ts` | `modelRoles` switching, `prewalk` auto-switch, `fallbackChains` failover | `/role`, `--smol`, `--slow`, `--prewalk` | `session_start`, `tool_call`, `after_provider_response`, `agent_end` |
| `src/omp/guardrails.ts` | `warn-cost` / `max-cost` / `max-time` cost & duration guardrails | `/budget`, `--warn-cost`, `--max-cost`, `--max-time` | `session_start`, `turn_end`, `tool_call`, `before_agent_start` |
| `src/omp/approval.ts` | Tool call approval guard (`yolo` / `write` / `always-ask` / `always-ask-cached`); fails closed without a dialog; an invalid or blank `--approval-mode` (including Pi's bare-flag `true`) blocks every call; cached mode only remembers `read`/`grep`/`find`/`ls` per session+cwd+full input | `/approval`, `--approval-mode` | `tool_call` |
| `src/omp/motion.ts` | Motion presets (`full` / `reduced` / `none`) & hidden thinking label | `/motion`, `--motion` | `session_start` |
| `src/omp/git-workflow.ts` | `/commit` helper & `/worktree` branch worktree management | `/commit`, `/worktree` | `execFile` (`git`) |
| `src/omp/session-tools.ts` | `/anonymize` fixed-label aggregate summary by default, `--detailed` structured key/value redaction with manual-review notice, and `/stats` usage stats | `/anonymize`, `/stats` | `turn_end`, `sessionManager` |
| `src/omp/ttsr.ts` | TTSR stream rules (regex tool blocking / assistant steering) | `/ttsr` | `tool_call`, `turn_end` |
| `src/omp/advisor.ts` | Advisor passive side-channel review (error streak / unverified edit reminders) | `/advisor`, `--advisor` | `tool_call`, `turn_end` |

## 2. Boundary Principles

- Do not invasively modify Pi core or introduce native binary/Rust dependencies.
- Probe capabilities for all `pi.registerFlag` / `pi.setModel` / `ctx.ui.confirm` calls to ensure safe degradation in headless or lightweight mock test environments.
- Do not break existing Starline / Tidy / Resilience / Model-Health configurations or tests.

## 3. Verification Criteria

- Zero errors from `npm run typecheck` (`tsc -p tsconfig.json`).
- `npm test` covers core logic, edge cases, and command registration for all newly added modules.
