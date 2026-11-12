# Pi Red Panda

Pi 的整合显示扩展：内联 Starline（编辑器/状态栏）与 Tidy（消息框/工具折叠），加上小熊猫启动图案与彩虹装饰。

## 文件分类

- `package.json`：Pi 扩展清单，入口 `src/index.ts`。
- `src/starline/`：编辑器、状态栏、配置菜单与交互。
- `src/tidy/`：消息框、工具折叠、显示与复制清理。
- `src/red-panda-library/*.txt`：16 个启动图案，属于运行资源。
- `tests/`：开发回归测试。
- `docs/`：维护方案与清单。
- `archive/`：非运行素材与历史文件，不参与运行。

完整方案：[重构方案与执行清单](docs/REFACTOR-PLAN.md)。源码重构尚未执行。

## 配置与命令

配置仍在 Pi agent 目录的 `settings.json`（`tidy` 段）和 `starline.json`，不在本项目中。不要把认证文件或会话打包进项目。

当前注册命令：`/redpanda`、`/status`、`/starline`、`/tidy`、`/rainbow`。目前 `/rainbow` 会切换内存中的彩虹开关并打开 Starline 菜单，并非完整主题选择器；重构方案会整理这一行为。源码更新后使用 Pi `/reload` 加载。

## 回归测试

当前没有标准化本地依赖安装；测试需指向已安装 Pi 的 `node_modules`。PowerShell：

```powershell
$env:PI_TEST_MODULES = 'C:/path/to/pi/node_modules'
node tests/user-message-frame.cjs
```

该测试覆盖用户消息透明圆角框、HEX 边框颜色与背景去除，不代表完整的终端/扩展兼容性测试。
