/**
 * The pill API Starline publishes on `globalThis` (`pi-starline.pill-api.v1`).
 *
 * Other extensions compile against these shapes, and `src/starline/pill-api.ts`
 * implements the same file, so the protocol and its implementation cannot drift.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

/** One row of a bubble: plain text, or a target a click or Enter can run. */
export type PillBubbleLine =
	| string
	| {
			text: string;
			/** Drawn as the preselected row; ↑/↓ starts from it. */
			current?: boolean;
			onSelect?: () => void;
	  };

export type PillBubbleContent = {
	title?: string;
	body: PillBubbleLine[];
	/** A dim row under the body: key hints, usually. */
	hint?: string;
};

/** Static content, or a reader re-run on every refresh (live data). */
export type PillBubbleSource = PillBubbleContent | (() => PillBubbleContent);

/** Where a pill ended up in a rendered bar, in visible columns. */
export type PillAnchor = {
	key: string;
	/** Inclusive, counted in terminal cells. */
	startColumn: number;
	/** Exclusive. */
	endColumn: number;
	centerColumn: number;
	terminalWidth?: number;
	/** Background/foreground SGR the pill was painted with. */
	background?: string;
	foreground?: string;
};

/** A bubble that is open, or a no-op handle when there is no UI. */
export type PillBubbleHandle = {
	refresh(): void;
	close(): void;
	isOpen(): boolean;
	onClose(callback: () => void): void;
};

export type PillApiContext = {
	ctx: ExtensionContext;
	/** Absent when the command path runs while the pill is off screen. */
	pill?: PillAnchor;
	via: "click" | "command";
};

export type PillApiAction = (context: PillApiContext) => void | Promise<void>;

export type PillApi = {
	version: 1;
	/** One action per key; a second registration replaces the first. */
	register(key: string, action: PillApiAction): () => void;
	showBubble(
		ctx: ExtensionContext,
		content: PillBubbleSource,
		pill?: PillAnchor,
	): PillBubbleHandle;
};
