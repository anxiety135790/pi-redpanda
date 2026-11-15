/**
 * Resilience & Isolation helper: injects Cindy-style retry policies
 * and connection timeout robustness into local Pi settings.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";

export function initResilience(pi: ExtensionAPI) {
  pi.registerCommand("resilience", {
    description: "检查并应用 Cindy 同款网络重试与超时韧性策略到本地 Pi 设置（输入 /resilience apply 一键注入）",
    handler: async (_args, ctx) => {
      const home = os.homedir();
      const settingsPath = path.join(home, ".pi", "agent", "settings.json");

      let settings: any = {};
      try {
        if (fs.existsSync(settingsPath)) {
          settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
        }
      } catch (e) {
        // ignore
      }

      const hasRetry = settings.retry && settings.retry.enabled;
      const maxRetries = settings.retry?.maxRetries ?? 0;

      const arg = (typeof _args === "string" ? _args : "").trim().toLowerCase();
      if (arg === "apply" || arg === "fix" || arg === "enable") {
        settings.retry = {
          enabled: true,
          maxRetries: 6,
          baseDelayMs: 2000,
          provider: {
            maxRetries: 0
          }
        };
        try {
          const dir = path.dirname(settingsPath);
          if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
          }
          fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), "utf8");
          ctx.ui.notify("🛡️ 已成功将 Cindy 同款重试韧性策略 (maxRetries: 6, baseDelayMs: 2000) 写入本地 Pi 设置！", "info");
        } catch (err: any) {
          ctx.ui.notify(`❌ 写入失败: ${err?.message || err}`, "error");
        }
        return;
      }

      ctx.ui.notify(
        `🛡️ Pi 韧性与隔离状态 (Resilience Status):\n` +
        `- 本地设置路径: ${settingsPath}\n` +
        `- 重试策略 (Retry): ${hasRetry ? `已启用 (maxRetries: ${maxRetries})` : "未完全启用"}\n\n` +
        `输入 /resilience apply 可一键注入 Cindy 同款重试韧性配置。`,
        "info",
      );
    },
  });
}
