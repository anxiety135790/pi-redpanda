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
	const activeLabel = activeModel ? `${activeModel.provider}/${activeModel.id}` : "未选中";
	switch (diagnosis.status) {
		case "ok":
			return `✅ 正常 (${diagnosis.provider}/${diagnosis.modelId}, 当前会话: ${activeLabel})`;
		case "prefixed":
			return `⚠️ 前缀重复 (${diagnosis.rawDefaultModel} → 应为 ${diagnosis.fixedDefaultModel}, 当前会话: ${activeLabel})`;
		case "missing":
			return `❌ 模型不存在 (${diagnosis.provider}/${diagnosis.modelId}, 当前会话: ${activeLabel})`;
		case "no-auth":
			return `❌ 缺少鉴权 (${diagnosis.provider}/${diagnosis.modelId}, 当前会话: ${activeLabel})`;
		case "unset":
			return `未设置 (当前会话: ${activeLabel})`;
		case "unavailable":
			return `未检查 (${diagnosis.reason}, 当前会话: ${activeLabel})`;
	}
}

export function initResilience(pi: ExtensionAPI) {
	pi.registerCommand("resilience", {
		description:
			"检查网络重试韧性与默认模型健康状态（/resilience apply 注入重试策略并修复前缀，/resilience fix-model 修复默认模型与失效缓存）",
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
					ctx.ui.notify(`❌ 无法读取 ${settingsPath}: ${settingsRead.error}`, "error");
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
					ctx.ui.notify(`❌ 写入失败: ${msg}`, "error");
					return;
				}

				const diagnosis = diagnoseDefaultModel(
					nextSettings,
					ctx.modelRegistry as ModelRegistryLike | undefined,
				);
				let modelNote = "";
				if (diagnosis.status === "prefixed" || diagnosis.status === "missing" || diagnosis.status === "no-auth") {
					const fixed = fixDefaultModelSetting(ctx, { settingsPath, modelsStorePath: storePath });
					modelNote = `\n- 默认模型修复: ${fixed.message}`;
				}

				ctx.ui.notify(
					`🛡️ 已成功将 Cindy 同款重试韧性策略 (maxRetries: 6, baseDelayMs: 2000) 写入本地 Pi 设置！${modelNote}`,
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
				`🛡️ Pi 韧性与隔离状态 (Resilience Status):`,
				`- 本地设置路径: ${settingsPath}`,
				`- 重试策略 (Retry): ${hasRetry ? `已启用 (maxRetries: ${maxRetries})` : "未完全启用"}`,
				`- 默认模型状态: ${formatModelHealthLine(diagnosis, (ctx as Partial<ExtensionContext>).model as ModelLike | undefined)}`,
			];
			if (staleProviders.length > 0) {
				lines.push(`- 失效缓存 Provider (models-store.json): ${staleProviders.join(", ")}`);
			}
			if (registryError) {
				lines.push(`- 注册表错误: ${registryError}`);
			}
			lines.push(
				"",
				"可用操作: /resilience apply（写入重试策略并修复异常默认模型）| /resilience fix-model（同步默认模型并清理失效缓存）",
			);

			ctx.ui.notify(lines.join("\n"), "info");
		},
	});
}
