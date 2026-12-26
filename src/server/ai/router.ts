import "server-only";
import type { AiTaskClass } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { missingConfig, selectProvider } from "./registry";
import type { AiErrorCode, ProviderId } from "./types";
import { PROVIDER_IDS } from "./types";

// Router de modelos: decide qué proveedores se prueban, y en qué orden, para cada clase de tarea.
// Las rutas las configura una persona por organización (Administración › Modelos de IA). Sin rutas
// para una clase, se usa el proveedor global de AI_DEFAULT_PROVIDER, como antes.

/** Clases de texto. Imagen y video usan adaptadores propios. */
export type TextTaskClass = Extract<AiTaskClass, "BULK_TEXT" | "REASONING" | "COPY">;
export const TEXT_TASK_CLASSES: readonly TextTaskClass[] = ["BULK_TEXT", "REASONING", "COPY"];

type Env = Record<string, string | undefined>;

export interface RouteConfig {
  provider: string;
  model: string;
}

export interface RouteCandidate {
  provider: ProviderId;
  model: string;
}

export interface RoutePlan {
  /** Candidatos utilizables, en orden. Vacío solo si hay rutas configuradas y ninguna se puede usar. */
  candidates: RouteCandidate[];
  /** Rutas descartadas y su motivo (sin valores de credenciales). */
  skipped: { provider: string; model: string; reason: string }[];
  /** true si procede de las rutas de la organización; false si es el proveedor global. */
  routed: boolean;
}

/**
 * Plan de una clase de tarea. Con rutas configuradas nunca se degrada al proveedor simulado:
 * si ninguna sirve, el plan queda vacío y la ejecución falla de forma visible.
 */
export function planRoutes(configured: readonly RouteConfig[], env: Env = process.env): RoutePlan {
  if (configured.length === 0) {
    const { provider, model } = selectProvider(env);
    return { candidates: [{ provider, model }], skipped: [], routed: false };
  }
  const plan: RoutePlan = { candidates: [], skipped: [], routed: true };
  for (const { provider, model } of configured) {
    const known = (PROVIDER_IDS as readonly string[]).includes(provider) && provider !== "mock";
    const reason = known ? missingConfig(provider as ProviderId, env) : "Proveedor desconocido.";
    if (reason) plan.skipped.push({ provider, model, reason });
    else plan.candidates.push({ provider: provider as ProviderId, model });
  }
  return plan;
}

export async function loadRoutePlan(organizationId: string, taskClass: AiTaskClass, env: Env = process.env): Promise<RoutePlan> {
  const rows = await db.modelRoute.findMany({
    where: { organizationId, taskClass, enabled: true },
    orderBy: { priority: "asc" },
    select: { provider: true, model: true },
  });
  return planRoutes(rows, env);
}

/**
 * Errores ante los que tiene sentido probar otro proveedor. REFUSAL queda fuera a propósito:
 * si un modelo rechaza el contenido, no se busca otro que lo acepte.
 */
const FALLBACK_CODES: ReadonlySet<AiErrorCode> = new Set<AiErrorCode>(["RATE_LIMIT", "TIMEOUT", "UNAVAILABLE", "AUTH", "BAD_REQUEST", "INVALID_OUTPUT", "TRUNCATED"]);

export function canFallback(code: AiErrorCode): boolean {
  return FALLBACK_CODES.has(code);
}

/** Rechazos inmediatos: no consumen uno de los intentos del agente, así el tiempo máximo no cambia. */
export function isInstantRejection(code: AiErrorCode): boolean {
  return code === "AUTH" || code === "BAD_REQUEST";
}

export function routeLabel(route: RouteConfig): string {
  return `${route.provider}/${route.model}`;
}
