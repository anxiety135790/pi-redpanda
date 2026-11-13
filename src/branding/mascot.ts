/**
 * One random pixel mascot for the startup header, read on demand: loading all
 * sixteen files at every start would be sixteen sync reads for one picture.
 */

import * as fs from "node:fs";
import * as path from "node:path";

const FALLBACK_MASCOT = [
	"      /\\___/\\      ",
	"    //  o o  \\\\    ",
	"   ((   ^   ))     ",
	"    (  =^=  )      ",
];

const MASCOT_COUNT = 16;

export function loadRandomMascot(): string[] {
	const index = Math.floor(Math.random() * MASCOT_COUNT) + 1;
	try {
		const file = path.join(__dirname, "..", "red-panda-library", `red-panda-${index}.txt`);
		if (fs.existsSync(file)) {
			return fs
				.readFileSync(file, "utf8")
				.split(/\r?\n/)
				.filter((line) => line.length > 0);
		}
	} catch {
		// A missing or unreadable library is not an error: use the built-in mascot.
	}
	return FALLBACK_MASCOT;
}
