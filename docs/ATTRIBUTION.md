# 来源、许可与再分发

本仓库把两个 Pi 扩展以源码形式内联进来，并加了小熊猫品牌层：

- `src/starline/` 源自 **pi-starline**（Starship 风格状态栏、Pill 交互、鼠标层）。
- `src/tidy/` 源自 **pi-tidy**（工具折叠、圆角消息框、Bash 高亮、干净复制）。
- `src/omp/` 移植并适配自 **omp (`v18.22.0`)** 中适合 Pi `ExtensionAPI` 的特性（模型角色与回退链、预算/时长护栏、审批守卫、动效预设、Git 工作流、会话统计与脱敏、TTSR 纠偏、Advisor 旁路审查）。
- `src/cindy/` 提炼自 **Cindy** 工作流规范（两段式 Skill 索引、交付证据台账、静态主题对比度校验与 Prompt 指引）。
- `src/branding/`、`src/shared/`、`src/resilience.ts`、`src/model-health.ts`、`src/index.ts`：本整合包自己的接线、主题、冲突检测、重试韧性与模型健康检查代码。

## 许可状态：未在本仓库确认

- 仓库内没有 `LICENSE` 文件，也没有从上游复制许可声明。
- 已安装扩展清单里记录过 `npm:pi-tidy@0.9.5`；Starline 的具体版本未在本仓库标注。
- **在对外分发（发布到 npm、公开仓库、打包给他人）之前，必须**：
  1. 找到上游 pi-starline / pi-tidy 的仓库与许可条款；
  2. 确认当前内联副本的版本，并把许可与版权声明随包附上；
  3. 如上游许可不允许再分发或要求特定署名，按其要求调整。

在完成上述确认前，本项目只应作为本机自用的扩展使用。

## 字体

Nerd Font 图标、CJK 字体由终端提供。本扩展不安装字体，`/redpanda` 的状态也不再声称已安装字体。
