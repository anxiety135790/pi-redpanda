/**
 * Delivery & Evidence Ledger (inspired by Cindy `engineer-bot`).
 * Tracks verification commands against edits in the current session so stale
 * checks are never misreported as current PASS, and unrun checks stay NOT_RUN.
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";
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

const execFileAsync = promisify(execFile);
const GIT_PROBE_TIMEOUT_MS = 1500;

async function readGit(cwd: string, args: string[]): Promise<string | undefined> {
	try {
		const { stdout } = await execFileAsync("git", args, {
			cwd,
			encoding: "utf8",
			timeout: GIT_PROBE_TIMEOUT_MS,
			windowsHide: true,
		});
		return String(stdout).trim();
	} catch {
		return undefined;
	}
}

/**
 * Read the commit snapshot without blocking the event loop. Both calls have a
 * timeout; a timeout or missing repository yields the same empty snapshot the
 * previous synchronous probe returned.
 */
export async function probeGitSnapshot(
	cwd = process.cwd(),
): Promise<{ gitHead?: string; dirty?: boolean }> {
	const [gitHead, statusOut] = await Promise.all([
		readGit(cwd, ["rev-parse", "--short", "HEAD"]),
		readGit(cwd, ["status", "--porcelain"]),
	]);
	if (gitHead === undefined && statusOut === undefined) return {};
	return { gitHead: gitHead || undefined, dirty: (statusOut ?? "").length > 0 };
}

export type GitSnapshotProbe = (
	cwd: string,
) => Promise<{ gitHead?: string; dirty?: boolean }>;

export class EvidenceLedger {
	private records = new Map<string, EvidenceRecord>();
	private editedFiles = new Set<string>();
	private generation = 0;
	private probeSeq = 0;
	private resetEpoch = 0;
	private lastProbeByCommand = new Map<string, number>();

	/** `probe` is injectable so reset/ordering behavior is deterministic in tests. */
	constructor(private readonly probe: GitSnapshotProbe = probeGitSnapshot) {}

	reset(): void {
		this.records.clear();
		this.editedFiles.clear();
		this.generation = 0;
		this.probeSeq = 0;
		this.resetEpoch += 1;
		this.lastProbeByCommand.clear();
	}

	recordEdit(targetPath?: string): void {
		this.generation += 1;
		if (targetPath) this.editedFiles.add(targetPath);
		for (const [cmd, rec] of this.records.entries()) {
			if (rec.status === "PASS") {
				this.records.set(cmd, {
					...rec,
					status: "STALE",
					staleReason: targetPath
						? `Workspace modified ${targetPath} after verification`
						: "Workspace modified after verification",
				});
			}
		}
	}

	recordCheck(
		command: string,
		status: EvidenceStatus,
		snapshot: { gitHead?: string; dirty?: boolean } = {},
		staleReason?: string,
	): void {
		const normalized = command.trim();
		if (!normalized) return;
		this.records.set(normalized, {
			command: normalized,
			status,
			timestamp: new Date().toISOString(),
			gitHead: snapshot.gitHead,
			dirty: snapshot.dirty,
			staleReason,
		});
	}

	/**
	 * Async probe with three guards: an edit during the probe turns a PASS into
	 * STALE, an older probe finishing after a newer one cannot overwrite the
	 * newer record for the same command, and a probe that started before a reset
	 * is discarded instead of populating the new ledger. A non-zero exit is
	 * treated as dirty when the git snapshot could not be read.
	 */
	async recordProbedCheck(
		command: string,
		status: Exclude<EvidenceStatus, "STALE">,
		cwd = process.cwd(),
	): Promise<void> {
		const normalized = command.trim();
		if (!normalized) return;
		const seq = ++this.probeSeq;
		const generation = this.generation;
		const epoch = this.resetEpoch;
		const snapshot = await this.probe(cwd);
		if (epoch !== this.resetEpoch) return;
		const last = this.lastProbeByCommand.get(normalized) ?? 0;
		if (seq < last) return;
		this.lastProbeByCommand.set(normalized, seq);
		const becameStale = generation !== this.generation && status === "PASS";
		const dirty = snapshot.dirty ?? (status === "FAIL" ? true : undefined);
		this.recordCheck(
			normalized,
			becameStale ? "STALE" : status,
			{ ...snapshot, dirty },
			becameStale ? "Workspace changed while the git status probe was running" : undefined,
		);
	}

	getRecords(): EvidenceRecord[] {
		return Array.from(this.records.values());
	}

	formatReport(): string {
		const all = this.getRecords();
		if (all.length === 0) {
			return [
				"📋 Delivery Evidence Ledger",
				"- Status: NOT_RUN (no verification commands recorded in this session)",
				this.editedFiles.size > 0
					? `- Edited files: ${this.editedFiles.size} (corresponding checks not yet run)`
					: "- Tip: Run tests/typechecks and use /evidence to view commit-bound status.",
			].join("\n");
		}

		const lines = ["📋 Delivery Evidence Ledger"];
		for (const rec of all) {
			const headTag = rec.gitHead
				? ` @${rec.gitHead}${rec.dirty ? "+dirty" : ""}`
				: rec.dirty
					? " @unknown+dirty"
					: "";
			const reason = rec.staleReason ? ` — ${rec.staleReason}` : "";
			lines.push(`- [${rec.status}] ${rec.command}${headTag}${reason}`);
		}
		if (this.editedFiles.size > 0) {
			lines.push(`- Files edited in this session: ${Array.from(this.editedFiles).slice(0, 6).join(", ")}${this.editedFiles.size > 6 ? " ..." : ""}`);
		}
		return lines.join("\n");
	}
}

export function initEvidenceTracker(pi: ExtensionAPI, ledger = new EvidenceLedger()): EvidenceLedger {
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

	pi.on("tool_result", async (event, ctx) => {
		const callId =
			typeof (event as { toolCallId?: unknown }).toolCallId === "string"
				? (event as { toolCallId: string }).toolCallId
				: undefined;
		const isError = Boolean((event as { isError?: boolean }).isError);
		const probeCwd = ctx?.cwd || process.cwd();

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
			await ledger.recordProbedCheck(cmd, isError ? "FAIL" : "PASS", probeCwd);
		}
	});

	pi.on("turn_end", async (event, ctx) => {
		const probeCwd = ctx?.cwd || process.cwd();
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
		for (const [callId, cmd] of pendingById.entries()) {
			const matched = results.find(
				(r) => (r as { toolCallId?: unknown }).toolCallId === callId,
			) as { isError?: boolean } | undefined;
			if (matched) {
				await ledger.recordProbedCheck(cmd, matched.isError ? "FAIL" : "PASS", probeCwd);
			} else if (results.length === 0) {
				await ledger.recordProbedCheck(cmd, "UNKNOWN", probeCwd);
			} else {
				// Tool call never produced a matching result (e.g. blocked before execution).
				await ledger.recordProbedCheck(cmd, "NOT_RUN", probeCwd);
			}
		}
		pendingById.clear();
	});

	pi.registerCommand("evidence", {
		description: "View delivery verification ledger for the current session (PASS / FAIL / STALE / NOT_RUN / UNKNOWN)",
		handler: async (args, ctx) => {
			const arg = typeof args === "string" ? args.trim().toLowerCase() : "";
			if (arg === "reset") {
				ledger.reset();
				pendingById.clear();
				pendingEditsById.clear();
				ctx.ui?.notify?.("📋 Reset delivery evidence ledger for this session (NOT_RUN)", "info");
				return;
			}
			ctx.ui?.notify?.(ledger.formatReport(), "info");
		},
	});

	return ledger;
}
