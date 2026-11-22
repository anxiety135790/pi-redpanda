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
	// Private keys first: a key body can look like a token assignment.
	[/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, "PRIVATE_KEY"],
	// URL-embedded credentials: scheme://user:password@host
	[/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi, "URL_CREDENTIALS"],
	[/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "BEARER_TOKEN"],
	[/\b(sk-[A-Za-z0-9_-]{12,})\b/g, "SECRET_SK"],
	[/\b(sk_live_[A-Za-z0-9]{12,})\b/g, "SECRET_STRIPE"],
	[/\b(AIza[0-9A-Za-z_-]{16,})\b/g, "SECRET_GOOGLE"],
	[/\b(ghp_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,})\b/g, "SECRET_GITHUB"],
	[/\b(glpat-[A-Za-z0-9_-]{20,})\b/g, "SECRET_GITLAB"],
	[/\b(npm_[A-Za-z0-9]{36})\b/g, "SECRET_NPM"],
	[/\b(xox[baprs]-[A-Za-z0-9-]{10,})\b/g, "SECRET_SLACK"],
	[/\b(AKIA[0-9A-Z]{16})\b/g, "SECRET_AWS"],
	[/\b(eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g, "SECRET_JWT"],
	// Generic key/value credentials, including JSON and CLI-style assignments.
	[
		/\b(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|token|password|passwd|pwd|authorization)\b(\s*[:=]\s*)(["']?)([^\s"',;}\]]{4,})\3/gi,
		"SECRET_VALUE",
	],
];

const WINDOWS_PATH_RE = /[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n\s]+\\)*[^\\/:*?"<>|\r\n\s]*/g;
const POSIX_HOME_PATH_RE = /\/(?:Users|home)\/[^/\s"'\\]+(?:\/[^\s"'\\:]+)*/g;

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

	out = out.replace(WINDOWS_PATH_RE, (m) => replaceConsistent(m, "WIN_PATH"));
	out = out.replace(POSIX_HOME_PATH_RE, (m) => replaceConsistent(m, "HOME_PATH"));
	return out;
}

const SENSITIVE_KEY_RE =
	/(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|token|password|passwd|pwd|authorization|credential|cookie|private[_-]?key|session[_-]?key)/i;

interface RedactContext {
	keyCounter: number;
}

function structuredKey(key: string, options: { homeDir?: string; cwd?: string } | undefined, ctx: RedactContext): string {
	const sanitized = anonymizeText(key, options);
	return sanitized === key ? key : `<REDACTED_KEY_${++ctx.keyCounter}>`;
}

function redactValue(
	value: unknown,
	options: { homeDir?: string; cwd?: string } | undefined,
	ctx: RedactContext,
): unknown {
	if (typeof value === "string") return anonymizeText(value, options);
	if (Array.isArray(value)) return value.map((item) => redactValue(item, options, ctx));
	if (!value || typeof value !== "object") return value;
	const out: Record<string, unknown> = {};
	for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
		const safeKey = structuredKey(key, options, ctx);
		if (SENSITIVE_KEY_RE.test(key) && child !== undefined && child !== null && child !== "") {
			// Use the already-sanitized key: a credential-looking key must not leak
			// into the placeholder that replaces its value.
			const label = /^<REDACTED_KEY_\d+>$/i.test(safeKey)
				? "KEY"
				: safeKey.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
			out[safeKey] = `<REDACTED_${label}>`;
		} else {
			out[safeKey] = redactValue(child, options, ctx);
		}
	}
	return out;
}

/** Redact a parsed value field-by-field without mutating or flattening it. */
export function redactStructured(
	value: unknown,
	options?: { homeDir?: string; cwd?: string },
): unknown {
	return redactValue(value, options, { keyCounter: 0 });
}

const KNOWN_ENTRY_TYPES = new Set([
	"session",
	"message",
	"model_change",
	"thinking_level_change",
	"compaction",
	"branch_summary",
	"label",
	"custom",
]);
const KNOWN_MESSAGE_ROLES = new Set(["user", "assistant", "toolResult", "system", "custom"]);

function knownLabel(value: unknown, known: Set<string>, fallback: string): string {
	return typeof value === "string" && known.has(value) ? value : fallback;
}

function finiteNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Validate and normalize a timestamp, or omit it entirely. */
export function normalizeAnonymizedTimestamp(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const ms = Date.parse(value);
	if (!Number.isFinite(ms)) return undefined;
	const iso = new Date(ms).toISOString();
	// A parseable but non-ISO source string is still normalized to ISO, never echoed.
	return iso;
}

export interface AnonymizedSummary {
	entryCount: number;
	entriesByType: Record<string, number>;
	messagesByRole: Record<string, number>;
	modelCount: number;
	toolCallCount: number;
	usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; costUsd: number };
	firstTimestamp?: string;
	lastTimestamp?: string;
	cwd: string;
}

