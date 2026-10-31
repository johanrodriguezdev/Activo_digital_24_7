import type { AgentRunStatus } from "@/generated/prisma/enums";

/** Detalle de un error ya redactado para el usuario; se descarta si parece una traza interna. */
function safeDetail(error?: string | null): string {
  if (!error || /\n|\bat\s+\S+\s+\(|\w+Error\b/.test(error)) return "";
  return ` Detalle: ${error.slice(0, 300)}`;
}

/** Mensaje en español, sin trazas internas, para un agente que no terminó bien. */
export function agentFailureMessage(status: AgentRunStatus | string, error?: string | null): string {
  switch (status) {
    case "BUDGET_EXCEEDED":
      return `Se alcanzó el límite de uso de IA (presupuesto o ejecuciones por hora). Revisa los límites en Administración o inténtalo más tarde.${safeDetail(error)}`.slice(0, 500);
    case "TIMED_OUT":
      return "El agente tardó demasiado en responder. Inténtalo de nuevo con «Reanudar».";
    case "REJECTED_POLICY":
      return `La respuesta del agente no cumplió las reglas (afirmaciones sin respaldo o valores fuera de las listas). Inténtalo de nuevo con «Reanudar».${safeDetail(error)}`.slice(0, 500);
    default:
      return "El agente no pudo completar el paso. Inténtalo de nuevo con «Reanudar».";
  }
}

/** Mensaje cuando se agota el tiempo de la tarea en segundo plano. */
export const TIMEOUT_MESSAGE = "Tiempo agotado: la tarea en segundo plano superó su tiempo máximo. Pulsa «Reanudar» para continuar desde este paso.";
