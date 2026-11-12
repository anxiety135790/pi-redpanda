let rainbowMode = false;

export function isRainbowMode(): boolean {
  return rainbowMode;
}

export function setRainbowMode(active: boolean): void {
  rainbowMode = active;
}

export function toggleRainbowMode(): boolean {
  rainbowMode = !rainbowMode;
  return rainbowMode;
}