/** Whitelisted counts and status only; no names, content, paths or credentials leave here. */
export function buildAnonymizedSummary(
	entries: unknown[],
	options?: { cwd?: string; homeDir?: string },
): AnonymizedSummary {
	const summary: AnonymizedSummary = {
		entryCount: entries.length,
		entriesByType: {},
		messagesByRole: {},
		modelCount: 0,
		toolCallCount: 0,
		usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 },
		cwd: anonymizeText(options?.cwd ?? "", options),
	};
	const models = new Set<string>();
	for (const raw of entries) {
		if (!raw || typeof raw !== "object") continue;
		const entry = raw as Record<string, unknown>;
		const entryType = knownLabel(entry.type, KNOWN_ENTRY_TYPES, "other");
		summary.entriesByType[entryType] = (summary.entriesByType[entryType] ?? 0) + 1;
		const timestamp = normalizeAnonymizedTimestamp(entry.timestamp);
		if (timestamp) {
			if (!summary.firstTimestamp || timestamp < summary.firstTimestamp) summary.firstTimestamp = timestamp;
			if (!summary.lastTimestamp || timestamp > summary.lastTimestamp) summary.lastTimestamp = timestamp;
		}
		const message = entry.message;
		if (message && typeof message === "object") {
			const msg = message as Record<string, unknown>;
			const role = knownLabel(msg.role, KNOWN_MESSAGE_ROLES, "other");
			summary.messagesByRole[role] = (summary.messagesByRole[role] ?? 0) + 1;
			if (typeof msg.toolName === "string") summary.toolCallCount += 1;
			if (typeof msg.provider === "string" || typeof msg.model === "string") {
				models.add(`${String(msg.provider ?? "")}/${String(msg.model ?? "")}`);
			}
			const usage = msg.usage as Record<string, unknown> | undefined;
			if (usage && typeof usage === "object") {
				const cost = usage.cost as { total?: unknown } | undefined;
				const input = finiteNumber(usage.input);
				const output = finiteNumber(usage.output);
				const cacheRead = finiteNumber(usage.cacheRead);
				const total = finiteNumber(cost?.total);
				if (input !== undefined) summary.usage.inputTokens += input;
				if (output !== undefined) summary.usage.outputTokens += output;
				if (cacheRead !== undefined) summary.usage.cacheReadTokens += cacheRead;
				if (total !== undefined) summary.usage.costUsd += total;
			}
		}
	}
	summary.modelCount = models.size;
	return summary;
}

/**
 * A whitelisted summary is the default export. The detailed mode keeps the
 * conversation but redacts it structurally and tells the user to review it.
 */
export function buildAnonymizedExport(
	payload: { entries?: unknown[]; unparsedSource?: boolean },
	options: { detailed?: boolean; cwd?: string; homeDir?: string } = {},
): Record<string, unknown> {
	const base = {
		schema: "pi-redpanda-anonymized-session",
		version: 1,
		generatedAt: new Date().toISOString(),
		status: "ok",
	};
	if (!options.detailed) {
		return {
			...base,
			mode: "summary",
			session: buildAnonymizedSummary(payload.entries ?? [], options),
			redaction: {
				fields:
					"whitelist: fixed category labels, aggregate counts, usage totals, validated ISO timestamps and cwd placeholder",
				manualReviewRequired: false,
				note: "No model/provider names, tool names, message, prompt, path, command output or credential content is included.",
			},
		};
	}
	const entries = payload.entries ?? [];
	const redacted = entries.length > 0 ? redactStructured(entries, options) : undefined;
	return {
		...base,
		mode: "detailed",
		entries: redacted ?? [],
		redaction: {
			fields:
				"structured keys and values; credential-like keys and strings, private keys, credential URLs, home/workspace paths",
			manualReviewRequired: true,
			unparsedSourceOmitted: payload.unparsedSource === true,
			note: payload.unparsedSource
				? "The session source could not be parsed as structured entries, so no raw transcript was exported. Review anything else in this file before sharing it."
				: "Automatic redaction is best-effort. Review the exported file before sharing it.",
		},
	};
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
		description:
			"Export a redacted session summary by default; --detailed exports structured redacted entries for manual review (/anonymize [--detailed] [output path])",
		handler: async (args, ctx: ExtensionContext) => {
			const rawArgs = (typeof args === "string" ? args : "").trim();
			// Exact token only: --detailed-notes.json or detailed-output.json is a path.
			const detailedMatch = rawArgs.match(/^(?:--detailed|-d|detailed)(?=\s|$)/i);
			const detailed = detailedMatch !== null;
			const outArg = detailedMatch ? rawArgs.slice(detailedMatch[0].length).trim() : rawArgs;
			const cwd = ctx.cwd || process.cwd();
			const outPath = outArg
				? path.resolve(cwd, outArg)
				: path.join(os.tmpdir(), `pi-session-anonymized-${Date.now()}.json`);

			const sm = (ctx as Partial<ExtensionContext>).sessionManager as
				| { getEntries?: () => unknown[]; getSessionFile?: () => string | undefined }
				| undefined;

			let entries: unknown[] | undefined;
			let sessionFileExists = false;
			let fileParseFailed = false;
			const sessionFile = sm?.getSessionFile?.();
			if (sessionFile && fs.existsSync(sessionFile)) {
				sessionFileExists = true;
				const rawText = fs.readFileSync(sessionFile, "utf8");
				try {
					entries = rawText
						.split(/\r?\n/)
						.filter((line) => line.trim())
						.map((line) => JSON.parse(line) as unknown);
				} catch {
					entries = undefined;
					fileParseFailed = true;
				}
			}
			if (!entries && typeof sm?.getEntries === "function") {
				entries = sm.getEntries();
			}
			if (!entries && !sessionFileExists) {
				ctx.ui.notify("❌ No exportable records found in current session.", "error");
				return;
			}

			const parsedEntries = Array.isArray(entries) && entries.length > 0;
			const payload = buildAnonymizedExport(
				{ entries, unparsedSource: fileParseFailed && !parsedEntries },
				{ detailed, cwd, homeDir: os.homedir() },
			);
			fs.mkdirSync(path.dirname(outPath), { recursive: true });
			fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
			if (detailed) {
				ctx.ui.notify(
					`🕶️ Exported detailed anonymized session to: ${outPath}\n⚠️ Automatic redaction is best-effort; review the file before sharing.`,
					"warning",
				);
			} else {
				ctx.ui.notify(
					`🕶️ Exported whitelisted session summary to: ${outPath} (no message content; use --detailed for a redacted transcript)`,
					"info",
				);
			}
		},
	});
}
