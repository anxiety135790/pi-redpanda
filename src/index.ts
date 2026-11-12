import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { VERSION } from "@earendil-works/pi-coding-agent";
import starlineInit from "./starline/index.ts";
import tidyInit from "./tidy/index.ts";
import { activeGitStatus } from "./starline/git-live.ts";
import { getActiveSubagentFleet } from "./starline/subagent-fleet.ts";
import { paint } from "./tidy/draw/paint.ts";
import { paintRainbow } from "./starline/rainbow.ts";
import { isRainbowMode, setRainbowMode } from "./starline/rainbow-state.ts";
import { showStarlineSettings } from "./starline/settings-command.ts";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";

const RED_PANDA_BANNER = `
      /\\___/\\        小熊猫 (Red Panda) 森林主题整合包
    //  o o  \\\\      [Pi-Starline + Pi-Tidy + CNS Fonts + RedPandaIcon TTF]
   ((   ^   ))       "森林中的赤褐精灵 - 极致高效与优雅折叠"
    (  =^=  )
     /     \\
    /       \\
`.trim();

const FALLBACK_MASCOT = [
  "      /\\___/\\      ",
  "    //  o o  \\\\    ",
  "   ((   ^   ))     ",
  "    (  =^=  )      ",
];

const MASCOT_COUNT = 16;

// 按需随机读取单个像素徽标，避免启动时全量同步读取 16 个文件
function loadRandomMascot(): string[] {
  const index = Math.floor(Math.random() * MASCOT_COUNT) + 1;
  try {
    const p = path.join(__dirname, "red-panda-library", `red-panda-${index}.txt`);
    if (fs.existsSync(p)) {
      return fs.readFileSync(p, "utf8").split(/\r?\n/).filter((l) => l.length > 0);
    }
  } catch {
    // ignore
  }
  return FALLBACK_MASCOT;
}

let rainbowModeActive = false;

