/**
 * OMP-ported Motion Preset (`--motion=full|reduced|none`, `/motion`) and
 * hidden thinking label integration.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { normalizeMotionPreset, readOmpConfig, updateOmpConfig, type MotionPreset } from "./config.ts";

export function applyMotionPreset(preset: MotionPreset, ctx: Partial<ExtensionContext>): void {
	const ui = ctx.ui;
	if (!ui) return;

	if (typeof ui.setWorkingIndicator === "function") {
		if (preset === "none") {
			ui.setWorkingIndicator({ frames: ["●"], intervalMs: 0 });
		} else if (preset === "reduced") {
			ui.setWorkingIndicator({ frames: ["◐", "◓", "◑", "◒"], intervalMs: 250 });
		} else {
			ui.setWorkingIndicator(undefined);
		}
	}

	const label = readOmpConfig().hiddenThinkingLabel;
	if (label && typeof ui.setHiddenThinkingLabel === "function") {
		ui.setHiddenThinkingLabel(label);
	}
}

export function initMotion(pi: ExtensionAPI) {
	if (typeof pi.registerFlag === "function") {
		pi.registerFlag("motion", {
			description: "Animation preset: full (default), reduced (250ms), or none (static)",
			type: "string",
		});
	}

	const getEffectiveMotion = (): MotionPreset => {
		const flag = typeof pi.getFlag === "function" ? pi.getFlag("motion") : undefined;
		if (typeof flag === "string" && flag.trim()) {
			return normalizeMotionPreset(flag.trim().toLowerCase());
		}
		return readOmpConfig().motion;
	};

	pi.on("session_start", (_event, ctx) => {
		applyMotionPreset(getEffectiveMotion(), ctx);
	});

	pi.registerCommand("motion", {
		description: "Set TUI animation preset (/motion [full|reduced|none])",
		handler: async (args, ctx) => {
			const arg = (typeof args === "string" ? args : "").trim().toLowerCase();
			if (!arg) {
				ctx.ui.notify(
					`🎞️ Current motion preset: ${getEffectiveMotion()}\nOptions: full (default) | reduced (250ms) | none (static)`,
					"info",
				);
				return;
			}
			if (arg !== "full" && arg !== "reduced" && arg !== "none") {
				ctx.ui.notify("Usage: /motion [full|reduced|none]", "warning");
				return;
			}
			updateOmpConfig((cur) => ({ ...cur, motion: arg }));
			applyMotionPreset(arg, ctx);
			ctx.ui.notify(`🎞️ Switched motion preset to: ${arg}`, "info");
		},
	});
}
