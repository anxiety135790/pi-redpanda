import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { SettingItem } from "@earendil-works/pi-tui";
import {
	type ColorSource,
	type ColorSourcesConfig,
	type ContextStyle,
	type ExtensionStatusColorMode,
	type ExtensionStatusPlacement,
	type GitBranchMaxLength,
	getExtensionStatusColorMode,
	getExtensionStatusPlacement,
	type IconMode,
	type PathDisplayMode,
	type PolishedTuiConfig,
} from "./config";
import { sanitizeExtensionStatusText } from "./extension-status";
import { externalPillAction } from "./pill-api";
import {
	EXTENSION_STATUS_PREFIX,
	isKnownPillSegment,
	PILL_SEGMENT_NAMES,
	pillSegmentPosition,
} from "./pill-config";
import {
	type FeatureSettingId,
	featureSettingDescriptions,
	featureSettingLabels,
	featureStateValues,
	featureValue,
} from "./settings-args";
import { safeThemeFg } from "./style";

export const colorSourceValues: ColorSource[] = ["theme", "terminal"];
export const extensionStatusPlacementValues: ExtensionStatusPlacement[] = [
	"off",
	"left",
	"middle",
	"right",
];
export const extensionStatusColorModeValues: ExtensionStatusColorMode[] = ["themed", "original"];
export const contextStyleValues: ContextStyle[] = ["text", "gauge", "text+gauge"];
export const pathDisplayModeValues: PathDisplayMode[] = ["basename", "full"];
export const pathDepthValues = ["0", "1", "2", "3", "4", "5"] as const;
export const branchLengthPresetValues = ["full", "10", "20", "30", "40", "50"] as const;
export const iconModeValues: IconMode[] = ["auto", "nerd", "ascii"];

export const settingsSections = [
	"coloring",
	"features",
	"layout",
	"pills",
	"extensionSegments",
] as const;

export type ColorSettingId = "starship" | "editorChrome";
export type SettingsSection = (typeof settingsSections)[number];
export type LayoutSettingId =
	| "contextStyle"
	| "pathDisplay"
	| "pathDepth"
	| "branchLength"
	| "iconMode";

export const colorSettingLabels: Record<ColorSettingId, string> = {
	starship: "Starship/footer colors",
	editorChrome: "Editor and selectors",
};

export const colorSettingDescriptions: Record<ColorSettingId, string> = {
	starship:
		"Choose whether footer runtime/git/context colors use Pi theme tokens or terminal palette styles.",
	editorChrome:
		"Choose whether the editor's and selectors' borders and rail use Pi theme colors or terminal palette styles. User messages are styled by pi-tidy.",
};

export const pillSegmentLabels: Record<string, string> = {
	model: "Model",
	thinking: "Thinking",
	previousPrompt: "Previous prompt",
	latest: "Latest message",
	queue: "Queue",
	subagents: "Subagents",
	cwd: "Directory",
	sessionName: "Session name",
	git: "Git",
	gitCommit: "Git commit",
	gitTag: "Git tag",
	gitMetrics: "Git line metrics",
	gitPr: "Pull request",
	runtime: "Runtime",
	context: "Context",
	cost: "Cost",
	sessionDuration: "Session duration",
	username: "user@host",
	time: "Time",
	os: "OS",
	packageVersion: "Package version",
	extensionStatus: "Other extensions",
};

export const pillSegmentSettingPrefix = "pillSegment:";

export function pillSegmentSettingId(name: string): string {
	return `${pillSegmentSettingPrefix}${name}`;
}

export function pillSegmentFromId(id: string): string | undefined {
	if (!id.startsWith(pillSegmentSettingPrefix)) return undefined;
	const name = id.slice(pillSegmentSettingPrefix.length);
	return isKnownPillSegment(name) ? name : undefined;
}

export function pillSegmentLabel(name: string): string {
	const builtin = pillSegmentLabels[name];
	if (builtin) return builtin;
	return name.startsWith(EXTENSION_STATUS_PREFIX)
		? name.slice(EXTENSION_STATUS_PREFIX.length)
		: name;
}

export function pillSegmentValues(shown: number, onBar: boolean): string[] {
	const positions = Array.from({ length: onBar ? shown : shown + 1 }, (_, index) =>
		String(index + 1),
	);
	return ["off", ...positions];
}

export const sectionLabels: Record<SettingsSection, string> = {
	coloring: "Coloring",
	features: "Features",
	layout: "Layout",
	pills: "Pills",
	extensionSegments: "Extension segments",
};

export const thirdPartyStatusSettingPrefix = "thirdPartyStatus:";
export type ThirdPartyStatusSettingKind = "placement" | "colorMode";

