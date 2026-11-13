/**
 * Starline's rainbow decoration mode: stored in `starline.json` `features.rainbow`
 * (the file Starline already owns) and cached for the render path, which asks
 * `isRainbowMode()` on every frame.
 */

import { loadConfig, saveUiFeaturesPatch } from "./config";

let rainbowMode: boolean | undefined;

export function isRainbowMode(): boolean {
	if (rainbowMode === undefined) {
		try {
			rainbowMode = loadConfig().features.rainbow;
		} catch {
			rainbowMode = false;
		}
	}
	return rainbowMode;
}

/** Update the session flag without touching `starline.json` (the config already did). */
export function syncRainbowMode(active: boolean): void {
	rainbowMode = active;
}

/** Flip the mode and persist it, unless the config file cannot be written. */
export function setRainbowMode(active: boolean): void {
	rainbowMode = active;
	try {
		saveUiFeaturesPatch({ rainbow: active });
	} catch {
		// A read-only or broken config must not break the render: keep the
		// session value and let the next launch fall back to the saved one.
	}
}

export function toggleRainbowMode(): boolean {
	const next = !isRainbowMode();
	setRainbowMode(next);
	return next;
}
