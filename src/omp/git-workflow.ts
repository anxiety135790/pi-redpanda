/**
 * OMP-ported Git Workflows (`/commit` and `/worktree`).
 *
 * Cancellation limitation: Pi 1.5.2 exposes `ctx.signal` only while an agent
 * turn is streaming. Extension commands such as `/commit` and `/worktree` run
 * while Pi is idle, so `ctx.signal` is undefined there and there is no
 * supported per-command user-cancellation signal. Each git call therefore keeps
 * a bounded timeout and reports `timeout`/`failed`; it never claims the user
 * cancelled the command from `ctx.signal` alone.
 */

import { execFile } from "node:child_process";
import * as path from "node:path";
import { promisify } from "node:util";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT_MS = 10_000;

export type GitFailureKind = "cancelled" | "timeout" | "failed";

export interface GitRunResult {
	ok: boolean;
	stdout: string;
	stderr: string;
	failure?: GitFailureKind;
}

/** Classify an execFile failure without relying on a specific Node version. */
export function classifyGitFailure(error: unknown, signal?: AbortSignal): GitFailureKind {
	const err = error as { name?: string; code?: string; killed?: boolean; signal?: string } | undefined;
	if (signal?.aborted || err?.name === "AbortError" || err?.code === "ABORT_ERR") return "cancelled";
	if (err?.killed || err?.signal === "SIGTERM" || err?.code === "ETIMEDOUT") return "timeout";
	return "failed";
}

function gitFailureLabel(failure: GitFailureKind | undefined): string {
	if (failure === "cancelled") return "Git command cancelled";
	if (failure === "timeout") return `Git command timed out after ${GIT_TIMEOUT_MS}ms`;
	return "Git command failed";
}

