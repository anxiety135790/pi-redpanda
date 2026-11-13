/**
 * Rounded transparent frames for the message boxes pi draws outside tool
 * calls: compaction / branch / skill summaries, extension custom messages and
 * user messages in the "frame" style.
 *
 * Options live in global slots (see live.ts): every call updates them, and only
 * the first one installs the prototype patches, so a `/reload` with different
 * settings — including `frameMessages: false` — takes effect without a restart.
 */

import {
  BranchSummaryMessageComponent,
  CompactionSummaryMessageComponent,
  CustomMessageComponent,
  UserMessageComponent,
} from "@earendil-works/pi-coding-agent";
import * as piCodingAgentRuntime from "@earendil-works/pi-coding-agent";
import {
  clipToWidth,
  drawFrame,
  type HeaderStyle,
  labeledTopBorder,
  sameLines,
  stripBackgroundFills,
  trimBlankEdges,
  trimTrailingSpaces,
  visibleText,
} from "../draw/frame-draw.ts";
import { MESSAGE_ICONS } from "../draw/icons.ts";
import { liveSlot, tidyEnabled } from "../live.ts";
import { getTheme } from "../../shared/theme-access.ts";
import { paint } from "../../shared/paint.ts";
import { installUserMessageTimes } from "./user-message.ts";
import {
  type ContainerBoxInternals,
  renderFramedUserMessage,
  type ResolvedContainerOptions,
} from "./user-frame.ts";
import {
  handleContainerMouse,
  renderFramedCustomMessage,
} from "./custom-frame.ts";

export type { ContainerBoxInternals, ResolvedContainerOptions } from "./user-frame.ts";
export type { CustomRender } from "./custom-frame.ts";

// ═══════════════════════════════════════════════════════════════════════════
// Message boxes (compaction / branch summary)
// ═══════════════════════════════════════════════════════════════════════════

interface MessageBoxInternals {
  children: Array<{ render(width: number): string[] }>;
  expanded: boolean;
  render(width: number): string[];
  __msgFrameCache?: { width: number; sample: string; icons: boolean; lines: string[]; out: string[] };
}

interface MessageBoxOptions {
  enabled: boolean;
  borderColors: { compaction: string; branch: string; skill: string };
  icons: boolean;
}

const messageOptions = liveSlot<MessageBoxOptions | undefined>("message-box-options", undefined);

/**
 * Compaction, branch-summary, and skill-invocation boxes are plain `Box`es
 * with a filled `customMessageBg` background — ToolExecutionComponent never
 * sees them, so the tool frame patch leaves them in pi's default style. They
 * get the same rounded, transparent frame here, each drawn in its own color
 * from `borderColors` to keep them distinct from the tool state colors and
 * from each other.
 */
const piCodingAgentExports = piCodingAgentRuntime as unknown as Record<string, unknown>;
type SkillInvocationMessageComponentShape = { prototype: unknown };
const skillInvocationMessageComponent =
  typeof piCodingAgentExports.SkillInvocationMessageComponent === "function"
    ? (piCodingAgentExports.SkillInvocationMessageComponent as SkillInvocationMessageComponentShape)
    : undefined;

