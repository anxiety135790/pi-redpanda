import type { Theme } from "@earendil-works/pi-coding-agent";
import * as piCodingAgentRuntime from "@earendil-works/pi-coding-agent";
import type { PolishedTuiConfig } from "./config";
import { installPrototypePatch } from "./prototype-patch-registry";
import { EDITOR_BORDER_STYLE, renderChromeBorder, renderEditorBorder } from "./style";

/**
 * Named imports of these classes are a link-time error on hosts that bundle an
 * older pi-coding-agent (omp's legacy bundle), aborting the extension. Read them
 * off the namespace and skip the patch when a host does not ship them.
 */
const piCodingAgentExports = piCodingAgentRuntime as unknown as Record<string, unknown>;
function exportedClass(name: string): { prototype: unknown } | undefined {
	const value = piCodingAgentExports[name];
	return typeof value === "function" ? (value as { prototype: unknown }) : undefined;
}
const ModelSelectorComponent = exportedClass("ModelSelectorComponent");
const SettingsSelectorComponent = exportedClass("SettingsSelectorComponent");

type PatchableSelectorPrototype = {
	render: (width: number) => string[];
};

type Cleanup = () => void;

function stripAnsi(text: string): string {
	return text.replaceAll(/\x1b\[[0-9;]*m/g, "");
}

function isHorizontalBorderLine(line: string): boolean {
	return /^─+$/.test(stripAnsi(line));
}

function renderBorderLine(
	width: number,
	theme: Theme | undefined,
	config: PolishedTuiConfig | undefined,
): string {
	const text = "─".repeat(Math.max(1, width));
	if (theme && config) {
		return renderChromeBorder(theme, config.colorSources.editor, EDITOR_BORDER_STYLE, text);
	}
	return renderEditorBorder(text);
}

export function patchSelectorBorderStyle(
	prototype: PatchableSelectorPrototype,
	getTheme?: () => Theme | undefined,
	getConfig?: () => PolishedTuiConfig,
): Cleanup {
	return installPrototypePatch(
		prototype,
		"render",
		"selector-border-render",
		({ predecessor, receiver, args }) => {
			const lines = Reflect.apply(predecessor, receiver, args) as string[];
			const width = args[0];
			if (lines.length === 0 || typeof width !== "number" || width <= 0) return lines;

			return lines.map((line, index) => {
				if (index !== 0 && index !== lines.length - 1) return line;
				if (!isHorizontalBorderLine(line)) return line;
				return renderBorderLine(width, getTheme?.(), getConfig?.());
			});
		},
	);
}

export function installSelectorBorderStyle(
	getTheme?: () => Theme | undefined,
	getConfig?: () => PolishedTuiConfig,
): Cleanup {
	const cleanups: Cleanup[] = [];
	for (const component of [ModelSelectorComponent, SettingsSelectorComponent]) {
		if (!component) continue;
		cleanups.push(
			patchSelectorBorderStyle(
				component.prototype as unknown as PatchableSelectorPrototype,
				getTheme,
				getConfig,
			),
		);
	}
	return () => {
		for (const cleanup of cleanups) cleanup();
	};
}
