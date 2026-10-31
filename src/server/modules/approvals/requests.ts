import "server-only";
import { audit } from "@/server/audit";
import type { Tx } from "@/server/db";
import { riskOf, type RiskAction, type TenantContext } from "@/server/permissions";

export interface ApprovalRequestInput {
  entityType: string;
  entityId: string;
  action: RiskAction;
  summary: string;
}

/**
 * Crea una solicitud de aprobación pendiente (o devuelve la existente para la misma entidad y acción).
 * Se llama dentro de la transacción del módulo que la necesita; la decisión se toma en approvals/service.ts.
 */
export async function requestApproval(ctx: TenantContext, input: ApprovalRequestInput, tx: Tx) {
  const existing = await tx.approval.findFirst({
    where: { organizationId: ctx.organizationId, entityType: input.entityType, entityId: input.entityId, action: input.action, status: "PENDING" },
  });
  if (existing) return existing;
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
    },
  });
  await audit(ctx, { action: "approval.request", entityType: "Approval", entityId: approval.id, riskLevel: approval.riskLevel, metadata: { target: input.entityType, targetId: input.entityId, action: input.action } }, tx);
  return approval;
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
