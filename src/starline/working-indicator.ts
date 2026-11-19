/**
 * The status indicator Pi hands to the mounted editor.
 *
 * Pi draws a working / retry / compaction status in its own row above the editor
 * unless the editor opts in with `embedWorkingStatus`; opting in makes the
 * placement the editor's problem. Starline takes that deal so the plain
 * `working` spinner can ride in the model pill: same glyph slot, same display
 * width, no extra row and no pill bar reflow. The plain spinner also carries the
 * run's elapsed time in the pill, which is the one thing the spinner alone does
 * not say — and keeps the total there once the run is over.
 *
 * Everything that is not a plain spinner (retry, compaction, branch summary)
 * spells a sentence and carries an interrupt hint, which a pill cannot hold, so
 * those stay on the editor's top border in Pi's own layout.
 *
 * The reference is published by the editor and read by the footer, so it lives
 * here rather than in either of them.
 */

import { stripVTControlCharacters } from "node:util";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { PolishedTuiConfig } from "./config";
import { buildElapsedLabel } from "./format";
import { safeThemeFg, type ThemeLike } from "./style";
import type { TurnTiming } from "./turn-clock";

/** Threshold (ms) after which waiting for model first-byte shows a congestion warning. */
export const SLOW_MODEL_WAIT_MS = 30_000;

/** Kawaii faces shown while waiting for or streaming a model response (ported from Hermes). */
export const HERMES_THINKING_FACES = [
	"(｡•́︿•̀｡)",
	"(◔_◔)",
	"(¬‿¬)",
	"( •_•)>⌐■-■",
	"(⌐■_■)",
	"(´･_･`)",
	"◉_◉",
	"(°ロ°)",
	"( ˘⌣˘)♡",
	"ヽ(>∀<☆)☆",
	"٩(๑❛ᴗ❛๑)۶",
	"(⊙_⊙)",
	"(¬_¬)",
	"( ͡° ͜ʖ ͡°)",
	"ಠ_ಠ",
] as const;

/** Kawaii faces shown while tools are executing (ported from Hermes). */
export const HERMES_WAITING_FACES = [
	"(｡◕‿◕｡)",
	"(◕‿◕✿)",
	"٩(◕‿◕｡)۶",
	"(✿◠‿◠)",
	"( ˘▽˘)っ",
	"♪(´ε` )",
	"(◕ᴗ◕✿)",
	"ヾ(＾∇＾)",
	"(≧◡≦)",
	"(★ω★)",
] as const;

/** Thinking verbs cycled when waiting on the model (ported from Hermes). */
export const HERMES_THINKING_VERBS = [
	"pondering",
	"contemplating",
	"musing",
	"cogitating",
	"ruminating",
	"deliberating",
	"mulling",
	"reflecting",
	"processing",
	"reasoning",
	"analyzing",
	"computing",
	"synthesizing",
	"formulating",
	"brainstorming",
] as const;

export type RunPhase =
	| { kind: "idle" }
	| { kind: "waiting_model"; startedAt: number; waitingSince: number; face?: string; verb?: string }
	| {
			kind: "streaming";
			startedAt: number;
			subphase: "thinking" | "text";
			streamingSince: number;
			face?: string;
	  }
	| { kind: "tool"; startedAt: number; toolName: string; toolStartedAt: number; face?: string };

/**
 * Tracks the active agent run's execution phase so the editor top border can
 * show immediate, granular progress (Hermes-style kaomoji + verb, streaming,
 * tool call, or slow-response warning) right above the input box.
 */
export class RunPhaseTracker {
	private phase: RunPhase = { kind: "idle" };
	private readonly randomFn: () => number;

	constructor(randomFn: () => number = Math.random) {
		this.randomFn = randomFn;
	}

	private pick<T>(items: readonly T[]): T {
		const idx = Math.floor(this.randomFn() * items.length) % items.length;
		return items[Math.max(0, idx)];
	}

	current(): RunPhase {
		return this.phase;
	}

	beginRun(now: number = Date.now()): void {
		this.phase = {
			kind: "waiting_model",
			startedAt: now,
			waitingSince: now,
			face: this.pick(HERMES_THINKING_FACES),
			verb: this.pick(HERMES_THINKING_VERBS),
		};
	}

