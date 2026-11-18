/**
 * Wiring for Cindy-inspired workflows in pi-redpanda:
 * - Two-stage Skill catalog indexer (`/skill-catalog`)
 * - Delivery & evidence ledger (`/evidence`)
 * - Static theme & contrast validator (`/theme-check`)
 * - Concise epistemic, delegation, and skill-discovery prompt guidelines
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { EvidenceLedger, initEvidenceTracker } from "./evidence.ts";
import { CINDY_PROMPT_GUIDELINES, injectCindyPromptGuidelines } from "./prompt-guardrails.ts";
import { initSkillCatalog } from "./skill-catalog.ts";
import { initThemeCheck } from "./theme-check.ts";

export { CINDY_PROMPT_GUIDELINES, EvidenceLedger, injectCindyPromptGuidelines };

export interface CindyControllers {
	evidence?: EvidenceLedger;
}

export function initCindyFeatures(pi: ExtensionAPI): CindyControllers {
	initSkillCatalog(pi);
	const evidence = initEvidenceTracker(pi);
	initThemeCheck(pi);
	return { evidence };
}
