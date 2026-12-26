import type { ActorType, MemberRole } from "@/generated/prisma/enums";
import { ForbiddenError } from "./errors";

export type Permission =
  | "data:read"
  | "data:write"
  | "finance:write"
  | "ai:run"
  | "approvals:decide"
  | "settings:manage"
  | "members:manage"
  | "audit:read"
  | "jobs:manage";

const ROLE_PERMISSIONS: Record<MemberRole, ReadonlySet<Permission>> = {
  OWNER: new Set<Permission>([
    "data:read", "data:write", "finance:write", "ai:run", "approvals:decide",
    "settings:manage", "members:manage", "audit:read", "jobs:manage",
  ]),
  ADMIN: new Set<Permission>([
    "data:read", "data:write", "finance:write", "ai:run", "approvals:decide",
    "settings:manage", "audit:read", "jobs:manage",
  ]),
  MEMBER: new Set<Permission>(["data:read", "data:write", "finance:write", "ai:run"]),
  VIEWER: new Set<Permission>(["data:read"]),
};

// Los agentes nunca deciden aprobaciones, gestionan miembros ni cambian configuración.
const AGENT_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>(["data:read", "data:write"]);

export interface TenantContext {
  organizationId: string;
  /** Usuario que origina la acción (también cuando la ejecuta un agente en su nombre). */
  userId: string | null;
  role: MemberRole;
  actorType: ActorType;
  agentRunId?: string;
  /** Paso de un lanzamiento: los agentes comparten su tope de gasto y quedan enlazados a él. */
  spend?: { workflowId: string; stepId: string; budgetUsd: string };
  correlationId: string;
}

export function can(ctx: TenantContext, permission: Permission): boolean {
  if (!ROLE_PERMISSIONS[ctx.role].has(permission)) return false;
  if (ctx.actorType === "AGENT" && !AGENT_PERMISSIONS.has(permission)) return false;
  return true;
}

export function assertCan(ctx: TenantContext, permission: Permission): void {
  if (!can(ctx, permission)) throw new ForbiddenError();
}

/** Permiso del rol, sin tener en cuenta el tipo de actor (para la regla del dueño único). */
export function roleHas(role: MemberRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

/**
 * Niveles de riesgo (docs/SECURITY_MODEL.md):
 * 1 = bajo (borradores, cálculos), 2 = efecto externo limitado, 3 = financiero / alto impacto.
 */
export const ACTION_RISK = {
  "content.draft": 1,
  "crm.classify": 1,
  "metrics.compute": 1,
  "record.update": 2,
  "followup.send": 2,
  "content.publish": 2,
  // Importar un candidato del catálogo como producto: solo una persona (o el modo dueño único).
  "catalog.import": 2,
  "offer.publish": 2,
  "offer.approve": 3,
  "price.changePublished": 3,
  "ads.spend": 3,
  "refund.issue": 3,
  "terms.change": 3,
} as const;

export type RiskAction = keyof typeof ACTION_RISK;

export function riskOf(action: RiskAction): 1 | 2 | 3 {
  return ACTION_RISK[action];
}

/**
 * Los agentes solo ejecutan acciones de nivel 1 de forma autónoma. En modo dueño único, la aprobación
 * automática la concede la regla del dueño (sole-owner:v1, en approvals/requests.ts) en nombre del dueño,
 * nunca el agente: esta comprobación no cambia.
 */
export function assertAgentMayPerform(ctx: TenantContext, action: RiskAction): void {
  if (ctx.actorType === "AGENT" && riskOf(action) > 1) {
    throw new ForbiddenError(`Un agente no puede ejecutar "${action}" (nivel de riesgo ${riskOf(action)}) sin intervención humana.`);
  }
}
