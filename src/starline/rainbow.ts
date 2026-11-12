import { paint } from "../tidy/draw/paint.ts";
import type { ThemeLike } from "../tidy/theme-access.ts";

const RAINBOW_COLORS = [
  "#ff4500", // Red-Orange
  "#ffa500", // Orange
  "#ffd700", // Yellow
  "#32cd32", // Green
  "#00ced1", // Cyan
  "#1e90ff", // Blue
  "#9370db", // Purple
  "#ff1493", // Pink
];

export function paintRainbow(theme: ThemeLike, text: string): string {
  const chars = [...text];
  let colorIdx = 0;
  return chars.map((ch) => {
    if (ch === "\n" || ch === "\r" || ch.trim() === "") return ch;
    const hex = RAINBOW_COLORS[colorIdx % RAINBOW_COLORS.length];
    colorIdx++;
    return paint(theme, hex, ch);
  }).join("");
}
