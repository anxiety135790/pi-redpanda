/**
 * Detects and toggles conflicting user extensions (e.g. `border-status-editor.ts`)
 * that replace Pi's footer and suppress `setWorkingVisible` while Starline is active.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { getAgentDir } from "../omp/config.ts";

export type ConflictState = "active" | "disabled" | "absent";

export interface ConflictActionResult {
	ok: boolean;
	changed: boolean;
	state: ConflictState;
	message: string;
}

const BORDER_EDITOR_FILE = "border-status-editor.ts";
const BORDER_EDITOR_DISABLED = "border-status-editor.ts.disabled";

function getConflictPaths(agentDir = getAgentDir()) {
	const extDir = path.join(agentDir, "extensions");
	return {
		activePath: path.join(extDir, BORDER_EDITOR_FILE),
		disabledPath: path.join(extDir, BORDER_EDITOR_DISABLED),
	};
}

export function getBorderEditorConflictState(agentDir = getAgentDir()): ConflictState {
	const { activePath, disabledPath } = getConflictPaths(agentDir);
	if (fs.existsSync(activePath)) return "active";
	if (fs.existsSync(disabledPath)) return "disabled";
	return "absent";
}

export function disableBorderEditor(agentDir = getAgentDir()): ConflictActionResult {
	const { activePath, disabledPath } = getConflictPaths(agentDir);
	const current = getBorderEditorConflictState(agentDir);
	if (current === "absent") {
		return {
			ok: true,
			changed: false,
			state: "absent",
			message: `${BORDER_EDITOR_FILE} was not detected; no need to disable.`,
		};
	}
	if (current === "disabled") {
		return {
			ok: true,
			changed: false,
			state: "disabled",
			message: `${BORDER_EDITOR_FILE} is already disabled (${BORDER_EDITOR_DISABLED}).`,
		};
	}
	try {
		fs.renameSync(activePath, disabledPath);
		return {
			ok: true,
			changed: true,
			state: "disabled",
			message: `Disabled ${BORDER_EDITOR_FILE} -> ${BORDER_EDITOR_DISABLED}; run /reload to apply.`,
		};
	} catch (err) {
		return {
			ok: false,
			changed: false,
			state: "active",
			message: `Failed to disable: ${err instanceof Error ? err.message : String(err)}`,
		};
	}
}

export function enableBorderEditor(agentDir = getAgentDir()): ConflictActionResult {
	const { activePath, disabledPath } = getConflictPaths(agentDir);
	const current = getBorderEditorConflictState(agentDir);
	if (current === "active") {
		return {
			ok: true,
			changed: false,
			state: "active",
			message: `${BORDER_EDITOR_FILE} is currently enabled.`,
		};
	}
	if (current === "absent") {
		return {
			ok: true,
			changed: false,
			state: "absent",
			message: `${BORDER_EDITOR_DISABLED} not found; cannot restore.`,
		};
	}
	try {
		fs.renameSync(disabledPath, activePath);
		return {
			ok: true,
			changed: true,
			state: "active",
			message: `Restored ${BORDER_EDITOR_FILE}; run /reload to apply.`,
		};
	} catch (err) {
		return {
			ok: false,
			changed: false,
			state: "disabled",
			message: `Failed to restore: ${err instanceof Error ? err.message : String(err)}`,
		};
	}
}
