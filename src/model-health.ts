/**
 * Default-model health validation, prefix auto-repair, and switch-error diagnostics.
 *
 * Pi's built-in `findInitialModel` silently falls back to the first available model
 * when `defaultModel` is malformed (e.g. carries a redundant `provider/` prefix) or
 * points to a removed model. This module surfaces those failures clearly, repairs
 * redundant prefixes automatically on startup, and provides actionable error reasons
 * when switching models fails.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { getAgentDir } from "./omp/config.ts";

export type ModelLike = {
	provider: string;
	id: string;
	name?: string;
};

export interface ModelRegistryLike {
	find?(provider: string, modelId: string): ModelLike | undefined;
	hasConfiguredAuth?(model: ModelLike): boolean;
	getAvailable?(): ModelLike[];
	getAll?(): ModelLike[];
	getError?(): string | undefined;
}

export type JsonRecord = Record<string, unknown>;

export interface JsonReadResult {
	exists: boolean;
	record: JsonRecord;
	error?: string;
}

export type DefaultModelDiagnosis =
	| { status: "unset" }
	| { status: "unavailable"; reason: string }
	| { status: "ok"; provider: string; modelId: string; model: ModelLike }
	| {
			status: "prefixed";
			provider: string;
			rawDefaultModel: string;
			fixedDefaultModel: string;
			model: ModelLike;
	  }
	| {
			status: "no-auth";
			provider: string;
			modelId: string;
			rawDefaultModel: string;
			model: ModelLike;
			registryError?: string;
	  }
	| {
			status: "missing";
			provider: string;
			modelId: string;
			availableCount: number;
			registryError?: string;
	  };

/**
 * Pi's user directory, shared with the OMP config helpers so
 * `PI_CODING_AGENT_DIR` moves settings and models-store together.
 */
export function getDefaultSettingsPath(): string {
	return path.join(getAgentDir(), "settings.json");
}

export function getDefaultModelsStorePath(): string {
	return path.join(getAgentDir(), "models-store.json");
}

