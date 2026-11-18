/**
 * Delivery & Evidence Ledger (inspired by Cindy `engineer-bot`).
 * Tracks verification commands against edits in the current session so stale
 * checks are never misreported as current PASS, and unrun checks stay NOT_RUN.
 */

import { execFileSync } from "node:child_process";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export type EvidenceStatus = "PASS" | "FAIL" | "STALE" | "NOT_RUN" | "UNKNOWN";

export interface EvidenceRecord {
	command: string;
	status: EvidenceStatus;
	timestamp: string;
	gitHead?: string;
	dirty?: boolean;
	staleReason?: string;
}

const VERIFICATION_CMD_RE =
	/(?:\b(?:npm\s+(?:test|run\s+(?:test|check|typecheck|lint|build))|pnpm\s+(?:test|check|typecheck|lint|build)|yarn\s+(?:test|check|typecheck|lint)|tsc|vitest|jest|pytest|cargo\s+test|go\s+test)\b|\bnode\s+tests\/)/i;

export function isVerificationCommand(command: string): boolean {
	return VERIFICATION_CMD_RE.test(command.trim());
}

export function probeGitSnapshot(cwd = process.cwd()): { gitHead?: string; dirty?: boolean } {
	try {
		const gitHead = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
			cwd,
			encoding: "utf8",
			timeout: 1500,
			stdio: ["ignore", "pipe", "ignore"],
		}).trim();
		const statusOut = execFileSync("git", ["status", "--porcelain"], {
			cwd,
			encoding: "utf8",
			timeout: 1500,
			stdio: ["ignore", "pipe", "ignore"],
		}).trim();
		return { gitHead: gitHead || undefined, dirty: statusOut.length > 0 };
	} catch {
		return {};
	}
}

export class EvidenceLedger {
	private records = new Map<string, EvidenceRecord>();
	private editedFiles = new Set<string>();

	reset(): void {
		this.records.clear();
		this.editedFiles.clear();
	}

	recordEdit(targetPath?: string): void {
		if (targetPath) this.editedFiles.add(targetPath);
		for (const [cmd, rec] of this.records.entries()) {
			if (rec.status === "PASS") {
				this.records.set(cmd, {
					...rec,
					status: "STALE",
					staleReason: targetPath
						? `工作区在验证后修改了 ${targetPath}`
						: "工作区在验证后发生新改动",
				});
			}
		}
	}

	recordCheck(
		command: string,
		status: Exclude<EvidenceStatus, "STALE">,
		snapshot: { gitHead?: string; dirty?: boolean } = {},
	): void {
		const normalized = command.trim();
		if (!normalized) return;
		this.records.set(normalized, {
			command: normalized,
			status,
			timestamp: new Date().toISOString(),
			gitHead: snapshot.gitHead,
			dirty: snapshot.dirty,
		});
	}

	getRecords(): EvidenceRecord[] {
		return Array.from(this.records.values());
	}

	formatReport(): string {
		const all = this.getRecords();
		if (all.length === 0) {
			return [
				"📋 交付证据台账 (Delivery Evidence)",
				"- 当前状态: NOT_RUN（本会话尚未记录任何验证命令）",
				this.editedFiles.size > 0
					? `- 已改动文件数: ${this.editedFiles.size}（尚未运行对应检查）`
					: "- 提示: 运行测试/类型检查后可用 /evidence 查看当前版本绑定状态。",
			].join("\n");
		}

		const lines = ["📋 交付证据台账 (Delivery Evidence)"];
		for (const rec of all) {
			const headTag = rec.gitHead ? ` @${rec.gitHead}${rec.dirty ? "+dirty" : ""}` : "";
			const reason = rec.staleReason ? ` — ${rec.staleReason}` : "";
			lines.push(`- [${rec.status}] ${rec.command}${headTag}${reason}`);
		}
		if (this.editedFiles.size > 0) {
			lines.push(`- 本会话已编辑文件: ${Array.from(this.editedFiles).slice(0, 6).join(", ")}${this.editedFiles.size > 6 ? " ..." : ""}`);
		}
		return lines.join("\n");
	}
}

