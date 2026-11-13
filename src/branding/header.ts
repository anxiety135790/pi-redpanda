/**
 * The startup header: a random pixel mascot beside a fastfetch-style system
 * summary, with the rainbow theme applied to the divider and the theme label.
 *
 * Rendering is cached per theme, width and rainbow mode; the header is redrawn
 * on every repaint and the system numbers only move on a human timescale.
 */

import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { VERSION } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { activeGitStatus } from "../starline/git-live.ts";
import { paintRainbow } from "../starline/rainbow.ts";
import { isRainbowMode } from "../starline/rainbow-state.ts";
import { getActiveSubagentFleet } from "../starline/subagent-fleet.ts";
import { paint } from "../shared/paint.ts";
import { loadRandomMascot } from "./mascot.ts";
import * as os from "node:os";
import * as path from "node:path";

type Palette = {
	rust: string;
	copper: string;
	gold: string;
	moss: string;
	teal: string;
	blue: string;
	plum: string;
	berry: string;
	bark: string;
	ink: string;
};

const LIGHT: Palette = {
	rust: "#c83726",
	copper: "#b94e0c",
	gold: "#9a6700",
	moss: "#237a43",
	teal: "#0f766e",
	blue: "#1d5fa7",
	plum: "#7e3894",
	berry: "#a82860",
	bark: "#7c5c4c",
	ink: "#3b2b23",
};

const DARK: Palette = {
	rust: "#ff6347",
	copper: "#ff9e44",
	gold: "#facc15",
	moss: "#4ade80",
	teal: "#2dd4bf",
	blue: "#60a5fa",
	plum: "#c084fc",
	berry: "#f472b6",
	bark: "#b08974",
	ink: "#f3e5d8",
};

function isLightTheme(theme: Theme): boolean {
	if (theme.appearance === "light") return true;
	if (theme.appearance === "dark") return false;
	const ansi = (theme as { getFgAnsi?: (color: string) => string }).getFgAnsi?.("text");
	const match = ansi && /\x1b\[38;2;(\d+);(\d+);(\d+)m/.exec(ansi);
	if (!match) return false;
	const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])];
	return (r * 299 + g * 587 + b * 114) / 1000 < 128;
}

function sparkbar(percent: number): string {
	const filled = Math.min(6, Math.max(0, Math.round((percent / 100) * 6)));
	let bar = "";
	for (let i = 0; i < 6; i++) bar += i < filled ? "▇" : "┈";
	return bar;
}