	beginModelWait(now: number = Date.now()): void {
		const startedAt = this.phase.kind === "idle" ? now : this.phase.startedAt;
		this.phase = {
			kind: "waiting_model",
			startedAt,
			waitingSince: now,
			face: this.pick(HERMES_THINKING_FACES),
			verb: this.pick(HERMES_THINKING_VERBS),
		};
	}

	onStreaming(subphase: "thinking" | "text" = "text", now: number = Date.now()): void {
		const startedAt = this.phase.kind === "idle" ? now : this.phase.startedAt;
		const streamingSince =
			this.phase.kind === "streaming" && this.phase.subphase === subphase
				? this.phase.streamingSince
				: now;
		const face =
			this.phase.kind === "streaming" && this.phase.subphase === subphase && this.phase.face
				? this.phase.face
				: this.pick(HERMES_THINKING_FACES);
		this.phase = { kind: "streaming", startedAt, subphase, streamingSince, face };
	}

	onToolStart(toolName: string, now: number = Date.now()): void {
		const startedAt = this.phase.kind === "idle" ? now : this.phase.startedAt;
		const normalized = toolName.trim() || "tool";
		this.phase = {
			kind: "tool",
			startedAt,
			toolName: normalized,
			toolStartedAt: now,
			face: this.pick(HERMES_WAITING_FACES),
		};
	}

	onToolEnd(now: number = Date.now()): void {
		if (this.phase.kind === "idle") return;
		this.phase = {
			kind: "waiting_model",
			startedAt: this.phase.startedAt,
			waitingSince: now,
			face: this.pick(HERMES_THINKING_FACES),
			verb: this.pick(HERMES_THINKING_VERBS),
		};
	}

	clear(): void {
		this.phase = { kind: "idle" };
	}
}

export const defaultRunPhaseTracker = new RunPhaseTracker();

/**
 * Aggregates consecutive run errors into a single-line summary so repeated
 * failures update in place instead of stacking transcript error boxes.
 */
export class RunErrorAccumulator {
	private count = 0;
	private lastMessage = "";
	private lastAt = 0;

	record(message: string, now: number = Date.now()): void {
		this.count += 1;
		const singleLine = message.replace(/\s+/g, " ").trim() || "Model request failed";
		this.lastMessage = singleLine.length > 160 ? `${singleLine.slice(0, 157)}...` : singleLine;
		this.lastAt = now;
	}

	clear(): void {
		this.count = 0;
		this.lastMessage = "";
		this.lastAt = 0;
	}

	size(): number {
		return this.count;
	}

	formatLine(uiTheme?: ThemeLike): string | undefined {
		if (this.count === 0) return undefined;
		const d = new Date(this.lastAt);
		const pad = (n: number) => String(n).padStart(2, "0");
		const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
		const text =
			this.count === 1
				? `❌ Request failed (${time}): ${this.lastMessage}`
				: `❌ Failed ×${this.count} (last ${time}): ${this.lastMessage}`;
		return uiTheme ? safeThemeFg(uiTheme, "error", text) : text;
	}
}

/**
 * Structural twin of Pi's `StatusIndicator`, which the package does not export.
 *
 * Both render helpers are optional because they only exist on the Pi versions
 * that also support embedding. Without them the indicator renders nowhere and
 * Pi's own row stays the only one, which is the pre-embedding behaviour.
 */
export type WorkingIndicator = {
	/** "working" | "retry" | "compaction" | "branchSummary". */
	readonly kind?: string;
	renderInBorder?: (width: number) => string;
	renderSpinnerInBorder?: (width: number) => string;
};

let currentIndicator: WorkingIndicator | undefined;

export function setWorkingIndicator(indicator: WorkingIndicator | undefined): void {
	currentIndicator = indicator;
}

/**
 * The model pill exists when the status line is on and `pill.segments` asks for
 * it. When it does not, the spinner belongs on the editor's top border instead of
 * vanishing, so the editor asks exactly the question the footer answers.
 */
export function footerRendersModel(config: PolishedTuiConfig): boolean {
	return config.features.statusLine && config.pill.segments.includes("model");
}

