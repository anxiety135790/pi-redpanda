/**
 * OMP-ported Tool Approval Guard (`--approval-mode`, `/approval`).
 * Supports: `yolo`, `write`, `always-ask`, `always-ask-cached`.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { normalizeApprovalMode, readOmpConfig, updateOmpConfig, type ApprovalMode } from "./config.ts";

const WRITE_OR_EXEC_TOOLS = new Set(["bash", "write", "edit"]);

export function buildApprovalSignature(toolName: string, input: unknown): string {
	if (!input || typeof input !== "object") return toolName;
	const rec = input as Record<string, unknown>;
	if (toolName === "bash" && typeof rec.command === "string") {
		const cmdHead = rec.command.trim().split(/\s+/).slice(0, 2).join(" ");
		return `bash:${cmdHead}`;
	}
	if (typeof rec.path === "string") {
		return `${toolName}:${rec.path}`;
	}
	return toolName;
}

export function summarizeToolCall(toolName: string, input: unknown): string {
	if (!input || typeof input !== "object") return toolName;
	const rec = input as Record<string, unknown>;
	if (toolName === "bash" && typeof rec.command === "string") {
		const cmd = rec.command.trim().replace(/\s+/g, " ");
		return `bash: ${cmd.length > 90 ? `${cmd.slice(0, 87)}...` : cmd}`;
	}
	if (typeof rec.path === "string") {
		return `${toolName}: ${rec.path}`;
	}
	return toolName;
}

export function initApprovalGuard(pi: ExtensionAPI) {
	if (typeof pi.registerFlag === "function") {
		pi.registerFlag("approval-mode", {
			description: "Override tool approval mode (yolo|write|always-ask|always-ask-cached)",
			type: "string",
		});
	}

	const sessionApprovedSignatures = new Set<string>();

	const getEffectiveMode = (): ApprovalMode => {
		const flag = typeof pi.getFlag === "function" ? pi.getFlag("approval-mode") : undefined;
		if (typeof flag === "string" && flag.trim()) {
			return normalizeApprovalMode(flag.trim().toLowerCase());
		}
		return readOmpConfig().approval.mode;
	};

	pi.on("session_start", () => {
		sessionApprovedSignatures.clear();
	});

	pi.on("tool_call", async (event, ctx) => {
		const mode = getEffectiveMode();
		if (mode === "yolo") return;
		if (mode === "write" && !WRITE_OR_EXEC_TOOLS.has(event.toolName)) return;

		const sig = buildApprovalSignature(event.toolName, event.input);
		if (mode === "always-ask-cached" && sessionApprovedSignatures.has(sig)) {
			return;
		}

		if (!ctx.hasUI || typeof ctx.ui?.confirm !== "function") {
			return;
		}

		const summary = summarizeToolCall(event.toolName, event.input);
		const approved = await ctx.ui.confirm("工具调用审批 (Approval Guard)", `允许执行 ${summary} 吗？`);
		if (!approved) {
			return { block: true, reason: `用户拒绝执行工具调用 (${summary})` };
		}

		if (mode === "always-ask-cached") {
			sessionApprovedSignatures.add(sig);
		}
	});

	pi.registerCommand("approval", {
		description: "设置工具审批模式（/approval [yolo|write|always-ask|always-ask-cached|clear-cache]）",
		handler: async (args, ctx) => {
			const arg = (typeof args === "string" ? args : "").trim().toLowerCase();
			if (!arg) {
				const mode = getEffectiveMode();
				ctx.ui.notify(
					`🛡️ 当前工具审批模式: ${mode}\n` +
						`已缓存签名数: ${sessionApprovedSignatures.size}\n\n` +
						"可选模式: yolo（全自动）| write（仅拦截 bash/write/edit）| always-ask（每次询问）| always-ask-cached（同类仅问一次）| clear-cache",
					"info",
				);
				return;
			}

			if (arg === "clear-cache") {
				sessionApprovedSignatures.clear();
				ctx.ui.notify("🧹 已清空当前会话审批缓存", "info");
				return;
			}

			if (arg !== "yolo" && arg !== "write" && arg !== "always-ask" && arg !== "always-ask-cached") {
				ctx.ui.notify("用法: /approval [yolo|write|always-ask|always-ask-cached|clear-cache]", "warning");
				return;
			}

			updateOmpConfig((cur) => ({ ...cur, approval: { mode: arg } }));
			ctx.ui.notify(`🛡️ 已切换工具审批模式为: ${arg}`, "info");
		},
	});
}
