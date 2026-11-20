import { execFile } from "node:child_process";

/**
 * Open a URL in the user's browser.
 *
 * Only `http:` and `https:` URLs are accepted: a forge can return a link, and a
 * `file:`, `javascript:` or custom-scheme URL must never reach an OS opener.
 *
 * `execFile` rather than a shell: the URL is passed as one argument. On Windows
 * `rundll32 url.dll,FileProtocolHandler` is used instead of `cmd /c start`, so no
 * command interpreter ever parses the URL. Fire and forget — a headless or
 * remote session may have no browser at all, and a click that cannot open one
 * must not throw into the render loop.
 */

export interface OpenCommand {
	command: string;
	args: string[];
}

/** Return the normalized http(s) URL, or undefined for every other scheme. */
export function normalizeExternalUrl(url: string): string | undefined {
	if (!url || typeof url !== "string") return undefined;
	try {
		const parsed = new URL(url.trim());
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
		if (!parsed.hostname) return undefined;
		return parsed.href;
	} catch {
		return undefined;
	}
}

export function openCommandFor(
	url: string,
	platform: NodeJS.Platform = process.platform,
): OpenCommand | undefined {
	const safeUrl = normalizeExternalUrl(url);
	if (!safeUrl) return undefined;
	if (platform === "darwin") return { command: "open", args: [safeUrl] };
	if (platform === "win32") {
		// No cmd.exe: the URL is a single rundll32 argument, never a command line.
		return { command: "rundll32.exe", args: ["url.dll,FileProtocolHandler", safeUrl] };
	}
	return { command: "xdg-open", args: [safeUrl] };
}

export function openExternalUrl(url: string): void {
	const opener = openCommandFor(url);
	if (!opener) return;
	try {
		const child = execFile(opener.command, opener.args, () => {
			// A failed open is not worth a message: the user sees that nothing happened.
		});
		child.on("error", () => {});
		child.unref();
	} catch {
		// No opener on this machine.
	}
}
