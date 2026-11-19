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
	type ModelLike,
	type ModelRegistryLike,
} from "./model-health.ts";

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
			"Inspect network retry resilience and default model health (/resilience apply to write retry policy and fix prefix; /resilience fix-model to fix default model and stale cache)",
		handler: async (args, ctx) => {
			const settingsPath = getDefaultSettingsPath();
			const storePath = getDefaultModelsStorePath();
			const settingsRead = readJsonRecord(settingsPath);
			const arg = (typeof args === "string" ? args : "").trim().toLowerCase();

			if (arg === "fix-model" || arg === "fixmodel" || arg === "model") {
				const result = fixDefaultModelSetting(ctx, { settingsPath, modelsStorePath: storePath });
				ctx.ui.notify(
					result.ok ? `🔧 ${result.message}` : `❌ ${result.message}`,
					result.ok ? "info" : "error",
				);
				return;
			}

			if (arg === "apply" || arg === "fix" || arg === "enable") {
				if (settingsRead.error) {
					ctx.ui.notify(`❌ Failed to read ${settingsPath}: ${settingsRead.error}`, "error");
					return;
				}
				const nextSettings = {
					...settingsRead.record,
					retry: {
						enabled: true,
						maxRetries: 6,
						baseDelayMs: 2000,
						provider: {
							maxRetries: 0,
						},
					},
				};
				try {
					writeJsonRecord(settingsPath, nextSettings);
				} catch (err: unknown) {
					const msg = err instanceof Error ? err.message : String(err);
					ctx.ui.notify(`❌ Failed to write settings: ${msg}`, "error");
					return;
				}

				const diagnosis = diagnoseDefaultModel(
					nextSettings,
					ctx.modelRegistry as ModelRegistryLike | undefined,
				);
				let modelNote = "";
				if (diagnosis.status === "prefixed" || diagnosis.status === "missing" || diagnosis.status === "no-auth") {
					const fixed = fixDefaultModelSetting(ctx, { settingsPath, modelsStorePath: storePath });
					modelNote = `\n- Default model fix: ${fixed.message}`;
				}

				ctx.ui.notify(
					`🛡️ Successfully wrote Cindy-style retry resilience policy (maxRetries: 6, baseDelayMs: 2000) to local Pi settings!${modelNote}`,
					"info",
				);
				return;
			}

			const retry = settingsRead.record.retry as { enabled?: boolean; maxRetries?: number } | undefined;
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
				"Available actions: /resilience apply (write retry policy and fix invalid default model) | /resilience fix-model (sync default model and clean stale cache)",
			);

			ctx.ui.notify(lines.join("\n"), "info");
		},
	});
}
