import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	type AutocompleteProvider,
	type Component,
	type EditorComponent,
	truncateToWidth,
	visibleWidth,
} from "@earendil-works/pi-tui";
import type { PolishedTuiConfig } from "./config";
import { applyEditorCursorStyleToLines } from "./editor-cursor";
import { activeSelectionHintText, externalEditorHintText } from "./mouse";
import { composeHints } from "./mouse/hint";
import { pasteExpandHintText } from "./paste-collapse";
import { paintRainbow } from "./rainbow";
import { isRainbowMode } from "./rainbow-state";
import {
	EDITOR_ACCENT_FALLBACK,
	EDITOR_BORDER_FALLBACK,
	renderStyleForSourceOrFallback,
	safeThemeFg,
} from "./style";

export const SPLIT_POLISHED_FRAME: unique symbol = Symbol.for("pi-starline.polished-frame");

export type PolishedFrameSplit = {
	editorLines: string[];
	trailingLines: string[];
};

/** What one render drew, kept so a wrapper can take the frame apart again. */
export type DrawnFrame = PolishedFrameSplit & {
	/** The array `render` returned; a wrapper hands back this exact one. */
	lines: string[];
	/** Blank rows `editorMinRows` added below the text. */
	fillerRows: number;
};

export type AutocompleteEditorInternals = {
	autocompleteList?: Pick<Component, "render">;
	isShowingAutocomplete?: () => boolean;
};

export type WrappedEditor = EditorComponent &
	AutocompleteEditorInternals & {
		focused?: boolean;
		onEscape?: () => void;
		onCtrlD?: () => void;
		onPasteImage?: () => void;
		onExtensionShortcut?: (data: string) => boolean;
		actionHandlers?: Map<unknown, () => void>;
		wantsKeyRelease?: boolean;
		disableSubmit?: boolean;
		getLines?: () => string[];
		getCursor?: () => unknown;
		getMode?: () => unknown;
		getPaddingX?: () => number;
		getAutocompleteMaxVisible?: () => number;
		addToHistory?: (text: string) => void;
		getExpandedText?: () => string;
		insertTextAtCursor?: (text: string) => void;
		setAutocompleteProvider?: (provider: AutocompleteProvider) => void;
		setPaddingX?: (padding: number) => void;
		setAutocompleteMaxVisible?: (maxVisible: number) => void;
		[SPLIT_POLISHED_FRAME]?: (lines: readonly string[]) => PolishedFrameSplit | undefined;
	};

export type PolishedFrameOptions = {
	width: number;
	baseRendered: readonly string[];
	autocompleteSource: AutocompleteEditorInternals;
	uiTheme: Theme;
	config: PolishedTuiConfig;
	/** A wrapped base editor's mode (`INSERT`, `NORMAL`, …), when it has one. */
	vimStatus?: string;
	/** Pi's status text for the top rule (retry, compaction, …). */
	borderStatus?: string;
	/** Draft lines scrolled out of view above / below, for Pi's `↑ N more` cue. */
	scrollTop?: number;
	scrollBottom?: number;
	/**
	 * Pi's border painter for the current draft: bash mode and the thinking level
	 * both arrive through it. Starline redraws the frame, so it has to paint
	 * through this or the box stops telling the user which mode they are in.
	 */
	modeBorder?: (text: string) => string;
	/** Reports what the frame drew: `handleMouse` bounds clicks by it, a wrapper splits by it. */
	onFrame?: (frame: Omit<DrawnFrame, "lines">) => void;
	splitBaseFrame?: (lines: readonly string[]) => PolishedFrameSplit | undefined;
};

export function clampRenderedLines(lines: readonly string[], width: number): string[] {
	if (width <= 0) return [];
	return lines.map((line) => truncateToWidth(line, width, ""));
}

export function fillLine(content: string, width: number): string {
	const truncated = truncateToWidth(content, Math.max(0, width), "");
	const pad = " ".repeat(Math.max(0, width - visibleWidth(truncated)));
	return `${truncated}${pad}`;
}

export function copyFriendlyPrompt(config: PolishedTuiConfig, uiTheme: Theme, reset: string): string {
	const promptIcon = config.icons.editorPrompt;
	if (!promptIcon) return "";
	const rendered = isRainbowMode()
		? paintRainbow(uiTheme, promptIcon)
		: renderStyleForSourceOrFallback(
				uiTheme,
				config.colorSources.editor,
				config.colors.editorPrompt ?? config.colors.editorAccent,
				EDITOR_ACCENT_FALLBACK,
				promptIcon,
		  );
	return `${rendered}${reset} `;
}