export default function (pi: ExtensionAPI) {
  // 1. 初始化内联 Starline (状态栏、Pills、主题 UI)
  try {
    starlineInit(pi);
  } catch (err) {
    console.error("[pi-red-panda] Failed to initialize starline:", err);
  }

  // 2. 初始化内联 Tidy (工具调用折叠、圆角边框、命令高亮)
  try {
    tidyInit(pi);
  } catch (err) {
    console.error("[pi-red-panda] Failed to initialize tidy:", err);
  }

  // 3. 注册小熊猫主题启动通知与专属命令
  const showStatus = async (ctx: any) => {
    ctx.ui.notify(
      `${RED_PANDA_BANNER}\n\n` +
      `核心整合状态 (Integrated Status):\n` +
      `- Pi-Starline: Starship 风格状态栏、Pill 动态交互与鼠标支持已激活\n` +
      `- Pi-Tidy: 工具调用折叠、圆角透明框、Bash 语法高亮与干净复制已激活\n` +
      `- 视觉资产: redpanda-icon.ttf、CNS 全字库、Zpix 像素字体及赤褐森林配色`,
      "info"
    );
  };

  pi.on("session_start", async (_event, ctx) => {
    ctx.ui.notify("🔴 Red Panda 整合主题已加载 [Starline + Tidy 森林版]", "info");

    if (ctx.mode === "tui") {
      const selectedMascot = loadRandomMascot();
      ctx.ui.setHeader((_tui, theme) => {
        let cachedTheme: unknown;
        let cachedHeaderLines: string[] | undefined;
        return {
          render(_width: number): string[] {
            if (cachedTheme === theme && cachedHeaderLines) return cachedHeaderLines;

            const headerLines: string[] = [""];
            const isLight =
              theme.appearance === "light" ||
              (theme.appearance !== "dark" &&
                (() => {
                  const ansi = (theme as { getFgAnsi?: (c: string) => string }).getFgAnsi?.("text");
                  const m = ansi && /\x1b\[38;2;(\d+);(\d+);(\d+)m/.exec(ansi);
                  return m ? (Number(m[1]) * 299 + Number(m[2]) * 587 + Number(m[3]) * 114) / 1000 < 128 : false;
                })());

            const p = isLight
              ? {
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
                }
              : {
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

            const c = (hex: string, text: string) => paint(theme, hex, text);
            const bold = (text: string) => theme.bold(text);

            const uptimeSec = os.uptime();
            const uptimeStr = uptimeSec > 3600
              ? `${Math.floor(uptimeSec / 3600)}h ${Math.floor((uptimeSec % 3600) / 60)}m`
              : `${Math.floor(uptimeSec / 60)}m`;
            const totalMemGb = os.totalmem() / (1024 * 1024 * 1024);
            const usedMemGb = (os.totalmem() - os.freemem()) / (1024 * 1024 * 1024);
            const memPct = Math.round((usedMemGb / totalMemGb) * 100);
            const cpuModel = os.cpus()[0]?.model?.trim().replace(/\s+/g, " ") || "CPU";
            const localeOpts = Intl.DateTimeFormat().resolvedOptions();
            const divider = isRainbowMode()
              ? paintRainbow(theme, "─────────────────────────")
              : c(p.rust, "────────") +
                c(p.copper, "────────") +
                c(p.gold, "────────") +
                c(p.moss, "────────") +
                c(p.teal, "────────");

            const sparkbar = (pct: number) => {
              const filled = Math.min(6, Math.max(0, Math.round((pct / 100) * 6)));
              let bar = "";
              for (let i = 0; i < 6; i++) {
                bar += i < filled ? "▇" : "┈";
              }
              return bar;
            };
            const memColor = memPct > 85 ? p.rust : memPct > 60 ? p.gold : p.moss;
            const spark = c(memColor, sparkbar(memPct));

            const git = activeGitStatus();
            const gitSync = git && git.branch
              ? ` ${c(p.bark, "[")}${c(p.teal, git.branch)}${git.ahead > 0 ? c(p.gold, ` ⇡${git.ahead}`) : ""}${git.behind > 0 ? c(p.rust, ` ⇣${git.behind}`) : ""}${c(p.bark, "]")}`
              : "";

            const fleet = getActiveSubagentFleet();
            const activeCount = fleet?.snapshot().totalActive ?? 0;
            const fleetBadge = activeCount > 0 ? ` ${c(p.rust, `[🤖 Fleet: ${activeCount}]`)}` : "";
            const loadAvg = os.loadavg();
            const loadStr = loadAvg[0] > 0 ? ` (Load: ${loadAvg[0].toFixed(2)})` : "";

            const fastfetchInfo = [
              `${c(p.rust, bold(os.userInfo().username))}${c(p.bark, "@")}${c(p.copper, bold(os.hostname()))}${fleetBadge}`,
              divider,
              `${c(p.rust, bold("OS:      "))} ${c(p.ink, `${os.type()} ${os.release()}`)} ${c(p.teal, `(${os.arch()})`)}`,
              `${c(p.copper, bold("CPU:     "))} ${c(p.blue, `${os.cpus().length}C`)} ${c(p.bark, "•")} ${c(p.ink, cpuModel)}`,
              `${c(p.gold, bold("Memory:  "))} ${c(p.copper, `${usedMemGb.toFixed(1)}GB`)} ${c(p.bark, "/")} ${c(p.moss, `${totalMemGb.toFixed(1)}GB`)} ${spark} ${c(p.plum, `(${memPct}%)`)}`,
              `${c(p.moss, bold("Node/Pi: "))} ${c(p.moss, process.version)} ${c(p.bark, "/")} ${c(p.plum, `v${VERSION}`)}`,
              `${c(p.berry, bold("Theme:   "))} ${isRainbowMode() ? paintRainbow(theme, "Red Panda Rainbow Forest") : c(p.rust, bold("Red Panda Forest"))} ${c(p.bark, "[")}${c(p.teal, "Starline")} ${c(p.bark, "+")} ${c(p.gold, "Tidy")}${c(p.bark, "]")}`,
              `${c(p.teal, bold("CWD:     "))} ${c(p.teal, bold(path.basename(process.cwd())))}${gitSync}`,
              `${c(p.blue, bold("Host:    "))} ${c(p.blue, os.hostname())}`,
              `${c(p.gold, bold("Uptime:  "))} ${c(p.copper, uptimeStr)}${c(p.bark, loadStr)}`,
              `${c(p.moss, bold("Shell:   "))} ${c(p.moss, path.basename(process.env.SHELL || process.env.ComSpec || "bash.exe"))}`,
              `${c(p.plum, bold("Terminal:"))} ${c(p.plum, process.env.WT_SESSION ? "Windows Terminal" : process.env.TERM_PROGRAM || "Node.js TUI")}`,
              `${c(p.berry, bold("Locale:  "))} ${c(p.ink, localeOpts.locale)} ${c(p.teal, `(${localeOpts.timeZone})`)}`,
            ];

            // 将随机像素徽标与 Fastfetch 风格系统信息逐行拼接
            selectedMascot.forEach((mLine, idx) => {
              const info = fastfetchInfo[idx] || "";
              if (info) {
                headerLines.push(`   ${mLine}    ${info}`);
              } else {
                headerLines.push(`   ${mLine}`);
              }
            });
            for (let i = selectedMascot.length; i < fastfetchInfo.length; i++) {
              headerLines.push(`   ${" ".repeat(15)}    ${fastfetchInfo[i]}`);
            }
            headerLines.push("");
            cachedTheme = theme;
            cachedHeaderLines = headerLines;
            return headerLines;
          },
          invalidate() {
            cachedTheme = undefined;
            cachedHeaderLines = undefined;
          },
        };
      });
    }
  });

  pi.registerCommand("rainbow", {
    description: "切换彩虹渐变主题 Prompt / 调出外观配置菜单",
    handler: async (_args, ctx) => {
      const nextActive = !isRainbowMode();
      setRainbowMode(nextActive);
      const statusText = nextActive ? "已开启 (Enabled)" : "已关闭 (Disabled)";
      const rainbowBanner = paintRainbow(ctx.ui.theme, `🌈 ─── Red Panda Rainbow Theme Prompt: ${statusText} ─── 🌈`);
      ctx.ui.notify(
        `${rainbowBanner}\n\n` +
        `彩虹渐变 Prompt 模式当前状态: ${statusText}\n` +
        `- 输入框边框、状态栏及 Prompt 图标已切换为全彩 RGB 渐变。`,
        "info"
      );
      if (ctx.hasUI && ctx.ui?.custom) {
        await showStarlineSettings(ctx);
      }
    },
  });

  pi.registerCommand("redpanda", {
    description: "显示小熊猫主题、Starline、Tidy 与专有字体状态",
    handler: async (_args, ctx) => {
      await showStatus(ctx);
    },
  });



  pi.registerCommand("status", {
    description: "显示小熊猫整合插件运行状态",
    handler: async (_args, ctx) => {
      await showStatus(ctx);
    },
  });
}
