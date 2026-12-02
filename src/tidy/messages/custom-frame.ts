import { getMarkdownTheme } from "@earendil-works/pi-coding-agent";
import { Markdown, visibleWidth } from "@earendil-works/pi-tui";
import {
  clipToWidth,
  drawFrame,
  labeledTopBorder,
  sameLines,
  stripBackgroundFills,
  trimBlankEdges,
  trimTrailingSpaces,
  visibleText,
} from "../draw/frame-draw.ts";
import { MESSAGE_ICONS, TOOL_ICONS } from "../draw/icons.ts";
import { paint } from "../../shared/paint.ts";
import type { ThemeLike } from "../../shared/theme-access.ts";
import { noticeBodyText, noticeLabel, noticeText, type NoticeLabel } from "./extension-notice.ts";
import type { ContainerBoxInternals, ResolvedContainerOptions } from "./user-frame.ts";

export interface CustomRender {
  render(width: number): string[];
  handleMouse?(event: unknown): unknown;
}

/** Rows of a notice's own text shown before it is opened. */
export const NOTICE_LINES = 1;
/** Open state per message object: pi keeps the message across rebuilds. */
export const noticeOpen = new WeakMap<object, boolean>();
/** Markdown costs more than the frame around it, so its rows are kept per message. */
export const noticeBodies = new WeakMap<object, { key: string; lines: readonly string[] }>();

/** The notice's own text as rows: one row while closed, everything once open. */
export function noticeBody(
  message: object & { content?: unknown },
  width: number,
  open: boolean,
  theme: ThemeLike,
  label: NoticeLabel,
): readonly string[] {
  const text = noticeBodyText(message, label).trim();
  if (!text) return [];
  const key = `${width}:${open}:${label.name ?? ""}:${label.status ?? ""}`;
  const cached = noticeBodies.get(message);
  if (cached?.key === key) return cached.lines;
  const rows = new Markdown(
    text,
    0,
    0,
    getMarkdownTheme(),
    { color: (line: string) => theme.fg("customMessageText", line) },
  ).render(width);
  const lines = open ? rows : rows.slice(0, NOTICE_LINES);
  noticeBodies.set(message, { key, lines });
  return lines;
}

/**
 * A notice Tidy draws itself: `╭─ <icon> worker needs attention ─╮`, the text
 * the model read as the body, and a click that opens the rest of it.
 */
export function frameNotice(
  component: ContainerBoxInternals & { message?: { customType?: unknown; content?: unknown } },
  notice: NoticeLabel,
  width: number,
  live: ResolvedContainerOptions,
  theme: ThemeLike,
): string[] {
  const { icons } = live;
  const tone = notice.tone ?? live.borderColors.custom;
  const w = Math.max(4, width);
  const contentWidth = Math.max(1, icons ? w - 4 : w - 2);
  const message = component.message ?? {};
  const open =
    noticeOpen.get(message) ?? (component as unknown as { _expanded?: boolean })._expanded === true;
  const body = noticeBody(message, contentWidth, open, theme, notice);
  const label = [
    icons ? paint(theme, tone, TOOL_ICONS.subagent!) : "",
    notice.name ?? "",
    notice.status ? paint(theme, tone, notice.status) : "",
  ]
    .filter(Boolean)
    .join(" ");
  const clipped = clipToWidth(label, Math.max(1, w - 6));
  const out = drawFrame(body.map((line) => ` ${line}`), w, theme, tone);
  out[0] = labeledTopBorder(w, theme, tone, clipped, "left", 1, visibleWidth(clipped) + (icons ? 1 : 0));
  component.__noticeFrame = { rows: out.length };
  return out;
}

export function customKindIcon(component: ContainerBoxInternals, icons: boolean): string {
  if (!icons) return "";
  const type = (component as unknown as { message?: { customType?: unknown } }).message?.customType;
  return typeof type === "string" && type.startsWith("subagent")
    ? TOOL_ICONS.subagent!
    : MESSAGE_ICONS.custom;
}

/**
 * Frame a message whose body an extension renderer drew.
 */