export function getEditorChromeWidths(config: PolishedTuiConfig, uiTheme: Theme, reset: string) {
	const prompt = copyFriendlyPrompt(config, uiTheme, reset);
	const rail = config.features.copyFriendly
		? ""
		: `${renderStyleForSourceOrFallback(
				uiTheme,
				config.colorSources.editor,
				config.colors.editorAccent,
				EDITOR_ACCENT_FALLBACK,
				config.icons.rail,
			)}${reset} `;
	return {
		prompt,
		promptWidth: visibleWidth(prompt),
		rail,
		railWidth: config.features.copyFriendly ? visibleWidth(prompt) : visibleWidth(rail),
	};
}

/**
 * The status text on the right end of the top rule: vim mode, followed by the
 * selection hint or external editor hint.
 *
 * Keeping it on the rule avoids having to introduce a footer row and make the editor
 * row taller than Pi's even with nothing to say. The top rule is there anyway,
 * and nothing else claims its right end — Pi's status text starts at the left,
 * the scroll cue is centred — so the box stays the height of its text.
 */
export function composeTopRightStatus(vimStatus: string | undefined, uiTheme: Theme): string | undefined {
	const hint = composeHints(
		pasteExpandHintText(),
		activeSelectionHintText() ?? externalEditorHintText(),
	);
	const styled = hint ? safeThemeFg(uiTheme, "muted", hint) : undefined;
	const parts = [vimStatus, styled].filter((part): part is string => Boolean(part));
	return parts.length > 0 ? parts.join(" ⋅ ") : undefined;
}

export function plainRenderedText(line: string): string {
	return line
		.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
		.replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, "")
		.replace(/\[\/?[^\]]+\]/g, "");
}

/**
 * A frame rule, possibly with text riding on it (`── ⠋ Retrying ──── hint ──`):
 * it starts and ends with rule glyphs. Rail rows start with the rail and
 * autocomplete rows with text, so neither matches.
 */
export function isHorizontalBorder(line: string): boolean {
	const plain = plainRenderedText(line).trim();
	return plain.length > 1 && plain.startsWith("─") && plain.endsWith("─");
}

/**
 * Take a Starline frame apart from its lines alone. Only the fallback for
 * `splitPolishedFrame` — an editor normally answers from what it drew — so it
 * cannot tell `editorMinRows` filler from blank draft lines and keeps both.
 */
export function unwrapPolishedFrameOnly(
	lines: string[],
	config: PolishedTuiConfig,
	uiTheme: Theme,
): string[] | undefined {
	const padY = config.editorPaddingY > 0 ? 1 : 0;
	if (
		lines.length < 3 + 2 * padY ||
		!isHorizontalBorder(lines[0] ?? "") ||
		!isHorizontalBorder(lines.at(-1) ?? "")
	)
		return undefined;

	const interior = lines.slice(1, -1);
	const isBlank = (line: string | undefined) => plainRenderedText(line ?? "").trim() === "";

	if (config.features.copyFriendly) {
		if (padY > 0 && (!isBlank(interior[0]) || !isBlank(interior.at(-1)))) return undefined;
		const { prompt, promptWidth } = getEditorChromeWidths(config, uiTheme, "\x1b[0m");
		const continuation = " ".repeat(promptWidth);
		const content = interior.slice(padY, interior.length - padY);
		const unwrapped: string[] = [];
		for (let index = 0; index < content.length; index++) {
			const prefix = index === 0 ? prompt : continuation;
			const line = content[index] ?? "";
			if (prefix && !line.startsWith(prefix)) return undefined;
			unwrapped.push(prefix ? line.slice(prefix.length) : line);
		}
		return unwrapped;
	}

	const { rail } = getEditorChromeWidths(config, uiTheme, "\x1b[0m");
	if (!rail || interior.some((line) => !line.startsWith(rail))) return undefined;
	const unrailed = interior.map((line) => line.slice(rail.length));
	if (padY > 0 && (!isBlank(unrailed[0]) || !isBlank(unrailed.at(-1)))) return undefined;
	return unrailed.slice(padY, unrailed.length - padY);
}

