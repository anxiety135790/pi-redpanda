import { randomUUID } from "node:crypto";
import {
	closeSync,
	existsSync,
	fchmodSync,
	fsyncSync,
	lstatSync,
	openSync,
	readFileSync,
	realpathSync,
	renameSync,
	statSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
	type ColorSourcesConfig,
	type ConfigRecord,
	type ContextStyle,
	type ContextThresholds,
	type ExtensionStatusColorMode,
	type ExtensionStatusPlacement,
	type GitBranchConfig,
	type IconMode,
	isRecord,
	mergeConfig,
	migrateFixedEditorKeys,
	type MouseConfig,
	normalizeGitBranchMaxLength,
	parseContextStyle,
	parseStatusCommands,
	type PathDisplayConfig,
	type PolishedTuiConfig,
	type UiFeaturesConfig,
	validColorSourceEntries,
	validUiFeatureEntries,
} from "./config";
import { normalizeIconMode } from "./icons";

function errorCode(error: unknown): string | undefined {
	return typeof error === "object" && error !== null && "code" in error
		? String(error.code)
		: undefined;
}

type ConfigFileState =
	| { kind: "missing"; record: ConfigRecord; writePath: string }
	| { kind: "valid"; record: ConfigRecord; writePath: string; mode: number }
	| { kind: "corrupt"; error: unknown };

function readConfigFileState(path: string): ConfigFileState {
	let writePath = path;
	try {
		const pathStat = lstatSync(path);
		if (pathStat.isSymbolicLink()) writePath = realpathSync(path);
		const targetStat = statSync(writePath);
		const parsed = JSON.parse(readFileSync(writePath, "utf8"));
		return isRecord(parsed)
			? { kind: "valid", record: parsed, writePath, mode: targetStat.mode & 0o7777 }
			: { kind: "corrupt", error: new Error("top-level value must be a JSON object") };
	} catch (error) {
		if (errorCode(error) === "ENOENT") {
			try {
				lstatSync(path);
			} catch (pathError) {
				if (errorCode(pathError) === "ENOENT")
					return { kind: "missing", record: {}, writePath: path };
			}
		}
		return { kind: "corrupt", error };
	}
}

function writeConfigAtomically(path: string, record: ConfigRecord, mode?: number): void {
	const tempPath = join(dirname(path), `.${basename(path)}.${process.pid}.${randomUUID()}.tmp`);
	let file: number | undefined;
	try {
		file = openSync(tempPath, "wx", mode ?? 0o666);
		if (mode !== undefined) fchmodSync(file, mode);
		writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, "utf8");
		fsyncSync(file);
		closeSync(file);
		file = undefined;
		renameSync(tempPath, path);
	} catch (error) {
		if (file !== undefined) {
			try {
				closeSync(file);
			} catch {}
		}
		try {
			unlinkSync(tempPath);
		} catch (cleanupError) {
			if (errorCode(cleanupError) !== "ENOENT") {
				// Preserve the persistence failure; the best-effort cleanup error is secondary.
			}
		}
		throw error;
	}
}

function mutateConfig(path: string, mutate: (record: ConfigRecord) => void): PolishedTuiConfig {
	const state = readConfigFileState(path);
	if (state.kind === "corrupt") {
		const detail = state.error instanceof Error ? ` (${state.error.message})` : "";
		throw new Error(
			`Refusing to save Starline config because ${path} is corrupt or unreadable; fix or remove it first.${detail}`,
		);
	}
	mutate(state.record);
	writeConfigAtomically(
		state.writePath,
		state.record,
		state.kind === "valid" ? state.mode : undefined,
	);
	return mergeConfig(state.record);
}

export function ensureConfigExists(): void {
	// Intentionally left as a no-op. Starline config is user-owned and
	// compatibility-sensitive: runtime defaults come from `mergeConfig({})`, and
	// the extension should not persist opinionated defaults unless the user
	// explicitly changes a setting.
}

export function resolveConfigPath(): string {
	const agentDir = process.env.PI_CODING_AGENT_DIR?.trim();
	return agentDir ? join(agentDir, "starline.json") : join(homedir(), ".pi", "agent", "starline.json");
}

export const configPath = resolveConfigPath();

