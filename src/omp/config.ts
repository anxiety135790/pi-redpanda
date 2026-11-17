/**
 * Shared configuration persistence for OMP-ported features in pi-redpanda.
 * Stored in `<agent-dir>/redpanda-omp.json` (respecting `PI_CODING_AGENT_DIR`).
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { randomUUID } from "node:crypto";

export type ApprovalMode = "yolo" | "write" | "always-ask" | "always-ask-cached";
export type MotionPreset = "full" | "reduced" | "none";

export interface ModelRolesConfig {
	default?: string;
	smol?: string;
	slow?: string;
	plan?: string;
	review?: string;
	[role: string]: string | undefined;
}

export interface ModelFallbackConfig {
	enabled: boolean;
	consecutiveErrorsThreshold: number;
	chains: Record<string, string[]>;
}

export interface PrewalkConfig {
	enabled: boolean;
	targetRole: string;
}

export interface GuardrailsConfig {
	warnCostUsd?: number;
	maxCostUsd?: number;
	maxTimeSeconds?: number;
}

export interface TtsrRule {
	id: string;
	pattern: string;
	target: "assistant" | "tool_call";
	action: "warn" | "block" | "steer";
	message: string;
	enabled?: boolean;
}

export interface TtsrConfig {
	enabled: boolean;
	rules: TtsrRule[];
}

export interface AdvisorConfig {
	enabled: boolean;
	minErrorStreak: number;
	remindVerifyOnEdit: boolean;
}

export interface OmpPortConfig {
	modelRoles: ModelRolesConfig;
	modelFallback: ModelFallbackConfig;
	prewalk: PrewalkConfig;
	guardrails: GuardrailsConfig;
	approval: {
		mode: ApprovalMode;
	};
	motion: MotionPreset;
	hiddenThinkingLabel?: string;
	ttsr: TtsrConfig;
	advisor: AdvisorConfig;
}

export const DEFAULT_OMP_CONFIG: OmpPortConfig = {
	modelRoles: {},
	modelFallback: {
		enabled: false,
		consecutiveErrorsThreshold: 2,
		chains: {},
	},
	prewalk: {
		enabled: false,
		targetRole: "smol",
	},
	guardrails: {},
	approval: {
		mode: "yolo",
	},
	motion: "full",
	ttsr: {
		enabled: false,
		rules: [],
	},
	advisor: {
		enabled: false,
		minErrorStreak: 2,
		remindVerifyOnEdit: true,
	},
};

export function getAgentDir(): string {
	const override = process.env.PI_CODING_AGENT_DIR?.trim();
	return override ? path.resolve(override) : path.join(os.homedir(), ".pi", "agent");
}

export function getOmpConfigPath(): string {
	return path.join(getAgentDir(), "redpanda-omp.json");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeApprovalMode(value: unknown): ApprovalMode {
	if (
		value === "yolo" ||
		value === "write" ||
		value === "always-ask" ||
		value === "always-ask-cached"
	) {
		return value;
	}
	return "yolo";
}

export function normalizeMotionPreset(value: unknown): MotionPreset {
	if (value === "full" || value === "reduced" || value === "none") {
		return value;
	}
	return "full";
}

export function readOmpConfig(filePath = getOmpConfigPath()): OmpPortConfig {
	if (!fs.existsSync(filePath)) {
		return structuredClone(DEFAULT_OMP_CONFIG);
	}
	try {
		const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
		if (!isPlainObject(raw)) return structuredClone(DEFAULT_OMP_CONFIG);

		const roles = isPlainObject(raw.modelRoles) ? (raw.modelRoles as ModelRolesConfig) : {};
		const fb = isPlainObject(raw.modelFallback) ? raw.modelFallback : {};
		const chains = isPlainObject(fb.chains) ? (fb.chains as Record<string, string[]>) : {};
		const pw = isPlainObject(raw.prewalk) ? raw.prewalk : {};
		const gr = isPlainObject(raw.guardrails) ? raw.guardrails : {};
		const ap = isPlainObject(raw.approval) ? raw.approval : {};
		const tt = isPlainObject(raw.ttsr) ? raw.ttsr : {};
		const ad = isPlainObject(raw.advisor) ? raw.advisor : {};

		const rules: TtsrRule[] = Array.isArray(tt.rules)
			? tt.rules
					.filter((r): r is Record<string, unknown> => isPlainObject(r))
					.filter(
						(r) =>
							typeof r.id === "string" &&
							typeof r.pattern === "string" &&
							typeof r.message === "string",
					)
					.map((r) => ({
						id: String(r.id),
						pattern: String(r.pattern),
						target: r.target === "tool_call" ? "tool_call" : "assistant",
						action:
							r.action === "block" || r.action === "steer" || r.action === "warn"
								? r.action
								: "warn",
						message: String(r.message),
						enabled: typeof r.enabled === "boolean" ? r.enabled : true,
					}))
			: [];

		return {
			modelRoles: { ...roles },
			modelFallback: {
				enabled: typeof fb.enabled === "boolean" ? fb.enabled : false,
				consecutiveErrorsThreshold:
					typeof fb.consecutiveErrorsThreshold === "number" && fb.consecutiveErrorsThreshold >= 1
						? Math.floor(fb.consecutiveErrorsThreshold)
						: 2,
				chains: { ...chains },
			},
			prewalk: {
				enabled: typeof pw.enabled === "boolean" ? pw.enabled : false,
				targetRole: typeof pw.targetRole === "string" && pw.targetRole.trim() ? pw.targetRole.trim() : "smol",
			},
			guardrails: {
				warnCostUsd: typeof gr.warnCostUsd === "number" && gr.warnCostUsd > 0 ? gr.warnCostUsd : undefined,
				maxCostUsd: typeof gr.maxCostUsd === "number" && gr.maxCostUsd > 0 ? gr.maxCostUsd : undefined,
				maxTimeSeconds:
					typeof gr.maxTimeSeconds === "number" && gr.maxTimeSeconds > 0 ? gr.maxTimeSeconds : undefined,
			},
			approval: {
				mode: normalizeApprovalMode(ap.mode),
			},
			motion: normalizeMotionPreset(raw.motion),
			hiddenThinkingLabel:
				typeof raw.hiddenThinkingLabel === "string" && raw.hiddenThinkingLabel.trim()
					? raw.hiddenThinkingLabel.trim()
					: undefined,
			ttsr: {
				enabled: typeof tt.enabled === "boolean" ? tt.enabled : false,
				rules,
			},
			advisor: {
				enabled: typeof ad.enabled === "boolean" ? ad.enabled : false,
				minErrorStreak:
					typeof ad.minErrorStreak === "number" && ad.minErrorStreak >= 1
						? Math.floor(ad.minErrorStreak)
						: 2,
				remindVerifyOnEdit:
					typeof ad.remindVerifyOnEdit === "boolean" ? ad.remindVerifyOnEdit : true,
			},
		};
	} catch {
		return structuredClone(DEFAULT_OMP_CONFIG);
	}
}

export function writeOmpConfig(config: OmpPortConfig, filePath = getOmpConfigPath()): void {
	const dir = path.dirname(filePath);
	fs.mkdirSync(dir, { recursive: true });
	const tmpPath = path.join(dir, `.redpanda-omp.${randomUUID()}.tmp`);
	fs.writeFileSync(tmpPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
	fs.renameSync(tmpPath, filePath);
}

export function updateOmpConfig(
	updater: (current: OmpPortConfig) => OmpPortConfig,
	filePath = getOmpConfigPath(),
): OmpPortConfig {
	const next = updater(readOmpConfig(filePath));
	writeOmpConfig(next, filePath);
	return next;
}
