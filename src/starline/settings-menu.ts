import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getSettingsListTheme } from "@earendil-works/pi-coding-agent";
import {
	Key,
	matchesKey,
	SettingsList,
	type SettingsListTheme,
	truncateToWidth,
} from "@earendil-works/pi-tui";
import {
	type ColorSourcesConfig,
	type ContextStyle,
	type ExtensionStatusColorMode,
	type ExtensionStatusPlacement,
	type GitBranchConfig,
	type IconMode,
	isExtensionStatusColorMode,
	isExtensionStatusPlacement,
	type MouseConfig,
	type PathDisplayConfig,
	type PolishedTuiConfig,
	type UiFeaturesConfig,
} from "./config";
import { isIconMode } from "./icons";
import { movePillSegment } from "./pill-config";
import type { SessionLifecycle } from "./session-lifecycle";
import {
	type FeatureSettingId,
	featureNotification,
	featurePatch,
	type FeatureState,
	isFeatureSettingId,
	isFeatureState,
} from "./settings-args";
import {
	buildItems,
	colorSettingLabels,
	formatSectionTabs,
	isColorSettingId,
	isColorSource,
	isContextStyle,
	isLayoutSettingId,
	isPathDepthValue,
	isPathDisplayMode,
	nextSection,
	parseGitBranchLengthValue,
	patchForSetting,
	pillSegmentFromId,
	pillSegmentLabel,
	previousSection,
	type SettingsSection,
	thirdPartyStatusSettingFromId,
	withSectionFooter,
} from "./settings-items";
import { EDITOR_BORDER_STYLE, renderChromeBorder } from "./style";

export type SettingsCommandDeps = {
	sessionLifecycle: SessionLifecycle;
	getConfig: () => PolishedTuiConfig;
	setColorSources: (patch: Partial<ColorSourcesConfig>) => void;
	setUiFeatures: (
		patch: Partial<UiFeaturesConfig>,
		ctx: ExtensionContext,
	) => { applied: boolean; reason?: string };
	setIconMode: (mode: IconMode) => void;
	setContextStyle: (style: ContextStyle) => void;
	setPathDisplay: (patch: Partial<PathDisplayConfig>) => void;
	setGitBranch: (patch: Partial<GitBranchConfig>) => void;
	setPillSegments: (segments: readonly string[]) => void;
	getActiveExtensionStatuses: () => ReadonlyMap<string, string>;
	setExtensionStatusPlacement: (key: string, placement: ExtensionStatusPlacement) => void;
	setExtensionStatusColorMode: (key: string, colorMode: ExtensionStatusColorMode) => void;
	setMouseConfig: (patch: Partial<MouseConfig>, ctx: ExtensionContext) => void;
	requestRender: () => void;
	settingsListTheme?: SettingsListTheme;
};

