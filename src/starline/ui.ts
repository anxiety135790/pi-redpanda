import { CustomEditor, type KeybindingsManager, type Theme } from "@earendil-works/pi-coding-agent";
import type {
	AutocompleteProvider,
	EditorComponent,
	EditorTheme,
	TUI,
	TuiMouseEvent,
	TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import type { PolishedTuiConfig } from "./config";
import {
	type AutocompleteEditorInternals,
	clampRenderedLines,
	type DrawnFrame,
	type FrameMouseEvent,
	getEditorChromeWidths,
	type PolishedFrameSplit,
	readScrollCount,
	readVimStatus,
	renderPolishedFrame,
	SPLIT_POLISHED_FRAME,
	splitDrawnFrame,
	translateEditorMouse,
	type WrappedEditor,
} from "./editor-frame";
import { safeThemeFg } from "./style";
import {
	setWorkingIndicator,
	type WorkingIndicator,
	workingStatusForBorder,
} from "./working-indicator";

export type { FrameMouseEvent, PolishedFrameSplit, DrawnFrame, WrappedEditor };
export { SPLIT_POLISHED_FRAME, translateEditorMouse, renderPolishedFrame };

/**
 * Pi's own click handling, resolved once at load.
 *
 * `Editor.handleMouse` only exists from pi-tui 1.4. The peer floor is older, so
 * the lookup is a plain property read that stays undefined on those builds rather
 * than a call the type system assumes is there.
 */
const baseHandleMouse = (
	CustomEditor.prototype as {
		handleMouse?: (this: unknown, event: TuiMouseEvent) => TuiMouseEventResult | undefined;
	}
).handleMouse;

export class PolishedEditor extends CustomEditor {
	private readonly getConfig: () => PolishedTuiConfig;
	private readonly uiTheme: Theme;
	/** The last frame drawn: bounds what `handleMouse` translates, and answers a wrapper's split. */
	private lastFrame: DrawnFrame | undefined;
	/**
	 * Pi only routes a status to the editor when it advertises this flag, and stops
	 * drawing its own row above the editor. Starline wants that deal so the plain
	 * spinner can sit in the model pill; see `working-indicator.ts`. The base class
	 * never sees the indicator (starline does not forward it), so the border it
	 * would draw stays a plain rule and this frame stays the only one.
	 */
	readonly embedWorkingStatus = true;

	constructor(
		tui: TUI,
		theme: EditorTheme,
		keybindings: KeybindingsManager,
		uiTheme: Theme,
		getConfig: () => PolishedTuiConfig,
	) {
		super(tui, theme, keybindings, { paddingX: 0 });
		this.borderColor = (text: string) => safeThemeFg(uiTheme, "border", text);
		this.uiTheme = uiTheme;
		this.getConfig = getConfig;
	}

	render(width: number): string[] {
		if (width <= 2) {
			return clampRenderedLines(super.render(width), width);
		}

		const config = this.getConfig();
		const { railWidth } = getEditorChromeWidths(config, this.uiTheme, "\x1b[0m");
		const innerWidth = Math.max(0, width - railWidth);
		const rendered = super.render(innerWidth);
		let drawn: Omit<DrawnFrame, "lines"> | undefined;
		const result = renderPolishedFrame({
			width,
			baseRendered: rendered,
			autocompleteSource: this as unknown as AutocompleteEditorInternals,
			uiTheme: this.uiTheme,
			config,
			borderStatus: workingStatusForBorder(config, Math.max(1, width - 5), { uiTheme: this.uiTheme }),
			modeBorder: this.borderColor?.bind(this),
			// Pi paints the draft's scroll position into the borders it draws, and both
			// of those lines are dropped when Starline redraws the frame, so the counts
			// are read back out of them here. Works whether the base inlines the cue
			// (Pi 0.84) or routes it through renderTopBorder (Pi 1.4+).
			scrollTop: readScrollCount(rendered[0], "↑"),
			scrollBottom: readScrollCount(rendered.at(-1), "↓"),
			onFrame: (frame) => {
				drawn = frame;
			},
		});
		this.lastFrame = drawn && { ...drawn, lines: result };
		return result;
	}

	/**
	 * Pi 1.4 turns a click into a caret move itself (`Editor.handleMouse`), counting
	 * rows from its own frame. Starline's frame is not that frame, so the press is
	 * translated back before Pi sees it — grapheme-accurate columns, autocomplete
	 * clicks and focus then come from Pi rather than from a patched press handler.
	 */
	override handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		if (typeof baseHandleMouse !== "function") return undefined;
		const config = this.getConfig();
		const { railWidth } = getEditorChromeWidths(config, this.uiTheme, "\x1b[0m");
		const translated = translateEditorMouse(event, {
			railWidth,
			padTop: config.editorPaddingY > 0 ? 1 : 0,
			editorLineCount: this.lastFrame?.editorLines.length ?? 0,
			fillerRows: this.lastFrame?.fillerRows ?? 0,
		});
		if (!translated) return undefined;
		return baseHandleMouse.call(this, translated);
	}

	setWorkingStatusIndicator(indicator: WorkingIndicator | undefined): void {
		setWorkingIndicator(indicator);
	}

	[SPLIT_POLISHED_FRAME](lines: string[]): PolishedFrameSplit | undefined {
		return splitDrawnFrame(this.lastFrame, lines, this.getConfig(), this.uiTheme);
	}
}

export class WrappedPolishedEditor implements EditorComponent {
	/**
	 * Same contract as `PolishedEditor`: see the note there. The wrapper is what Pi
	 * mounts, so the wrapper is what has to advertise it.
	 */
	readonly embedWorkingStatus = true;