export function splitPolishedFrame(
	lines: string[],
	config: PolishedTuiConfig,
	uiTheme: Theme,
): PolishedFrameSplit | undefined {
	if (!isHorizontalBorder(lines[0] ?? "")) return undefined;
	for (let bottomIndex = lines.length - 1; bottomIndex >= 2; bottomIndex--) {
		if (!isHorizontalBorder(lines[bottomIndex] ?? "")) continue;
		const editorLines = unwrapPolishedFrameOnly(lines.slice(0, bottomIndex + 1), config, uiTheme);
		if (editorLines) {
			return { editorLines, trailingLines: lines.slice(bottomIndex + 1) };
		}
	}
	return undefined;
}

export function splitDrawnFrame(
	drawn: DrawnFrame | undefined,
	lines: string[],
	config: PolishedTuiConfig,
	uiTheme: Theme,
): PolishedFrameSplit | undefined {
	if (drawn && drawn.lines === lines) {
		return { editorLines: drawn.editorLines, trailingLines: drawn.trailingLines };
	}
	return splitPolishedFrame(lines, config, uiTheme);
}

export function vimModeColor(mode: string): string {
	switch (mode.toLowerCase()) {
		case "insert":
			return "success";
		case "normal":
			return "accent";
		case "ex":
			return "warning";
		case "replace":
			return "error";
		case "visual":
			return "syntaxKeyword";
		default:
			return "muted";
	}
}

export function composeBorderLine(
	width: number,
	parts: { status?: string; scroll?: string; right?: string },
	border: (text: string) => string,
): string {
	const rule = (count: number) => border("─".repeat(Math.max(0, count)));
	if (width <= 0) return rule(width);

	const status = parts.status ? truncateToWidth(parts.status, Math.max(1, width - 5), "") : "";
	const statusWidth = visibleWidth(status);
	const leftWidth = statusWidth > 0 ? statusWidth + 4 : 0;

	const rightRoom = width - leftWidth - 1 - 4;
	const right = parts.right && rightRoom >= 1 ? truncateToWidth(parts.right, rightRoom, "") : "";
	const rightTextWidth = visibleWidth(right);
	const rightWidth = rightTextWidth > 0 ? rightTextWidth + 4 : 0;

	const label = parts.scroll ? ` ${parts.scroll} ` : "";
	const labelWidth = visibleWidth(label);
	const labelStart = labelWidth > 0 ? Math.floor((width - labelWidth) / 2) : -1;
	const centred =
		labelWidth > 0 &&
		labelStart >= leftWidth + 1 &&
		labelStart + labelWidth <= width - rightWidth - 1;
	const rightAligned =
		labelWidth > 0 && !centred && leftWidth === 0 && rightWidth === 0 && labelWidth + 2 <= width;

	let out = statusWidth > 0 ? `${border("── ")}${status}${border(" ")}` : "";
	let cursor = leftWidth;
	const end = width - rightWidth;
	if (centred) {
		out += rule(labelStart - cursor) + border(label);
		cursor = labelStart + labelWidth;
	} else if (rightAligned) {
		out += rule(width - labelWidth) + border(label);
		cursor = width;
	}
	out += rule(end - cursor);
	return rightWidth > 0 ? `${out}${border(" ")}${right}${border(" ──")}` : out;
}

export function scrollLabel(direction: "↑" | "↓", count: number | undefined): string | undefined {
	return count && count > 0 ? `${direction} ${count} more` : undefined;
}

export function readScrollCount(line: string | undefined, direction: "↑" | "↓"): number {
	if (!line) return 0;
	const match = new RegExp(`${direction}\\s+(\\d+)\\s+more`).exec(plainRenderedText(line));
	return match ? Number(match[1]) : 0;
}

export type FrameMouseEvent = {
	x: number;
	y: number;
	width: number;
};

export function translateEditorMouse<Event extends FrameMouseEvent>(
	event: Event,
	geometry: { railWidth: number; padTop: number; editorLineCount: number; fillerRows?: number },
): Event | undefined {
	const { railWidth, padTop, editorLineCount, fillerRows = 0 } = geometry;
	if (editorLineCount <= 0) return undefined;
	const row = event.y - padTop;
	if (!Number.isFinite(row) || row < 1 || row > editorLineCount + fillerRows) return undefined;
	const width = Math.max(1, event.width - railWidth);
	const filler = row > editorLineCount;
	return {
		...event,
		x: filler ? width - 1 : event.x - railWidth,
		y: filler ? editorLineCount : row,
		width,
	};
}