function headerLines(theme: Theme, mascot: string[], rainbow: boolean): string[] {
	const p = isLightTheme(theme) ? LIGHT : DARK;
	const c = (hex: string, text: string) => paint(theme, hex, text);
	const bold = (text: string) => theme.bold(text);

	const uptimeSec = os.uptime();
	const uptimeStr =
		uptimeSec > 3600
			? `${Math.floor(uptimeSec / 3600)}h ${Math.floor((uptimeSec % 3600) / 60)}m`
			: `${Math.floor(uptimeSec / 60)}m`;
	const totalMemGb = os.totalmem() / (1024 * 1024 * 1024);
	const usedMemGb = (os.totalmem() - os.freemem()) / (1024 * 1024 * 1024);
	const memPct = Math.round((usedMemGb / totalMemGb) * 100);
	const cpuModel = os.cpus()[0]?.model?.trim().replace(/\s+/g, " ") || "CPU";
	const locale = Intl.DateTimeFormat().resolvedOptions();
	const divider = rainbow
		? paintRainbow(theme, "─────────────────────────")
		: c(p.rust, "────────") +
			c(p.copper, "────────") +
			c(p.gold, "────────") +
			c(p.moss, "────────") +
			c(p.teal, "────────");

	const memColor = memPct > 85 ? p.rust : memPct > 60 ? p.gold : p.moss;
	const spark = c(memColor, sparkbar(memPct));

	const git = activeGitStatus();
	const gitSync =
		git && git.branch
			? ` ${c(p.bark, "[")}${c(p.teal, git.branch)}${git.ahead > 0 ? c(p.gold, ` ⇡${git.ahead}`) : ""}${git.behind > 0 ? c(p.rust, ` ⇣${git.behind}`) : ""}${c(p.bark, "]")}`
			: "";

	const fleet = getActiveSubagentFleet();
	const activeCount = fleet?.snapshot().totalActive ?? 0;
	const fleetBadge = activeCount > 0 ? ` ${c(p.rust, `[🤖 Fleet: ${activeCount}]`)}` : "";
	const loadAvg = os.loadavg();
	const loadStr = loadAvg[0] > 0 ? ` (Load: ${loadAvg[0].toFixed(2)})` : "";

	const info = [
		`${c(p.rust, bold(os.userInfo().username))}${c(p.bark, "@")}${c(p.copper, bold(os.hostname()))}${fleetBadge}`,
		divider,
		`${c(p.rust, bold("OS:      "))} ${c(p.ink, `${os.type()} ${os.release()}`)} ${c(p.teal, `(${os.arch()})`)}`,
		`${c(p.copper, bold("CPU:     "))} ${c(p.blue, `${os.cpus().length}C`)} ${c(p.bark, "•")} ${c(p.ink, cpuModel)}`,
		`${c(p.gold, bold("Memory:  "))} ${c(p.copper, `${usedMemGb.toFixed(1)}GB`)} ${c(p.bark, "/")} ${c(p.moss, `${totalMemGb.toFixed(1)}GB`)} ${spark} ${c(p.plum, `(${memPct}%)`)}`,
		`${c(p.moss, bold("Node/Pi: "))} ${c(p.moss, process.version)} ${c(p.bark, "/")} ${c(p.plum, `v${VERSION}`)}`,
		`${c(p.berry, bold("Theme:   "))} ${rainbow ? paintRainbow(theme, "Red Panda Rainbow Forest") : c(p.rust, bold("Red Panda Forest"))} ${c(p.bark, "[")}${c(p.teal, "Starline")} ${c(p.bark, "+")} ${c(p.gold, "Tidy")}${c(p.bark, "]")}`,
		`${c(p.teal, bold("CWD:     "))} ${c(p.teal, bold(path.basename(process.cwd())))}${gitSync}`,
		`${c(p.blue, bold("Host:    "))} ${c(p.blue, os.hostname())}`,
		`${c(p.gold, bold("Uptime:  "))} ${c(p.copper, uptimeStr)}${c(p.bark, loadStr)}`,
		`${c(p.moss, bold("Shell:   "))} ${c(p.moss, path.basename(process.env.SHELL || process.env.ComSpec || "bash.exe"))}`,
		`${c(p.plum, bold("Terminal:"))} ${c(p.plum, process.env.WT_SESSION ? "Windows Terminal" : process.env.TERM_PROGRAM || "Node.js TUI")}`,
		`${c(p.berry, bold("Locale:  "))} ${c(p.ink, locale.locale)} ${c(p.teal, `(${locale.timeZone})`)}`,
	];

	const lines: string[] = [""];
	mascot.forEach((mascotLine, index) => {
		const detail = info[index];
		lines.push(detail ? `   ${mascotLine}    ${detail}` : `   ${mascotLine}`);
	});
	for (let i = mascot.length; i < info.length; i++) {
		lines.push(`   ${" ".repeat(15)}    ${info[i]}`);
	}
	lines.push("");
	return lines;
}

/** Install the header factory; a non-TUI host keeps its own header. */
export function installHeader(ctx: ExtensionContext): void {
	const mode = (ctx as typeof ctx & { mode?: string }).mode;
	if (mode !== undefined && mode !== "tui") return;

	const mascot = loadRandomMascot();
	ctx.ui.setHeader((_tui, theme) => {
		let cachedTheme: Theme | undefined;
		let cachedWidth = -1;
		let cachedRainbow: boolean | undefined;
		let cachedLines: string[] | undefined;
		return {
			render(width: number): string[] {
				const rainbow = isRainbowMode();
				if (
					cachedLines &&
					cachedTheme === theme &&
					cachedWidth === width &&
					cachedRainbow === rainbow
				) {
					return cachedLines;
				}
				const limit = Math.max(0, width);
				const lines = headerLines(theme, mascot, rainbow).map((line) =>
					truncateToWidth(line, limit, ""),
				);
				cachedTheme = theme;
				cachedWidth = width;
				cachedRainbow = rainbow;
				cachedLines = lines;
				return lines;
			},
			invalidate() {
				cachedTheme = undefined;
				cachedWidth = -1;
				cachedRainbow = undefined;
				cachedLines = undefined;
			},
		};
	});
}
