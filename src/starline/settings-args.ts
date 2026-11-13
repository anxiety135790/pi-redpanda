import type { AutocompleteItem } from "@earendil-works/pi-tui";
import type { PolishedTuiConfig, UiFeaturesConfig } from "./config";

export type FeatureSettingId = keyof UiFeaturesConfig;
export type FeatureState = "enabled" | "disabled";

export const featureStateValues: FeatureState[] = ["enabled", "disabled"];

export const featureSettingLabels: Record<FeatureSettingId, string> = {
	editor: "Editor",
	statusLine: "Status line",
	copyFriendly: "Copy-friendly mode",
	rainbow: "Rainbow theme",
};

export const featureSettingDescriptions: Record<FeatureSettingId, string> = {
	editor: "Enable or disable Starline's custom editor and selector borders.",
	statusLine: "Enable or disable Starline's custom footer/status line.",
	copyFriendly:
		"Hide editor and previous-message rail glyphs for cleaner native terminal selection.",
	rainbow:
		"Paint the editor border/prompt and the startup header with a rainbow gradient. Stored in starline.json.",
};

export const directCommandSuggestions = [
	"editor enable",
	"editor disable",
	"editor toggle",
	"statusline enable",
	"statusline disable",
	"statusline toggle",
	"copy-friendly enable",
	"copy-friendly disable",
	"copy-friendly toggle",
	"mouse enable",
	"mouse disable",
	"mouse toggle",
	"queue",
	"subagents",
	"thinking",
];

export function usageText(): string {
	return "Usage: /starline [editor|statusline|copy-friendly|rainbow] [enable|disable|toggle], or /starline queue";
}

export function featureValue(enabled: boolean): FeatureState {
	return enabled ? "enabled" : "disabled";
}

export function featurePatch(id: FeatureSettingId, value: FeatureState): Partial<UiFeaturesConfig> {
	return { [id]: value === "enabled" } as Partial<UiFeaturesConfig>;
}

export function isFeatureSettingId(value: string): value is FeatureSettingId {
	return (
		value === "editor" ||
		value === "statusLine" ||
		value === "copyFriendly" ||
		value === "rainbow"
	);
}

export function isFeatureState(value: string): value is FeatureState {
	return value === "enabled" || value === "disabled";
}

export function featureNotification(
	feature: FeatureSettingId,
	value: FeatureState,
	result: { applied: boolean; reason?: string },
): string {
	const base = `${featureSettingLabels[feature]}: ${value}`;
	return result.applied ? base : `${base} (${result.reason ?? "reload Pi to apply this change"})`;
}

export function parseDirectFeatureCommand(
	args: string,
	config: PolishedTuiConfig,
): { feature: FeatureSettingId; enabled: boolean } | undefined {
	const normalized = args.trim().toLowerCase().replaceAll(/[_-]+/g, " ");
	if (!normalized) return undefined;

	const words = normalized.split(/\s+/g).filter(Boolean);
	const hasWord = (value: string) => words.includes(value);
	const feature = hasWord("editor")
		? "editor"
		: hasWord("footer") || hasWord("statusline") || hasWord("status")
			? "statusLine"
			: hasWord("copyfriendly") || hasWord("copy")
				? "copyFriendly"
				: hasWord("rainbow")
					? "rainbow"
					: undefined;
	const action = hasWord("toggle")
		? "toggle"
		: hasWord("enable") || hasWord("enabled") || hasWord("on")
			? "enable"
			: hasWord("disable") || hasWord("disabled") || hasWord("off")
				? "disable"
				: undefined;

	if (!feature || !action) return undefined;

	return {
		feature,
		enabled: action === "toggle" ? !config.features[feature] : action === "enable",
	};
}

export function parseMouseCommand(
	args: string,
	config: PolishedTuiConfig,
): { enabled: boolean } | undefined {
	const normalized = args.trim().toLowerCase().replaceAll(/[_-]+/g, " ");
	if (!normalized) return undefined;

	const words = normalized.split(/\s+/g).filter(Boolean);
	const hasWord = (value: string) => words.includes(value);
	if (!hasWord("mouse")) return undefined;

	const action = hasWord("toggle")
		? "toggle"
		: hasWord("enable") || hasWord("enabled") || hasWord("on")
			? "enable"
			: hasWord("disable") || hasWord("disabled") || hasWord("off")
				? "disable"
				: undefined;
	if (!action) return undefined;

	return {
		enabled: action === "toggle" ? !config.mouse.enabled : action === "enable",
	};
}

export function argumentCompletions(prefix: string): AutocompleteItem[] | null {
	const trimmedPrefix = prefix.trimStart().toLowerCase();
	const items = directCommandSuggestions.map((value) => ({ value, label: value }));
	const matches = items.filter((item) => item.value.startsWith(trimmedPrefix));
	return matches.length > 0 ? matches : null;
}
