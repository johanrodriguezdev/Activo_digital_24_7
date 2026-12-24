import "server-only";
import type { Approval, Prisma } from "@/generated/prisma/client";
import { currentMonth, zonedDayStart } from "@/lib/dates";
import { dec, type Decimal } from "@/lib/money";
import { audit } from "@/server/audit";
import type { Tx } from "@/server/db";
import { getSoleOwnerMode, readSoleOwnerSetting, SOLE_OWNER_RULE } from "@/server/modules/organizations/sole-owner";
import { evaluateAutoApproval } from "@/server/modules/organizations/sole-owner-policy";
import { riskOf, type RiskAction, type TenantContext } from "@/server/permissions";
import { resolvePendingApproval, type DecisionHandler } from "./resolve";

export interface ApprovalRequestInput {
  entityType: string;
  entityId: string;
  action: RiskAction;
  summary: string;
  /** Importe de la acción (gasto). Sale de datos persistidos, nunca de la salida de un modelo. */
  amount?: Decimal | string | null;
  /** Moneda ISO del importe. */
  currency?: string | null;
  /** El contacto tiene consentimiento registrado para el canal. Lo calcula el servicio a partir del Contact. */
  consentRecorded?: boolean;
}

export const SOLE_OWNER_AUTO_NOTE = "Aprobada automáticamente en modo dueño único (regla sole-owner:v1).";

/**
 * Gasto aprobado automáticamente en el mes natural (zona horaria de la organización), en COP.
 * La hora se calcula aquí, en el servicio, nunca durante el renderizado. `null` si no se puede
 * determinar el inicio del mes (zona horaria no válida): el gasto es «desconocido».
 */
export async function spentThisMonthCop(ctx: TenantContext, client: Tx, timezone: string): Promise<Decimal | null> {
  const monthStart = zonedDayStart(currentMonth(new Date(), timezone).fromYmd, timezone);
  if (!monthStart) return null;
  const result = await client.approval.aggregate({
    where: {
      organizationId: ctx.organizationId,
      action: "ads.spend",
      autoApproved: true,
      currency: "COP",
      decidedAt: { gte: monthStart },
    },
    _sum: { amount: true },
  });
  return dec(result._sum.amount);
}

/**
 * Crea una solicitud de aprobación pendiente (o devuelve la existente para la misma entidad y acción).
 * Se llama dentro de la transacción del módulo que la necesita; la decisión manual se toma en approvals/service.ts.
 *
 * Con `opts.handler` (el efecto de la aprobación), la regla del dueño único puede resolverla en la misma
 * `tx`: si el modo es efectivo y el interruptor de la acción lo permite, queda APROBADA en nombre del dueño
 * (actor SYSTEM, sin agente) y auditada con `autoApproved`. Sin manejador, siempre queda pendiente.
 *
 * Contrato: con manejador, llama a esta función ANTES de insertar filas de la organización en la misma
 * `tx`. Si el modo está activo se toma `FOR UPDATE` sobre Organization, y cualquier INSERT previo de la
 * misma tx (que toma FOR KEY SHARE por la clave foránea) podría interbloquearse con otra solicitud.
 */
