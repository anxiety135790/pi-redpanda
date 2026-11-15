# Pi Red Panda

Pi 的整合显示扩展：内联 Starline（编辑器/状态栏）与 Tidy（消息框/工具折叠），加上小熊猫启动图案与可选的彩虹装饰。

## 命令

| 命令 | 作用 |
| --- | --- |
| `/starline` | Starline 设置菜单（Features 页含 `Rainbow theme` 开关） |
| `/rainbow` | 无参数打开设置菜单；`/rainbow on\|off\|toggle` 幂等切换并保存 |
| `/tidy` | Tidy 设置与状态 |
| `/redpanda` / `/status` | 显示整合状态与初始化结果 |
| `/reload` | 加载源码修改（本扩展是源码形式加载） |

每轮 agent 请求前，插件会向系统提示加入工具发现指引：优先精确查找单个工具、按需加载，并在批量工具操作时优先使用 codemode。

## 配置

- Starline：`<agent-dir>/starline.json`，包括 `features.rainbow`。
- Tidy：`<agent-dir>/settings.json` 的 `tidy` 段。
- `<agent-dir>` 默认 `~/.pi/agent`，可用 `PI_CODING_AGENT_DIR` 覆盖；扩展不会写其他配置。

字体（Nerd Font、CJK）由终端提供，扩展不安装字体。

## 开发

```bash
npm install          # 类型检查与测试用的 devDependencies
npm run typecheck    # tsc -p tsconfig.json
npm test             # tests/run.cjs，逐个运行 tests/*.cjs
npm run check        # typecheck + test
```

测试通过 jiti 加载源码和 Pi 组件。默认用本项目的 `node_modules`；也可用
`PI_TEST_MODULES=<pi node_modules>` 指向已安装的 Pi。测试会把配置写到临时
agent 目录，不会碰真实的 `starline.json`。

运行时由宿主 Pi 通过 jiti 别名解析 `@earendil-works/*`，项目里的副本只用于开发期类型检查。

## 目录

- `src/index.ts`：接线（初始化、命令、生命周期与工具发现指引）。
- `src/branding/`：启动头部、随机图案、状态提示。
- `src/shared/`：`paint`（主题 token / HEX 着色）与主题访问。
- `src/starline/`、`src/tidy/`：两个内联扩展。
- `src/red-panda-library/*.txt`：16 个启动图案（缺失时用内置图案）。
- `tests/`、`docs/`、`types/`。
- `archive/`：非运行素材；`backups/`：本地配置快照（gitignored）。

重构方案与进度：[docs/REFACTOR-PLAN.md](docs/REFACTOR-PLAN.md)。来源、许可与再分发注意事项：[docs/ATTRIBUTION.md](docs/ATTRIBUTION.md)（对外发布前必须确认上游许可）。