function isPlainObject(value: unknown): value is JsonRecord {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export function sameModel(a: ModelLike | undefined, b: ModelLike | undefined): boolean {
	return a !== undefined && b !== undefined && a.provider === b.provider && a.id === b.id;
}

export function readJsonRecord(filePath: string): JsonReadResult {
	if (!fs.existsSync(filePath)) {
		return { exists: false, record: {} };
	}
	try {
		const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
		if (!isPlainObject(parsed)) {
			return { exists: true, record: {}, error: "top-level JSON value must be an object" };
		}
		return { exists: true, record: parsed };
	} catch (error) {
		return { exists: true, record: {}, error: errorMessage(error) };
	}
}

export function writeJsonRecord(
	filePath: string,
	record: JsonRecord,
	options?: { backupSuffix?: string },
): void {
	const dir = path.dirname(filePath);
	if (!fs.existsSync(dir)) {
		fs.mkdirSync(dir, { recursive: true });
	}
	if (options?.backupSuffix && fs.existsSync(filePath)) {
		const backupPath = `${filePath}${options.backupSuffix}`;
		if (fs.existsSync(backupPath) && !fs.statSync(backupPath).isFile()) {
			throw new Error(`Backup path is not a file: ${backupPath}`);
		}
		// Always refresh the backup with the exact pre-write contents. Reusing an
		// older backup would hide the settings version that is about to change.
		fs.copyFileSync(filePath, backupPath);
		if (!fs.existsSync(backupPath)) {
			throw new Error(`Backup was not created: ${backupPath}`);
		}
	}
	const payload = JSON.stringify(record, null, 2) + "\n";
	const tempPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
	try {
		fs.writeFileSync(tempPath, payload, "utf8");
		fs.renameSync(tempPath, filePath);
	} catch (error) {
		try {
			if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
		} catch {
			// Best-effort temp cleanup.
		}
		throw error;
	}
}

function nonEmptyString(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : undefined;
}

function hasAuth(registry: ModelRegistryLike, model: ModelLike): boolean {
	return registry.hasConfiguredAuth ? registry.hasConfiguredAuth(model) : true;
}

/**
 * Evaluate `defaultProvider` + `defaultModel` against the live model registry.
 */
export function diagnoseDefaultModel(
	settings: JsonRecord,
	registry: ModelRegistryLike | undefined,
): DefaultModelDiagnosis {
	const provider = nonEmptyString(settings.defaultProvider);
	const modelId = nonEmptyString(settings.defaultModel);
	if (!provider || !modelId) {
		return { status: "unset" };
	}
	if (!registry || typeof registry.find !== "function") {
		return { status: "unavailable", reason: "modelRegistry unavailable" };
	}

	const registryError = registry.getError?.();
	const exact = registry.find(provider, modelId);
	if (exact) {
		return hasAuth(registry, exact)
			? { status: "ok", provider, modelId, model: exact }
			: { status: "no-auth", provider, modelId, rawDefaultModel: modelId, model: exact, registryError };
	}

	const redundantPrefix = `${provider}/`;
	if (modelId.startsWith(redundantPrefix)) {
		const stripped = modelId.slice(redundantPrefix.length);
		const strippedMatch = stripped ? registry.find(provider, stripped) : undefined;
		if (strippedMatch) {
			return hasAuth(registry, strippedMatch)
				? {
						status: "prefixed",
						provider,
						rawDefaultModel: modelId,
						fixedDefaultModel: stripped,
						model: strippedMatch,
					}
				: {
						status: "no-auth",
						provider,
						modelId: stripped,
						rawDefaultModel: modelId,
						model: strippedMatch,
						registryError,
					};
		}
	}

	return {
		status: "missing",
		provider,
		modelId,
		availableCount: registry.getAvailable?.().length ?? 0,
		registryError,
	};
}

/**
 * Return cached provider keys in `models-store.json` that no longer have any
 * registered models in the live registry. Requires at least one registered model
 * overall so a total registry failure never marks every cache entry stale.
 */
export function findStaleStoreProviders(
	storeRecord: JsonRecord,
	registry: ModelRegistryLike | undefined,
): string[] {
	if (!registry?.getAll) return [];
	const registered = registry.getAll();
	if (registered.length === 0) return [];
	const activeProviders = new Set(registered.map((model) => model.provider));
	return Object.keys(storeRecord).filter((providerId) => !activeProviders.has(providerId));
}

export function cleanStaleStoreProviders(
	storePath: string,
	registry: ModelRegistryLike | undefined,
): { removed: string[]; error?: string } {
	const read = readJsonRecord(storePath);
	if (!read.exists) return { removed: [] };
	if (read.error) return { removed: [], error: read.error };

	const stale = findStaleStoreProviders(read.record, registry);
	if (stale.length === 0) return { removed: [] };

	const next: JsonRecord = { ...read.record };
	for (const providerId of stale) {
		delete next[providerId];
	}
	try {
		writeJsonRecord(storePath, next, { backupSuffix: ".bak-redpanda-store-clean" });
		return { removed: stale };
	} catch (error) {
		return { removed: [], error: errorMessage(error) };
	}
}

/**
 * Produce a concise, user-facing reason why switching to `model` failed.
 */
export function diagnoseModelSwitchFailure(
	model: ModelLike,
	registry: ModelRegistryLike | undefined,
	thrownError?: unknown,
): string | undefined {
	const parts: string[] = [];
	if (thrownError !== undefined) {
		const msg = errorMessage(thrownError).trim();
		if (msg) parts.push(msg);
	}

	const registryError = registry?.getError?.();
	if (parts.length === 0 && registry) {
		const registered = registry.find?.(model.provider, model.id);
		if (!registered) {
			parts.push("model is no longer registered (stale cache or removed upstream)");
		} else if (registry.hasConfiguredAuth && !registry.hasConfiguredAuth(registered)) {
			parts.push(`no configured auth/API key for provider "${model.provider}"`);
		}
	}

	if (registryError && !parts.some((part) => part.includes(registryError))) {
		parts.push(registryError);
	}

	return parts.length > 0 ? parts.join("; ") : undefined;
}

export interface StartupCheckResult {
	diagnosis: DefaultModelDiagnosis;
	repairedPrefix: boolean;
	switchedModel: boolean;
}

function notify(
	ctx: Partial<Pick<ExtensionContext, "hasUI" | "ui">>,
	message: string,
	level: "info" | "warning" | "error",
): void {
	if (ctx.hasUI && ctx.ui?.notify) {
		ctx.ui.notify(message, level);
	}
}

function formatFallbackNotice(ctxModel: ModelLike | undefined): string {
	return ctxModel ? `${ctxModel.provider}/${ctxModel.id}` : "no available model";
}

/**
 * Validate `defaultProvider`/`defaultModel` on `session_start`, auto-repairing
 * a redundant `${provider}/` prefix and warning clearly when the default model
 * is missing or unauthenticated.
 */
export async function checkAndRepairDefaultModelOnStartup(
	pi: Partial<Pick<ExtensionAPI, "setModel">>,
	ctx: Partial<Pick<ExtensionContext, "hasUI" | "ui" | "model" | "modelRegistry">>,
	options?: { settingsPath?: string },
): Promise<StartupCheckResult | undefined> {
	if (!ctx.modelRegistry) return undefined;

	const settingsPath = options?.settingsPath ?? getDefaultSettingsPath();
	const settingsState = readJsonRecord(settingsPath);
	if (settingsState.error) {
		notify(ctx, `⚠️ Failed to read Pi settings (${settingsPath}): ${settingsState.error}`, "warning");
		return undefined;
	}

	const diagnosis = diagnoseDefaultModel(settingsState.record, ctx.modelRegistry as ModelRegistryLike);

	if (diagnosis.status === "prefixed") {
		const nextRecord: JsonRecord = {
			...settingsState.record,
			defaultModel: diagnosis.fixedDefaultModel,
		};
		let repairedPrefix = false;
		let switchedModel = false;
		try {
			writeJsonRecord(settingsPath, nextRecord, { backupSuffix: ".bak-redpanda-model-fix" });
			repairedPrefix = true;
		} catch (error) {
			notify(
				ctx,
				`⚠️ Detected duplicate prefix in defaultModel (${diagnosis.rawDefaultModel}), but failed to write config: ${errorMessage(error)}`,
				"warning",
			);
			return { diagnosis, repairedPrefix: false, switchedModel: false };
		}

		const currentModel = ctx.model as ModelLike | undefined;
		if (!sameModel(currentModel, diagnosis.model) && typeof pi.setModel === "function") {
			try {
				switchedModel = (await pi.setModel(diagnosis.model as Parameters<ExtensionAPI["setModel"]>[0])) === true;
				if (!switchedModel) {
					const reason = diagnoseModelSwitchFailure(diagnosis.model, ctx.modelRegistry as ModelRegistryLike);
					notify(
						ctx,
						`⚠️ Auto-repaired defaultModel prefix (${diagnosis.rawDefaultModel} -> ${diagnosis.fixedDefaultModel}), but failed to switch current session model${reason ? `: ${reason}` : ""}`,
						"warning",
					);
					return { diagnosis, repairedPrefix, switchedModel: false };
				}
			} catch (error) {
				notify(
					ctx,
					`⚠️ Auto-repaired defaultModel prefix (${diagnosis.rawDefaultModel} -> ${diagnosis.fixedDefaultModel}), but failed to switch current session model: ${errorMessage(error)}`,
					"warning",
				);
				return { diagnosis, repairedPrefix, switchedModel: false };
			}
		}

		notify(
			ctx,
			`🔧 Auto-repaired duplicate defaultModel prefix (${diagnosis.rawDefaultModel} -> ${diagnosis.fixedDefaultModel})` +
				(switchedModel ? `, and switched to ${diagnosis.provider}/${diagnosis.fixedDefaultModel}` : ""),
			"info",
		);
		return { diagnosis, repairedPrefix, switchedModel };
	}

	if (diagnosis.status === "missing") {
		const fallback = formatFallbackNotice(ctx.model as ModelLike | undefined);
		const extra = diagnosis.registryError ? `\n- Registry error: ${diagnosis.registryError}` : "";
		notify(
			ctx,
			`⚠️ Default model unavailable: ${diagnosis.provider}/${diagnosis.modelId} was not found in available models (${diagnosis.availableCount} available).${extra}\n` +
				`- Currently fallen back to: ${fallback}\n` +
				`- Run /resilience fix-model to set the current model as default, or use /model-picker (Ctrl+D) to choose another.`,
			"warning",
		);
	} else if (diagnosis.status === "no-auth") {
		const fallback = formatFallbackNotice(ctx.model as ModelLike | undefined);
		const extra = diagnosis.registryError ? `\n- Registry error: ${diagnosis.registryError}` : "";
		notify(
			ctx,
			`⚠️ Default model missing auth: ${diagnosis.provider}/${diagnosis.modelId} has no configured API key.${extra}\n` +
				`- Currently fallen back to: ${fallback}\n` +
				`- Run /resilience fix-model to set the current model as default, or check credential configuration.`,
			"warning",
		);
	}

	return { diagnosis, repairedPrefix: false, switchedModel: false };
}

export interface FixDefaultModelResult {
	ok: boolean;
	message: string;
}

/**
 * Fix `defaultProvider`/`defaultModel` in `settings.json`:
 * - strips redundant prefix if the prefixed model resolves;
 * - otherwise, if `ctx.model` is valid, saves `ctx.model` as the new default.
 */
export function fixDefaultModelSetting(
	ctx: Partial<Pick<ExtensionContext, "model" | "modelRegistry">>,
	options?: { settingsPath?: string; modelsStorePath?: string },
): FixDefaultModelResult {
	const settingsPath = options?.settingsPath ?? getDefaultSettingsPath();
	const settingsState = readJsonRecord(settingsPath);
	if (settingsState.error) {
		return { ok: false, message: `Failed to read ${settingsPath}: ${settingsState.error}` };
	}

	const registry = ctx.modelRegistry as ModelRegistryLike | undefined;
	const diagnosis = diagnoseDefaultModel(settingsState.record, registry);

	let nextProvider: string | undefined;
	let nextModelId: string | undefined;
	let actionSummary = "";

	if (diagnosis.status === "prefixed") {
		nextProvider = diagnosis.provider;
		nextModelId = diagnosis.fixedDefaultModel;
		actionSummary = `Fixed duplicate prefix: ${diagnosis.rawDefaultModel} -> ${nextProvider}/${nextModelId}`;
	} else if (diagnosis.status === "ok") {
		actionSummary = `Default model configuration is healthy: ${diagnosis.provider}/${diagnosis.modelId}`;
	} else {
		const active = ctx.model as ModelLike | undefined;
		if (!active) {
			return {
				ok: false,
				message: "No active model is available to write as default; select a model with /model first.",
			};
		}
		if (registry?.hasConfiguredAuth && !registry.hasConfiguredAuth(active)) {
			return {
				ok: false,
				message: `Current model ${active.provider}/${active.id} lacks authentication and cannot be set as default.`,
			};
		}
		nextProvider = active.provider;
		nextModelId = active.id;
		actionSummary = `Updated default model to current available model: ${nextProvider}/${nextModelId}`;
	}

	if (nextProvider && nextModelId) {
		const nextRecord: JsonRecord = {
			...settingsState.record,
			defaultProvider: nextProvider,
			defaultModel: nextModelId,
		};
		writeJsonRecord(settingsPath, nextRecord, { backupSuffix: ".bak-redpanda-model-fix" });
	}

	const storePath = options?.modelsStorePath ?? getDefaultModelsStorePath();
	const storeClean = cleanStaleStoreProviders(storePath, registry);
	const storeNote =
		storeClean.removed.length > 0
			? `; cleaned stale models-store.json cache: ${storeClean.removed.join(", ")}`
			: storeClean.error
				? `; failed to clean models-store.json: ${storeClean.error}`
				: "";

	return { ok: true, message: `${actionSummary}${storeNote}` };
}
