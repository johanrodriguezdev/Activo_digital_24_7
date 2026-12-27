import type { z } from "zod";

export type AgentKey =
  | "market-researcher"
  | "opportunity-analyst"
  | "offer-strategist"
  | "offer-complements"
  | "copywriter"
  | "page-designer"
  | "claims-reviewer"
  | "funnel-planner"
  | "campaign-assistant"
  | "lead-qualifier"
  | "sales-assistant"
  | "followup-assistant"
  | "followup-sequence"
  | "results-analyst"
  | "product-scout"
  | "launch-researcher"
  | "vsl-writer"
  | "page-editor"
  | "command-coordinator"
  | "task-coordinator";

/**
 * Definición de un agente en código. Los agentes no tienen herramientas con efectos:
 * solo producen salidas estructuradas (borradores) que un humano o un servicio con
 * verificación de permisos decide aplicar. `allowedActions` documenta qué acciones de
 * nivel 1 puede alimentar su salida.
 */
export interface AgentDefinition<I = unknown, O = unknown> {
  key: AgentKey;
  name: string;
  purpose: string;
  inputSchema: z.ZodType<I>;
  outputSchema: z.ZodType<O>;
  /** Versión de las instrucciones incluidas en el código (se sincroniza con AgentPromptVersion). */
  promptVersion: number;
  systemPrompt: string;
  allowedActions: readonly string[];
  limits: {
    maxOutputTokens: number;
    /** Por debajo de esta cantidad no merece la pena llamar al modelo. */
    minOutputTokens: number;
    timeoutMs: number;
    maxAttempts: number;
  };
  /** La salida debe revisarla un humano antes de usarse externamente. */
  requiresApproval: boolean;
  /** Salida determinista para el proveedor simulado. */
  mock(input: I): O;
  /**
   * Ajustes deterministas de la salida del modelo antes de `check` (p. ej. descartar valores fuera de
   * una lista cerrada). Solo para correcciones seguras de forma: nunca debe añadir afirmaciones.
   */
  normalize?(output: O, input: I): O;
  /** Reglas de negocio sobre la salida; devuelve las infracciones encontradas. */
  check?(output: O, input: I): string[];
}

// Helper para conservar la inferencia de tipos de cada definición.
export function defineAgent<I, O>(definition: AgentDefinition<I, O>): AgentDefinition<I, O> {
  return definition;
}
