/**
 * Resilience & Isolation helper: injects Cindy-style retry policies,
 * validates default-model configuration, and provides one-step repair commands.
 */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	diagnoseDefaultModel,
	findStaleStoreProviders,
	fixDefaultModelSetting,
	getDefaultModelsStorePath,
	getDefaultSettingsPath,
	readJsonRecord,
	writeJsonRecord,
	type DefaultModelDiagnosis,
	type JsonRecord,
	type ModelLike,
	type ModelRegistryLike,
} from "./model-health.ts";

export const RESILIENCE_BACKUP_SUFFIX = ".bak-redpanda-resilience";
export const MANAGED_RETRY_DEFAULTS = {
	enabled: true,
	maxRetries: 6,
	baseDelayMs: 2000,
	provider: { maxRetries: 0 },
} as const;

function isPlainObject(value: unknown): value is JsonRecord {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Merge only the fields this command manages. Other retry/provider fields the
 * user or another tool wrote are preserved.
 */
export function mergeManagedRetrySettings(current: unknown): JsonRecord {
	const base = isPlainObject(current) ? current : {};
	const provider = isPlainObject(base.provider) ? base.provider : {};
	return {
		...base,
		enabled: MANAGED_RETRY_DEFAULTS.enabled,
		maxRetries: MANAGED_RETRY_DEFAULTS.maxRetries,
		baseDelayMs: MANAGED_RETRY_DEFAULTS.baseDelayMs,
		provider: {
			...provider,
			maxRetries: MANAGED_RETRY_DEFAULTS.provider.maxRetries,
		},
	};
}

/** Human-readable managed-field deltas, used before and after writing. */
export function describeRetryChanges(current: unknown, next: unknown): string[] {
	const before = isPlainObject(current) ? current : {};
	const after = isPlainObject(next) ? next : {};
	const changes: string[] = [];
	for (const key of ["enabled", "maxRetries", "baseDelayMs"] as const) {
		if (before[key] !== after[key]) {
			changes.push(`retry.${key}: ${JSON.stringify(before[key])} -> ${JSON.stringify(after[key])}`);
		}
	}
	const beforeProvider = isPlainObject(before.provider) ? before.provider : {};
	const afterProvider = isPlainObject(after.provider) ? after.provider : {};
	if (beforeProvider.maxRetries !== afterProvider.maxRetries) {
		changes.push(
			`retry.provider.maxRetries: ${JSON.stringify(beforeProvider.maxRetries)} -> ${JSON.stringify(afterProvider.maxRetries)}`,
		);
	}
	return changes;
}

export interface ApplyResilienceResult {
	changed: boolean;
	changes: string[];
	settings?: JsonRecord;
	backupPath?: string;
	wrote: boolean;
	error?: string;
}

/**
 * Read, merge and optionally write only the managed retry fields. A failed
 * backup aborts before the atomic rename, so the original file stays untouched.
 * `dryRun` performs the full plan (including change detection) without writing
 * or refreshing a backup.
 */
export function applyResilienceSettings(
	settingsPath = getDefaultSettingsPath(),
	options: { dryRun?: boolean } = {},
): ApplyResilienceResult {
	const read = readJsonRecord(settingsPath);
	if (read.error) {
		return { changed: false, changes: [], wrote: false, error: `Failed to read ${settingsPath}: ${read.error}` };
	}

	const nextRetry = mergeManagedRetrySettings(read.record.retry);
	const changes = describeRetryChanges(read.record.retry, nextRetry);
	const nextSettings: JsonRecord = { ...read.record, retry: nextRetry };
	const backupPath = read.exists ? `${settingsPath}${RESILIENCE_BACKUP_SUFFIX}` : undefined;
	if (changes.length === 0) {
		return { changed: false, changes: [], settings: nextSettings, wrote: false };
	}
	if (options.dryRun) {
		return { changed: true, changes, settings: nextSettings, backupPath, wrote: false };
	}
	try {
		writeJsonRecord(settingsPath, nextSettings, { backupSuffix: RESILIENCE_BACKUP_SUFFIX });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return { changed: false, changes, wrote: false, error: `Failed to write settings: ${message}` };
	}
	return {
		changed: true,
		changes,
		settings: nextSettings,
		backupPath,
		wrote: true,
	};
}

function formatModelHealthLine(
	diagnosis: DefaultModelDiagnosis,
	activeModel: ModelLike | undefined,
): string {
	const activeLabel = activeModel ? `${activeModel.provider}/${activeModel.id}` : "none";
	switch (diagnosis.status) {
		case "ok":
			return `✅ OK (${diagnosis.provider}/${diagnosis.modelId}, current session: ${activeLabel})`;
		case "prefixed":
			return `⚠️ Duplicate prefix (${diagnosis.rawDefaultModel} -> should be ${diagnosis.fixedDefaultModel}, current session: ${activeLabel})`;
		case "missing":
			return `❌ Model not found (${diagnosis.provider}/${diagnosis.modelId}, current session: ${activeLabel})`;
		case "no-auth":
			return `❌ Missing auth (${diagnosis.provider}/${diagnosis.modelId}, current session: ${activeLabel})`;
		case "unset":
			return `Unset (current session: ${activeLabel})`;
		case "unavailable":
			return `Not checked (${diagnosis.reason}, current session: ${activeLabel})`;
	}
}

export function initResilience(pi: ExtensionAPI) {
	pi.registerCommand("resilience", {
		description:
			"Inspect network retry resilience and default model health (/resilience apply [--dry-run] [--yes] to merge managed retry fields; /resilience fix-model to fix the default model and stale cache)",
		handler: async (args, ctx) => {
			const settingsPath = getDefaultSettingsPath();
			const storePath = getDefaultModelsStorePath();
			const settingsRead = readJsonRecord(settingsPath);
			const rawArgs = (typeof args === "string" ? args : "").trim().toLowerCase();
			const tokens = rawArgs ? rawArgs.split(/\s+/) : [];
			const sub = tokens[0] ?? "";

			if (sub === "fix-model" || sub === "fixmodel" || sub === "model") {
				const result = fixDefaultModelSetting(ctx, { settingsPath, modelsStorePath: storePath });
				ctx.ui.notify(
					result.ok ? `🔧 ${result.message}` : `❌ ${result.message}`,
					result.ok ? "info" : "error",
				);
				return;
			}

			if (sub === "apply" || sub === "fix" || sub === "enable") {
				const dryRun = tokens.includes("--dry-run") || tokens.includes("dry-run") || tokens.includes("plan");
				const assumeYes = tokens.includes("--yes") || tokens.includes("-y");
				if (settingsRead.error) {
					ctx.ui.notify(`❌ Failed to read ${settingsPath}: ${settingsRead.error}`, "error");
					return;
				}

				// Boundary: /resilience apply owns only the managed retry fields.
				// Default-model repair remains a separate explicit fix-model command.
				const preview = applyResilienceSettings(settingsPath, { dryRun: true });
				if (preview.error) {
					ctx.ui.notify(`❌ ${preview.error}`, "error");
					return;
				}
				if (!preview.changed) {
					ctx.ui.notify(
						`🛡️ Resilience policy already up to date (maxRetries: ${MANAGED_RETRY_DEFAULTS.maxRetries}, baseDelayMs: ${MANAGED_RETRY_DEFAULTS.baseDelayMs}, provider.maxRetries: ${MANAGED_RETRY_DEFAULTS.provider.maxRetries}); no file changed.`,
						"info",
					);
					return;
				}

				const previewLines = [
					`🛡️ Retry policy changes proposed:\n- ${preview.changes.join("\n- ")}`,
					preview.backupPath ? `- Backup before write: ${preview.backupPath}` : "- No existing settings file; a new file will be created.",
				];
				if (dryRun) {
					ctx.ui.notify(`${previewLines.join("\n")}\n(Dry run: no files changed.)`, "info");
					return;
				}

				if (ctx.hasUI && typeof ctx.ui.confirm === "function") {
					const ok = await ctx.ui.confirm(
						"Apply Resilience Retry Policy",
						`${previewLines.join("\n")}\n\nWrite these managed retry fields and refresh the backup?`,
					);
					if (!ok) {
						ctx.ui.notify("Resilience apply cancelled; settings were not changed.", "info");
						return;
					}
				} else if (!assumeYes) {
					ctx.ui.notify(
						`⚠️ No confirmation dialog is available. Re-run /resilience apply --yes to write, or /resilience apply --dry-run to preview only. No files changed.`,
						"warning",
					);
					return;
				}

				const applied = applyResilienceSettings(settingsPath);
				if (applied.error) {
					ctx.ui.notify(`❌ ${applied.error}`, "error");
					return;
				}
				if (!applied.changed) {
					ctx.ui.notify("🛡️ Resilience policy became up to date before the write; no file changed.", "info");
					return;
				}

				ctx.ui.notify(
					`🛡️ Applied resilience retry policy:\n- ${applied.changes.join("\n- ")}` +
						(applied.backupPath ? `\n- Fresh backup: ${applied.backupPath}` : "\n- Created a new settings file."),
					"info",
				);
				return;
			}

			const retry = settingsRead.record.retry as
				| { enabled?: boolean; maxRetries?: number; baseDelayMs?: number; provider?: { maxRetries?: number } }
				| undefined;
			const hasRetry = Boolean(retry?.enabled);
			const maxRetries = retry?.maxRetries ?? 0;
			const registry = ctx.modelRegistry as ModelRegistryLike | undefined;
			const diagnosis = diagnoseDefaultModel(settingsRead.record, registry);
			const storeRead = readJsonRecord(storePath);
			const staleProviders = storeRead.error ? [] : findStaleStoreProviders(storeRead.record, registry);
			const registryError = registry?.getError?.();

			const lines = [
				`🛡️ Pi Resilience Status:`,
				`- Local settings path: ${settingsPath}`,
				`- Retry policy: ${hasRetry ? `Enabled (maxRetries: ${maxRetries})` : "Not fully enabled"}`,
				`- Managed retry values: enabled=${MANAGED_RETRY_DEFAULTS.enabled}, maxRetries=${MANAGED_RETRY_DEFAULTS.maxRetries}, baseDelayMs=${MANAGED_RETRY_DEFAULTS.baseDelayMs}, provider.maxRetries=${MANAGED_RETRY_DEFAULTS.provider.maxRetries}`,
				`- Default model status: ${formatModelHealthLine(diagnosis, (ctx as Partial<ExtensionContext>).model as ModelLike | undefined)}`,
			];
			if (staleProviders.length > 0) {
				lines.push(`- Stale cached providers (models-store.json): ${staleProviders.join(", ")}`);
			}
			if (registryError) {
				lines.push(`- Registry error: ${registryError}`);
			}
			lines.push(
				"",
				"Available actions: /resilience apply (preview managed retry changes, confirm, refresh the backup, atomically write; --dry-run to preview; --yes when no dialog) | /resilience fix-model (sync default model and clean stale cache)",
			);

			ctx.ui.notify(lines.join("\n"), "info");
		},
	});
}
