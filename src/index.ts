/**
 * pi-red-panda: the integration entry.
 *
 * Wiring only. The two bundled extensions own their own behaviour; the
 * branding modules own the header and the status notice; `/rainbow` toggles the
 * decoration it shares with Starline.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { installHeader } from "./branding/header.ts";
import { showBrandingStatus } from "./branding/status.ts";
import { paintRainbow } from "./starline/rainbow.ts";
import { isRainbowMode, setRainbowMode } from "./starline/rainbow-state.ts";
import { showStarlineSettings } from "./starline/settings-command.ts";
import starlineInit from "./starline/index.ts";
import tidyInit from "./tidy/index.ts";

export default function (pi: ExtensionAPI) {
  const status = { starline: false, tidy: false };

  let starlineController: ReturnType<typeof starlineInit> | undefined;

  try {
    starlineController = starlineInit(pi);
    status.starline = true;
  } catch (error) {
    console.error("[pi-red-panda] Failed to initialize starline:", error);
  }

  try {
    tidyInit(pi);
    status.tidy = true;
  } catch (error) {
    console.error("[pi-red-panda] Failed to initialize tidy:", error);
  }

  pi.on("session_start", async (_event, ctx) => {
    ctx.ui.notify("🔴 Red Panda 整合主题已加载 [Starline + Tidy 森林版]", "info");
    installHeader(ctx);
  });

  pi.registerCommand("rainbow", {
    description: "打开 Starline 设置菜单；用 on/off/toggle 幂等切换彩虹装饰",
    handler: async (_args, ctx) => {
      const arg = (typeof _args === "string" ? _args : "").trim().toLowerCase();

      if (!arg) {
        // No argument never changes the mode: the menu's "Rainbow theme" row is
        // the switch, and opening settings twice must not flip it twice.
        if (ctx.hasUI && ctx.ui?.custom) {
          if (starlineController) {
            await starlineController.openSettings(ctx);
          } else {
            await showStarlineSettings(ctx);
          }
        }
        return;
      }

      const active =
        arg === "on" || arg === "enable" || arg === "enabled"
          ? true
          : arg === "off" || arg === "disable" || arg === "disabled"
            ? false
            : arg === "toggle"
              ? !isRainbowMode()
              : undefined;

      if (active === undefined) {
        ctx.ui.notify(
          "Usage: /rainbow [on|off|toggle] — no argument opens the Starline settings menu.",
          "warning",
        );
        return;
      }

      setRainbowMode(active);
      const state = active ? "已开启 (Enabled)" : "已关闭 (Disabled)";
      ctx.ui.notify(
        `${paintRainbow(ctx.ui.theme, `🌈 ─── Red Panda Rainbow: ${state} ─── 🌈`)}\n\n` +
          "已保存到 starline.json 的 features.rainbow；输入框与启动标题会在下次重绘时更新。",
        "info",
      );
    },
  });

  pi.registerCommand("redpanda", {
    description: "显示小熊猫主题、Starline、Tidy 与字体依赖状态",
    handler: async (_args, ctx) => {
      await showBrandingStatus(ctx, status);
    },
  });

  pi.registerCommand("status", {
    description: "显示小熊猫整合插件运行状态",
    handler: async (_args, ctx) => {
      await showBrandingStatus(ctx, status);
    },
  });
}