export async function openStarlineSettingsMenu(
	ctx: ExtensionContext,
	deps: SettingsCommandDeps,
): Promise<void> {
	const mode = (ctx as typeof ctx & { mode?: string }).mode;
	if (!ctx.hasUI || (mode !== undefined && mode !== "tui")) return;

	await ctx.ui.custom<void>((tui, theme, _keybindings, done) => {
		const settingsListTheme = deps.settingsListTheme ?? getSettingsListTheme();
		let activeSection: SettingsSection = "coloring";
		const applyFeatureChange = (id: FeatureSettingId, newValue: FeatureState) => {
			const result = deps.setUiFeatures(featurePatch(id, newValue), ctx);
			deps.requestRender();
			ctx.ui.notify(featureNotification(id, newValue, result), "info");
			tui.requestRender();
		};
		let settingsList: SettingsList;
		const makeSettingsList = () =>
			new SettingsList(
				buildItems(activeSection, deps.getConfig(), deps.getActiveExtensionStatuses()),
				8,
				settingsListTheme,
				(id, newValue) => {
					try {
						if (isColorSettingId(id) && isColorSource(newValue)) {
							deps.setColorSources(patchForSetting(id, newValue));
							settingsList.updateValue(id, newValue);
							deps.requestRender();
							ctx.ui.notify(`${colorSettingLabels[id]}: ${newValue}`, "info");
							tui.requestRender();
							return;
						}

						if (isFeatureSettingId(id) && isFeatureState(newValue)) {
							if (id === "editor") {
								done(undefined);
								const applyEditorChange = () => {
									applyFeatureChange("editor", newValue);
								};
								if (newValue === "disabled") {
									ctx.ui
										.confirm(
											"Disable custom editor?",
											"Disabling Starline's custom editor will switch back to the built-in editor layout. This cannot be undone in this session without restarting Pi. Continue?",
										)
										.then((confirmed) => {
											if (confirmed) {
												applyEditorChange();
											} else {
												ctx.ui.notify("Editor change cancelled", "info");
											}
										});
								} else {
									applyEditorChange();
								}
								return;
							}
							applyFeatureChange(id, newValue);
							settingsList.updateValue(id, newValue);
							return;
						}

						if (isLayoutSettingId(id)) {
							if (id === "contextStyle" && isContextStyle(newValue)) {
								deps.setContextStyle(newValue);
								settingsList.updateValue(id, newValue);
								deps.requestRender();
								ctx.ui.notify(`Context style: ${newValue}`, "info");
								tui.requestRender();
								return;
							}
							if (id === "pathDisplay" && isPathDisplayMode(newValue)) {
								deps.setPathDisplay({ mode: newValue });
								settingsList.updateValue(id, newValue);
								deps.requestRender();
								ctx.ui.notify(`Path display: ${newValue}`, "info");
								tui.requestRender();
								return;
							}
							if (id === "pathDepth" && isPathDepthValue(newValue)) {
								const depth = Number(newValue);
								deps.setPathDisplay({ depth });
								settingsList.updateValue(id, newValue);
								deps.requestRender();
								ctx.ui.notify(`Path depth: ${newValue}`, "info");
								tui.requestRender();
								return;
							}
							if (id === "branchLength") {
								const branchLength = parseGitBranchLengthValue(newValue);
								if (branchLength !== undefined) {
									deps.setGitBranch({ maxLength: branchLength });
									settingsList.updateValue(id, newValue);
									deps.requestRender();
									ctx.ui.notify(`Branch length: ${newValue}`, "info");
									tui.requestRender();
									return;
								}
							}
							if (id === "iconMode" && isIconMode(newValue)) {
								deps.setIconMode(newValue);
								settingsList.updateValue(id, newValue);
								deps.requestRender();
								ctx.ui.notify(`Icon mode: ${newValue}`, "info");
								tui.requestRender();
								return;
							}
						}

						const pillSegment = pillSegmentFromId(id);
						if (pillSegment) {
							const segments = movePillSegment(
								deps.getConfig().pill.segments,
								pillSegment,
								newValue,
							);
							deps.setPillSegments(segments);
							settingsList = makeSettingsList();
							settingsList.selectItem(id);
							deps.requestRender();
							const label = pillSegmentLabel(pillSegment);
							ctx.ui.notify(
								newValue === "off" ? `${label}: off` : `${label}: position ${newValue}`,
								"info",
							);
							tui.requestRender();
							return;
						}

						if (id === "mouse" && isFeatureState(newValue)) {
							deps.setMouseConfig({ enabled: newValue === "enabled" }, ctx);
							settingsList = makeSettingsList();
							deps.requestRender();
							ctx.ui.notify(`Mouse: ${newValue}`, "info");
							tui.requestRender();
							return;
						}
						if (id === "mouseWheelRouting" && isFeatureState(newValue)) {
							deps.setMouseConfig({ wheelRouting: newValue === "enabled" }, ctx);
							settingsList.updateValue(id, newValue);
							deps.requestRender();
							ctx.ui.notify(`Wheel routing: ${newValue}`, "info");
							tui.requestRender();
							return;
						}
						if (id === "mouseCopyNotice" && isFeatureState(newValue)) {
							deps.setMouseConfig({ copyNotice: newValue === "enabled" }, ctx);
							settingsList.updateValue(id, newValue);
							deps.requestRender();
							ctx.ui.notify(`Copy notice: ${newValue}`, "info");
							tui.requestRender();
							return;
						}

						const thirdPartyStatusSetting = thirdPartyStatusSettingFromId(id);
						if (
							thirdPartyStatusSetting?.kind === "placement" &&
							isExtensionStatusPlacement(newValue)
						) {
							deps.setExtensionStatusPlacement(thirdPartyStatusSetting.key, newValue);
							settingsList.updateValue(id, newValue);
							deps.requestRender();
							ctx.ui.notify(
								`Third-party status ${thirdPartyStatusSetting.key} placement: ${newValue}`,
								"info",
							);
							tui.requestRender();
							return;
						}

						if (
							thirdPartyStatusSetting?.kind === "colorMode" &&
							isExtensionStatusColorMode(newValue)
						) {
							deps.setExtensionStatusColorMode(thirdPartyStatusSetting.key, newValue);
							settingsList.updateValue(id, newValue);
							deps.requestRender();
							ctx.ui.notify(
								`Third-party status ${thirdPartyStatusSetting.key} color: ${newValue}`,
								"info",
							);
							tui.requestRender();
						}
					} catch (error) {
						settingsList = makeSettingsList();
						tui.requestRender();
						const message = error instanceof Error ? error.message : String(error);
						ctx.ui.notify(`Could not update Starline settings: ${message}`, "error");
					}
				},
				() => done(undefined),
			);
		settingsList = makeSettingsList();
		const switchSection = (direction: "forward" | "backward") => {
			activeSection =
				direction === "forward" ? nextSection(activeSection) : previousSection(activeSection);
			settingsList = makeSettingsList();
			tui.requestRender();
		};

		return {
			render(width: number) {
				const colorSource = deps.getConfig().colorSources.editor;
				const border = renderChromeBorder(
					theme,
					colorSource,
					EDITOR_BORDER_STYLE,
					"─".repeat(Math.max(0, width)),
				);
				return [
					truncateToWidth(border, width, ""),
					truncateToWidth(formatSectionTabs(activeSection, theme), width, ""),
					truncateToWidth(border, width, ""),
					...withSectionFooter(settingsList.render(width), theme).map((line) =>
						truncateToWidth(line, width, ""),
					),
					truncateToWidth(border, width, ""),
				];
			},
			invalidate() {
				settingsList.invalidate();
			},
			handleInput(data: string) {
				if (matchesKey(data, Key.tab)) {
					switchSection("forward");
					return;
				}
				if (matchesKey(data, Key.shift("tab"))) {
					switchSection("backward");
					return;
				}
				settingsList.handleInput(data);
			},
		};
	});
}