export function readVimStatus(editor: WrappedEditor, uiTheme: Theme): string | undefined {
	const mode = editor.getMode?.();
	if (typeof mode !== "string") return undefined;
	const normalized = mode.trim();
	if (!normalized) return undefined;
	const label = `${normalized.toUpperCase()} `;
	return safeThemeFg(uiTheme, vimModeColor(normalized), label);
}

export function paintsBashMode(theme: Theme, painter: (text: string) => string): boolean {
	const bash = (theme as { getBashModeBorderColor?: () => (text: string) => string })
		.getBashModeBorderColor;
	if (typeof bash !== "function") return false;
	try {
		return painter("\u0000") === bash.call(theme)("\u0000");
	} catch {
		return false;
	}
}

export function renderPolishedFrame({
	width,
	baseRendered,
	autocompleteSource,
	uiTheme,
	config,
	vimStatus,
	borderStatus,
	scrollTop,
	scrollBottom,
	modeBorder,
	onFrame,
	splitBaseFrame,
}: PolishedFrameOptions): string[] {
	if (width <= 2) return clampRenderedLines(baseRendered, width);

	const reset = "\x1b[0m";
	const colorSource = config.colorSources.editor;
	const { prompt, promptWidth, rail, railWidth } = getEditorChromeWidths(config, uiTheme, reset);
	const innerWidth = Math.max(0, width - railWidth);
	const copyFriendlyContinuation = " ".repeat(promptWidth);
	const isShowingAutocomplete =
		typeof autocompleteSource.isShowingAutocomplete === "function"
			? Boolean(autocompleteSource.isShowingAutocomplete())
			: false;

	if (baseRendered.length < 2) return clampRenderedLines(baseRendered, width);

	const ownedFrame = splitBaseFrame?.(baseRendered);
	const { autocompleteList } = autocompleteSource;
	const autocompleteCount =
		!ownedFrame && isShowingAutocomplete && typeof autocompleteList?.render === "function"
			? autocompleteList.render(innerWidth).length
			: 0;
	const editorFrame =
		!ownedFrame && autocompleteCount > 0 && autocompleteCount < baseRendered.length
			? baseRendered.slice(0, -autocompleteCount)
			: baseRendered;
	const autocompleteLines = ownedFrame
		? ownedFrame.trailingLines
		: autocompleteCount > 0 && autocompleteCount < baseRendered.length
			? baseRendered.slice(-autocompleteCount)
			: [];
	if (editorFrame.length < 2) return clampRenderedLines(baseRendered, width);

	const editorLines = applyEditorCursorStyleToLines(
		ownedFrame?.editorLines ?? editorFrame.slice(1, -1),
		config.editorCursor,
	);
	const fillerRows = Math.max(0, config.editorMinRows - editorLines.length);
	onFrame?.({ editorLines, trailingLines: autocompleteLines, fillerRows });

	const bashBorder =
		config.colors.editorBorder === undefined &&
		modeBorder !== undefined &&
		paintsBashMode(uiTheme, modeBorder)
			? modeBorder
			: undefined;
	const borderPaint = (text: string) =>
		bashBorder
			? bashBorder(text)
			: isRainbowMode()
				? paintRainbow(uiTheme, text)
				: renderStyleForSourceOrFallback(
						uiTheme,
						colorSource,
						config.colors.editorBorder,
						EDITOR_BORDER_FALLBACK,
						text,
				  );
	const top = composeBorderLine(
		width,
		{
			status: borderStatus,
			scroll: scrollLabel("↑", scrollTop),
			right: composeTopRightStatus(vimStatus, uiTheme),
		},
		borderPaint,
	);
	const bottom = composeBorderLine(width, { scroll: scrollLabel("↓", scrollBottom) }, borderPaint);
	const padRows = config.editorPaddingY > 0 ? [""] : [];
	const fillRows = Array.from({ length: fillerRows }, () => "");
	const renderedLines = config.features.copyFriendly
		? [
				top,
				...padRows,
				...editorLines.map(
					(line, index) =>
						`${index === 0 ? prompt : copyFriendlyContinuation}${fillLine(line, innerWidth)}`,
				),
				...fillRows,
				...padRows,
				bottom,
				...autocompleteLines,
			]
		: [
				top,
				...[...padRows, ...editorLines, ...fillRows, ...padRows].map(
					(line) => `${rail}${fillLine(line, innerWidth)}`,
				),
				bottom,
				...autocompleteLines,
			];

	return clampRenderedLines(renderedLines, width);
}