export function isColorSource(value: string): value is ColorSource {
	return value === "theme" || value === "terminal";
}

export function isColorSettingId(value: string): value is ColorSettingId {
	return value === "starship" || value === "editorChrome";
}

export function isContextStyle(value: string): value is ContextStyle {
	return value === "text" || value === "gauge" || value === "text+gauge";
}

export function isPathDisplayMode(value: string): value is PathDisplayMode {
	return value === "basename" || value === "full";
}

export function isPathDepthValue(value: string): boolean {
	return (pathDepthValues as readonly string[]).includes(value);
}

export function parseGitBranchLengthValue(value: string): GitBranchMaxLength | undefined {
	if (value === "full") return value;
	const parsed = Number(value);
	return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export function branchLengthValues(maxLength: GitBranchMaxLength): string[] {
	const current = String(maxLength);
	return (branchLengthPresetValues as readonly string[]).includes(current)
		? [...branchLengthPresetValues]
		: [current, ...branchLengthPresetValues];
}

export function isLayoutSettingId(value: string): value is LayoutSettingId {
	return (
		value === "contextStyle" ||
		value === "pathDisplay" ||
		value === "pathDepth" ||
		value === "branchLength" ||
		value === "iconMode"
	);
}

export function patchForSetting(id: ColorSettingId, value: ColorSource): Partial<ColorSourcesConfig> {
	return id === "starship" ? { starship: value } : { editor: value };
}

export function thirdPartyStatusSettingId(key: string, kind: ThirdPartyStatusSettingKind): string {
	return `${thirdPartyStatusSettingPrefix}${kind}:${key}`;
}

export function thirdPartyStatusSettingFromId(
	id: string,
): { kind: ThirdPartyStatusSettingKind; key: string } | undefined {
	if (!id.startsWith(thirdPartyStatusSettingPrefix)) return undefined;
	const rest = id.slice(thirdPartyStatusSettingPrefix.length);
	const separatorIndex = rest.indexOf(":");
	if (separatorIndex < 0) return undefined;

	const kind = rest.slice(0, separatorIndex);
	if (kind !== "placement" && kind !== "colorMode") return undefined;

	return { kind, key: rest.slice(separatorIndex + 1) };
}

export function clickDescription(config: PolishedTuiConfig, key: string): string | undefined {
	const commands = config.extensionStatuses.commands;
	const configured = Object.hasOwn(commands, key) ? commands[key] : undefined;
	if (externalPillAction(key)) {
		return configured
			? `Click: the bridge registered for this pill (overrides ${configured})`
			: "Click: the bridge registered for this pill";
	}
	return configured ? `Click: ${configured}` : undefined;
}

export function buildItems(
	section: SettingsSection,
	config: PolishedTuiConfig,
	activeStatuses: ReadonlyMap<string, string>,
): SettingItem[] {
	if (section === "coloring") {
		return (Object.keys(colorSettingLabels) as ColorSettingId[]).map((key) => ({
			id: key,
			label: colorSettingLabels[key],
			description: colorSettingDescriptions[key],
			currentValue: key === "starship" ? config.colorSources.starship : config.colorSources.editor,
			values: colorSourceValues,
		}));
	}

	if (section === "features") {
		const items: SettingItem[] = (Object.keys(featureSettingLabels) as FeatureSettingId[]).map(
			(key) => ({
				id: key,
				label: featureSettingLabels[key],
				description: featureSettingDescriptions[key],
				currentValue: featureValue(config.features[key]),
				values: featureStateValues,
			}),
		);
		items.push({
			id: "mouse",
			label: "Mouse features",
			description:
				"Wheel routing, click-to-expand tool boxes, path-aware word selection, and Starline's own copy behaviour.",
			currentValue: featureValue(config.mouse.enabled),
			values: featureStateValues,
		});
		if (config.mouse.enabled) {
			items.push({
				id: "mouseWheelRouting",
				label: "Wheel routing",
				description:
					"Scroll transcript with mouse wheel. Breaks native terminal selection and tmux scrollback.",
				currentValue: featureValue(config.mouse.wheelRouting),
				values: featureStateValues,
			});
			items.push({
				id: "mouseCopyNotice",
				label: "Copy notice",
				description: "Show a 'Copied to clipboard' message for a copy Starline performs.",
				currentValue: featureValue(config.mouse.copyNotice),
				values: featureStateValues,
			});
		}
		return items;
	}

	if (section === "layout") {
		return [
			{
				id: "contextStyle",
				label: "Context style",
				description: "Render context as text, a gauge bar, or both.",
				currentValue: config.contextStyle,
				values: contextStyleValues,
			},
			{
				id: "pathDisplay",
				label: "Path display",
				description: "Show cwd as basename or full path (home contracted to ~).",
				currentValue: config.pathDisplay.mode,
				values: pathDisplayModeValues,
			},
			{
				id: "pathDepth",
				label: "Path depth",
				description:
					"In full mode, trailing directories to show (0 = all, max 5). Ignored for basename.",
				currentValue: String(config.pathDisplay.depth),
				values: [...pathDepthValues],
			},
			{
				id: "branchLength",
				label: "Branch length",
				description: "Show the full branch name or truncate it to a preset visible width.",
				currentValue: String(config.git.branch.maxLength),
				values: branchLengthValues(config.git.branch.maxLength),
			},
			{
				id: "iconMode",
				label: "Icon mode",
				description: "auto/nerd use Nerd Font glyphs; ascii uses plain fallbacks.",
				currentValue: config.icons.mode,
				values: iconModeValues,
			},
		];
	}

	if (section === "pills") {
		const segments = config.pill.segments;
		const row = (name: string, label: string): SettingItem => {
			const position = pillSegmentPosition(segments, name);
			const onBar = position > 0;
			const values = pillSegmentValues(segments.length, onBar);
			return {
				id: pillSegmentSettingId(name),
				label,
				description: `Position in the bar (1 is leftmost). Space cycles off → 1…${values.length - 1}.`,
				currentValue: onBar ? String(position) : "off",
				values,
			};
		};
		const items = PILL_SEGMENT_NAMES.map((name) => row(name, pillSegmentLabel(name)));
		const statusKeys = [...activeStatuses.keys()].sort();
		for (const key of statusKeys) {
			items.push(row(`${EXTENSION_STATUS_PREFIX}${key}`, key));
		}
		return items;
	}

	const statuses = Array.from(activeStatuses.entries()).sort(([a], [b]) =>
		a < b ? -1 : a > b ? 1 : 0,
	);
	if (statuses.length === 0) {
		return [
			{
				id: "noThirdPartyStatuses",
				label: "No active statuses",
				description: "This tab only lists statuses currently published through ctx.ui.setStatus().",
				currentValue: "—",
			},
		];
	}

	return statuses.flatMap(([key, value]) => {
		const sanitizedText = sanitizeExtensionStatusText(value);
		const statusLine = sanitizedText ? `Current status: ${sanitizedText}` : undefined;
		const clickLine = clickDescription(config, key);
		const description = [statusLine, clickLine].filter(Boolean).join(" · ") || undefined;
		return [
			{
				id: thirdPartyStatusSettingId(key, "placement"),
				label: `${key} placement`,
				description,
				currentValue: getExtensionStatusPlacement(config, key),
				values: extensionStatusPlacementValues,
			},
			{
				id: thirdPartyStatusSettingId(key, "colorMode"),
				label: `${key} color`,
				description,
				currentValue: getExtensionStatusColorMode(config, key),
				values: extensionStatusColorModeValues,
			},
		];
	});
}

export function nextSection(section: SettingsSection): SettingsSection {
	const currentIndex = settingsSections.indexOf(section);
	return settingsSections[(currentIndex + 1) % settingsSections.length] ?? "coloring";
}

export function previousSection(section: SettingsSection): SettingsSection {
	const currentIndex = settingsSections.indexOf(section);
	return (
		settingsSections[(currentIndex - 1 + settingsSections.length) % settingsSections.length] ??
		"coloring"
	);
}

export function formatSectionTabs(
	activeSection: SettingsSection,
	theme: ExtensionContext["ui"]["theme"],
): string {
	const rendered = settingsSections.map((section) => {
		const label = sectionLabels[section];
		return section === activeSection ? theme.bold(label) : safeThemeFg(theme, "muted", label);
	});
	return `  ${rendered.join(safeThemeFg(theme, "muted", " / "))}`;
}

/** The fixed part of Pi's key hint under a settings list; the keys around it vary. */
const PI_HINT_JOINT = " to change · ";

/**
 * Adds the section keys to Pi's own key hint under the list.
 *
 * Pi builds that hint from the user's keybindings (`<confirm>/space to change ·
 * <cancel> to cancel`), so the key names can be anything; only the ` to change · `
 * joint is fixed. The section keys go in right after it, inside Pi's styling, and
 * Pi's keys stay as Pi printed them.
 */
export function withSectionFooter(lines: readonly string[]): string[] {
	const next = [...lines];
	for (let index = next.length - 1; index >= 0; index -= 1) {
		const line = next[index];
		if (line?.includes(PI_HINT_JOINT)) {
			next[index] = line.replace(PI_HINT_JOINT, `${PI_HINT_JOINT}tab/shift+tab to switch sections · `);
			break;
		}
	}
	return next;
}
