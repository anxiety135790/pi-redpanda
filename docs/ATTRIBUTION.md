# 来源、许可与再分发

本仓库把两个 Pi 扩展以源码形式内联进来，并加了小熊猫品牌层：

- `src/starline/` 源自 **pi-starline**（Starship 风格状态栏、Pill 交互、鼠标层）。
- `src/tidy/` 源自 **pi-tidy**（工具折叠、圆角消息框、Bash 高亮、干净复制）。
- `src/omp/` 移植并适配自 **omp (`v18.22.0`)** 中适合 Pi `ExtensionAPI` 的特性（模型角色与回退链、预算/时长护栏、审批守卫、动效预设、Git 工作流、会话统计与脱敏、TTSR 纠偏、Advisor 旁路审查）。
- `src/cindy/` 提炼自 **Cindy** 工作流规范（两段式 Skill 索引、交付证据台账、静态主题对比度校验与 Prompt 指引）。
- `src/branding/`、`src/shared/`、`src/resilience.ts`、`src/model-health.ts`、`src/index.ts`：本整合包自己的接线、主题、冲突检测、重试韧性与模型健康检查代码。

## 许可状态：已核实（MIT）

- 仓库根目录已提供 [LICENSE](../LICENSE)（MIT License），`package.json` 已声明 `"license": "MIT"`。
- 已核实所有上游项目均为 **MIT License**，彼此之间不存在再分发冲突，并在 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) 中附上完整版权声明与许可原文：
  - **pi-starline**（`0.12.0`）：MIT License（`Copyright (c) 2025-2026 Luka`、`Copyright (c) 2026 Andy`），仓库 `https://github.com/Andy8647/pi-starline`。
  - **pi-tidy**（`0.9.5`）：MIT License（`Copyright (c) 2026 Andy8647`），仓库 `https://github.com/Andy8647/pi-tidy`。
  - **oh-my-pi**（`@oh-my-pi/pi-coding-agent`，参考 `v18.22.0`）：MIT License（Author: Stencil Labs, Inc.），仓库 `https://github.com/can1357/oh-my-pi`。

## 字体

Nerd Font 图标、CJK 字体由终端提供。本扩展不安装字体，`/redpanda` 的状态也不再声称已安装字体。
