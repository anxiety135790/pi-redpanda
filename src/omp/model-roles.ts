/**
 * OMP-ported Model Roles (`smol`, `slow`, `plan`, `review`, `default`),
 * `prewalk` (auto-switch to `smol` on first `edit`/`write`), and
 * `fallbackChains` (automatic model fallback on repeated provider errors).
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { sameModel, type ModelLike, type ModelRegistryLike } from "../model-health.ts";
import { readOmpConfig, updateOmpConfig } from "./config.ts";

export function modelKey(model: ModelLike | undefined): string | undefined {
	if (!model) return undefined;
	return `${model.provider}/${model.id}`;
}

export function resolveModelSpec(
	spec: string,
	registry: ModelRegistryLike | undefined,
): ModelLike | undefined {
	const trimmed = spec.trim();
	if (!trimmed || !registry) return undefined;

	const slashIdx = trimmed.indexOf("/");
	if (slashIdx > 0) {
		const provider = trimmed.slice(0, slashIdx);
		const modelId = trimmed.slice(slashIdx + 1);
		const exact = registry.find?.(provider, modelId);
		if (exact) return exact;
	}

	const pool = registry.getAvailable?.() ?? registry.getAll?.() ?? [];
	const lower = trimmed.toLowerCase();
	return (
		pool.find((m) => `${m.provider}/${m.id}`.toLowerCase() === lower) ??
		pool.find((m) => m.id.toLowerCase() === lower) ??
		pool.find((m) => m.id.toLowerCase().includes(lower))
	);
}

export function pickFallbackCandidate(
	current: ModelLike | undefined,
	chains: Record<string, string[]>,
	registry: ModelRegistryLike | undefined,
	triedKeys: Set<string>,
): ModelLike | undefined {
	if (!registry) return undefined;
	const currentKey = modelKey(current);
	const list = (currentKey && chains[currentKey]) || chains.default || [];
	for (const spec of list) {
		const candidate = resolveModelSpec(spec, registry);
		if (!candidate) continue;
		const key = `${candidate.provider}/${candidate.id}`;
		if (sameModel(candidate, current) || triedKeys.has(key)) continue;
		if (registry.hasConfiguredAuth && !registry.hasConfiguredAuth(candidate)) continue;
		return candidate;
	}
	return undefined;
}

export function initModelRoles(pi: ExtensionAPI) {
	if (typeof pi.registerFlag === "function") {
		pi.registerFlag("smol", {
			description: "Override the smol role model (provider/modelId)",
			type: "string",
		});
		pi.registerFlag("slow", {
			description: "Override the slow role model (provider/modelId)",
			type: "string",
		});
		pi.registerFlag("prewalk", {
			description: "Switch to the smol model on first edit/write tool call",
			type: "boolean",
		});
	}

	let prewalkTriggered = false;
	let consecutiveErrors = 0;
	const triedFallbackKeys = new Set<string>();

	const getEffectiveRoles = () => {
		const cfg = readOmpConfig();
		const smolFlag = typeof pi.getFlag === "function" ? pi.getFlag("smol") : undefined;
		const slowFlag = typeof pi.getFlag === "function" ? pi.getFlag("slow") : undefined;
		return {
			...cfg.modelRoles,
			...(typeof smolFlag === "string" && smolFlag.trim() ? { smol: smolFlag.trim() } : {}),
			...(typeof slowFlag === "string" && slowFlag.trim() ? { slow: slowFlag.trim() } : {}),
		};
	};

	const isPrewalkEnabled = () => {
		const flag = typeof pi.getFlag === "function" ? pi.getFlag("prewalk") : undefined;
		if (typeof flag === "boolean") return flag;
		return readOmpConfig().prewalk.enabled;
	};

	const switchToRole = async (role: string, ctx: ExtensionContext): Promise<{ ok: boolean; message: string }> => {
		const roles = getEffectiveRoles();
		const spec = roles[role];
		if (!spec) {
			return { ok: false, message: `未配置角色 "${role}"，请先使用 /role set ${role} <provider/modelId>` };
		}
		const registry = ctx.modelRegistry as ModelRegistryLike | undefined;
		const target = resolveModelSpec(spec, registry);
		if (!target) {
			return { ok: false, message: `无法解析角色 "${role}" 的模型: ${spec}` };
		}
		if (registry?.hasConfiguredAuth && !registry.hasConfiguredAuth(target)) {
			return { ok: false, message: `模型 ${target.provider}/${target.id} 缺少鉴权配置` };
		}
		if (typeof pi.setModel !== "function") {
			return { ok: false, message: "当前运行环境不支持 pi.setModel" };
		}
		const switched = await pi.setModel(target as Parameters<ExtensionAPI["setModel"]>[0]);
		if (!switched) {
			return { ok: false, message: `切换模型失败: ${target.provider}/${target.id}` };
		}
		return { ok: true, message: `已切换到角色 [${role}] → ${target.provider}/${target.id}` };
	};

	const maybeTriggerFallback = async (ctx: ExtensionContext, reason: string) => {
		const cfg = readOmpConfig();
		if (!cfg.modelFallback.enabled) return;
		if (consecutiveErrors < cfg.modelFallback.consecutiveErrorsThreshold) return;
		if (typeof pi.setModel !== "function") return;

		const current = (ctx as Partial<ExtensionContext>).model as ModelLike | undefined;
		const currentKey = modelKey(current);
		if (currentKey) triedFallbackKeys.add(currentKey);

		const candidate = pickFallbackCandidate(
			current,
			cfg.modelFallback.chains,
			ctx.modelRegistry as ModelRegistryLike | undefined,
			triedFallbackKeys,
		);
		if (!candidate) return;

		const switched = await pi.setModel(candidate as Parameters<ExtensionAPI["setModel"]>[0]);
		if (switched) {
			consecutiveErrors = 0;
			triedFallbackKeys.add(`${candidate.provider}/${candidate.id}`);
			ctx.ui?.notify?.(
				`🔁 模型容灾回退 (${reason})：${currentKey ?? "unknown"} → ${candidate.provider}/${candidate.id}`,
				"warning",
			);
		}
	};

	pi.on("session_start", () => {
		prewalkTriggered = false;
		consecutiveErrors = 0;
		triedFallbackKeys.clear();
	});

	pi.on("after_provider_response", async (event, ctx) => {
		if (event.status === 429 || event.status >= 500) {
			consecutiveErrors += 1;
			await maybeTriggerFallback(ctx, `HTTP ${event.status}`);
		} else if (event.status >= 200 && event.status < 400) {
			consecutiveErrors = 0;
			triedFallbackKeys.clear();
		}
	});

	pi.on("agent_end", async (event, ctx) => {
		const last = event.messages?.[event.messages.length - 1] as
			| { role?: string; stopReason?: string; errorMessage?: string }
			| undefined;
		if (last?.role === "assistant" && (last.stopReason === "error" || Boolean(last.errorMessage))) {
			consecutiveErrors += 1;
			await maybeTriggerFallback(ctx, last.errorMessage || "assistant error");
		} else if (last?.role === "assistant") {
			consecutiveErrors = 0;
			triedFallbackKeys.clear();
		}
	});

	pi.on("tool_call", async (event, ctx) => {
		if (prewalkTriggered || !isPrewalkEnabled()) return;
		if (event.toolName !== "edit" && event.toolName !== "write") return;

		prewalkTriggered = true;
		const cfg = readOmpConfig();
		const targetRole = cfg.prewalk.targetRole || "smol";
		const roles = getEffectiveRoles();
		const spec = roles[targetRole];
		if (!spec) return;

		const target = resolveModelSpec(spec, ctx.modelRegistry as ModelRegistryLike | undefined);
		const current = (ctx as Partial<ExtensionContext>).model as ModelLike | undefined;
		if (!target || sameModel(target, current) || typeof pi.setModel !== "function") return;

		const ok = await pi.setModel(target as Parameters<ExtensionAPI["setModel"]>[0]);
		if (ok) {
			ctx.ui?.notify?.(
				`⚡ Prewalk: 检测到首次 ${event.toolName}，已自动切换至 [${targetRole}] ${target.provider}/${target.id}`,
				"info",
			);
		}
	});

	pi.registerCommand("role", {
		description: "模型角色管理与切换（/role <smol|slow|plan|set|prewalk|fallback>）",
		handler: async (args, ctx) => {
			const raw = (typeof args === "string" ? args : "").trim();
			const parts = raw ? raw.split(/\s+/) : [];
			const sub = parts[0]?.toLowerCase();

			if (!sub) {
				const cfg = readOmpConfig();
				const roles = getEffectiveRoles();
				const current = (ctx as Partial<ExtensionContext>).model as ModelLike | undefined;
				const roleLines = Object.entries(roles).filter(([, v]) => Boolean(v));
				const lines = [
					`🎭 模型角色与容灾状态 (Model Roles):`,
					`- 当前模型: ${modelKey(current) ?? "未选中"}`,
					`- Prewalk (首次 edit/write 自动切至 ${cfg.prewalk.targetRole}): ${isPrewalkEnabled() ? "开启" : "关闭"}`,
					`- 模型回退链 (Fallback): ${cfg.modelFallback.enabled ? `开启 (阈值 ${cfg.modelFallback.consecutiveErrorsThreshold})` : "关闭"}`,
					...(roleLines.length > 0
						? roleLines.map(([k, v]) => `- [${k}] → ${v}`)
						: ["- 暂未配置角色映射"]),
					"",
					"用法: /role <角色名> | /role set <角色名> <provider/modelId> | /role prewalk <on|off|toggle> | /role fallback <on|off|toggle>",
				];
				ctx.ui.notify(lines.join("\n"), "info");
				return;
			}

			if (sub === "set") {
				const roleName = parts[1]?.trim();
				const modelSpec = parts[2]?.trim();
				if (!roleName || !modelSpec) {
					ctx.ui.notify("用法: /role set <角色名> <provider/modelId>", "warning");
					return;
				}
				updateOmpConfig((cur) => ({
					...cur,
					modelRoles: { ...cur.modelRoles, [roleName]: modelSpec },
				}));
				ctx.ui.notify(`✅ 已保存角色 [${roleName}] → ${modelSpec}`, "info");
				return;
			}

			if (sub === "prewalk") {
				const mode = parts[1]?.toLowerCase() ?? "toggle";
				const next = updateOmpConfig((cur) => ({
					...cur,
					prewalk: {
						...cur.prewalk,
						enabled: mode === "on" ? true : mode === "off" ? false : !cur.prewalk.enabled,
					},
				}));
				ctx.ui.notify(`⚡ Prewalk 已${next.prewalk.enabled ? "开启" : "关闭"}`, "info");
				return;
			}

			if (sub === "fallback") {
				const mode = parts[1]?.toLowerCase() ?? "toggle";
				const next = updateOmpConfig((cur) => ({
					...cur,
					modelFallback: {
						...cur.modelFallback,
						enabled: mode === "on" ? true : mode === "off" ? false : !cur.modelFallback.enabled,
					},
				}));
				ctx.ui.notify(`🔁 模型容灾回退链已${next.modelFallback.enabled ? "开启" : "关闭"}`, "info");
				return;
			}

			const result = await switchToRole(parts[0], ctx);
			ctx.ui.notify(result.ok ? `🎭 ${result.message}` : `❌ ${result.message}`, result.ok ? "info" : "warning");
		},
	});
}
