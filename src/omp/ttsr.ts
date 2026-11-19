/**
 * OMP-ported TTSR (Time-Traveling Stream Rules):
 * Evaluates regex rules against tool calls and assistant turn output,
 * blocking forbidden tool patterns or steering the agent back on track.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readOmpConfig, updateOmpConfig, type TtsrRule } from "./config.ts";

export function matchTtsrRule(rule: TtsrRule, text: string): boolean {
	if (rule.enabled === false) return false;
	try {
		const re = new RegExp(rule.pattern, "i");
		return re.test(text);
	} catch {
		return false;
	}
}

export function extractAssistantText(message: unknown): string {
	if (!message || typeof message !== "object") return "";
	const msg = message as { role?: string; content?: unknown };
	if (msg.role !== "assistant") return "";
	if (typeof msg.content === "string") return msg.content;
	if (!Array.isArray(msg.content)) return "";
	return msg.content
		.filter((b): b is { type?: string; text?: string } => Boolean(b && typeof b === "object"))
		.filter((b) => b.type === "text" && typeof b.text === "string")
		.map((b) => b.text as string)
		.join("\n");
}

export function initTtsr(pi: ExtensionAPI) {
	const triggeredAssistantRules = new Set<string>();

	pi.on("session_start", () => {
		triggeredAssistantRules.clear();
	});

	pi.on("tool_call", (event, ctx) => {
		const cfg = readOmpConfig().ttsr;
		if (!cfg.enabled || cfg.rules.length === 0) return;

		const payload = `${event.toolName} ${JSON.stringify(event.input ?? {})}`;
		for (const rule of cfg.rules) {
			if (rule.target !== "tool_call") continue;
			if (!matchTtsrRule(rule, payload)) continue;

			if (rule.action === "block") {
				ctx.ui?.notify?.(`🚫 TTSR [${rule.id}] blocked tool call: ${rule.message}`, "warning");
				return { block: true, reason: `TTSR [${rule.id}]: ${rule.message}` };
			}
			ctx.ui?.notify?.(`⚠️ TTSR [${rule.id}]: ${rule.message}`, "warning");
		}
	});

	pi.on("turn_end", (event, ctx) => {
		const cfg = readOmpConfig().ttsr;
		if (!cfg.enabled || cfg.rules.length === 0) return;

		const text = extractAssistantText(event.message);
		if (!text) return;

		for (const rule of cfg.rules) {
			if (rule.target !== "assistant") continue;
			if (triggeredAssistantRules.has(rule.id)) continue;
			if (!matchTtsrRule(rule, text)) continue;

			triggeredAssistantRules.add(rule.id);
			if (rule.action === "steer" && typeof pi.sendMessage === "function") {
				pi.sendMessage(
					{
						customType: "redpanda-ttsr",
						content: `[TTSR Rule ${rule.id}] ${rule.message}`,
						display: true,
					},
					{ deliverAs: "steer" },
				);
			} else {
				ctx.ui?.notify?.(`⚠️ TTSR [${rule.id}]: ${rule.message}`, "warning");
			}
		}
	});

	pi.registerCommand("ttsr", {
		description: "Manage Time-Traveling Stream Rules (/ttsr [status|on|off|toggle|add <id> <pattern> <message>|remove <id>])",
		handler: async (args, ctx) => {
			const raw = (typeof args === "string" ? args : "").trim();
			const parts = raw ? raw.split(/\s+/) : [];
			const sub = (parts[0] || "status").toLowerCase();

			if (sub === "status") {
				const cfg = readOmpConfig().ttsr;
				const lines = [
					`🧭 TTSR Status: ${cfg.enabled ? "enabled" : "disabled"} (${cfg.rules.length} rule(s))`,
					...cfg.rules.map(
						(r) => `  - [${r.id}] (${r.target}/${r.action}) /${r.pattern}/ -> ${r.message}`,
					),
					"",
					"Usage: /ttsr on|off|toggle | /ttsr add <id> <regex> <message> | /ttsr remove <id>",
				];
				ctx.ui.notify(lines.join("\n"), "info");
				return;
			}

			if (sub === "on" || sub === "off" || sub === "toggle") {
				const next = updateOmpConfig((cur) => ({
					...cur,
					ttsr: {
						...cur.ttsr,
						enabled: sub === "on" ? true : sub === "off" ? false : !cur.ttsr.enabled,
					},
				}));
				ctx.ui.notify(`🧭 TTSR ${next.ttsr.enabled ? "enabled" : "disabled"}`, "info");
				return;
			}

			if (sub === "add") {
				const id = parts[1];
				const pattern = parts[2];
				const message = parts.slice(3).join(" ");
				if (!id || !pattern || !message) {
					ctx.ui.notify("Usage: /ttsr add <id> <regex> <message>", "warning");
					return;
				}
				updateOmpConfig((cur) => ({
					...cur,
					ttsr: {
						...cur.ttsr,
						rules: [
							...cur.ttsr.rules.filter((r) => r.id !== id),
							{ id, pattern, target: "assistant", action: "steer", message, enabled: true },
						],
					},
				}));
				ctx.ui.notify(`✅ Added TTSR rule [${id}]`, "info");
				return;
			}

			if (sub === "remove" || sub === "rm") {
				const id = parts[1];
				if (!id) {
					ctx.ui.notify("Usage: /ttsr remove <id>", "warning");
					return;
				}
				updateOmpConfig((cur) => ({
					...cur,
					ttsr: { ...cur.ttsr, rules: cur.ttsr.rules.filter((r) => r.id !== id) },
				}));
				ctx.ui.notify(`🧹 Removed TTSR rule [${id}]`, "info");
				return;
			}

			ctx.ui.notify("Usage: /ttsr [status|on|off|toggle|add <id> <regex> <message>|remove <id>]", "warning");
		},
	});
}
