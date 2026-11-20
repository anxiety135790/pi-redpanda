/**
 * OMP-ported Tool Approval Guard (`--approval-mode`, `/approval`).
 * Supports: `yolo`, `write`, `always-ask`, `always-ask-cached`.
 *
 * The guard fails closed. A call that needs a decision is blocked when there is
 * no dialog-capable UI (print/JSON mode), when `confirm` is missing, or when the
 * confirmation throws. RPC mode keeps its normal dialogs because `ctx.hasUI` is
 * true there.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	isApprovalMode,
	resolveApprovalMode,
	updateOmpConfig,
	type ApprovalMode,
	type ApprovalModeResolution,
} from "./config.ts";

const WRITE_OR_EXEC_TOOLS = new Set(["bash", "powershell", "write", "edit"]);

/**
 * Exactly the read-only tools the cached mode may remember. Anything else --
 * shell, write, edit, an extension tool, or an unknown future tool -- asks on
 * every call.
 */
export const CACHEABLE_READ_ONLY_TOOLS = new Set(["read", "grep", "find", "ls"]);

/** Canonical JSON so two equal inputs with different key order share a slot. */
function stableStringify(value: unknown): string {
	if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
	if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
	const rec = value as Record<string, unknown>;
	return `{${Object.keys(rec)
		.sort()
		.map((key) => `${JSON.stringify(key)}:${stableStringify(rec[key])}`)
		.join(",")}}`;
}

export function buildApprovalSignature(
	toolName: string,
	input: unknown,
	scope: { sessionId?: string; cwd?: string } = {},
): string {
	return [
		scope.sessionId ?? "ephemeral-session",
		scope.cwd ?? "",
		toolName,
		stableStringify(input ?? null),
	].join("\u0000");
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

/** The whole input, so the user approves what will actually run. */
export function formatApprovalInput(input: unknown): string {
	if (input === undefined) return "(no input)";
	try {
		return JSON.stringify(input, null, 2) ?? String(input);
	} catch {
		return String(input);
	}
}

function approvalRequired(mode: ApprovalMode, toolName: string): boolean {
	if (mode === "yolo") return false;
	if (mode === "write") return WRITE_OR_EXEC_TOOLS.has(toolName);
	return true;
}

function blocked(reason: string): { block: true; reason: string } {
	return { block: true, reason };
}

export function initApprovalGuard(pi: ExtensionAPI) {
	if (typeof pi.registerFlag === "function") {
		pi.registerFlag("approval-mode", {
			description: "Override tool approval mode (yolo|write|always-ask|always-ask-cached)",
			type: "string",
		});
	}

	// Session-scoped cache. Signatures include the session id, cwd, tool and full
	// input, so a resume in another directory or a call with different arguments
	// is a different decision.
	const sessionApprovedSignatures = new Set<string>();
	let invalidFlagReported = false;

	const getEffectiveMode = (): ApprovalModeResolution & { invalidFlag?: string } => {
		const flag = typeof pi.getFlag === "function" ? pi.getFlag("approval-mode") : undefined;
		if (typeof flag === "string" && flag.trim()) {
			const raw = flag.trim();
			const lowered = raw.toLowerCase();
			if (isApprovalMode(lowered)) {
				return { mode: lowered, source: "explicit", rawMode: raw };
			}
			// Reject the override rather than normalizing an unknown value to yolo.
			return { ...resolveApprovalMode(), invalidFlag: raw };
		}
		return resolveApprovalMode();
	};

	const scopeFor = (ctx: { sessionManager?: { getSessionId?: () => string }; cwd?: string }) => ({
		sessionId: ctx.sessionManager?.getSessionId?.(),
		cwd: ctx.cwd,
	});

	pi.on("session_start", () => {
		sessionApprovedSignatures.clear();
		invalidFlagReported = false;
	});

	pi.on("tool_call", async (event, ctx) => {
		const resolved = getEffectiveMode();
		if (resolved.invalidFlag && !invalidFlagReported) {
			invalidFlagReported = true;
			ctx.ui?.notify?.(
				`⚠️ Ignoring invalid --approval-mode value "${resolved.invalidFlag}". Using ${resolved.mode} from config.`,
				"warning",
			);
		}
		const mode = resolved.mode;
		if (!approvalRequired(mode, event.toolName)) return;

		const sig = buildApprovalSignature(event.toolName, event.input, scopeFor(ctx));
		if (
			mode === "always-ask-cached" &&
			CACHEABLE_READ_ONLY_TOOLS.has(event.toolName) &&
			sessionApprovedSignatures.has(sig)
		) {
			return;
		}

		const summary = summarizeToolCall(event.toolName, event.input);
		if (!ctx.hasUI || typeof ctx.ui?.confirm !== "function") {
			return blocked(
				`Approval required for ${event.toolName}, but no interactive UI is available (${ctx.mode ?? "non-interactive"} mode); the call was blocked.`,
			);
		}

		let approved: boolean;
		try {
			approved = await ctx.ui.confirm(
				"Tool Approval Guard",
				`Allow executing ${summary}?\n\nTool: ${event.toolName}\nInput:\n${formatApprovalInput(event.input)}`,
			);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			return blocked(
				`Approval for ${event.toolName} could not be completed (${message}); the call was blocked.`,
			);
		}
		if (!approved) {
			return blocked(`User denied tool call (${summary})`);
		}

		if (mode === "always-ask-cached" && CACHEABLE_READ_ONLY_TOOLS.has(event.toolName)) {
			sessionApprovedSignatures.add(sig);
		}
	});

	const modeHelp =
		"Modes: yolo (auto) | write (prompt on bash/powershell/write/edit) | always-ask (every call) | always-ask-cached (read/grep/find/ls once per session+cwd+input; other tools every time) | clear-cache";

	pi.registerCommand("approval", {
		description: "Configure tool approval mode (/approval [yolo|write|always-ask|always-ask-cached|clear-cache])",
		handler: async (args, ctx) => {
			const arg = (typeof args === "string" ? args : "").trim().toLowerCase();
			if (!arg) {
				const resolved = getEffectiveMode();
				const sourceLine =
					resolved.source === "explicit"
						? `explicit (${resolved.rawMode})`
						: resolved.source === "corrupt"
							? `corrupt config, failing closed (${resolved.error ?? "invalid approval config"})`
							: "unconfigured (default)";
				ctx.ui.notify(
					`🛡️ Current tool approval mode: ${resolved.mode}\n` +
						`Config: ${sourceLine}\n` +
						`Cached read-only signatures: ${sessionApprovedSignatures.size}\n\n` +
						modeHelp,
					resolved.source === "corrupt" ? "warning" : "info",
				);
				return;
			}

			if (arg === "clear-cache") {
				sessionApprovedSignatures.clear();
				ctx.ui.notify("🧹 Cleared session approval cache", "info");
				return;
			}

			if (!isApprovalMode(arg)) {
				ctx.ui.notify(`Usage: /approval [yolo|write|always-ask|always-ask-cached|clear-cache]`, "warning");
				return;
			}

			updateOmpConfig((cur) => ({ ...cur, approval: { mode: arg } }));
			ctx.ui.notify(`🛡️ Switched tool approval mode to: ${arg}`, "info");
		},
	});
}