export async function requestApproval(ctx: TenantContext, input: ApprovalRequestInput, tx: Tx, opts: { handler?: DecisionHandler } = {}): Promise<Approval> {
  // Regla del dueño único: se evalúa dentro de la tx con la organización bloqueada (R-2), pero solo si el
  // ajuste está activo; con el modo apagado no hay bloqueo y la solicitud queda pendiente. El bloqueo va
  // ANTES de insertar la solicitud: el INSERT toma FOR KEY SHARE sobre Organization (clave foránea) y,
  // tomado después, dos solicitudes simultáneas se bloquearían mutuamente. `getSoleOwnerMode` relee el
  // ajuste ya con la fila bloqueada: si alguien lo apagó entre las dos lecturas, se respeta.
  const enabled = opts.handler ? await readSoleOwnerSetting(ctx, tx) : false;
  const mode = enabled ? await getSoleOwnerMode(ctx, tx, { lock: true }) : null;
  const existing = await tx.approval.findFirst({
    where: { organizationId: ctx.organizationId, entityType: input.entityType, entityId: input.entityId, action: input.action, status: "PENDING" },
  });
  if (existing) return existing;
  const amount = input.amount === null || input.amount === undefined || input.amount === "" ? null : dec(input.amount);
  const currency = input.currency ? input.currency.trim().toUpperCase().slice(0, 3) : null;
  const approval = await tx.approval.create({
    data: {
      organizationId: ctx.organizationId,
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      riskLevel: riskOf(input.action),
      summary: input.summary.slice(0, 2000),
      requestedByType: ctx.actorType,
      requestedByUserId: ctx.userId,
      requestedByAgentRunId: ctx.agentRunId ?? null,
      amount,
      currency,
    },
  });
  await audit(ctx, { action: "approval.request", entityType: "Approval", entityId: approval.id, riskLevel: approval.riskLevel, metadata: { target: input.entityType, targetId: input.entityId, action: input.action } }, tx);
  if (!opts.handler || !mode) return approval;

  const isSpend = input.action === "ads.spend" && currency === "COP";
  const spent = isSpend ? await spentThisMonthCop(ctx, tx, mode.timezone) : dec(0);
  const verdict = evaluateAutoApproval(mode, { action: input.action, amount, currency, consentRecorded: input.consentRecorded, spentThisMonthCop: spent });
  const where = { target: input.entityType, targetId: input.entityId, action: input.action };
  if (!verdict.autoApprove) {
    // Con el modo apagado no se registra nada, para no llenar la auditoría de quien lo desactivó.
    if (mode.enabled) {
      await audit(ctx, {
        action: "approval.auto_skipped",
        entityType: "Approval",
        entityId: approval.id,
        riskLevel: 1,
        metadata: { rule: SOLE_OWNER_RULE, reason: verdict.reason, switch: verdict.switch, ...where },
      }, tx);
    }
    return approval;
  }

  // La decide la regla, no el agente ni el modelo: actor SYSTEM en nombre del dueño, sin agentRunId.
  const ruleCtx: TenantContext = {
    organizationId: ctx.organizationId,
    userId: mode.ownerUserId,
    role: mode.ownerRole!,
    actorType: "SYSTEM",
    correlationId: ctx.correlationId,
  };
  const auditMetadata: Record<string, Prisma.InputJsonValue> = {
    autoApproved: true,
    rule: SOLE_OWNER_RULE,
    switch: verdict.switch,
    riskLevel: approval.riskLevel,
    ...(amount ? { amount: amount.toString() } : {}),
    ...(currency ? { currency } : {}),
    ...(isSpend && spent ? { spentThisMonthCop: spent.toString() } : {}),
    ...(input.consentRecorded !== undefined ? { consentRecorded: input.consentRecorded } : {}),
  };
  return resolvePendingApproval(ruleCtx, approval, "APPROVED", opts.handler, { note: SOLE_OWNER_AUTO_NOTE, autoApprovalRule: SOLE_OWNER_RULE, auditMetadata }, tx);
}

/** Cancela las solicitudes pendientes de una entidad (p. ej. al crear una versión más reciente). */
export async function cancelPendingApprovals(ctx: TenantContext, where: { entityType: string; entityIds: string[] }, tx: Tx) {
  if (where.entityIds.length === 0) return 0;
  const { count } = await tx.approval.updateMany({
    where: { organizationId: ctx.organizationId, entityType: where.entityType, entityId: { in: where.entityIds }, status: "PENDING" },
    data: { status: "CANCELLED", decidedAt: new Date(), decisionNote: "Cancelada automáticamente: la entidad cambió." },
  });
  if (count > 0) {
    await audit(ctx, { action: "approval.cancel", entityType: where.entityType, riskLevel: 1, metadata: { entityIds: where.entityIds, count } }, tx);
  }
  return count;
}
