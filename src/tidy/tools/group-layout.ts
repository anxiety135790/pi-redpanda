import { homedir } from "node:os";
import { visibleWidth } from "@earendil-works/pi-tui";
import { clipToWidth, visibleText } from "../draw/frame-draw.ts";
import { hoverBand } from "../hover.ts";
import type { ThemeLike } from "../../shared/theme-access.ts";
import {
  ANIMATE_MS,
  type JobDetails,
  jobNotes,
  type JobState,
  jobsForTool,
  spinnerFrame,
} from "./background-jobs.ts";
import { groupMembers, summaryFor } from "./tool-groups.ts";
import { formatDuration, formatGroupLine, summarizeResult } from "./tool-lines.ts";

/** `$HOME` as `~`, the form a title shows its path in. */
export function shortenPath(path: string): string {
  const home = homedir();
  if (home && path.startsWith(home)) {
    const rest = path.slice(home.length);
    if (rest === "" || rest.startsWith("/") || rest.startsWith("\\")) {
      return `~${rest}`;
    }
  }
  return path;
}

/**
 * The narrowest name column whose arguments start where a thinking row's text
 * does: `bash ✓` has to fill the width of `thinking`. Every group gets it, so a
 * thought arriving later does not move the rows, and groups line up with each other.
 */
export const NAME_COLUMN_MIN = 6;

/** Cells the tool-name column may take before an argument column stops paying off. */
export const NAME_COLUMN_MAX = 14;

export interface AlignTarget {
  toolName: string;
  result?: { durationMs?: number; isError?: boolean; content?: unknown; details?: unknown };
}

export function computeGroupAlign(
  members: readonly AlignTarget[],
): { name: number; note: number; duration: number } {
  let name = NAME_COLUMN_MIN;
  let note = 0;
  let duration = 0;
  for (const member of members) {
    name = Math.max(name, visibleWidth(member.toolName));
    note = Math.max(note, visibleWidth(summarizeResult(member.toolName, member.result)));
    duration = Math.max(duration, visibleWidth(formatDuration(member.result?.durationMs ?? 0)));
  }
  name = Math.min(name, NAME_COLUMN_MAX);
  return { name, note, duration };
}

interface AlignEntry {
  count: number;
  settled: number;
  name: number;
  note: number;
  duration: number;
}

const alignCache = new WeakMap<readonly object[], AlignEntry>();

export function groupAlign(anchor: object): { name: number; note: number; duration: number } {
  const members = groupMembers(anchor);
  let settled = 0;
  for (const member of members) if (member.result) settled++;
  const cached = alignCache.get(members);
  if (cached && cached.count === members.length && cached.settled === settled) return cached;

  const computed = computeGroupAlign(members);
  const entry: AlignEntry = { count: members.length, settled, ...computed };
  alignCache.set(members, entry);
  return entry;
}

/**
 * The rail with a tick: `├─`. Used by an opened call's row, whose output hangs
 * below it — the horizontal line is what points at the row the block belongs to.
 */
export function tickGutter(theme: ThemeLike): string {
  return ` ${theme.fg("borderMuted", "├─")}`;
}

export function withoutLead(row: string): string {
  const plain = visibleText(row);
  const lead = plain.match(/^[ ⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏✓✗●▸▾▶]+/u)?.[0] ?? "";
  return lead ? row.slice(lead.length) : row;
}

/** A quarter-turn frame that follows the wall clock, so any repaint advances it. */
export function thinkingSpinner(now: number): string {
  return spinnerFrame({ id: "", name: "", status: "running", startTime: now }, now);
}

/** The header's glyph: spinning while any running job is young, then still. */
export function groupSpinner(jobs: JobState[]): string {
  const now = Date.now();
  const running = jobs.filter((job) => job.status === "running");
  const young = running.some((job) => job.startTime === undefined || now - job.startTime < ANIMATE_MS);
  return young ? spinnerFrame({ id: "", name: "", status: "running", startTime: now }, now) : "●";
}

export function jobText(text: string): string {
  return text.replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
}

/** At most a few rows: a watcher that ticks every second must not grow the group. */
const NOTE_ROWS = 3;

export function jobNoteRows(job: JobState, theme: ThemeLike, pad: string): string[] {
  const notes = jobNotes(job);
  if (notes.length === 0) return [];
  const shown = notes.slice(-NOTE_ROWS);
  const earlier = notes.length - shown.length;
  const rows = shown.map((note) => `${pad}${theme.fg("muted", `· ${note.text}`)}`);
  if (earlier > 0) rows.unshift(`${pad}${theme.fg("muted", `· +${earlier} earlier`)}`);
  return rows;
}

export function renderJobDetails(job: JobState, details: JobDetails, theme: ThemeLike): string[] {
  const lines = [theme.fg("muted", `id: ${jobText(job.id)}`)];
  if (details.command) lines.push(theme.fg("toolOutput", `$ ${jobText(details.command)}`));
  if (details.cwd) lines.push(theme.fg("muted", `cwd: ${jobText(details.cwd)}`));
  if (!details.logs) lines.push(theme.fg("muted", "Logs unavailable."));
  else if (details.logs.length === 0) lines.push(theme.fg("muted", "No output yet."));
  else for (const entry of details.logs) {
    lines.push(theme.fg(entry.type === "stderr" ? "error" : "toolOutput", `${entry.type}: ${jobText(entry.text)}`));
  }
  return lines;
}

const headerLines = new WeakMap<object, { key: string; line: string }>();

export function groupHeaderLine(
  anchor: object,
  header: "closed" | "open",
  theme: ThemeLike,
  width: number,
  icons: boolean,
  hovered: boolean,
  now: number,
  thinkingColorFor: () => string,
): string | undefined {
  const jobs: JobState[] = [];
  const summary = summaryFor(
    anchor,
    (member) => {
      const owned = jobsForTool(member as any);
      jobs.push(...owned);
      return owned;
    },
    now,
  );
  if (!summary) return undefined;
  const spinner = summary.thinking ? thinkingSpinner(now) : groupSpinner(jobs);
  const thinkingColor = thinkingColorFor();

  const key = [
    summary.count,
    summary.breakdown.map(({ name, count }) => `${name}×${count}`).join(" "),
    summary.thoughts,
    summary.thinking,
    summary.durationMs,
    summary.running ?? "",
    summary.failed,
    summary.jobsRunning,
    header,
    spinner,
    hovered,
    width,
    icons,
    thinkingColor,
    theme.fg("accent", "·"),
  ].join("\u0000");

  const cached = headerLines.get(anchor);
  if (cached?.key === key) return cached.line;

  const formatted = formatGroupLine(summary, theme, {
    icons,
    open: header === "open",
    spinner,
    thinkingColor,
    hovered,
  });
  const line = hovered ? hoverBand(formatted, width, theme) : clipToWidth(formatted, width, "…");
  headerLines.set(anchor, { key, line });
  return line;
}
