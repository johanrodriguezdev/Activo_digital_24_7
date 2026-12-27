import type { TextTaskClass } from "@/server/ai/router";
import type { ModelAgentKey } from "./registry";

/** Clase de tarea de cada agente: decide qué rutas de modelos usa. */
export const AGENT_TASK_CLASS: Record<ModelAgentKey, TextTaskClass> = {
  "market-researcher": "BULK_TEXT",
  "opportunity-analyst": "REASONING",
  "offer-strategist": "REASONING",
  "offer-complements": "REASONING",
  copywriter: "COPY",
  "funnel-planner": "REASONING",
  "page-designer": "BULK_TEXT",
  "claims-reviewer": "REASONING",
  "campaign-assistant": "COPY",
  "lead-qualifier": "BULK_TEXT",
  "sales-assistant": "COPY",
  "followup-assistant": "COPY",
  "followup-sequence": "COPY",
  "results-analyst": "REASONING",
  "product-scout": "BULK_TEXT",
  "launch-researcher": "BULK_TEXT",
  "vsl-writer": "COPY",
  "page-editor": "REASONING",
  "command-coordinator": "REASONING",
};
