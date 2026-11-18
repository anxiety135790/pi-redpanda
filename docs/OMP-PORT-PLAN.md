# OMP Feature Porting Plan for `pi-redpanda`

状态：已完成实施与自动化验证（`src/omp/` 9 个模块已接入 `src/index.ts`，`tests/omp-*.cjs` 全部通过）。

本计划将 `omp v18.22.0` 中适合 Pi 扩展层（`ExtensionAPI`）的高价值特性分阶段移植到 `pi-redpanda`。

## 1. 模块规划 (`src/omp/`)

| 模块 | 移植特性 | 命令 / Flag | 关键 Hook |
| --- | --- | --- | --- |
| `src/omp/config.ts` | 统一配置存储 (`redpanda-omp.json`) | — | 尊重 `PI_CODING_AGENT_DIR` |
| `src/omp/model-roles.ts` | `modelRoles` 角色切换、`prewalk` 自动切模、`fallbackChains` 容灾回退 | `/role`, `--smol`, `--slow`, `--prewalk` | `session_start`, `tool_call`, `after_provider_response`, `agent_end` |
| `src/omp/guardrails.ts` | `warn-cost` / `max-cost` / `max-time` 预算与时长护栏 | `/budget`, `--warn-cost`, `--max-cost`, `--max-time` | `session_start`, `turn_end`, `tool_call`, `before_agent_start` |
| `src/omp/approval.ts` | 工具调用审批守卫 (`yolo` / `write` / `always-ask` / `always-ask-cached`) | `/approval`, `--approval-mode` | `tool_call` |
| `src/omp/motion.ts` | 动效预设 (`full` / `reduced` / `none`) 与隐藏思考标签 | `/motion`, `--motion` | `session_start` |
| `src/omp/git-workflow.ts` | `/commit` 辅助提交与 `/worktree` 分支工作树管理 | `/commit`, `/worktree` | `execFile` (`git`) |
| `src/omp/session-tools.ts` | `/anonymize` 会话脱敏导出与 `/stats` 用量统计 | `/anonymize`, `/stats` | `turn_end`, `sessionManager` |
| `src/omp/ttsr.ts` | TTSR 流式规则纠偏（正则拦截工具/引导纠偏） | `/ttsr` | `tool_call`, `turn_end` |
| `src/omp/advisor.ts` | Advisor 旁路轻量审查（连续错误/未测提醒） | `/advisor`, `--advisor` | `tool_call`, `turn_end` |

## 2. 边界原则

- 不侵入修改 Pi 核心，不引入原生二进制/Rust 依赖。
- 所有新增 `pi.registerFlag` / `pi.setModel` / `ctx.ui.confirm` 调用均做能力探测，确保在无 UI 或轻量 mock 测试环境下安全降级。
- 不破坏现有 Starline / Tidy / Resilience / Model-Health 的配置与测试。

## 3. 验证标准

- `npm run typecheck` (`tsc -p tsconfig.json`) 零错误。
- `npm test` 覆盖所有新增模块的核心逻辑、边界条件与命令注册。
