import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { pillActionFor, runPillAction } from "./pill-actions";
import { getPillAnchor } from "./pill-anchors";
import {
	argumentCompletions,
	featureNotification,
	featureValue,
	parseDirectFeatureCommand,
	parseMouseCommand,
	usageText,
} from "./settings-args";
import { openStarlineSettingsMenu, type SettingsCommandDeps } from "./settings-menu";

export type { SettingsCommandDeps } from "./settings-menu";
export { buildItems } from "./settings-items";
export {
	argumentCompletions,
	parseDirectFeatureCommand,
	parseMouseCommand,
} from "./settings-args";

export interface StarlineSettingsController {
	openSettings(ctx: ExtensionContext): Promise<void>;
}

let activeSettingsController: StarlineSettingsController | undefined;

export function setActiveSettingsController(
	controller: StarlineSettingsController | undefined,
): void {
	activeSettingsController = controller;
}

export async function showStarlineSettings(ctx: ExtensionContext): Promise<void> {
	if (activeSettingsController) {
		await activeSettingsController.openSettings(ctx);
	}
}

export function registerStarlineSettingsCommand(
	pi: ExtensionAPI,
	deps: SettingsCommandDeps,
): StarlineSettingsController {
	const controller: StarlineSettingsController = {
		openSettings: (ctx: ExtensionContext) => openStarlineSettingsMenu(ctx, deps),
	};
	activeSettingsController = controller;

	pi.registerCommand("starline", {
		description: "Configure Starline",
		getArgumentCompletions: argumentCompletions,
		handler: async (_args, ctx) => {
			const args = typeof _args === "string" ? _args : "";

			const directCommand = parseDirectFeatureCommand(args, deps.getConfig());
			if (directCommand) {
				try {
					const result = deps.setUiFeatures(
						{ [directCommand.feature]: directCommand.enabled },
						ctx,
					);
					deps.requestRender();
					if (ctx.hasUI) {
						ctx.ui.notify(
							featureNotification(
								directCommand.feature,
								featureValue(directCommand.enabled),
								result,
							),
							"info",
						);
					}
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					if (ctx.hasUI) ctx.ui.notify(`Could not update Starline settings: ${message}`, "error");
				}
				return;
			}

			const mouseCommand = parseMouseCommand(args, deps.getConfig());
			if (mouseCommand) {
				try {
					deps.setMouseConfig({ enabled: mouseCommand.enabled }, ctx);
					deps.requestRender();
					if (ctx.hasUI) {
						ctx.ui.notify(`Mouse: ${featureValue(mouseCommand.enabled)}`, "info");
					}
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					if (ctx.hasUI) ctx.ui.notify(`Could not update mouse settings: ${message}`, "error");
				}
				return;
			}

			// The keyboard half of a clickable pill: same action, same bubble, pointed at
			// the pill the footer last drew. Only segments with an action resolve, so an
			// unknown word still falls through to the usage warning below.
			const actionKey = args.trim().toLowerCase();
			const action = pillActionFor(actionKey);
			if (action) {
				runPillAction(action, ctx, getPillAnchor(actionKey), "command");
				return;
			}

			if (args.trim()) {
				if (ctx.hasUI) ctx.ui.notify(usageText(), "warning");
				return;
			}

			await controller.openSettings(ctx);
		},
	});

	return controller;
}