let warnedMovedUserMessageKeys = false;

/**
 * User message styling moved to pi-tidy in 0.9. Its keys are ignored here; say
 * so once per process rather than letting a setting stop working in silence.
 */
function warnMovedUserMessageKeys(record: Record<string, unknown>): void {
	if (warnedMovedUserMessageKeys) return;
	const colors = isRecord(record.colors) ? record.colors : {};
	const colorSources = isRecord(record.colorSources) ? record.colorSources : {};
	const moved = [
		"userMessagePaddingY" in record && "userMessagePaddingY",
		"userMessageBorder" in colors && "colors.userMessageBorder",
		"userMessageText" in colors && "colors.userMessageText",
		"userMessages" in colorSources && "colorSources.userMessages",
	].filter((key): key is string => Boolean(key));
	if (moved.length === 0) return;
	warnedMovedUserMessageKeys = true;
	console.warn(
		`[starline] User messages are styled by pi-tidy now (its userMessageStyle, userMessagePaddingY and userMessageColors settings); ignoring ${moved.join(", ")}.`,
	);
}

let warnedRejectedStatusCommands = false;

/**
 * A rejected `extensionStatuses.commands` entry does nothing on click, which is
 * indistinguishable from a pill that was never configured. Say which ones were
 * dropped, once per process.
 */
function warnRejectedStatusCommands(record: Record<string, unknown>): void {
	if (warnedRejectedStatusCommands) return;
	const statuses = isRecord(record.extensionStatuses) ? record.extensionStatuses : {};
	const { rejected } = parseStatusCommands(statuses.commands);
	if (rejected.length === 0) return;
	warnedRejectedStatusCommands = true;
	console.warn(
		`[starline] Ignoring extensionStatuses.commands for ${rejected.join(", ")}: a value must be "/name" or "/name args", keyed by a status key without the extensionStatus: prefix, and must not point at /starline.`,
	);
}

export function loadConfig(path = configPath): PolishedTuiConfig {
	try {
		if (!existsSync(path)) return mergeConfig({});
		const parsed = JSON.parse(readFileSync(path, "utf8"));
		if (!isRecord(parsed)) return mergeConfig(parsed);

		const { config, migrated } = migrateFixedEditorKeys(parsed);
		if (migrated) {
			try {
				writeConfigAtomically(path, config);
			} catch {
				// Best effort: still use the migrated config for this run even if
				// the write-back fails (e.g. read-only filesystem).
			}
			console.warn(
				"[starline] Renamed your `fixedEditor` settings to `mouse` — the fixed editor is gone and Pi's own fullscreen mode replaces it. Your choices were kept.",
			);
		}
		warnMovedUserMessageKeys(config);
		warnRejectedStatusCommands(config);
		return mergeConfig(config);
	} catch (error) {
		// Falling back to defaults is right — a broken config must not block a
		// session — but silently forgetting every setting is not. `mutateConfig`
		// refuses loudly on the same file, so say which file was given up on.
		console.warn(
			`[starline] Could not read ${path}; using defaults for this session. ${error instanceof Error ? error.message : String(error)}`,
		);
		return mergeConfig({});
	}
}

export function saveColorSourcesPatch(
	patch: Partial<ColorSourcesConfig>,
	path = configPath,
): PolishedTuiConfig {
	return mutateConfig(path, (record) => {
		const existing = isRecord(record.colorSources)
			? { ...(record.colorSources as Record<string, unknown>) }
			: {};
		record.colorSources = {
			...existing,
			...validColorSourceEntries(patch),
		};
	});
}

export function saveUiFeaturesPatch(
	patch: Partial<UiFeaturesConfig>,
	path = configPath,
): PolishedTuiConfig {
	return mutateConfig(path, (record) => {
		const existing = isRecord(record.features)
			? { ...(record.features as Record<string, unknown>) }
			: {};
		record.features = {
			...existing,
			...validUiFeatureEntries(patch),
		};
	});
}

export function saveIconsModePatch(mode: IconMode, path = configPath): PolishedTuiConfig {
	return mutateConfig(path, (record) => {
		const existing = isRecord(record.icons) ? { ...(record.icons as Record<string, unknown>) } : {};
		record.icons = {
			...existing,
			mode: normalizeIconMode(mode),
		};
	});
}

