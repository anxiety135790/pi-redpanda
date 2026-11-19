/**
 * Two-stage Skill catalog indexer (inspired by Cindy `personal-skill-library`).
 * Generates `<agent-dir>/skill-catalog.jsonl` with `bodyStartLine` so skills
 * can be searched cheaply and read on demand.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "../omp/config.ts";

export interface SkillCatalogEntry {
	slug: string;
	name: string;
	description: string;
	updatedAt: string;
	filePath: string;
	bodyStartLine: number;
}

function unquoteYaml(raw: string): string {
	const trimmed = raw.trim();
	if (
		(trimmed.startsWith('"') && trimmed.endsWith('"')) ||
		(trimmed.startsWith("'") && trimmed.endsWith("'"))
	) {
		return trimmed.slice(1, -1);
	}
	return trimmed;
}

/** Parse YAML frontmatter and compute 1-indexed `bodyStartLine` for a SKILL.md file. */
export function parseSkillFrontmatter(
	content: string,
	fallbackSlug: string,
): { name: string; description: string; bodyStartLine: number } {
	const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);
	let name = fallbackSlug;
	let description = "";
	let bodyStartLine = 1;

	if (lines[0]?.trim() !== "---") {
		return { name, description, bodyStartLine };
	}

	let closingIdx = -1;
	for (let i = 1; i < lines.length; i++) {
		if (lines[i]?.trim() === "---") {
			closingIdx = i;
			break;
		}
		const line = lines[i] ?? "";
		const match = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
		if (!match) continue;
		const key = match[1];
		const rawValue = (match[2] ?? "").trim();
		if (key === "description" && /^[|>][+-]?$/.test(rawValue)) {
			const blockLines: string[] = [];
			for (let j = i + 1; j < lines.length; j++) {
				const sub = lines[j] ?? "";
				if (sub.trim() === "---") break;
				if (/^\s+/.test(sub)) {
					blockLines.push(sub.trim());
					i = j;
				} else if (sub.trim() === "") {
					i = j;
				} else {
					break;
				}
			}
			const joined = blockLines.join(" ").trim();
			if (joined) description = joined;
			continue;
		}
		const value = unquoteYaml(rawValue);
		if (key === "name" && value) name = value;
		if (key === "description" && value) description = value;
	}

	if (closingIdx !== -1) {
		bodyStartLine = closingIdx + 2;
		while (bodyStartLine <= lines.length && lines[bodyStartLine - 1]?.trim() === "") {
			bodyStartLine += 1;
		}
		if (bodyStartLine > lines.length) {
			bodyStartLine = closingIdx + 2;
		}
	}

	return { name, description, bodyStartLine };
}

export function getSkillCatalogPath(agentDir = getAgentDir()): string {
	return path.join(agentDir, "skill-catalog.jsonl");
}

function collectSkillDirs(roots: string[]): Array<{ slug: string; skillMdPath: string }> {
	const seenSlugs = new Set<string>();
	const found: Array<{ slug: string; skillMdPath: string }> = [];

	for (const root of roots) {
		if (!root || !fs.existsSync(root)) continue;
		let entries: fs.Dirent[];
		try {
			entries = fs.readdirSync(root, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const entry of entries) {
			let isDir = entry.isDirectory();
			if (!isDir && entry.isSymbolicLink()) {
				try {
					isDir = fs.statSync(path.join(root, entry.name)).isDirectory();
				} catch {
					isDir = false;
				}
			}
			if (!isDir) continue;
			const slug = entry.name;
			if (seenSlugs.has(slug)) continue;
			const skillMdPath = path.join(root, slug, "SKILL.md");
			if (!fs.existsSync(skillMdPath)) continue;
			seenSlugs.add(slug);
			found.push({ slug, skillMdPath });
		}
	}

	return found.sort((a, b) => a.slug.localeCompare(b.slug));
}

/** Scan skill roots and write `skill-catalog.jsonl` atomically when `outputPath` is provided. */
export function buildSkillCatalog(
	skillRoots?: string[],
	outputPath = getSkillCatalogPath(),
): SkillCatalogEntry[] {
	const agentDir = getAgentDir();
	const roots = skillRoots ?? [
		path.join(agentDir, "skills"),
		path.join(process.cwd(), ".agents", "skills"),
	];

	const entries: SkillCatalogEntry[] = [];
	for (const { slug, skillMdPath } of collectSkillDirs(roots)) {
		try {
			const content = fs.readFileSync(skillMdPath, "utf8");
			const stat = fs.statSync(skillMdPath);
			const parsed = parseSkillFrontmatter(content, slug);
			entries.push({
				slug,
				name: parsed.name,
				description: parsed.description,
				updatedAt: stat.mtime.toISOString(),
				filePath: skillMdPath,
				bodyStartLine: parsed.bodyStartLine,
			});
		} catch {
			// Skip unreadable skill files without failing catalog generation.
		}
	}

	if (outputPath) {
		fs.mkdirSync(path.dirname(outputPath), { recursive: true });
		const jsonl = entries.map((e) => JSON.stringify(e)).join("\n") + (entries.length ? "\n" : "");
		fs.writeFileSync(outputPath, jsonl, "utf8");
	}

	return entries;
}

/** Filter catalog entries by case-insensitive keyword tokens. */
export function searchSkillCatalog(query: string, entries: SkillCatalogEntry[]): SkillCatalogEntry[] {
	const tokens = query
		.trim()
		.toLowerCase()
		.split(/\s+/)
		.filter(Boolean);
	if (tokens.length === 0) return entries;

	return entries.filter((entry) => {
		const haystack = `${entry.slug} ${entry.name} ${entry.description}`.toLowerCase();
		return tokens.every((tok) => haystack.includes(tok));
	});
}

export function initSkillCatalog(pi: ExtensionAPI) {
	pi.registerCommand("skill-catalog", {
		description: "Build or search the two-stage skill catalog (skill-catalog.jsonl)",
		handler: async (args, ctx) => {
			const raw = typeof args === "string" ? args.trim() : "";
			const catalogPath = getSkillCatalogPath();

			if (!raw || raw.toLowerCase() === "rebuild") {
				const entries = buildSkillCatalog(undefined, catalogPath);
				ctx.ui?.notify?.(
					`📚 Rebuilt skill catalog: ${entries.length} skill(s)\nPath: ${catalogPath}`,
					"info",
				);
				return;
			}

			const searchMatch = raw.match(/^search(?:\s+(.*))?$/i);
			const query = searchMatch ? (searchMatch[1] ?? "").trim() : raw;
			if (searchMatch && !query) {
				ctx.ui?.notify?.("Usage: /skill-catalog search <keywords> or /skill-catalog rebuild", "info");
				return;
			}
			const entries = buildSkillCatalog(undefined, catalogPath);
			const matches = searchSkillCatalog(query, entries);
			if (matches.length === 0) {
				ctx.ui?.notify?.(`🔍 No skills matched "${query}" (${entries.length} indexed)`, "info");
				return;
			}

			const preview = matches
				.slice(0, 8)
				.map(
					(m) =>
						`- ${m.name} (${m.slug}) [L${m.bodyStartLine}]: ${m.description || "No description"}\n  ${m.filePath}`,
				)
				.join("\n");
			ctx.ui?.notify?.(`🔍 Skill search results (${matches.length}):\n${preview}`, "info");
		},
	});
}