	constructor(
		private readonly base: WrappedEditor,
		private readonly uiTheme: Theme,
		private readonly getConfig: () => PolishedTuiConfig,
	) {}

	private lastFrame: DrawnFrame | undefined;

	get focused(): boolean {
		return Boolean(this.base.focused);
	}
	set focused(value: boolean) {
		this.base.focused = value;
	}

	get borderColor(): ((str: string) => string) | undefined {
		return this.base.borderColor;
	}
	set borderColor(value: ((str: string) => string) | undefined) {
		this.base.borderColor = value;
	}

	get onSubmit(): ((text: string) => void) | undefined {
		return this.base.onSubmit;
	}
	set onSubmit(value: ((text: string) => void) | undefined) {
		this.base.onSubmit = value;
	}

	get onChange(): ((text: string) => void) | undefined {
		return this.base.onChange;
	}
	set onChange(value: ((text: string) => void) | undefined) {
		this.base.onChange = value;
	}

	get onEscape(): (() => void) | undefined {
		return this.base.onEscape;
	}
	set onEscape(value: (() => void) | undefined) {
		this.base.onEscape = value;
	}

	get onCtrlD(): (() => void) | undefined {
		return this.base.onCtrlD;
	}
	set onCtrlD(value: (() => void) | undefined) {
		this.base.onCtrlD = value;
	}

	get onPasteImage(): (() => void) | undefined {
		return this.base.onPasteImage;
	}
	set onPasteImage(value: (() => void) | undefined) {
		this.base.onPasteImage = value;
	}

	get onExtensionShortcut(): ((data: string) => boolean) | undefined {
		return this.base.onExtensionShortcut;
	}
	set onExtensionShortcut(value: ((data: string) => boolean) | undefined) {
		this.base.onExtensionShortcut = value;
	}

	get actionHandlers(): Map<unknown, () => void> | undefined {
		return this.base.actionHandlers;
	}
	set actionHandlers(value: Map<unknown, () => void> | undefined) {
		this.base.actionHandlers = value;
	}

	get wantsKeyRelease(): boolean | undefined {
		return this.base.wantsKeyRelease;
	}
	set wantsKeyRelease(value: boolean | undefined) {
		this.base.wantsKeyRelease = value;
	}

	get disableSubmit(): boolean | undefined {
		return this.base.disableSubmit;
	}
	set disableSubmit(value: boolean | undefined) {
		this.base.disableSubmit = value;
	}

	render(width: number): string[] {
		if (width <= 2) return clampRenderedLines(this.base.render(width), width);

		const config = this.getConfig();
		const { railWidth } = getEditorChromeWidths(config, this.uiTheme, "\x1b[0m");
		const innerWidth = Math.max(0, width - railWidth);
		const rendered = this.base.render(innerWidth);
		let drawn: Omit<DrawnFrame, "lines"> | undefined;
		const result = renderPolishedFrame({
			width,
			baseRendered: rendered,
			autocompleteSource: this.base,
			uiTheme: this.uiTheme,
			config,
			vimStatus: readVimStatus(this.base, this.uiTheme),
			borderStatus: workingStatusForBorder(config, Math.max(1, width - 5), { uiTheme: this.uiTheme }),
			modeBorder: this.base.borderColor?.bind(this.base),
			// The base's frame lines are dropped, so its scroll cues are read back
			// from them and redrawn by Starline's own borders.
			scrollTop: readScrollCount(rendered[0], "↑"),
			scrollBottom: readScrollCount(rendered.at(-1), "↓"),
			splitBaseFrame: this.base[SPLIT_POLISHED_FRAME]?.bind(this.base),
			onFrame: (frame) => {
				drawn = frame;
			},
		});
		this.lastFrame = drawn && { ...drawn, lines: result };
		return result;
	}

	setWorkingStatusIndicator(indicator: WorkingIndicator | undefined): void {
		setWorkingIndicator(indicator);
	}

	[SPLIT_POLISHED_FRAME](lines: string[]): PolishedFrameSplit | undefined {
		return splitDrawnFrame(this.lastFrame, lines, this.getConfig(), this.uiTheme);
	}

	invalidate(): void {
		this.base.invalidate?.();
	}

	handleInput(data: string): void {
		this.base.handleInput(data);
	}

	getText(): string {
		return this.base.getText();
	}

	setText(text: string): void {
		this.base.setText(text);
	}

	addToHistory(text: string): void {
		this.base.addToHistory?.(text);
	}

	insertTextAtCursor(text: string): void {
		this.base.insertTextAtCursor?.(text);
	}

	getExpandedText(): string {
		return this.base.getExpandedText?.() ?? this.base.getText();
	}

	setAutocompleteProvider(provider: AutocompleteProvider): void {
		this.base.setAutocompleteProvider?.(provider);
	}

	setPaddingX(padding: number): void {
		this.base.setPaddingX?.(padding);
	}

	setAutocompleteMaxVisible(maxVisible: number): void {
		this.base.setAutocompleteMaxVisible?.(maxVisible);
	}

	getLines(): string[] {
		return this.base.getLines?.() ?? this.base.getText().split("\n");
	}

	getCursor(): unknown {
		return this.base.getCursor?.();
	}

	getMode(): unknown {
		return this.base.getMode?.();
	}

	getPaddingX(): number | undefined {
		return this.base.getPaddingX?.();
	}

	getAutocompleteMaxVisible(): number | undefined {
		return this.base.getAutocompleteMaxVisible?.();
	}
}
