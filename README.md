# Pi Red Panda

Pi 的整合显示与增强扩展：内联 **Starline**（编辑器/状态栏/鼠标）与 **Tidy**（消息框/工具折叠），加上小熊猫启动图案、可选彩虹装饰、冲突扩展检测、网络重试与默认模型健康检查、**OMP** 移植特性，以及 **Cindy** 工作流工具。

## 命令

### 核心与显示

| 命令 | 作用 |
| --- | --- |
| `/starline` | Starline 设置菜单（Features 页含 `Rainbow theme` 开关） |
| `/rainbow` | 无参数打开设置菜单；`/rainbow on\|off\|toggle` 幂等切换并保存 |
| `/tidy` | Tidy 设置与状态 |
| `/redpanda` / `/status` | 显示整合状态与初始化结果；支持 `/redpanda disable-border-editor` 与 `/redpanda enable-border-editor` 管理冲突扩展 |
| `/reload` | 加载源码修改（本扩展以源码形式加载） |

### 韧性与模型健康

| 命令 | 作用 |
| --- | --- |
| `/resilience` | 查看网络重试韧性与默认模型健康状态；`/resilience apply` 写入重试策略并修复前缀；`/resilience fix-model` 修复默认模型与失效缓存 |

启动时会自动检查默认模型配置，并在发现冗余 `provider/` 前缀时自动修复；若检测到冲突扩展 `border-status-editor.ts` 处于启用状态，会在 `session_start` 给出提示。

### OMP 移植特性

| 命令 | Flag | 作用 |
| --- | --- | --- |
| `/role` | `--smol`, `--slow`, `--prewalk` | `modelRoles` 角色切换、`prewalk` 自动切模与 `fallbackChains` 容灾回退 |
| `/budget` | `--warn-cost`, `--max-cost`, `--max-time` | 预算与会话时长护栏 |
| `/approval` | `--approval-mode` | 工具调用审批守卫（`yolo` / `write` / `always-ask` / `always-ask-cached`） |
| `/motion` | `--motion` | 动效预设（`full` / `reduced` / `none`）与隐藏思考标签 |
| `/commit` | — | Git 辅助提交 |
| `/worktree` | — | Git 分支工作树管理 |
| `/stats` | — | 当前会话用量统计 |
| `/anonymize` | — | 会话脱敏导出 |
| `/ttsr` | — | TTSR 流式规则纠偏 |
| `/advisor` | `--advisor` | Advisor 旁路轻量审查 |

### Cindy 工作流

| 命令 | 作用 |
| --- | --- |
| `/skill-catalog` | 生成或检索两段式 Skill 索引（`<agent-dir>/skill-catalog.jsonl`），支持 `rebuild` 与 `search <关键词>` |
| `/evidence` | 查看当前会话交付验证台账（`PASS` / `FAIL` / `STALE` / `NOT_RUN` / `UNKNOWN`），支持 `reset` |
| `/theme-check` | 静态校验 Red Panda 主题配置 HEX 对比度与图案资源 |

### 系统提示指引注入

每轮 `before_agent_start` 时，插件会向 `systemPromptOptions.promptGuidelines` 幂等注入 7 条指引：
- 4 条工具发现指引：优先精确查找单个工具（`limit: 1`）、按需加载，并在批量工具操作或 `mcp__filesystem` 检索时优先使用 `codemode`。
- 3 条 Cindy 规范指引：证据与认识论纪律（`NOT_RUN` / `UNKNOWN`）、风险匹配约束与委派规范、以及两段式 Skill 检索规范。

## 配置

- Starline：`<agent-dir>/starline.json`，包括 `features.rainbow`。
- Tidy：`<agent-dir>/settings.json` 的 `tidy` 段（`/resilience apply` 也会更新其中的 `retry` 与 `defaultModel`）。
- OMP 移植特性：`<agent-dir>/redpanda-omp.json`。
- Skill 索引：`<agent-dir>/skill-catalog.jsonl`。
- `<agent-dir>` 默认 `~/.pi/agent`，可用 `PI_CODING_AGENT_DIR` 覆盖。

字体（Nerd Font、CJK）由终端提供，扩展不安装字体。

## 开发

```bash
npm install          # 类型检查与测试用的 devDependencies
npm run typecheck    # tsc -p tsconfig.json
npm test             # tests/run.cjs，逐个运行 tests/*.cjs（当前 18 个测试文件）
npm run check        # typecheck + test
```

测试通过 jiti 加载源码和 Pi 组件。默认用本项目的 `node_modules`；也可用
`PI_TEST_MODULES=<pi node_modules>` 指向已安装的 Pi。测试会把配置写到临时
agent 目录，不会碰真实的 `starline.json`。

运行时由宿主 Pi 通过 jiti 别名解析 `@earendil-works/*`，项目里的副本只用于开发期类型检查。

## 目录

- `src/index.ts`：接线（初始化、命令、生命周期、系统提示指引注入）。
- `src/branding/`：启动头部（`header.ts`）、随机图案（`mascot.ts`）、状态提示（`status.ts`）与冲突扩展检测/切换（`conflicts.ts`）。
- `src/shared/`：`paint`（主题 token / HEX 着色）与主题访问。
- `src/starline/`、`src/tidy/`：两个内联显示扩展。
- `src/resilience.ts`、`src/model-health.ts`：网络重试韧性与默认模型健康检查/修复。
- `src/omp/`：OMP 移植特性模块（配置、模型角色、预算护栏、审批、动效、Git 工作流、会话工具、TTSR、Advisor）。
- `src/cindy/`：Cindy 工作流模块（两段式 Skill 索引、交付证据台账、主题对比度校验、Prompt 指引）。
- `src/red-panda-library/*.txt`：16 个启动图案（缺失时用内置图案）。
- `tests/`、`docs/`、`types/`。
- `backups/`：本地配置快照（gitignored）。

文档与计划：
- 重构方案与进度：[docs/REFACTOR-PLAN.md](docs/REFACTOR-PLAN.md)
- OMP 特性移植计划：[docs/OMP-PORT-PLAN.md](docs/OMP-PORT-PLAN.md)
- 来源、许可与再分发注意事项：[docs/ATTRIBUTION.md](docs/ATTRIBUTION.md)（对外发布前必须确认上游许可）
