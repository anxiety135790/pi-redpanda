/**
 * The `/redpanda` and `/status` notice: what this pack actually wired up.
 *
 * Fonts are not installed by the extension, so the banner does not claim they
 * are; it says what the terminal has to provide.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

export const RED_PANDA_BANNER = `
      /\\___/\\        小熊猫 (Red Panda) 森林主题整合包
    //  o o  \\\\      [Pi-Starline + Pi-Tidy 森林配色]
   ((   ^   ))       "森林中的赤褐精灵 - 极致高效与优雅折叠"
    (  =^=  )
     /     \\
    /       \\
`.trim();

export type BrandingStatus = {
	starline: boolean;
	tidy: boolean;
	resilience: boolean;
	omp?: boolean;
};

export async function showBrandingStatus(ctx: ExtensionContext, status: BrandingStatus): Promise<void> {
	const mark = (ok: boolean) => (ok ? "已激活" : "未激活（见启动日志）");
	ctx.ui.notify(
		`${RED_PANDA_BANNER}\n\n` +
			`核心整合状态 (Integrated Status):\n` +
			`- Pi-Starline: ${mark(status.starline)} — 状态栏、Pill 交互与鼠标支持\n` +
			`- Pi-Tidy: ${mark(status.tidy)} — 工具折叠、圆角透明框、Bash 语法高亮\n` +
			`- Pi-Resilience: ${mark(status.resilience)} — Cindy 同款网络重试与超时韧性 (/resilience)\n` +
			`- OMP-Port: ${mark(Boolean(status.omp))} — /role, /budget, /approval, /motion, /commit, /worktree, /stats, /anonymize, /ttsr, /advisor\n` +
			`- 字体: Nerd Font 图标与 CJK 字体由终端提供，本扩展不安装字体`,
		"info",
	);
}
