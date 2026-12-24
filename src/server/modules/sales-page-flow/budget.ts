import { AGENTS, type ModelAgentKey } from "@/server/modules/agents/registry";
import type { FlowStepKey } from "./steps";

/**
 * Presupuesto de tiempo del job `sales-page.flow`. Un embudo de tres páginas puede encadenar hasta diez
 * ejecuciones de agentes; si el siguiente paso, en su peor caso, no cabe en lo que queda del tiempo
 * máximo del job, el flujo vuelve a la cola y lo continúa otra tarea («relevo»). Funciones puras.
 */

/** Tiempo máximo de una tarea del flujo (lo usa el catálogo de tareas como `timeoutMs`). */
export const SALES_PAGE_FLOW_TIMEOUT_MS = 900_000;
/** Margen para guardar el resultado y auditar antes de que venza la tarea. */
export const RELAY_MARGIN_MS = 60_000;

/** Peor caso de una ejecución: maxAttempts × timeoutMs + esperas entre intentos (500 ms × 2^(n-1)). */
export function agentWorstCaseMs(key: ModelAgentKey): number {
  const { maxAttempts, timeoutMs } = AGENTS[key].limits;
  let waits = 0;
  for (let attempt = 1; attempt < maxAttempts; attempt += 1) waits += 500 * 2 ** (attempt - 1);
  return maxAttempts * timeoutMs + waits;
}

/**
 * Peor caso de un paso: offer → estratega; approval → 0; funnel → recomendador; design/copy/review → páginas × agente;
 * campaign → asistente de campañas; sequence → redactor de secuencias; extras → estratega de ofertas complementarias
 * (una sola ejecución: las 3 ofertas y las 2 páginas cortas).
 */
export function stepWorstCaseMs(key: FlowStepKey, pages: number): number {
  const count = Math.max(1, pages);
  switch (key) {
    case "offer": return agentWorstCaseMs("offer-strategist");
    case "approval": return 0;
    case "funnel": return agentWorstCaseMs("funnel-planner");
    case "design": return count * agentWorstCaseMs("page-designer");
    case "copy": return count * agentWorstCaseMs("copywriter");
    case "review": return count * agentWorstCaseMs("claims-reviewer");
    case "campaign": return agentWorstCaseMs("campaign-assistant");
    case "sequence": return agentWorstCaseMs("followup-sequence");
    case "extras": return agentWorstCaseMs("offer-complements");
  }
}

/**
 * ¿Debe el flujo pasar el siguiente paso a otra tarea? Solo si esta tarea ya completó algún paso (si no,
 * el relevo no avanzaría nunca) y el peor caso del paso no cabe en el tiempo que queda menos el margen.
 */
export function shouldRelay(a: { elapsedMs: number; stepWorstMs: number; stepsDoneInJob: number; timeoutMs: number }): boolean {
  return a.stepsDoneInJob > 0 && a.elapsedMs + a.stepWorstMs > a.timeoutMs - RELAY_MARGIN_MS;
}
