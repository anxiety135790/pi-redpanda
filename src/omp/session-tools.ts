/**
 * OMP-ported Session Utilities (`/anonymize` and `/stats`).
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

export interface TurnUsageSnapshot {
	turns: number;
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	totalCostUsd: number;
	byModel: Record<string, { turns: number; costUsd: number; outputTokens: number }>;
}

const SECRET_PATTERNS: Array<[RegExp, string]> = [
	[/\b(sk-[A-Za-z0-9_-]{12,})\b/g, "SECRET_SK"],
	[/\b(AIza[0-9A-Za-z_-]{16,})\b/g, "SECRET_GOOGLE"],
	[/\b(ghp_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,})\b/g, "SECRET_GITHUB"],
	[/Bearer\s+[A-Za-z0-9._-]{12,}/gi, "Bearer SECRET_TOKEN"],
];

export function anonymizeText(
	input: string,
	options?: { homeDir?: string; cwd?: string },
): string {
	const tokenMap = new Map<string, string>();
	let counter = 1;
	const replaceConsistent = (raw: string, prefix: string) => {
		const existing = tokenMap.get(raw);
		if (existing) return existing;
		const token = `<${prefix}_${counter++}>`;
		tokenMap.set(raw, token);
		return token;
	};

	let out = input;
	const home = options?.homeDir ?? os.homedir();
	const cwd = options?.cwd;

	if (cwd) {
		out = out.split(cwd).join("<WORKSPACE>");
		out = out.split(cwd.replace(/\\/g, "/")).join("<WORKSPACE>");
	}
	if (home) {
		out = out.split(home).join("<HOME>");
		out = out.split(home.replace(/\\/g, "/")).join("<HOME>");
	}

	for (const [pattern, prefix] of SECRET_PATTERNS) {
		out = out.replace(pattern, (match) => replaceConsistent(match, prefix));
	}

	out = out.replace(/[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n\s]+\\)*[^\\/:*?"<>|\r\n\s]*/g, (m) =>
		replaceConsistent(m, "WIN_PATH"),
	);
	return out;
}

export function accumulateTurnUsage(stats: TurnUsageSnapshot, message: unknown): void {
	if (!message || typeof message !== "object") return;
	const msg = message as {
		provider?: string;
		model?: string;
		usage?: {
			input?: number;
			output?: number;
			cacheRead?: number;
			cost?: { total?: number };
		};
	};
	stats.turns += 1;
	const input = typeof msg.usage?.input === "number" ? msg.usage.input : 0;
	const output = typeof msg.usage?.output === "number" ? msg.usage.output : 0;
	const cacheRead = typeof msg.usage?.cacheRead === "number" ? msg.usage.cacheRead : 0;
	const cost = typeof msg.usage?.cost?.total === "number" ? msg.usage.cost.total : 0;

	stats.inputTokens += input;
	stats.outputTokens += output;
	stats.cacheReadTokens += cacheRead;
	stats.totalCostUsd += cost;

	const modelLabel =
		msg.provider && msg.model ? `${msg.provider}/${msg.model}` : msg.model || "unknown";
	const entry = stats.byModel[modelLabel] ?? { turns: 0, costUsd: 0, outputTokens: 0 };
	entry.turns += 1;
	entry.costUsd += cost;
	entry.outputTokens += output;
	stats.byModel[modelLabel] = entry;
}

function emptyStats(): TurnUsageSnapshot {
	return {
		turns: 0,
		inputTokens: 0,
		outputTokens: 0,
		cacheReadTokens: 0,
		totalCostUsd: 0,
		byModel: {},
	};
}

export function initSessionTools(pi: ExtensionAPI) {
	let stats = emptyStats();

	pi.on("session_start", () => {
		stats = emptyStats();
	});

	pi.on("turn_end", (event) => {
		accumulateTurnUsage(stats, event.message);
	});

	pi.registerCommand("stats", {
		description: "View token usage, cache hits, and cost stats for the current session",
		handler: async (_args, ctx) => {
			const modelLines = Object.entries(stats.byModel).map(
				([name, m]) => `  - ${name}: ${m.turns} turn(s) | output ${m.outputTokens} tok | $${m.costUsd.toFixed(4)}`,
			);
			const lines = [
				`📊 Session Usage Stats:`,
				`- Total turns: ${stats.turns}`,
				`- Input tokens: ${stats.inputTokens} (Cache Read: ${stats.cacheReadTokens})`,
				`- Output tokens: ${stats.outputTokens}`,
				`- Total cost: $${stats.totalCostUsd.toFixed(4)}`,
				...(modelLines.length > 0 ? ["", "By model:", ...modelLines] : []),
			];
			ctx.ui.notify(lines.join("\n"), "info");
		},
	});

	pi.registerCommand("anonymize", {
		description: "Export the current session as a sanitized shareable JSON file (/anonymize [output path])",
		handler: async (args, ctx: ExtensionContext) => {
			const outArg = (typeof args === "string" ? args : "").trim();
			const cwd = ctx.cwd || process.cwd();
			const outPath = outArg
				? path.resolve(cwd, outArg)
				: path.join(os.tmpdir(), `pi-session-anonymized-${Date.now()}.json`);

			const sm = (ctx as Partial<ExtensionContext>).sessionManager as
				| { getEntries?: () => unknown[]; getSessionFile?: () => string | undefined }
				| undefined;

			let rawPayload: string;
			const sessionFile = sm?.getSessionFile?.();
			if (sessionFile && fs.existsSync(sessionFile)) {
				rawPayload = fs.readFileSync(sessionFile, "utf8");
			} else if (typeof sm?.getEntries === "function") {
				rawPayload = JSON.stringify(sm.getEntries(), null, 2);
			} else {
				ctx.ui.notify("❌ No exportable records found in current session.", "error");
				return;
			}

			const anonymized = anonymizeText(rawPayload, { homeDir: os.homedir(), cwd });
			fs.mkdirSync(path.dirname(outPath), { recursive: true });
			fs.writeFileSync(outPath, anonymized, "utf8");
			ctx.ui.notify(`🕶️ Exported anonymized session to: ${outPath}`, "info");
		},
	});
}