export async function runGit(
	args: string[],
	cwd: string,
	options: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<GitRunResult> {
	const timeoutMs = options.timeoutMs ?? GIT_TIMEOUT_MS;
	try {
		const { stdout, stderr } = await execFileAsync("git", args, {
			cwd,
			windowsHide: true,
			timeout: timeoutMs,
			signal: options.signal,
		});
		return { ok: true, stdout: stdout.trim(), stderr: stderr.trim() };
	} catch (error: unknown) {
		const err = error as { stdout?: string; stderr?: string; message?: string };
		const failure = classifyGitFailure(error, options.signal);
		const detail = (err.stderr ?? "").trim() || (err.stdout ?? "").trim() || err.message || "";
		return {
			ok: false,
			stdout: (err.stdout ?? "").trim(),
			stderr: detail ? `${gitFailureLabel(failure)}: ${detail}` : gitFailureLabel(failure),
			failure,
		};
	}
}

export function suggestCommitMessage(stagedFiles: string[]): string {
	if (stagedFiles.length === 0) return "chore: update files";
	const allTests = stagedFiles.every((f) => /test|spec|\.cjs$/i.test(f));
	if (allTests) return `test: update ${stagedFiles.length} test file(s)`;
	const allDocs = stagedFiles.every((f) => /\.md$|docs\//i.test(f));
	if (allDocs) return `docs: update ${stagedFiles.map((f) => path.basename(f)).slice(0, 3).join(", ")}`;
	if (stagedFiles.length === 1) {
		return `chore: update ${path.basename(stagedFiles[0])}`;
	}
	return `chore: update ${stagedFiles.length} files (${stagedFiles.slice(0, 2).map((f) => path.basename(f)).join(", ")})`;
}

export function initGitWorkflow(pi: ExtensionAPI) {
	// Command handlers run while Pi is idle, where ctx.signal is undefined.
	// Keep the bounded timeout; do not wire an idle signal into git.
	const runOpts = () => ({ timeoutMs: GIT_TIMEOUT_MS });
	pi.registerCommand("commit", {
		description: "Inspect staged changes and assist with commit (/commit [commit message])",
		handler: async (args, ctx) => {
			const cwd = ctx.cwd || process.cwd();
			const customMsg = (typeof args === "string" ? args : "").trim();

			const staged = await runGit(["diff", "--cached", "--name-only"], cwd, runOpts());
			if (!staged.ok) {
				ctx.ui.notify(`❌ Git check failed: ${staged.stderr}`, "error");
				return;
			}

			const files = staged.stdout ? staged.stdout.split(/\r?\n/).filter(Boolean) : [];
			if (files.length === 0) {
				ctx.ui.notify("⚠️ Staging area is empty; run `git add` on files to commit first.", "warning");
				return;
			}

			const stat = await runGit(["diff", "--cached", "--stat"], cwd, runOpts());
			const message = customMsg || suggestCommitMessage(files);

			if (!customMsg && ctx.hasUI && typeof ctx.ui.confirm === "function") {
				const ok = await ctx.ui.confirm(
					"Confirm Git Commit",
					`Staged files (${files.length}):\n${stat.stdout}\n\nSuggested commit message:\n${message}\n\nProceed with commit?`,
				);
				if (!ok) {
					ctx.ui.notify("Commit cancelled.", "info");
					return;
				}
			}

			const committed = await runGit(["commit", "-m", message], cwd, runOpts());
			if (!committed.ok) {
				ctx.ui.notify(`❌ Commit failed: ${committed.stderr || committed.stdout}`, "error");
				return;
			}
			ctx.ui.notify(`✅ Committed: ${message}\n${committed.stdout}`, "info");
		},
	});

	pi.registerCommand("worktree", {
		description: "Manage Git Worktrees (/worktree [list|add <branch> [path]|remove <path>])",
		handler: async (args, ctx) => {
			const cwd = ctx.cwd || process.cwd();
			const raw = (typeof args === "string" ? args : "").trim();
			const parts = raw ? raw.split(/\s+/) : [];
			const sub = (parts[0] || "list").toLowerCase();

			if (sub === "list") {
				const res = await runGit(["worktree", "list"], cwd, runOpts());
				ctx.ui.notify(
					res.ok ? `🌳 Git Worktrees:\n${res.stdout || "(empty)"}` : `❌ Query failed: ${res.stderr}`,
					res.ok ? "info" : "error",
				);
				return;
			}

			if (sub === "add") {
				const branch = parts[1];
				if (!branch) {
					ctx.ui.notify("Usage: /worktree add <branch> [path]", "warning");
					return;
				}
				const targetPath = parts[2] || path.resolve(cwd, "..", `${path.basename(cwd)}-${branch.replace(/[\\/]/g, "-")}`);
				const res = await runGit(["worktree", "add", "-b", branch, targetPath], cwd, runOpts());
				if (!res.ok) {
					if (res.failure === "cancelled" || res.failure === "timeout") {
						ctx.ui.notify(`❌ ${res.stderr}`, "error");
						return;
					}
					const fallback = await runGit(["worktree", "add", targetPath, branch], cwd, runOpts());
					ctx.ui.notify(
						fallback.ok
							? `🌳 Created Worktree: ${targetPath} (${branch})`
							: `❌ Failed to create worktree: ${fallback.stderr}`,
						fallback.ok ? "info" : "error",
					);
					return;
				}
				ctx.ui.notify(`🌳 Created Worktree: ${targetPath} (new branch ${branch})`, "info");
				return;
			}

			if (sub === "remove" || sub === "rm") {
				const targetPath = parts[1];
				if (!targetPath) {
					ctx.ui.notify("Usage: /worktree remove <path>", "warning");
					return;
				}
				const res = await runGit(["worktree", "remove", targetPath], cwd, runOpts());
				ctx.ui.notify(
					res.ok ? `🧹 Removed Worktree: ${targetPath}` : `❌ Failed to remove worktree: ${res.stderr}`,
					res.ok ? "info" : "error",
				);
				return;
			}

			ctx.ui.notify("Usage: /worktree [list|add <branch> [path]|remove <path>]", "warning");
		},
	});
}