export function patchMessageBoxes(
  borderColors: { compaction: string; branch: string; skill: string },
  icons = false,
  enabled = true,
): void {
  messageOptions.set({ enabled, borderColors, icons });
  if (!enabled) return;
  for (const [cls, kind] of [
    [CompactionSummaryMessageComponent, "compaction"],
    [BranchSummaryMessageComponent, "branch"],
    [skillInvocationMessageComponent, "skill"],
  ] as const) {
    if (!cls) continue;
    const proto = cls.prototype as unknown as MessageBoxInternals & { __toolboxFramed?: boolean };
    if (proto.__toolboxFramed) continue;
    proto.__toolboxFramed = true;

    const originalRender = proto.render;
    const icon = MESSAGE_ICONS[kind];

    proto.render = function (this: MessageBoxInternals, width: number): string[] {
      const options = messageOptions.get();
      const theme = getTheme();
      if (!theme || !options?.enabled || !tidyEnabled.get()) return originalRender.call(this, width);
      try {
        const { icons } = options;
        const borderColor = options.borderColors[kind];
        const w = Math.max(4, width);
        const contentWidth = Math.max(1, icons ? w - 6 : w - 4);
        const content: string[] = [];
        for (const child of this.children) {
          for (const line of child.render(contentWidth)) {
            content.push(stripBackgroundFills(line));
          }
        }
        if (content.length === 0) return [];

        const sample = paint(theme, borderColor, "·");
        const cache = this.__msgFrameCache;
        if (
          cache &&
          cache.width === w &&
          cache.sample === sample &&
          cache.icons === icons &&
          sameLines(cache.lines, content)
        )
          return cache.out;

        const lifted = content[0] !== undefined && visibleText(content[0]).trim() === `[${kind}]`
          ? trimTrailingSpaces(content[0]).trim()
          : "";
        const body = lifted ? trimBlankEdges(content.slice(1)) : content;
        const label = lifted && icons ? `${paint(theme, borderColor, icon)} ${lifted}` : lifted;
        const padded = body.map((line, i) => (icons && i === 0 && !label ? ` ${icon} ${line}` : ` ${line}`));

        const out = drawFrame(padded, w, theme, borderColor);
        if (label) out[0] = labeledTopBorder(w, theme, borderColor, clipToWidth(label, Math.max(1, w - 6)));
        this.__msgFrameCache = { width: w, sample, icons, lines: content, out };
        return out;
      } catch {
        return originalRender.call(this, width);
      }
    };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Container boxes (user messages / extension custom messages)
// ═══════════════════════════════════════════════════════════════════════════

export interface ContainerBoxOptions {
  icons?: boolean;
  /**
   * Frame user messages too (`userMessageStyle: "frame"`). The default
   * "rail" style is drawn by user-message.ts. While false, this patch leaves
   * UserMessageComponent alone (and is not installed if it never was).
   */
  includeUser?: boolean;
  /** Align the framed user message and its label; other message kinds stay left. */
  userAlign?: "left" | "right";
  /** The widest a framed user message's text gets: `"auto"`, a fraction of the width, or columns. */
  userMaxWidth?: number | "auto";
  /** The framed user message's time next to its icon. */
  userTime?: boolean;
  /** `tidy.messageTimeFormat`. */
  timeFormat?: string;
  /** `tidy.messageHeaderStyle`. */
  headerStyle?: HeaderStyle;
  /** False turns installed patches into pass-throughs and installs nothing new. */
  enabled?: boolean;
}

const containerOptions = liveSlot<ResolvedContainerOptions | undefined>("container-box-options", undefined);

export function patchContainerBoxes(
  borderColors: { user: string; custom: string },
  options: ContainerBoxOptions = {},
): void {
  const {
    icons = false,
    includeUser = false,
    enabled = true,
    userAlign = "left",
    userMaxWidth = "auto",
    userTime = true,
    timeFormat = "auto",
    headerStyle = "inline",
  } = options;

  containerOptions.set({
    enabled,
    borderColors,
    icons,
    includeUser,
    userAlign,
    userMaxWidth,
    userTime,
    timeFormat,
    headerStyle,
  });

  if (!enabled) return;
  if (includeUser) installUserMessageTimes();

  const patch = (cls: { prototype: unknown }, kind: "user" | "custom") => {
    const proto = cls.prototype as ContainerBoxInternals & { __toolboxFramed?: boolean };
    if (proto.__toolboxFramed) return;
    proto.__toolboxFramed = true;

    const originalRender = proto.render;
    const isUserMessage = kind === "user";

    proto.render = function (this: ContainerBoxInternals, width: number): string[] {
      const live = containerOptions.get();
      const theme = getTheme();
      if (!theme || !live?.enabled || !tidyEnabled.get() || (isUserMessage && !live.includeUser)) {
        return originalRender.call(this, width);
      }
      try {
        if (isUserMessage) {
          return renderFramedUserMessage(this, width, live, theme, originalRender);
        }
        return renderFramedCustomMessage(this, width, live, theme, originalRender);
      } catch {
        this.__customFrame = undefined;
        return originalRender.call(this, width);
      }
    };

    const inheritedMouse = (proto as unknown as { handleMouse?: (event: any) => unknown }).handleMouse;
    (proto as unknown as Record<string, unknown>).handleMouse = function (this: ContainerBoxInternals, event: any) {
      const live = containerOptions.get();
      if (!live?.enabled || !tidyEnabled.get()) return inheritedMouse?.call(this, event);
      return handleContainerMouse(this, event, live, inheritedMouse);
    };
  };

  if (includeUser) patch(UserMessageComponent, "user");
  patch(CustomMessageComponent, "custom");
}