export function initEvidenceTracker(pi: ExtensionAPI): EvidenceLedger {
	const ledger = new EvidenceLedger();
	const pendingById = new Map<string, string>();
	const pendingEditsById = new Map<string, string | undefined>();
	let seq = 0;

	pi.on("session_start", () => {
		ledger.reset();
		pendingById.clear();
		pendingEditsById.clear();
		seq = 0;
	});

	pi.on("tool_call", (event) => {
		const input = (event.input ?? {}) as Record<string, unknown>;
		const callId =
			typeof (event as { toolCallId?: unknown }).toolCallId === "string"
				? (event as { toolCallId: string }).toolCallId
				: `__seq_${++seq}`;

		if (event.toolName === "edit" || event.toolName === "write") {
			const filePath = typeof input.path === "string" ? input.path : undefined;
			pendingEditsById.set(callId, filePath);
			return;
		}
		if (event.toolName === "bash") {
			const cmd = typeof input.command === "string" ? input.command : "";
			if (isVerificationCommand(cmd)) {
				pendingById.set(callId, cmd);
			}
		}
	});

	pi.on("tool_result", (event) => {
		const callId =
			typeof (event as { toolCallId?: unknown }).toolCallId === "string"
				? (event as { toolCallId: string }).toolCallId
				: undefined;
		const isError = Boolean((event as { isError?: boolean }).isError);

		if (callId && pendingEditsById.has(callId)) {
			const filePath = pendingEditsById.get(callId);
			pendingEditsById.delete(callId);
			if (!isError) {
				ledger.recordEdit(filePath);
			}
			return;
		}

		if (callId && pendingById.has(callId)) {
			const cmd = pendingById.get(callId)!;
			pendingById.delete(callId);
			ledger.recordCheck(cmd, isError ? "FAIL" : "PASS", probeGitSnapshot());
		}
	});

	pi.on("turn_end", (event) => {
		// Fallback for environments/mocks that emit turn_end without tool_result.
		if (pendingEditsById.size > 0) {
			const results = Array.isArray(event.toolResults) ? event.toolResults : [];
			for (const [callId, filePath] of pendingEditsById.entries()) {
				const matched = results.find(
					(r) => (r as { toolCallId?: unknown }).toolCallId === callId,
				) as { isError?: boolean } | undefined;
				if (matched && !matched.isError) {
					ledger.recordEdit(filePath);
				}
			}
			pendingEditsById.clear();
		}

		if (pendingById.size === 0) return;
		const results = Array.isArray(event.toolResults) ? event.toolResults : [];
		const snapshot = probeGitSnapshot();
		for (const [callId, cmd] of pendingById.entries()) {
			const matched = results.find(
				(r) => (r as { toolCallId?: unknown }).toolCallId === callId,
			) as { isError?: boolean } | undefined;
			if (matched) {
				ledger.recordCheck(cmd, matched.isError ? "FAIL" : "PASS", snapshot);
			} else if (results.length === 0) {
				ledger.recordCheck(cmd, "UNKNOWN", snapshot);
			} else {
				// Tool call never produced a matching result (e.g. blocked before execution).
				ledger.recordCheck(cmd, "NOT_RUN", snapshot);
			}
		}
		pendingById.clear();
	});

	pi.registerCommand("evidence", {
		description: "查看当前会话的交付验证台账 (PASS / FAIL / STALE / NOT_RUN / UNKNOWN)",
		handler: async (args, ctx) => {
			const arg = typeof args === "string" ? args.trim().toLowerCase() : "";
			if (arg === "reset") {
				ledger.reset();
				pendingById.clear();
				pendingEditsById.clear();
				ctx.ui?.notify?.("📋 已重置本会话交付证据台账 (NOT_RUN)", "info");
				return;
			}
			ctx.ui?.notify?.(ledger.formatReport(), "info");
		},
	});

	return ledger;
}
