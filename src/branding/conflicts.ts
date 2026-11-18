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
			message: `未检测到 ${BORDER_EDITOR_FILE}，无需禁用。`,
		};
	}
	if (current === "disabled") {
		return {
			ok: true,
			changed: false,
			state: "disabled",
			message: `${BORDER_EDITOR_FILE} 已处于禁用状态 (${BORDER_EDITOR_DISABLED})。`,
		};
	}
	try {
		fs.renameSync(activePath, disabledPath);
		return {
			ok: true,
			changed: true,
			state: "disabled",
			message: `已禁用 ${BORDER_EDITOR_FILE} → ${BORDER_EDITOR_DISABLED}；请运行 /reload 生效。`,
		};
	} catch (err) {
		return {
			ok: false,
			changed: false,
			state: "active",
			message: `禁用失败: ${err instanceof Error ? err.message : String(err)}`,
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
			message: `${BORDER_EDITOR_FILE} 当前已启用。`,
		};
	}
	if (current === "absent") {
		return {
			ok: true,
			changed: false,
			state: "absent",
			message: `未找到 ${BORDER_EDITOR_DISABLED}，无法恢复。`,
		};
	}
	try {
		fs.renameSync(disabledPath, activePath);
		return {
			ok: true,
			changed: true,
			state: "active",
			message: `已恢复 ${BORDER_EDITOR_FILE}；请运行 /reload 生效。`,
		};
	} catch (err) {
		return {
			ok: false,
			changed: false,
			state: "disabled",
			message: `恢复失败: ${err instanceof Error ? err.message : String(err)}`,
		};
	}
}