/** A plain spinner, as opposed to a status that has to spell something out. */
function isSpinnerOnly(indicator: WorkingIndicator): boolean {
	return indicator.kind === undefined || indicator.kind === "working";
}

/**
 * Whether the pill should read as working, which is a wider question than
 * whether it has a frame: `setWorkingIndicator({ frames: [] })` keeps the run
 * going with the animation hidden, and the elapsed time is still true then.
 */
function isPlainSpinnerWorking(): boolean {
	const indicator = currentIndicator;
	return indicator !== undefined && isSpinnerOnly(indicator);
}

/**
 * Pi's default frames. Sparse on purpose: each frame inks a few dots, so the
 * spinner reads as a moving speck.
 */
const PI_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

/**
 * The pill's own frames: the same braille grid, but filled, so the ink covers the
 * whole cell instead of hugging one corner.
 *
 * Pi's sparse set is what makes the spinner look like it sits high above the
 * model name — the top-left dot lands near the pill's top edge while the pill's
 * text is optically centred. A filled frame has no such corner bias.
 */
const PILL_FRAMES = ["⣾", "⣽", "⣻", "⢿", "⡿", "⣟", "⣯", "⣷"];

/** `icons.mode: "ascii"` exists for terminals without a Nerd Font; braille is no safer. */
const ASCII_PILL_FRAMES = ["|", "/", "-", "\\"];

/**
 * Swap Pi's frame for the pill's, keeping Pi's cadence: the frame arrives from the
 * loader's own tick, so its index in Pi's set is the phase to reuse. Anything the
 * session customized is passed through untouched.
 */
function pillFrame(frame: string, frames: string[]): string {
	const index = PI_FRAMES.indexOf(frame);
	if (index < 0) return frame;
	const scaled = Math.floor((index * frames.length) / PI_FRAMES.length) % frames.length;
	return frames[scaled] ?? frame;
}

