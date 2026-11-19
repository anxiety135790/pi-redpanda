/**
 * The `/redpanda` and `/status` notice: what this pack actually wired up.
 *
 * Fonts are not installed by the extension, so the banner does not claim they
 * are; it says what the terminal has to provide.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getBorderEditorConflictState } from "./conflicts.ts";

export const RED_PANDA_BANNER = `
      /\\___/\\        Red Panda Forest Theme Pack
    //  o o  \\\\      [Pi-Starline + Pi-Tidy Forest Palette]
   ((   ^   ))       "Spirit of the Woods - Crisp, Efficient, Tidy Folding"
    (  =^=  )
     /     \\
    /       \\
`.trim();

export type BrandingStatus = {
	starline: boolean;
	tidy: boolean;
	resilience: boolean;
	omp?: boolean;
	cindy?: boolean;
};

export async function showBrandingStatus(ctx: ExtensionContext, status: BrandingStatus): Promise<void> {
	const mark = (ok: boolean) => (ok ? "Active" : "Inactive (see startup logs)");
	const conflict = getBorderEditorConflictState();
	const conflictLine =
		conflict === "active"
			? `- Conflicting Extension: ⚠️ border-status-editor.ts is active (run /redpanda disable-border-editor to disable)\n`
			: conflict === "disabled"
				? `- Conflicting Extension: ✅ border-status-editor.ts is disabled (run /redpanda enable-border-editor to restore)\n`
				: "";
	ctx.ui.notify(
		`${RED_PANDA_BANNER}\n\n` +
			`Integrated Status:\n` +
			`- Pi-Starline: ${mark(status.starline)} — status bar, pill interactions, and mouse support\n` +
			`- Pi-Tidy: ${mark(status.tidy)} — tool folding, rounded transparent frames, Bash syntax highlighting\n` +
			`- Pi-Resilience: ${mark(status.resilience)} — Cindy-style network retry and timeout resilience (/resilience)\n` +
			`- OMP-Port: ${mark(Boolean(status.omp))} — /role, /budget, /approval, /motion, /commit, /worktree, /stats, /anonymize, /ttsr, /advisor\n` +
			`- Pi-Cindy: ${mark(Boolean(status.cindy))} — two-stage skill catalog (/skill-catalog), evidence ledger (/evidence), theme check (/theme-check)\n` +
			conflictLine +
			`- Fonts: Nerd Font icons and CJK glyphs are provided by your terminal; this extension does not install fonts`,
		"info",
	);
}
