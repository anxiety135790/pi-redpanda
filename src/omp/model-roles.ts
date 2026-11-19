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
			return { ok: false, message: `Role "${role}" is not configured; run /role set ${role} <provider/modelId> first` };
		}
		const registry = ctx.modelRegistry as ModelRegistryLike | undefined;
		const target = resolveModelSpec(spec, registry);
		if (!target) {
			return { ok: false, message: `Unable to resolve model for role "${role}": ${spec}` };
		}
		if (registry?.hasConfiguredAuth && !registry.hasConfiguredAuth(target)) {
			return { ok: false, message: `Model ${target.provider}/${target.id} is missing authentication configuration` };
		}
		if (typeof pi.setModel !== "function") {
			return { ok: false, message: "Current runtime does not support pi.setModel" };
		}
		const switched = await pi.setModel(target as Parameters<ExtensionAPI["setModel"]>[0]);
		if (!switched) {
			return { ok: false, message: `Failed to switch model: ${target.provider}/${target.id}` };
		}
		return { ok: true, message: `Switched to role [${role}] -> ${target.provider}/${target.id}` };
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
				`🔁 Model fallback (${reason}): ${currentKey ?? "unknown"} -> ${candidate.provider}/${candidate.id}`,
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
				`⚡ Prewalk: Detected first ${event.toolName}; automatically switched to [${targetRole}] ${target.provider}/${target.id}`,
				"info",
			);
		}
	});

	pi.registerCommand("role", {
		description: "Manage and switch model roles (/role <smol|slow|plan|set|prewalk|fallback>)",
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
					`🎭 Model Roles & Fallback Status:`,
					`- Current model: ${modelKey(current) ?? "none"}`,
					`- Prewalk (auto-switch to ${cfg.prewalk.targetRole} on first edit/write): ${isPrewalkEnabled() ? "enabled" : "disabled"}`,
					`- Model fallback chains: ${cfg.modelFallback.enabled ? `enabled (threshold ${cfg.modelFallback.consecutiveErrorsThreshold})` : "disabled"}`,
					...(roleLines.length > 0
						? roleLines.map(([k, v]) => `- [${k}] -> ${v}`)
						: ["- No role mappings configured yet"]),
					"",
					"Usage: /role <role> | /role set <role> <provider/modelId> | /role prewalk <on|off|toggle> | /role fallback <on|off|toggle>",
				];
				ctx.ui.notify(lines.join("\n"), "info");
				return;
			}

			if (sub === "set") {
				const roleName = parts[1]?.trim();
				const modelSpec = parts[2]?.trim();
				if (!roleName || !modelSpec) {
					ctx.ui.notify("Usage: /role set <role> <provider/modelId>", "warning");
					return;
				}
				updateOmpConfig((cur) => ({
					...cur,
					modelRoles: { ...cur.modelRoles, [roleName]: modelSpec },
				}));
				ctx.ui.notify(`✅ Saved role [${roleName}] -> ${modelSpec}`, "info");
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
				ctx.ui.notify(`⚡ Prewalk ${next.prewalk.enabled ? "enabled" : "disabled"}`, "info");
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
				ctx.ui.notify(`🔁 Model fallback chains ${next.modelFallback.enabled ? "enabled" : "disabled"}`, "info");
				return;
			}

			const result = await switchToRole(parts[0], ctx);
			ctx.ui.notify(result.ok ? `🎭 ${result.message}` : `❌ ${result.message}`, result.ok ? "info" : "warning");
		},
	});
}