/** Long statuses still clip, but to what the border can hold rather than to nothing. */
function borderStatus(indicator: WorkingIndicator, width: number): string | undefined {
	try {
		const status = stripVTControlCharacters(
			indicator.renderInBorder?.(Math.max(1, width)) ?? "",
		).trim();
		return visibleWidth(status) > 0 ? status : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The current spinner frame for the footer, or undefined when the pill should
 * keep its own icon: no indicator, not a plain spinner, a Pi build without the
 * render helper, or `setWorkingIndicator({ frames: [] })` hiding the animation.
 *
 * The frame arrives already coloured (Pi paints it with the editor's border
 * colour), so the colour is stripped here and the footer paints it like any
 * other segment text.
 */
export function readWorkingFrame(ascii = false): string | undefined {
	const indicator = currentIndicator;
	if (!indicator || !isSpinnerOnly(indicator)) return undefined;
	try {
		const frame = stripVTControlCharacters(indicator.renderSpinnerInBorder?.(1) ?? "");
		if (visibleWidth(frame) === 0) return undefined;
		return pillFrame(frame, ascii ? ASCII_PILL_FRAMES : PILL_FRAMES);
	} catch {
		return undefined;
	}
}

export type WorkingBorderOptions = {
	uiTheme?: ThemeLike;
	now?: number;
	tracker?: RunPhaseTracker;
};

function paintStatus(
	spinner: string,
	body: string,
	uiTheme: ThemeLike | undefined,
	tone: "normal" | "warning" = "normal",
): string {
	if (!uiTheme) return spinner ? `${spinner} ${body}` : body;
	if (tone === "warning") return safeThemeFg(uiTheme, "warning", spinner ? `${spinner} ${body}` : body);
	const paintedBody = safeThemeFg(uiTheme, "muted", body);
	return spinner ? `${safeThemeFg(uiTheme, "accent", spinner)} ${paintedBody}` : paintedBody;
}

/** Formats the active run phase for the editor's top border. */
export function formatWorkingBorderStatus(
	phase: RunPhase,
	frame: string,
	width: number,
	options: { uiTheme?: ThemeLike; now?: number } = {},
): string | undefined {
	if (phase.kind === "idle") return undefined;
	const now = options.now ?? Date.now();
	let rendered: string;
	switch (phase.kind) {
		case "waiting_model": {
			const waitMs = Math.max(0, now - phase.waitingSince);
			const waitElapsed = buildElapsedLabel(waitMs);
			const face = phase.face ?? "(¬‿¬)";
			const verb = phase.verb ?? "processing";
			if (waitMs >= SLOW_MODEL_WAIT_MS) {
				rendered = paintStatus(
					"⚠",
					`${face} ${verb}... · ${waitElapsed} (possible gateway congestion · esc to interrupt)`,
					options.uiTheme,
					"warning",
				);
			} else {
				rendered = paintStatus(
					frame,
					`${face} ${verb}... · ${waitElapsed} (esc to interrupt)`,
					options.uiTheme,
				);
			}
			break;
		}
		case "streaming": {
			const streamElapsed = buildElapsedLabel(Math.max(0, now - phase.streamingSince));
			const face = phase.face ?? "(¬‿¬)";
			const verb = phase.subphase === "thinking" ? "thinking" : "generating";
			rendered = paintStatus(frame, `${face} ${verb}... · ${streamElapsed} (esc to interrupt)`, options.uiTheme);
			break;
		}
		case "tool": {
			const toolElapsed = buildElapsedLabel(Math.max(0, now - phase.toolStartedAt));
			const face = phase.face ?? "(｡◕‿◕｡)";
			rendered = paintStatus(
				frame,
				`${face} running ${phase.toolName}... · ${toolElapsed} (esc to interrupt)`,
				options.uiTheme,
			);
			break;
		}
	}
	return truncateToWidth(rendered, Math.max(1, width), "");
}

/**
 * What the editor's top border has to show: non-spinner statuses (retry,
 * compaction, branch summary) use Pi's own border text, while plain working
 * runs show the granular execution phase right on the top border so progress
 * is always visible near the input area.
 */
export function workingStatusForBorder(
	config: PolishedTuiConfig,
	width: number,
	options: WorkingBorderOptions = {},
): string | undefined {
	const indicator = currentIndicator;
	const tracker = options.tracker ?? defaultRunPhaseTracker;
	const phase = tracker.current();
	if (!indicator && phase.kind === "idle") return undefined;
	if (indicator && !isSpinnerOnly(indicator)) {
		return borderStatus(indicator, width);
	}
	const ascii = config.icons.mode === "ascii";
	const frame = readWorkingFrame(ascii) ?? (ascii ? "*" : "⣾");
	if (phase.kind !== "idle") {
		return formatWorkingBorderStatus(phase, frame, width, {
			uiTheme: options.uiTheme,
			now: options.now,
		});
	}
	return indicator ? borderStatus(indicator, width) : undefined;
}

/**
 * The model pill's icon slot while the agent works. The spinner takes the icon's
 * place at the icon's own display width, so the pill never resizes and the pill
 * bar never reflows. An icon-less pill gains the two cells the spinner needs; a
 * one-cell icon is swapped in place.
 */
export function modelPillIcon(icon: string, frame: string | undefined): string {
	if (!frame) return icon;
	const frameWidth = visibleWidth(frame);
	if (frameWidth === 0) return icon;
	return `${frame}${" ".repeat(Math.max(0, visibleWidth(icon) - frameWidth))}`;
}

/**
 * The model pill's whole label: icon slot, model name, and the run's elapsed
 * time — ticking while the agent works, frozen at the total once the run ends.
 *
 * The time sits after the name rather than before it because the spinner has
 * already taken the icon's slot: `⣾ claude 12s` reads as one sentence, while a
 * number between the spinner and the name reads as a second icon.
 *
 * Two reasons to keep it in the one pill rather than a segment of its own: a
 * segment that appears and disappears would slide the rest of the bar sideways
 * at the start and end of every turn, and "working" and "for how long" are the
 * same question. Whether the number is still counting is what the icon slot
 * says — a spinner there means live, the model's own icon means this is the last
 * run's total.
 */
export function modelPillLabel(
	icon: string,
	label: string,
	_options: { ascii?: boolean; timing?: TurnTiming } = {},
): string {
	if (!label) return "";
	return icon ? `${icon} ${label}` : label;
}
