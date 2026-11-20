/**
 * pi-redpanda: the integration entry.
 *
 * Wiring only. The two bundled extensions own their own behaviour; the
 * branding modules own the header and the status notice; `/rainbow` toggles the
 * decoration it shares with Starline.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { installHeader } from "./branding/header.ts";
import { showBrandingStatus } from "./branding/status.ts";
import {
  disableBorderEditor,
  enableBorderEditor,
  getBorderEditorConflictState,
} from "./branding/conflicts.ts";
import { paintRainbow } from "./starline/rainbow.ts";
import { isRainbowMode, setRainbowMode } from "./starline/rainbow-state.ts";
import { showStarlineSettings } from "./starline/settings-command.ts";
import starlineInit from "./starline/index.ts";
import tidyInit from "./tidy/index.ts";
import { initResilience } from "./resilience.ts";
import { checkAndRepairDefaultModelOnStartup } from "./model-health.ts";
import { initOmpFeatures, type OmpPortControllers } from "./omp/index.ts";
import { initCindyFeatures, injectCindyPromptGuidelines } from "./cindy/index.ts";

const TOOL_DISCOVERY_GUIDELINES: ReadonlyArray<{ tools: readonly string[]; text: string }> = [
  {
    tools: ["tool_search"],
    text: "Keep tool loading narrow. When using native tool_search, specify an exact tool name when known and pass limit: 1; load additional tools only when needed. If the match is unsuitable, refine the query before widening the limit.",
  },
  {
    tools: ["web_search", "fetch_content"],
    text: "For Web tasks, discover web_search for search or fetch_content for a URL; discover get_search_content or source_check when the task needs them.",
  },
  {
    tools: ["codemode"],
    text: "Prefer codemode for batch or multi-step tool work and filtering large results. Use searchTools(query, { limit: 1 }), inspect the match with describeTool(name) as needed, then call tools.<name>(args). Discovery through codemode does not add native tool declarations. Use native tool_search when direct calls are more suitable or codemode is unavailable.",
  },
  {
    tools: ["mcp__filesystem"],
    text: "For filesystem MCP discovery in codemode, use searchTools(query, { namespace: \"mcp__filesystem\", limit: 1 }). Native tool_search has no namespace option. Prefer the built-in file tools when they already meet the task.",
  },
];

function activeToolNames(pi: ExtensionAPI): Set<string> {
  const names = new Set<string>();
  try {
    const tools =
      typeof pi.getActiveTools === "function"
        ? pi.getActiveTools()
        : typeof pi.getAllTools === "function"
          ? pi.getAllTools()
          : [];
    for (const tool of tools as Array<string | { name?: string }>) {
      const name = typeof tool === "string" ? tool : tool?.name;
      if (typeof name === "string" && name) names.add(name);
    }
  } catch {
    // A host without tool introspection gets no tool-specific guidance.
  }
  return names;
}

function toolDiscoveryGuidelines(pi: ExtensionAPI): string[] {
  const available = activeToolNames(pi);
  return TOOL_DISCOVERY_GUIDELINES.filter((entry) => entry.tools.some((name) => available.has(name))).map(
    (entry) => entry.text,
  );
}

export default function (pi: ExtensionAPI) {
  const status = { starline: false, tidy: false, resilience: false, omp: false, cindy: false };

  let starlineController: ReturnType<typeof starlineInit> | undefined;
  let ompControllers: OmpPortControllers = {};

  try {
    starlineController = starlineInit(pi);
    status.starline = true;
  } catch (error) {
    console.error("[pi-redpanda] Failed to initialize starline:", error);
  }

  try {
    tidyInit(pi);
    status.tidy = true;
  } catch (error) {
    console.error("[pi-redpanda] Failed to initialize tidy:", error);
  }

  try {
    initResilience(pi);
    status.resilience = true;
  } catch (error) {
    console.error("[pi-redpanda] Failed to initialize resilience:", error);
  }

  try {
    ompControllers = initOmpFeatures(pi);
    status.omp = true;
  } catch (error) {
    console.error("[pi-redpanda] Failed to initialize omp features:", error);
  }

  try {
    initCindyFeatures(pi);
    status.cindy = true;
  } catch (error) {
    console.error("[pi-redpanda] Failed to initialize cindy features:", error);
  }

  pi.on("before_agent_start", (event, ctx) => {
    const violation = ompControllers.guardrails?.checkLimitViolation();
    if (violation) {
      ctx?.ui?.notify?.(`🛑 Budget/duration guardrail triggered: ${violation}`, "error");
    }
    const guidelines = event?.systemPromptOptions?.promptGuidelines;
    if (Array.isArray(guidelines)) {
      for (const guideline of toolDiscoveryGuidelines(pi)) {
        if (!guidelines.includes(guideline)) guidelines.push(guideline);
      }
      injectCindyPromptGuidelines(guidelines);
    }
  });

  pi.on("session_start", async (_event, ctx) => {
    ctx.ui.notify("🔴 Red Panda Theme Pack loaded [Starline + Tidy Forest Edition]", "info");
    installHeader(ctx);
    if (ctx.hasUI && getBorderEditorConflictState() === "active") {
      ctx.ui.notify(
        "⚠️ Conflicting extension border-status-editor.ts detected (hides working indicator and overrides footer). Run /redpanda disable-border-editor to disable it.",
        "warning",
      );
    }
    try {
      await checkAndRepairDefaultModelOnStartup(pi, ctx);
    } catch (error) {
      console.error("[pi-redpanda] Failed to validate default model:", error);
    }
  });

  pi.registerCommand("rainbow", {
    description: "Open Starline settings menu; pass on/off/toggle to idempotently toggle rainbow decoration",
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
      const state = active ? "Enabled" : "Disabled";
      ctx.ui.notify(
        `${paintRainbow(ctx.ui.theme, `🌈 ─── Red Panda Rainbow: ${state} ─── 🌈`)}\n\n` +
          "Saved to features.rainbow in starline.json; the editor border and startup header will update on next render.",
        "info",
      );
    },
  });

  pi.registerCommand("redpanda", {
    description: "Show Red Panda theme status, or manage conflicting extensions (/redpanda disable-border-editor | enable-border-editor)",
    handler: async (args, ctx) => {
      const sub = (typeof args === "string" ? args : "").trim().toLowerCase();
      if (sub === "disable-border-editor" || sub === "disable-conflict" || sub === "fix-conflicts") {
        const res = disableBorderEditor();
        ctx.ui.notify(res.ok ? `🔧 ${res.message}` : `❌ ${res.message}`, res.ok ? "info" : "error");
        return;
      }
      if (sub === "enable-border-editor" || sub === "restore-border-editor") {
        const res = enableBorderEditor();
        ctx.ui.notify(res.ok ? `🔧 ${res.message}` : `❌ ${res.message}`, res.ok ? "info" : "error");
        return;
      }
      await showBrandingStatus(ctx, status);
    },
  });

  pi.registerCommand("status", {
    description: "Show Red Panda integrated extension status",
    handler: async (_args, ctx) => {
      await showBrandingStatus(ctx, status);
    },
  });
}
