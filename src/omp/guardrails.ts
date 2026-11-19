/**
 * OMP-ported Cost & Time Guardrails (`--warn-cost`, `--max-cost`, `--max-time`, `/budget`).
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { readOmpConfig, updateOmpConfig } from "./config.ts";

export function parseDurationSeconds(raw: string): number | undefined {
	const trimmed = raw.trim().toLowerCase();
	if (!trimmed) return undefined;
	const match = trimmed.match(/^(\d+(?:\.\d+)?)(s|m|h)?$/);
	if (!match) return undefined;
	const num = Number(match[1]);
	if (!Number.isFinite(num) || num <= 0) return undefined;
	const unit = match[2] ?? "s";
	if (unit === "h") return Math.round(num * 3600);
	if (unit === "m") return Math.round(num * 60);
	return Math.round(num);
}

export function extractTurnCost(message: unknown): number {
	if (!message || typeof message !== "object") return 0;
	const usage = (message as { usage?: { cost?: { total?: unknown } } }).usage;
	const total = usage?.cost?.total;
	return typeof total === "number" && Number.isFinite(total) && total > 0 ? total : 0;
}

export interface GuardrailsController {
	checkLimitViolation(): string | undefined;
}

export function initGuardrails(pi: ExtensionAPI): GuardrailsController {
	if (typeof pi.registerFlag === "function") {
		pi.registerFlag("warn-cost", {
			description: "Warn once when session spend reaches this many USD",
			type: "string",
		});
		pi.registerFlag("max-cost", {
			description: "Stop sending requests once session spend reaches this many USD",
			type: "string",
		});
		pi.registerFlag("max-time", {
			description: "Stop session after duration (e.g. 600, 10m, 1h)",
			type: "string",
		});
	}

	let sessionStartMs = Date.now();
	let sessionCostUsd = 0;
	let warnedCost = false;

	const getLimits = () => {
		const cfg = readOmpConfig().guardrails;
		const warnFlag = typeof pi.getFlag === "function" ? pi.getFlag("warn-cost") : undefined;
		const maxFlag = typeof pi.getFlag === "function" ? pi.getFlag("max-cost") : undefined;
		const timeFlag = typeof pi.getFlag === "function" ? pi.getFlag("max-time") : undefined;

		const parsePositive = (v: unknown): number | undefined => {
			if (typeof v !== "string" && typeof v !== "number") return undefined;
			const n = Number(v);
			return Number.isFinite(n) && n > 0 ? n : undefined;
		};

		return {
			warnCostUsd: parsePositive(warnFlag) ?? cfg.warnCostUsd,
			maxCostUsd: parsePositive(maxFlag) ?? cfg.maxCostUsd,
			maxTimeSeconds:
				(typeof timeFlag === "string" ? parseDurationSeconds(timeFlag) : undefined) ??
				cfg.maxTimeSeconds,
		};
	};

	const checkLimitViolation = (): string | undefined => {
		const limits = getLimits();
		if (limits.maxCostUsd !== undefined && sessionCostUsd >= limits.maxCostUsd) {
			return `Session cost limit reached ($${sessionCostUsd.toFixed(4)} / $${limits.maxCostUsd.toFixed(2)})`;
		}
		if (limits.maxTimeSeconds !== undefined) {
			const elapsedSec = Math.floor((Date.now() - sessionStartMs) / 1000);
			if (elapsedSec >= limits.maxTimeSeconds) {
				return `Session duration limit reached (${elapsedSec}s / ${limits.maxTimeSeconds}s)`;
			}
		}
		return undefined;
	};

	const updateBudgetStatus = (ctx: Partial<ExtensionContext>) => {
		if (!ctx.ui?.setStatus) return;
		const limits = getLimits();
		if (limits.maxCostUsd !== undefined) {
			ctx.ui.setStatus("budget", `$${sessionCostUsd.toFixed(3)}/$${limits.maxCostUsd.toFixed(2)}`);
		} else if (limits.warnCostUsd !== undefined) {
			ctx.ui.setStatus("budget", `$${sessionCostUsd.toFixed(3)}`);
		} else {
			ctx.ui.setStatus("budget", undefined);
		}
	};

	pi.on("session_start", (_event, ctx) => {
		sessionStartMs = Date.now();
		sessionCostUsd = 0;
		warnedCost = false;
		updateBudgetStatus(ctx);
	});

	pi.on("turn_end", (event, ctx) => {
		sessionCostUsd += extractTurnCost(event.message);
		const limits = getLimits();
		if (!warnedCost && limits.warnCostUsd !== undefined && sessionCostUsd >= limits.warnCostUsd) {
			warnedCost = true;
			ctx.ui?.notify?.(
				`💸 Budget alert: Current session spend reached $${sessionCostUsd.toFixed(4)} (warn threshold $${limits.warnCostUsd.toFixed(2)})`,
				"warning",
			);
		}
		updateBudgetStatus(ctx);
	});

	pi.on("tool_call", (_event, ctx) => {
		const violation = checkLimitViolation();
		if (!violation) return;
		ctx.ui?.notify?.(`🛑 Guardrail blocked: ${violation}`, "error");
		return { block: true, terminate: true, reason: violation };
	});

	pi.registerCommand("budget", {
		description: "View or configure session cost & duration guardrails (/budget [warn <usd>|max <usd>|time <10m>|clear|reset])",
		handler: async (args, ctx) => {
			const raw = (typeof args === "string" ? args : "").trim();
			const parts = raw ? raw.split(/\s+/) : [];
			const sub = parts[0]?.toLowerCase();

			if (!sub || sub === "status") {
				const limits = getLimits();
				const elapsedSec = Math.floor((Date.now() - sessionStartMs) / 1000);
				const lines = [
					`💰 Session Budget & Duration Guardrails:`,
					`- Cumulative spend: $${sessionCostUsd.toFixed(4)}`,
					`- Elapsed time: ${elapsedSec}s`,
					`- Warn threshold (warn-cost): ${limits.warnCostUsd !== undefined ? `$${limits.warnCostUsd}` : "unset"}`,
					`- Cost limit (max-cost): ${limits.maxCostUsd !== undefined ? `$${limits.maxCostUsd}` : "unset"}`,
					`- Time limit (max-time): ${limits.maxTimeSeconds !== undefined ? `${limits.maxTimeSeconds}s` : "unset"}`,
					"",
					"Usage: /budget warn <usd> | /budget max <usd> | /budget time <600|10m|1h> | /budget clear | /budget reset",
				];
				ctx.ui.notify(lines.join("\n"), "info");
				return;
			}

			if (sub === "reset") {
				sessionStartMs = Date.now();
				sessionCostUsd = 0;
				warnedCost = false;
				updateBudgetStatus(ctx);
				ctx.ui.notify("🔄 Reset cumulative spend and timer for current session", "info");
				return;
			}

			if (sub === "clear") {
				updateOmpConfig((cur) => ({ ...cur, guardrails: {} }));
				updateBudgetStatus(ctx);
				ctx.ui.notify("🧹 Cleared all persisted budget and duration limits", "info");
				return;
			}

			if (sub === "warn" || sub === "max") {
				const value = Number(parts[1]);
				if (!Number.isFinite(value) || value <= 0) {
					ctx.ui.notify(`Usage: /budget ${sub} <positive USD amount>`, "warning");
					return;
				}
				updateOmpConfig((cur) => ({
					...cur,
					guardrails: {
						...cur.guardrails,
						...(sub === "warn" ? { warnCostUsd: value } : { maxCostUsd: value }),
					},
				}));
				updateBudgetStatus(ctx);
				ctx.ui.notify(`✅ Set ${sub}-cost to $${value}`, "info");
				return;
			}

			if (sub === "time") {
				const seconds = parts[1] ? parseDurationSeconds(parts[1]) : undefined;
				if (!seconds) {
					ctx.ui.notify("Usage: /budget time <seconds|10m|1h>", "warning");
					return;
				}
				updateOmpConfig((cur) => ({
					...cur,
					guardrails: { ...cur.guardrails, maxTimeSeconds: seconds },
				}));
				ctx.ui.notify(`✅ Set max-time to ${seconds}s`, "info");
				return;
			}

			ctx.ui.notify("Unknown subcommand; run /budget for usage", "warning");
		},
	});

	return { checkLimitViolation };
}
