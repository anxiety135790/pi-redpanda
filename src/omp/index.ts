/**
 * Wiring for all OMP-ported modules in pi-redpanda.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { initAdvisor } from "./advisor.ts";
import { initApprovalGuard } from "./approval.ts";
import { initGitWorkflow } from "./git-workflow.ts";
import { initGuardrails, type GuardrailsController } from "./guardrails.ts";
import { initModelRoles } from "./model-roles.ts";
import { initMotion } from "./motion.ts";
import { initSessionTools } from "./session-tools.ts";
import { initTtsr } from "./ttsr.ts";

export interface OmpPortControllers {
	guardrails?: GuardrailsController;
}

export function initOmpFeatures(pi: ExtensionAPI): OmpPortControllers {
	const controllers: OmpPortControllers = {};

	initModelRoles(pi);
	controllers.guardrails = initGuardrails(pi);
	initApprovalGuard(pi);
	initMotion(pi);
	initGitWorkflow(pi);
	initSessionTools(pi);
	initTtsr(pi);
	initAdvisor(pi);

	return controllers;
}
