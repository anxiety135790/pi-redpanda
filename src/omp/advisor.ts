/**
 * OMP-ported Advisor Runtime (`--advisor`, `/advisor`):
 * Passively inspects turn outcomes (tool error streaks, unverified edits)
 * and injects concise follow-up guidance without blocking the main loop.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readOmpConfig, updateOmpConfig } from "./config.ts";

export function initAdvisor(pi: ExtensionAPI) {
	if (typeof pi.registerFlag === "function") {
		pi.registerFlag("advisor", {
			description: "Enable passive turn advisor runtime",
			type: "boolean",
		});
	}

	let toolErrorStreak = 0;
	let editedSinceLastTest = false;
	let advisedErrorStreak = false;

	const isAdvisorEnabled = () => {
		const flag = typeof pi.getFlag === "function" ? pi.getFlag("advisor") : undefined;
		if (typeof flag === "boolean") return flag;
		return readOmpConfig().advisor.enabled;
	};

	pi.on("session_start", () => {
		toolErrorStreak = 0;
		editedSinceLastTest = false;
		advisedErrorStreak = false;
	});

	pi.on("tool_call", (event) => {
		if (event.toolName === "edit" || event.toolName === "write") {
			editedSinceLastTest = true;
		} else if (event.toolName === "bash") {
			const cmd = String((event.input as { command?: unknown } | undefined)?.command ?? "");
			if (/\b(test|check|tsc|vitest|jest|pytest)\b/i.test(cmd)) {
				editedSinceLastTest = false;
			}
		}
	});

	pi.on("turn_end", (event, ctx) => {
		if (!isAdvisorEnabled()) return;
		const cfg = readOmpConfig().advisor;
		const results = Array.isArray(event.toolResults) ? event.toolResults : [];

		const hadError = results.some((r) => Boolean((r as { isError?: boolean }).isError));
		if (hadError) {
			toolErrorStreak += 1;
		} else if (results.length > 0) {
			toolErrorStreak = 0;
			advisedErrorStreak = false;
		}

		if (
			!advisedErrorStreak &&
			toolErrorStreak >= cfg.minErrorStreak &&
			typeof pi.sendMessage === "function"
		) {
			advisedErrorStreak = true;
			pi.sendMessage(
				{
					customType: "redpanda-advisor",
					content: `[Advisor] Tool execution errors occurred for ${toolErrorStreak} consecutive turns. Consider pausing retries to re-check preconditions or inspect the full error context.`,
					display: true,
				},
				{ deliverAs: "followUp" },
			);
			return;
		}

		if (
			cfg.remindVerifyOnEdit &&
			editedSinceLastTest &&
			results.length === 0 &&
			typeof ctx.ui?.notify === "function"
		) {
			editedSinceLastTest = false;
			ctx.ui.notify("💡 Advisor tip: Files were modified in this turn without running tests/typechecks; consider verifying before wrapping up.", "info");
		}
	});

	pi.registerCommand("advisor", {
		description: "Toggle passive side-channel advisor (/advisor [on|off|toggle|status])",
		handler: async (args, ctx) => {
			const arg = (typeof args === "string" ? args : "").trim().toLowerCase();
			if (!arg || arg === "status") {
				const cfg = readOmpConfig().advisor;
				ctx.ui.notify(
					`🧐 Advisor passive review: ${isAdvisorEnabled() ? "enabled" : "disabled"}\n` +
						`- Consecutive error alert threshold: ${cfg.minErrorStreak}\n` +
						`- Unverified edit reminder: ${cfg.remindVerifyOnEdit ? "enabled" : "disabled"}`,
					"info",
				);
				return;
			}
			if (arg !== "on" && arg !== "off" && arg !== "toggle") {
				ctx.ui.notify("Usage: /advisor [on|off|toggle|status]", "warning");
				return;
			}
			const next = updateOmpConfig((cur) => ({
				...cur,
				advisor: {
					...cur.advisor,
					enabled: arg === "on" ? true : arg === "off" ? false : !cur.advisor.enabled,
				},
			}));
			ctx.ui.notify(`🧐 Advisor passive review ${next.advisor.enabled ? "enabled" : "disabled"}`, "info");
		},
	});
}
