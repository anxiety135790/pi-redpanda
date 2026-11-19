# Pi Red Panda

面向 [Pi](https://github.com/earendil-works/pi-coding-agent) 的整合显示与工作流增强扩展：集成了 **Starline**（Starship 风格状态栏、编辑器边框、Pill 交互与鼠标支持）与 **Tidy**（工具输出折叠、圆角消息框、Bash 语法高亮、干净复制），并提供小熊猫启动视觉、分阶段运行状态提示、模型健康检查与网络重试韧性、角色/预算/审批/Git 工作流等增强能力。

## 功能特性

- **统一视觉与编辑器增强**：随机小熊猫启动图案、可选 `/rainbow` 彩虹装饰、圆角消息框、工具折叠、干净复制模式与冲突扩展检测（`border-status-editor.ts`）。
- **分阶段运行状态提示**：在输入框顶部边框实时显示当前阶段（等待模型响应、30s 拥堵预警、思考/生成中、工具执行与耗时）。
- **网络韧性与模型健康检查**：启动时校验默认模型配置并自动修复冗余 `provider/` 前缀；提供 `/resilience` 一键注入重试策略与清理失效缓存。
- **角色、预算与安全护栏**：支持 `modelRoles` 角色切换与 `fallbackChains` 容灾回退、会话费用/时长预算护栏、工具审批守卫、动效预设、Git 工作流辅助、TTSR 规则纠偏与 Advisor 旁路审查。
- **工作流与交付校验**：支持两段式 Skill 索引检索、交付证据台账（`PASS` / `FAIL` / `STALE` / `NOT_RUN` / `UNKNOWN`）与主题 HEX 对比度静态校验。

## 命令一览

### 外观与状态

| 命令 | 说明 |
| --- | --- |
| `/starline` | 打开 Starline 设置菜单（含 `Rainbow theme` 开关） |
| `/rainbow` | 无参数打开设置菜单；`/rainbow on\|off\|toggle` 幂等切换彩虹装饰并持久化 |
| `/tidy` | 打开 Tidy 设置与状态 |
| `/redpanda` / `/status` | 查看整合状态；支持 `/redpanda disable-border-editor` 与 `enable-border-editor` 切换冲突扩展 |
| `/reload` | 重新加载源码修改 |

### 韧性与模型健康

| 命令 | 说明 |
| --- | --- |
| `/resilience` | 查看重试策略与默认模型健康状态 |
| `/resilience apply` | 写入重试策略并修复异常默认模型前缀 |
| `/resilience fix-model` | 同步默认模型配置并清理 `models-store.json` 失效缓存 |

### 角色、护栏与会话工具

| 命令 | Flag | 说明 |
| --- | --- | --- |
| `/role` | `--smol`, `--slow`, `--prewalk` | `modelRoles` 角色切换、`prewalk` 自动切模与 `fallbackChains` 回退 |
| `/budget` | `--warn-cost`, `--max-cost`, `--max-time` | 会话费用与运行时长预算护栏 |
| `/approval` | `--approval-mode` | 工具调用审批模式（`yolo` / `write` / `always-ask` / `always-ask-cached`） |
| `/motion` | `--motion` | 动效预设（`full` / `reduced` / `none`）与思考块显示控制 |
| `/commit` | — | Git 辅助提交 |
| `/worktree` | — | Git 分支工作树管理 |
| `/stats` | — | 当前会话用量统计 |
| `/anonymize` | — | 会话记录脱敏导出 |
| `/ttsr` | — | TTSR 流式规则纠偏 |
| `/advisor` | `--advisor` | Advisor 旁路轻量审查 |

### 索引、证据与主题校验

| 命令 | 说明 |
| --- | --- |
| `/skill-catalog` | 生成或检索两段式 Skill 索引（`<agent-dir>/skill-catalog.jsonl`），支持 `rebuild` 与 `search <关键词>` |
| `/evidence` | 查看当前会话交付验证台账（`PASS` / `FAIL` / `STALE` / `NOT_RUN` / `UNKNOWN`），支持 `reset` |
| `/theme-check` | 静态校验 Red Panda 主题配色对比度与图案资源 |

## 配置位置

`<agent-dir>` 默认为 `~/.pi/agent`（可通过环境变量 `PI_CODING_AGENT_DIR` 覆盖）：

- **Starline**：`<agent-dir>/starline.json`（含 `features.rainbow` 等选项）
- **Tidy / 重试策略**：`<agent-dir>/settings.json` 中的 `tidy`、`retry`、`defaultModel`
- **角色与护栏**：`<agent-dir>/redpanda-omp.json`
- **Skill 索引**：`<agent-dir>/skill-catalog.jsonl`

> 字体（Nerd Font 图标、CJK 字符）由终端提供，本扩展不安装任何系统字体。

## 开发与测试

```bash
npm install          # 安装类型检查与测试所需的 devDependencies
npm run typecheck    # 运行 tsc -p tsconfig.json
npm test             # 运行 tests/run.cjs（当前覆盖 19 个测试文件）
npm run check        # 依次执行 typecheck 与 test
```

- 测试通过 `jiti` 加载 TypeScript 源码与 Pi 组件；可通过 `PI_TEST_MODULES=<pi node_modules>` 指定宿主 Pi 的依赖目录。
- 测试默认在临时目录读写配置，不会修改真实的 `<agent-dir>/starline.json`。

## 目录结构

```text
src/
  index.ts               # 扩展入口：模块初始化、命令注册、生命周期与指引注入
  resilience.ts          # /resilience 命令与重试策略注入
  model-health.ts        # 默认模型校验、前缀修复与失效缓存清理
  branding/              # 启动头部、图案加载、状态面板与冲突扩展管理
  shared/                # 主题 token / HEX 着色工具
  starline/              # 状态栏、编辑器边框、分阶段运行指示器与鼠标支持
  tidy/                  # 工具折叠、消息框与干净复制
  omp/                   # 模型角色、预算护栏、审批、动效、Git、会话工具、TTSR、Advisor
  cindy/                 # Skill 索引、交付证据台账、主题校验与提示词指引
  red-panda-library/     # 启动 ASCII 图案资源
tests/                   # 自动化测试套件
docs/                    # 归因说明与设计文档
types/                   # 类型声明补充
```

## 开源声明与致谢

本项目包含对以下上游开源项目/扩展的源码内联、移植或规范适配，原作者与各上游项目保留其各自完整的版权与许可权利：

- **pi-starline**（`src/starline/`）：Starship 风格状态栏、Pill 交互与鼠标支持。
- **pi-tidy**（`src/tidy/`）：工具输出折叠、圆角消息框与干净复制。
- **omp**（`src/omp/`，参考 `v18.22.0`）：模型角色与回退链、预算/时长护栏、审批守卫、动效预设、Git 工作流、会话工具、TTSR 与 Advisor 特性适配。
- **Pi (`@earendil-works/pi-coding-agent` / `@earendil-works/pi-tui`)**：扩展运行宿主与 TUI 基础组件。

各模块的详细来源与上游许可核对清单见 [docs/ATTRIBUTION.md](docs/ATTRIBUTION.md)。

## 许可证

本项目基于 [MIT License](LICENSE) 开源（并在 `package.json` 中声明 `"license": "MIT"`）。

所包含或适配的第三方开源组件（`pi-starline`、`pi-tidy`、`oh-my-pi`）均为 **MIT License**，彼此之间无再分发冲突；对应的原始版权声明与许可原文见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [docs/ATTRIBUTION.md](docs/ATTRIBUTION.md)。
