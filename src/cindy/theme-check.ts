/**
 * Theme & Contrast Validator (inspired by Cindy `cindy-theme-creator`).
 * Performs static checks on configured hex colors, WCAG contrast ratios,
 * and mascot assets, while explicitly listing what remains unchecked
 * (actual terminal truecolor & font glyph rendering).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "../omp/config.ts";

export interface ContrastFinding {
	path: string;
	hex: string;
	valid: boolean;
	contrastDark?: number;
	contrastLight?: number;
	warning?: string;
}

export interface ThemeCheckReport {
	ok: boolean;
	checked: string[];
	unchecked: string[];
	findings: ContrastFinding[];
	mascotCount: number;
	errors: string[];
}

export function parseHexRgb(hex: string): [number, number, number] | null {
	const raw = hex.trim();
	const mShort = raw.match(/^#([0-9a-fA-F]{3,4})$/);
	if (mShort) {
		const [r, g, b] = mShort[1].slice(0, 3).split("").map((c) => parseInt(c + c, 16));
		return [r, g, b];
	}
	const mLong = raw.match(/^#([0-9a-fA-F]{6})(?:[0-9a-fA-F]{2})?$/);
	if (mLong) {
		const v = mLong[1];
		return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
	}
	return null;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
	const toLinear = (c: number) => {
		const s = c / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatio(hexA: string, hexB: string): number | null {
	const rgbA = parseHexRgb(hexA);
	const rgbB = parseHexRgb(hexB);
	if (!rgbA || !rgbB) return null;
	const l1 = relativeLuminance(rgbA);
	const l2 = relativeLuminance(rgbB);
	const lighter = Math.max(l1, l2);
	const darker = Math.min(l1, l2);
	return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

function collectHexStrings(
	node: unknown,
	prefix: string,
	out: Array<{ path: string; value: string }>,
): void {
	if (typeof node === "string") {
		if (node.trim().startsWith("#")) {
			out.push({ path: prefix, value: node.trim() });
		}
		return;
	}
	if (Array.isArray(node)) {
		node.forEach((item, idx) => collectHexStrings(item, `${prefix}[${idx}]`, out));
		return;
	}
	if (node && typeof node === "object") {
		for (const [k, v] of Object.entries(node)) {
			collectHexStrings(v, prefix ? `${prefix}.${k}` : k, out);
		}
	}
}

export function runThemeCheck(options?: {
	agentDir?: string;
	mascotDir?: string;
}): ThemeCheckReport {
	const agentDir = options?.agentDir ?? getAgentDir();
	const mascotDir =
		options?.mascotDir ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../red-panda-library");

	const errors: string[] = [];
	const findings: ContrastFinding[] = [];
	const hexCandidates: Array<{ path: string; value: string }> = [];

	const settingsPath = path.join(agentDir, "settings.json");
	if (fs.existsSync(settingsPath)) {
		try {
			const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
			if (settings.tidy) collectHexStrings(settings.tidy, "settings.tidy", hexCandidates);
		} catch (err) {
			errors.push(`settings.json 解析失败: ${err instanceof Error ? err.message : String(err)}`);
		}
	}

	const starlinePath = path.join(agentDir, "starline.json");
	if (fs.existsSync(starlinePath)) {
		try {
			const starline = JSON.parse(fs.readFileSync(starlinePath, "utf8")) as Record<string, unknown>;
			collectHexStrings(starline, "starline", hexCandidates);
		} catch (err) {
			errors.push(`starline.json 解析失败: ${err instanceof Error ? err.message : String(err)}`);
		}
	}

	for (const { path: keyPath, value } of hexCandidates) {
		const valid = parseHexRgb(value) !== null;
		if (!valid) {
			errors.push(`无效 HEX 颜色 ${keyPath}: ${value}`);
			findings.push({ path: keyPath, hex: value, valid: false, warning: "无效 HEX 格式" });
			continue;
		}
		const contrastDark = contrastRatio(value, "#1a1b26") ?? undefined;
		const contrastLight = contrastRatio(value, "#ffffff") ?? undefined;
		const lowBoth =
			contrastDark !== undefined &&
			contrastLight !== undefined &&
			contrastDark < 3.0 &&
			contrastLight < 3.0;
		findings.push({
			path: keyPath,
			hex: value,
			valid: true,
			contrastDark,
			contrastLight,
			warning: lowBoth ? "在深色/浅色背景下对比度均低于 3.0" : undefined,
		});
	}

	let mascotCount = 0;
	if (!fs.existsSync(mascotDir)) {
		errors.push(`图案目录不存在: ${mascotDir}`);
	} else {
		try {
			const files = fs.readdirSync(mascotDir).filter((f) => f.endsWith(".txt"));
			for (const file of files) {
				const content = fs.readFileSync(path.join(mascotDir, file), "utf8").trim();
				if (content.length > 0) mascotCount += 1;
				else errors.push(`空图案文件: ${file}`);
			}
			if (mascotCount === 0) {
				errors.push(`未找到有效 .txt 图案文件: ${mascotDir}`);
			}
		} catch (err) {
			errors.push(`读取图案目录失败: ${err instanceof Error ? err.message : String(err)}`);
		}
	}

	return {
		ok: errors.length === 0,
		checked: ["settings.json / starline.json JSON 语法", "HEX 颜色格式", "深/浅背景 WCAG 对比度", "小熊猫启动图案资源完整性"],
		unchecked: ["终端真彩色 (24-bit) 实际渲染", "Nerd Font 与 CJK 字体字形缺失", "Pi 宿主主题动态 token 运行时解析"],
		findings,
		mascotCount,
		errors,
	};
}

export function formatThemeCheckReport(report: ThemeCheckReport): string {
	const lines = [
		`🎨 Red Panda 主题校验 (${report.ok ? "PASS" : "FAIL"})`,
		`- 已校验: ${report.checked.join("、")}`,
		`- 未覆盖 (需实机目视): ${report.unchecked.join("、")}`,
		`- 图案资源: ${report.mascotCount} 个有效 .txt 图案`,
	];
	if (report.findings.length > 0) {
		lines.push(`- 颜色条目 (${report.findings.length}):`);
		for (const f of report.findings.slice(0, 8)) {
			const ratio = f.valid ? `dark=${f.contrastDark}:1, light=${f.contrastLight}:1` : "invalid";
			lines.push(`  • ${f.path} = ${f.hex} (${ratio})${f.warning ? ` ⚠ ${f.warning}` : ""}`);
		}
	}
	if (report.errors.length > 0) {
		lines.push(`- 错误:\n  • ${report.errors.join("\n  • ")}`);
	}
	return lines.join("\n");
}

export function initThemeCheck(pi: ExtensionAPI) {
	pi.registerCommand("theme-check", {
		description: "校验当前 Red Panda 主题配置 HEX 对比度与图案资源",
		handler: async (_args, ctx) => {
			const report = runThemeCheck();
			ctx.ui?.notify?.(formatThemeCheckReport(report), report.ok ? "info" : "warning");
		},
	});
}
