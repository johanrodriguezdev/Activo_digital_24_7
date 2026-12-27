import { campaignAssistant } from "./definitions/marketing";
import { copywriter, offerStrategist } from "./definitions/offers";
import { offerComplements } from "./definitions/offer-complements";
import { pageEditor } from "./definitions/page-editor";
import { pageDesigner } from "./definitions/page-design";
import { claimsReviewer } from "./definitions/claims-review";
import { funnelPlanner } from "./definitions/funnel-plan";
import { marketResearcher, opportunityAnalyst } from "./definitions/research";
import { resultsAnalyst } from "./definitions/analytics";
import { followupAssistant, salesAssistant } from "./definitions/sales";
import { followupSequence } from "./definitions/followup-sequence";
import { leadQualifier } from "./definitions/lead-qualifier";
import { productScout } from "./definitions/product-scout";
import { commandCoordinator } from "./definitions/command-coordinator";
import { launchResearcher } from "./definitions/launch-researcher";
import { vslWriter } from "./definitions/vsl-writer";
import type { AgentDefinition, AgentKey } from "./types";

/** Agentes que llaman a un modelo. El coordinador no está aquí: ejecuta flujos fijos de estos agentes. */
export const AGENTS = {
  "market-researcher": marketResearcher,
  "opportunity-analyst": opportunityAnalyst,
  "offer-strategist": offerStrategist,
  "offer-complements": offerComplements,
  copywriter,
  "funnel-planner": funnelPlanner,
  "page-designer": pageDesigner,
  "claims-reviewer": claimsReviewer,
  "campaign-assistant": campaignAssistant,
  "lead-qualifier": leadQualifier,
  "sales-assistant": salesAssistant,
  "followup-assistant": followupAssistant,
  "followup-sequence": followupSequence,
  "results-analyst": resultsAnalyst,
  "product-scout": productScout,
  "launch-researcher": launchResearcher,
  "vsl-writer": vslWriter,
  "page-editor": pageEditor,
  "command-coordinator": commandCoordinator,
} as const;

export type ModelAgentKey = keyof typeof AGENTS;

export function isModelAgentKey(key: string): key is ModelAgentKey {
  return Object.hasOwn(AGENTS, key);
}

export function getAgent(key: ModelAgentKey): AgentDefinition<unknown, unknown> {
  return AGENTS[key] as unknown as AgentDefinition<unknown, unknown>;
}

export interface AgentSummary {
  key: AgentKey;
  name: string;
  purpose: string;
  promptVersion: number | null;
  allowedActions: readonly string[];
  requiresApproval: boolean;
  limits: AgentDefinition["limits"] | null;
}

export const COORDINATOR_SUMMARY: AgentSummary = {
  key: "task-coordinator",
  name: "Coordinador de tareas",
  purpose: "Ejecuta flujos predefinidos y finitos de otros agentes (profundidad 1, sin llamadas recursivas) y se detiene en el primer fallo.",
  promptVersion: null,
  allowedActions: ["content.draft"],
  requiresApproval: false,
  limits: null,
};

export function listAgentSummaries(): AgentSummary[] {
  return [
    ...Object.values(AGENTS).map((a): AgentSummary => ({
      key: a.key,
      name: a.name,
      purpose: a.purpose,
      promptVersion: a.promptVersion,
      allowedActions: a.allowedActions,
      requiresApproval: a.requiresApproval,
      limits: a.limits,
    })),
    COORDINATOR_SUMMARY,
  ];
}