export function frameCustom(
  component: ContainerBoxInternals,
  custom: CustomRender,
  width: number,
  live: ResolvedContainerOptions,
  theme: ThemeLike,
): string[] {
  const { icons } = live;
  const borderColor = live.borderColors.custom;
  const w = Math.max(4, width);
  const contentWidth = Math.max(1, icons ? w - 4 : w - 2);
  const raw = custom.render(contentWidth);
  let start = 0;
  let end = raw.length;
  while (start < end && visibleText(raw[start]!).trim() === "") start++;
  while (end > start && visibleText(raw[end - 1]!).trim() === "") end--;
  const content = raw.slice(start, end);
  component.__customFrame = content.length
    ? { target: custom, top: 1, trimTop: start, inset: 2, width: contentWidth, height: raw.length, rows: content.length }
    : undefined;
  if (content.length === 0) return [];
  const out = drawFrame(content.map((line) => ` ${line}`), w, theme, borderColor);
  const glyph = customKindIcon(component, icons);
  if (glyph) out[0] = labeledTopBorder(w, theme, borderColor, paint(theme, borderColor, glyph));
  return out;
}

export function renderFramedCustomMessage(
  component: ContainerBoxInternals,
  width: number,
  live: ResolvedContainerOptions,
  theme: ThemeLike,
  originalRender: (width: number) => string[],
): string[] {
  const message = (component as unknown as { message?: Parameters<typeof noticeLabel>[0] & { content?: unknown } }).message;
  const notice = noticeLabel(message);
  if (notice && (notice.name || notice.status || noticeText(message).trim())) {
    component.__customFrame = undefined;
    return frameNotice(component, notice, width, live, theme);
  }

  const custom = component.customComponent;
  if (custom && typeof custom.render === "function") {
    return frameCustom(component, custom, width, live, theme);
  }

  const box = component.box ?? component.children[0];
  if (!box) return originalRender.call(component, width);

  const { icons } = live;
  const borderColor = live.borderColors.custom;
  const w = Math.max(4, width);
  const icon = MESSAGE_ICONS.custom;
  const iconInRow = icons;
  const boxWidth = w - 2;
  const raw = box.render(iconInRow ? w - 4 : boxWidth).map(stripBackgroundFills);
  let content = trimBlankEdges(raw);
  if (content.length === 0) return [];

  const customType = (component as any).message?.customType;
  const labelText = typeof customType === "string" ? `[${customType}]` : "";
  const lifted =
    labelText && visibleText(content[0]).trim() === labelText
      ? trimTrailingSpaces(content[0]).trim()
      : "";
  if (lifted) content = trimBlankEdges(content.slice(1));
  if (iconInRow && !lifted) content[0] = ` ${icon} ${content[0].replace(/^ +/, "")}`;
  const label = lifted && icons ? `${paint(theme, borderColor, icon)} ${lifted}` : lifted;

  const sample = paint(theme, borderColor, "·");
  const cache = component.__msgFrameCache;
  if (
    cache &&
    cache.width === w &&
    cache.sample === sample &&
    cache.icons === icons &&
    sameLines(cache.lines, content)
  ) {
    return cache.out;
  }

  const framed = drawFrame(content, w, theme, borderColor);
  if (label) {
    framed[0] = labeledTopBorder(w, theme, borderColor, clipToWidth(label, Math.max(1, w - 6)));
  }
  const out = ["", ...framed];

  component.__msgFrameCache = {
    width: w,
    sample,
    icons,
    align: "left",
    maxWidth: live.userMaxWidth,
    timeFormat: live.timeFormat,
    headerStyle: live.headerStyle,
    labelMinute: 0,
    labelTime: undefined,
    lines: content,
    out,
  };
  return out;
}

export function handleContainerMouse(
  component: ContainerBoxInternals,
  event: any,
  live: ResolvedContainerOptions | undefined,
  inheritedMouse?: (event: any) => unknown,
): unknown {
  const notice = component.__noticeFrame;
  if (notice) {
    if (event?.y < 0 || event.y >= notice.rows) return undefined;
    if (event.type !== "click" || (event.button !== "left" && event.button !== 0)) return undefined;
    const message = (component as unknown as { message?: object }).message;
    if (message) {
      noticeOpen.set(
        message,
        !(noticeOpen.get(message) ?? (component as unknown as { _expanded?: boolean })._expanded === true),
      );
    }
    return { handled: true, render: true };
  }

  const geometry = component.__customFrame;
  const inside = geometry && event?.y >= geometry.top && event.y < geometry.top + geometry.rows;
  if (!geometry || !inside || typeof geometry.target.handleMouse !== "function") {
    return inheritedMouse?.call(component, event);
  }
  return geometry.target.handleMouse({
    ...event,
    x: event.x - geometry.inset,
    y: event.y - geometry.top + geometry.trimTop,
    width: geometry.width,
    height: geometry.height,
  });
}