export function saveContextStylePatch(style: ContextStyle, path = configPath): PolishedTuiConfig {
	return mutateConfig(path, (record) => {
		record.contextStyle = parseContextStyle(style);
	});
}

export function saveContextThresholdsPatch(
	thresholds: Partial<ContextThresholds>,
	path = configPath,
): PolishedTuiConfig {
	return mutateConfig(path, (record) => {
		const existing = isRecord(record.contextThresholds)
			? { ...(record.contextThresholds as Record<string, unknown>) }
			: {};
		record.contextThresholds = {
			...existing,
			...thresholds,
		};
	});
}

export function savePathDisplayPatch(
	patch: Partial<PathDisplayConfig>,
	path = configPath,
): PolishedTuiConfig {
	return mutateConfig(path, (record) => {
		const existing = isRecord(record.pathDisplay)
			? { ...(record.pathDisplay as Record<string, unknown>) }
			: {};
		if (patch.mode !== undefined) existing.mode = patch.mode;
		if (patch.depth !== undefined) existing.depth = patch.depth;
		record.pathDisplay = existing;
	});
}

export function savePillSegmentsPatch(
	segments: readonly string[],
	path = configPath,
): PolishedTuiConfig {
	return mutateConfig(path, (record) => {
		const existing = isRecord(record.pill) ? { ...(record.pill as Record<string, unknown>) } : {};
		record.pill = { ...existing, segments: [...segments] };
	});
}

export function saveGitBranchPatch(
	patch: Partial<GitBranchConfig>,
	path = configPath,
): PolishedTuiConfig {
	return mutateConfig(path, (record) => {
		const existingGit = isRecord(record.git) ? { ...(record.git as Record<string, unknown>) } : {};
		const existingBranch = isRecord(existingGit.branch)
			? { ...(existingGit.branch as Record<string, unknown>) }
			: {};
		if (patch.maxLength !== undefined)
			existingBranch.maxLength = normalizeGitBranchMaxLength(patch.maxLength);
		record.git = { ...existingGit, branch: existingBranch };
	});
}

export function saveExtensionStatusPlacement(
	key: string,
	placement: ExtensionStatusPlacement,
	path = configPath,
): PolishedTuiConfig {
	return mutateConfig(path, (record) => {
		const existingExtensionStatuses = isRecord(record.extensionStatuses)
			? { ...(record.extensionStatuses as Record<string, unknown>) }
			: {};
		const existingPlacements = isRecord(existingExtensionStatuses.placements)
			? { ...(existingExtensionStatuses.placements as Record<string, unknown>) }
			: {};

		Object.defineProperty(existingPlacements, key, {
			value: placement,
			enumerable: true,
			configurable: true,
			writable: true,
		});

		record.extensionStatuses = {
			...existingExtensionStatuses,
			placements: existingPlacements,
		};
	});
}

export function saveExtensionStatusColorMode(
	key: string,
	colorMode: ExtensionStatusColorMode,
	path = configPath,
): PolishedTuiConfig {
	return mutateConfig(path, (record) => {
		const existingExtensionStatuses = isRecord(record.extensionStatuses)
			? { ...(record.extensionStatuses as Record<string, unknown>) }
			: {};
		const existingColorModes = isRecord(existingExtensionStatuses.colorModes)
			? { ...(existingExtensionStatuses.colorModes as Record<string, unknown>) }
			: {};

		Object.defineProperty(existingColorModes, key, {
			value: colorMode,
			enumerable: true,
			configurable: true,
			writable: true,
		});

		record.extensionStatuses = {
			...existingExtensionStatuses,
			colorModes: existingColorModes,
		};
	});
}

export function saveMousePatch(patch: Partial<MouseConfig>, path = configPath): PolishedTuiConfig {
	return mutateConfig(path, (record) => {
		const existing = isRecord(record.mouse) ? { ...(record.mouse as Record<string, unknown>) } : {};
		record.mouse = {
			...existing,
			...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
			...(patch.wheelRouting !== undefined ? { wheelRouting: patch.wheelRouting } : {}),
			...(patch.copyNotice !== undefined ? { copyNotice: patch.copyNotice } : {}),
		};
	});
}
