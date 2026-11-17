/**
 * OMP-ported Git Workflows (`/commit` and `/worktree`).
 */

import { execFile } from "node:child_process";
import * as path from "node:path";
import { promisify } from "node:util";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const execFileAsync = promisify(execFile);

async function runGit(args: string[], cwd: string): Promise<{ ok: boolean; stdout: string; stderr: string }> {
	try {
		const { stdout, stderr } = await execFileAsync("git", args, { cwd, windowsHide: true });
		return { ok: true, stdout: stdout.trim(), stderr: stderr.trim() };
	} catch (error: unknown) {
		const err = error as { stdout?: string; stderr?: string; message?: string };
		return {
			ok: false,
			stdout: (err.stdout ?? "").trim(),
			stderr: (err.stderr ?? err.message ?? "git command failed").trim(),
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
	pi.registerCommand("commit", {
		description: "检查暂存区并辅助提交（/commit [commit message]）",
		handler: async (args, ctx) => {
			const cwd = ctx.cwd || process.cwd();
			const customMsg = (typeof args === "string" ? args : "").trim();

			const staged = await runGit(["diff", "--cached", "--name-only"], cwd);
			if (!staged.ok) {
				ctx.ui.notify(`❌ Git 检查失败: ${staged.stderr}`, "error");
				return;
			}

			const files = staged.stdout ? staged.stdout.split(/\r?\n/).filter(Boolean) : [];
			if (files.length === 0) {
				ctx.ui.notify("⚠️ 暂存区为空，请先 `git add` 要提交的文件。", "warning");
				return;
			}

			const stat = await runGit(["diff", "--cached", "--stat"], cwd);
			const message = customMsg || suggestCommitMessage(files);

			if (!customMsg && ctx.hasUI && typeof ctx.ui.confirm === "function") {
				const ok = await ctx.ui.confirm(
					"确认提交 (Git Commit)",
					`暂存文件 (${files.length}):\n${stat.stdout}\n\n建议提交信息:\n${message}\n\n确认执行提交吗？`,
				);
				if (!ok) {
					ctx.ui.notify("已取消提交。", "info");
					return;
				}
			}

			const committed = await runGit(["commit", "-m", message], cwd);
			if (!committed.ok) {
				ctx.ui.notify(`❌ 提交失败: ${committed.stderr || committed.stdout}`, "error");
				return;
			}
			ctx.ui.notify(`✅ 提交成功: ${message}\n${committed.stdout}`, "info");
		},
	});

	pi.registerCommand("worktree", {
		description: "管理 Git Worktree（/worktree [list|add <branch> [path]|remove <path>]）",
		handler: async (args, ctx) => {
			const cwd = ctx.cwd || process.cwd();
			const raw = (typeof args === "string" ? args : "").trim();
			const parts = raw ? raw.split(/\s+/) : [];
			const sub = (parts[0] || "list").toLowerCase();

			if (sub === "list") {
				const res = await runGit(["worktree", "list"], cwd);
				ctx.ui.notify(
					res.ok ? `🌳 Git Worktrees:\n${res.stdout || "(空)"}` : `❌ 查询失败: ${res.stderr}`,
					res.ok ? "info" : "error",
				);
				return;
			}

			if (sub === "add") {
				const branch = parts[1];
				if (!branch) {
					ctx.ui.notify("用法: /worktree add <branch> [path]", "warning");
					return;
				}
				const targetPath = parts[2] || path.resolve(cwd, "..", `${path.basename(cwd)}-${branch.replace(/[\\/]/g, "-")}`);
				const res = await runGit(["worktree", "add", "-b", branch, targetPath], cwd);
				if (!res.ok) {
					const fallback = await runGit(["worktree", "add", targetPath, branch], cwd);
					ctx.ui.notify(
						fallback.ok
							? `🌳 已创建 Worktree: ${targetPath} (${branch})`
							: `❌ 创建失败: ${fallback.stderr}`,
						fallback.ok ? "info" : "error",
					);
					return;
				}
				ctx.ui.notify(`🌳 已创建 Worktree: ${targetPath} (新分支 ${branch})`, "info");
				return;
			}

			if (sub === "remove" || sub === "rm") {
				const targetPath = parts[1];
				if (!targetPath) {
					ctx.ui.notify("用法: /worktree remove <path>", "warning");
					return;
				}
				const res = await runGit(["worktree", "remove", targetPath], cwd);
				ctx.ui.notify(
					res.ok ? `🧹 已移除 Worktree: ${targetPath}` : `❌ 移除失败: ${res.stderr}`,
					res.ok ? "info" : "error",
				);
				return;
			}

			ctx.ui.notify("用法: /worktree [list|add <branch> [path]|remove <path>]", "warning");
		},
	});
}
