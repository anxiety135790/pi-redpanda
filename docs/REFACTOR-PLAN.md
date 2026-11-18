# Pi Red Panda 重构方案与执行清单

状态：P0、P1、P2、P3 已全部执行并通过自动化测试；P4 文档与打包范围已完成，终端人工矩阵待走。文件归类已完成。

## 1. 目标与边界

目标：保留已确认的透明用户消息圆角框、工具折叠、Starline 状态栏和鼠标功能；让命令可验证、配置有效、重载可靠、源码便于维护。

原则：先建立基线，再修缺陷，再做结构调整；缺陷修复与纯重构分批进行。保留 src/index.ts 入口和已有配置位置，不重写整个渲染系统，不引入依赖注入框架、事件总线或第二套组件库。不得仅因行数较多就拆文件。

不在本轮范围：自动安装字体、动画彩虹、Web UI、新插件系统、整体替换内联 Starline/Tidy。

## 2. 当前归类

| 路径 | 分类 | 发布运行包 |
| --- | --- | --- |
| package.json | Pi 扩展清单 | 必须 |
| src/index.ts | 整合入口 | 必须 |
| src/starline/ | 编辑器、状态栏、配置与交互 | 必须 |
| src/tidy/ | 消息与工具显示、折叠、复制 | 必须 |
| src/red-panda-library/*.txt | 16 个启动图案 | 建议保留，缺失有内置回退 |
| tests/ | 回归验证 | 开发必备，运行可不携带 |
| docs/ | 架构、操作与重构记录 | 开发文档 |
| archive/artwork/art.txt | 未引用的原始图案素材 | 不需要 |
| archive/artwork/variants-sheet-ref.jpg | 图案参考图 | 不需要 |
| archive/misc/legacy-nul.txt | 原根目录 nul 文件，安全改名保存 | 不需要 |

外部配置：~/.pi/agent/settings.json 的 tidy 段；~/.pi/agent/starline.json。尊重 PI_CODING_AGENT_DIR。迁移仅备份相关配置，不打包 auth、会话、Cookie 或机器私有路径。

## 3. 已观察的问题与风险

### 已确认

- 用户消息框把 HEX 色值传给 theme.fg，异常后回退原生背景：已修复相关用户框路径，已有回归测试，用户已确认显示效果。
- src/starline/config.ts 的 normalizeUiFeatures 把 copyFriendly 强制设为 false，忽略保存的用户选项。
- src/index.ts 的头部缓存只考虑 theme，没有把彩虹开关纳入缓存条件。
- /rainbow 同时执行开关和打开通用设置菜单；重复打开会反向切换，不符合稳定的菜单操作预期。
- rainbowModeActive 和 toggleRainbowMode 存在未使用代码；彩虹是静态逐字色阶，不是动态动画或连续渐变。
- settings-command.ts 的 pathDepth 分支使用 maxSegments，配置类型实际字段为 depth。需测试保存与再次读取后修正。
- message-frame.ts 其他消息类型仍有 theme.fg(borderColor, ...) 调用；HEX 支持需要覆盖全部相关显示路径。
- 测试依赖 PI_TEST_MODULES 指向本机 Pi 安装目录，尚无标准 npm test/typecheck 工作流。
- 根目录未见 Git 元数据、README、tsconfig；大范围调整前缺少版本回滚与类型检查保障。

### 待验证，不作已修复承诺

- /reload 后全局槽位、原型补丁、闭包、菜单处理器是否读取新状态，是否重复包装。
- 多扩展同时接管编辑器或消息渲染时的兼容行为。
- 头部窄屏溢出、系统信息刷新策略、session CWD 与 process.cwd 的一致性。
- 初始化异常是否造成“功能已激活”的误导性状态通知。
- 对字体和视觉资产的宣传是否与实际安装检测相符。
- 鼠标点击、文本选择、OSC 133 标记在框架变化后是否保持正确。

## 4. 推荐目标结构

先保留 Starline/Tidy 的现有子目录，只调整职责不清的整合部分：

```text
package.json
README.md
tsconfig.json              # 在工具链阶段新增
src/
  index.ts                 # 只做初始化和接线
  branding/
    header.ts              # 启动头部组件、宽度和缓存
    mascot.ts              # 随机资源读取与回退
    status.ts              # 启动提示及状态展示
  appearance/
    rainbow.ts             # 彩虹绘制和唯一状态入口（验证后迁移）
  shared/
    paint.ts               # 从现有 paint.ts 迁移，不另造实现
    theme-access.ts        # 共用主题接口/访问，按实际消费者迁移
  starline/                # 保留原有模块；按职责逐步提取
  tidy/                    # 保留原有模块；按职责逐步提取
  red-panda-library/       # 资源路径先保持不变
 tests/
 docs/
 archive/
```

迁移 paint/theme/rainbow 时必须更新所有调用点、类型导入和测试。单向依赖目标：整合入口 → branding/appearance/starline/tidy；各业务模块 → shared；shared 不反向导入业务模块。不要为了目录美观一次性迁移所有源码。

## 5. 分阶段执行清单

### P0：建立安全基线（已完成）

- [x] 建立 Git 仓库并保存基线提交（`baseline: red panda theme pack as confirmed by user`）。
- [x] 备份源码与相关外部配置：`backups/`（gitignored）含 starline.json、settings.json 快照和恢复说明。
- [x] 阅读 Pi 的扩展/TUI 文档与宿主类型（`ExtensionUIContext`、jiti 别名）。
- [x] 记录支持的 Pi（1.5.2）与 Node（v26）版本；运行时仍由宿主解析 `@earendil-works/*`，本地副本仅用于类型检查/测试。
- [x] 提供开发依赖与锁文件：`typescript`、`@types/node`、`@earendil-works/pi-coding-agent@1.5.2`、`package-lock.json`。
- [x] 加入 `npm run typecheck`、`npm test`、`npm run check`；`tsconfig.json` + 补齐缺失的 `types/pill-api.d.ts`，并修掉两处阻断类型检查的既有错误。
- [x] 加入真实 Pi 导入/命令注册 smoke test（`tests/extension-load.cjs`）。

验收：`npm run check` 在新环境可运行；5 个测试文件通过；入口语法/加载错误会使检查失败。

### P1：修正确性问题（已完成）

- [x] `copyFriendly` 恢复为用户配置（`tests/config-roundtrip.cjs` 覆盖 true/false 往返）。
- [x] `pathDepth` 统一写入 `depth`，并修复菜单里两个未定义函数（`isPathDepthPreset`/`isBranchLengthPreset`）导致的运行时异常；测试覆盖 3 与越界 5。
- [x] 审计 `theme.fg`：HEX 颜色改走 `paint`；消息框的 compaction/branch/skill/custom/notice 均已覆盖（`tests/message-frames-hex.cjs`）。
- [x] 头部缓存加入宽度、主题与彩虹状态；窄屏用 `truncateToWidth` 裁剪（`tests/header.cjs`）。
- [x] `/rainbow` 无参数只打开菜单，不切换；`on|off|toggle` 幂等（`tests/rainbow-command.cjs`）。
- [x] 彩虹只影响编辑器装饰/启动标题；bash 模式边框优先于彩虹，保留警示样式。
- [x] 彩虹持久化到 `starline.json` 的 `features.rainbow`，并在设置菜单 Features 页提供 “Rainbow theme” 开关。
- [x] 删除未使用的 `rainbowModeActive`；通知文案与实际效果一致。

验收：`npm run check` 全绿。

### P2：收敛整合入口（本轮已完成提取部分）

- [x] 从 `src/index.ts` 提取 `branding/header.ts`、`branding/mascot.ts`、`branding/status.ts`；入口只做初始化、注册和生命周期。
- [x] 状态页按实际初始化结果显示，并说明字体由终端提供。
- [x] 彩虹实现单一状态入口：`rainbow-state.ts` 读写 `features.rainbow`，设置菜单经 `setUiFeatures` 同步。
- [x] 共用绘制/主题访问迁移到 `src/shared/paint.ts`、`src/shared/theme-access.ts`，调用点已全部更新。
- [x] 头部宽度约束：按可见宽度裁剪，不再依赖字符串长度。
- [x] 入口用 `ExtensionContext` 等明确类型替代残留 `any`（入口已无 `any`）。

### P3：按需拆分高耦合模块（已完成）

- [x] settings-command.ts：分离参数解析（`settings-args.ts`）、设置项构建（`settings-items.ts`）和菜单显示（`settings-menu.ts`）；以实例内回调替代模块全局菜单闭包。
- [x] starline/config.ts：分离规范化与原子持久化（`config-persistence.ts`），保留现有安全写入和 `starline.json` 结构，增加全套读写、迁移与损坏回退回归测试。
- [x] starline/ui.ts：分离纯边框布局与坐标协议（`editor-frame.ts`）和编辑器宿主适配类（`ui.ts`），坐标协议保持不变并通过测试验证。
- [x] message-frame.ts：分离用户框（`user-frame.ts`）与自定义通知/组件（`custom-frame.ts`）；保留 OSC 133 标记、Mouse 映射、缓存和回退，增加鼠标坐标转换测试。
- [x] tool-frame/tool-group-view：提取独立布局（`group-layout.ts`：列对齐计算、路径简化、边框 Gutter 和摘要行格式化）；暂不重写折叠状态机。
- [x] 整理 prototype patch 的安装、更新、释放规则，复用现有 registry/liveSlot；不另写补丁框架。
- [x] 对外部命令/Git 查询的超时、取消、缓存保持原语义（`GIT_COMMAND_TIMEOUT_MS`、`GIT_READ_ENV`、`FORGE_TIMEOUT_MS`）。

验收：每次提取前后测试一致；无重复订阅、计时器、原型包装；功能拆分对应独立提交。全部 10 个测试文件通过。

### P4：文档、发布与最终验收（部分完成）

- [x] README 说明安装、命令、配色、外部配置、开发脚本与故障处理入口。
- [x] 新增 `docs/ATTRIBUTION.md`：说明内联来源，并明确“未在本仓库确认许可”，列出分发前必须做的事（不擅自补写许可）。
- [x] `package.json` 加 `files`，打包预览只含 `src`、`types`、README、docs；16 个图案齐全，无 archive/backups/tests。
- [x] 用 `npm pack --dry-run` 验证打包内容。
- [ ] 真实终端验收矩阵（浅色/深色、256 色、窄窗口、鼠标、`/reload`、与其他渲染扩展共存）尚未逐项完成。
- [ ] 发布前保存变更说明与回滚点（已有 Git 提交与 `backups/`，尚需正式 release note）。

## 6. 最低测试矩阵

自动化：
- [ ] 用户透明框：短文本、长文本、中文、Emoji、Markdown、HEX/token 色、主题切换。
- [ ] 布局：窄屏、多行、右对齐、超长路径；可见宽度不越界。
- [ ] 配置：缺失文件、无效值、坏 JSON、已有配置保留、true/false 和 depth 的往返。
- [ ] 命令：注册成功、菜单取消、on/off 幂等、无 UI 模式不弹窗。
- [ ] 生命周期：重复初始化、reload、shutdown 释放；不重复装补丁或订阅。
- [ ] 保留 clean-copy、OSC 133、工具展开/收起、结果错误处理。

人工终端：
- [ ] 浅色/深色、Truecolor/256 色、80/120 列及窄窗口。
- [ ] 输入、粘贴、多行、补全、Vim 提示、bash 警示、选择/复制、鼠标滚动。
- [ ] /rainbow、/starline、/tidy、/reload 及启动失败恢复。
- [ ] 与当前安装的其他渲染扩展共同使用。

## 7. 执行顺序与回滚

顺序：P0 → P1 → P2 → P3 → P4。P3 仅在模块依赖与测试允许时细分，不要求一次做完。

建议独立变更单元：文件归类；测试基线；HEX 显示补齐；配置修复；彩虹交互修复；入口提取；共用绘制迁移；设置菜单拆分；生命周期整理；文档发布。

每单元：测试先失败（缺陷修复）→ 最小修改 → 自动检查 → 涉及显示则终端确认 → 独立保存。若验收失败回滚该单元，不叠加猜测性补丁。配置迁移必须可逆，不重写整个用户 settings.json。

回滚点：`git log` 中的基线提交；外部配置快照在 `backups/`。

## 8. 执行记录

### 本轮（P0 + P1 + P2 提取）

- 已归档 art.txt、参考 JPG 和 nul 文件；未丢弃原内容。
- 已初始化 Git 并提交基线；`backups/` 保存了外部配置快照（已 gitignore）。
- 已建立 `npm run check` = typecheck + 6 个测试文件；补齐 `types/pill-api.d.ts`。
- 修复：copyFriendly 被强制 false；pathDepth 写错字段且调用两个未定义函数；消息框 HEX 色触发 `theme.fg` 抛错回退；头部缓存漏掉彩虹状态且不裁剪宽度；`/rainbow` 打开菜单会意外切换。
- 彩虹模式改为持久化到 `starline.json` `features.rainbow`，并出现在设置菜单 Features 页。
- 结构：入口只剩接线；新增 `src/branding/`（header、mascot、status）与 `src/shared/`（paint、theme-access），调用点全部迁移。

### 本轮（P3 完成与 P4 打包基线）

- P3 模块已全部拆解落地：
  - `src/starline/settings-args.ts`、`src/starline/settings-items.ts`、`src/starline/settings-menu.ts`、`src/starline/settings-command.ts`
  - `src/starline/config-persistence.ts`、`src/starline/config.ts`
  - `src/starline/editor-frame.ts`、`src/starline/ui.ts`
  - `src/tidy/messages/user-frame.ts`、`src/tidy/messages/custom-frame.ts`、`src/tidy/messages/message-frame.ts`
  - `src/tidy/tools/group-layout.ts`、`src/tidy/tools/tool-frame.ts`、`src/tidy/tools/tool-group-view.ts`
- 自动化测试增至 10 个文件，全绿通过（`npm run check`）。
- P4 许可/来源说明（`docs/ATTRIBUTION.md`）、发布范围（`package.json` files）、打包 dry-run 已验证。

### 后续演进（在 P0–P4 基线之上）

- 新增冲突扩展检测与切换（`src/branding/conflicts.ts`、`/redpanda disable-border-editor|enable-border-editor`）。
- 新增网络重试韧性与默认模型健康检查/前缀自动修复（`src/resilience.ts`、`src/model-health.ts`、`/resilience`）。
- 完成 OMP 特性移植（`src/omp/`，详见 [docs/OMP-PORT-PLAN.md](OMP-PORT-PLAN.md)）。
- 新增 Cindy 工作流（`src/cindy/`：`/skill-catalog`、`/evidence`、`/theme-check` 与系统提示指引）。
- 自动化测试增至 18 个文件（`npm run check` 全绿通过）。

### 待验证 / 人工项

- 真实终端验收矩阵（浅色/深色、256 色、窄窗口、鼠标、`/reload`、与其他渲染扩展共存）尚未逐项进行人工交互测试。
- `/rainbow` 开关后依赖下一次重绘（notify 会触发）更新头部；未额外发送强制重绘。
