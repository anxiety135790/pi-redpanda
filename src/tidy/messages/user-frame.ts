import { Markdown, visibleWidth } from "@earendil-works/pi-tui";
import {
  clipToWidth,
  drawFrame,
  formatMessageTime,
  type HeaderStyle,
  italicDim,
  labeledTopBorder,
  messageHeader,
  sameLines,
  stripBackgroundFills,
  trimBlankEdges,
  trimTrailingSpaces,
} from "../draw/frame-draw.ts";
import { MESSAGE_ICONS } from "../draw/icons.ts";
import { paint } from "../../shared/paint.ts";
import type { ThemeLike } from "../../shared/theme-access.ts";
import { USER_MESSAGE_TIME } from "./user-message.ts";

export const OSC133_ZONE_START = "\x1b]133;A\x07";
export const OSC133_ZONE_END = "\x1b]133;B\x07";
export const OSC133_ZONE_FINAL = "\x1b]133;C\x07";

export interface ResolvedContainerOptions {
  enabled: boolean;
  borderColors: { user: string; custom: string };
  icons: boolean;
  includeUser: boolean;
  userAlign: "left" | "right";
  userMaxWidth: number | "auto";
  userTime: boolean;
  timeFormat: string;
  headerStyle: HeaderStyle;
}

export interface ContainerBoxInternals {
  children: Array<{ render(width: number): string[] }>;
  box?: { render(width: number): string[] };
  customComponent?: { render(width: number): string[]; handleMouse?(event: unknown): unknown };
  message?: any;
  render(width: number): string[];
  __customFrame?: { target: any; top: number; trimTop: number; inset: number; width: number; height: number; rows: number };
  __noticeFrame?: { rows: number };
  __msgFrameCache?: {
    width: number;
    sample: string;
    icons: boolean;
    align: "left" | "right";
    maxWidth: number | "auto";
    timeFormat: string;
    headerStyle: HeaderStyle;
    labelMinute: number;
    labelTime: number | undefined;
    lines: string[];
    out: string[];
  };
}

/**
 * A user message's frame hugs its text: a one-word prompt gets a small box
 * instead of a full-width one, and a long one still stops at the full width, or
 * at `userMessageMaxWidth` when that is narrower. The text keeps the one-cell
 * inset it has on the left on its right as well.
 * The box stays wider than its label: `╭─ ` and ` ─╮` alone leave the top border
 * a stub on each side, which reads as a cramped label and not as a border (#49).
 */
export function hugContent(
  content: string[],
  width: number,
  labelWidth: number,
): { lines: string[]; width: number } {
  const lines = content.map(trimTrailingSpaces);
  const widest = lines.reduce((max, line) => Math.max(max, visibleWidth(line)), 0);
  const floor = labelWidth > 0 ? labelWidth + 10 : 0;
  return { lines, width: Math.min(width, Math.max(widest + 3, floor)) };
}

/**
 * How wide a framed user message's text renders, in cells: everything inside the
 * border by default, otherwise the `userMessageMaxWidth` cap. A cap below 1 is a
 * fraction of the width pi gave the message. The frame then hugs the wrapped
 * text, and `hugContent` still keeps room for the label.
 */
export function userTextWidth(maxWidth: number | "auto", width: number): number {
  const inside = width - 2;
  if (maxWidth === "auto") return inside;
  const columns = maxWidth <= 1 ? maxWidth * width : maxWidth;
  return Math.max(1, Math.min(inside, Math.floor(columns)));
}

export function renderFramedUserMessage(
  component: ContainerBoxInternals,
  width: number,
  live: ResolvedContainerOptions,
  theme: ThemeLike,
  originalRender: (width: number) => string[],
): string[] {
  const box = component.box ?? component.children[0];
  if (!box) return originalRender.call(component, width);

  const { icons } = live;
  const align = live.userAlign;
  const borderColor = live.borderColors.user;
  const userTime = live.userTime ? (component as any)[USER_MESSAGE_TIME] : undefined;
  const labelMinute = icons && typeof userTime === "number" ? Math.floor(Date.now() / 60_000) : 0;
  const w = Math.max(4, width);

  const boxWidth = userTextWidth(live.userMaxWidth, w);
  const raw = box.render(boxWidth).map(stripBackgroundFills);
  const content = trimBlankEdges(raw);
  if (content.length === 0) return [];

  const sample = paint(theme, borderColor, "·");
  const cache = component.__msgFrameCache;
  if (
    cache &&
    cache.width === w &&
    cache.sample === sample &&
    cache.icons === icons &&
    cache.align === align &&
    cache.maxWidth === live.userMaxWidth &&
    cache.timeFormat === live.timeFormat &&
    cache.headerStyle === live.headerStyle &&
    cache.labelMinute === labelMinute &&
    cache.labelTime === userTime &&
    sameLines(cache.lines, content)
  ) {
    return cache.out;
  }

  const icon = MESSAGE_ICONS.user;
  const header = icons
    ? messageHeader(
        theme,
        borderColor,
        paint(theme, borderColor, icon),
        typeof userTime === "number" ? italicDim(theme, formatMessageTime(userTime, live.timeFormat)) : "",
        live.headerStyle,
        w,
      )
    : undefined;

  const framed = hugContent(content, w, visibleWidth(header?.label ?? ""));
  const frame = drawFrame(framed.lines, framed.width, theme, borderColor);
  if (header) {
    frame[0] = labeledTopBorder(framed.width, theme, borderColor, header.label, align, header.lead);
  }
  const indent = align === "right" ? " ".repeat(w - framed.width) : "";
  const out = indent ? frame.map((line) => indent + line) : frame;

  out[0] = OSC133_ZONE_START + out[0];
  out[out.length - 1] = OSC133_ZONE_END + OSC133_ZONE_FINAL + out[out.length - 1];

  component.__msgFrameCache = {
    width: w,
    sample,
    icons,
    align,
    maxWidth: live.userMaxWidth,
    timeFormat: live.timeFormat,
    headerStyle: live.headerStyle,
    labelMinute,
    labelTime: userTime,
    lines: content,
    out,
  };
  return out;
}
