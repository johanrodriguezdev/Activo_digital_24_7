import "server-only";
import type { Approval, Prisma } from "@/generated/prisma/client";
import { audit } from "@/server/audit";
import type { Tx } from "@/server/db";
import { PolicyError } from "@/server/errors";
import type { TenantContext } from "@/server/permissions";

// Núcleo único de la decisión de una aprobación: lo usan la decisión de una persona (service.ts) y la
// regla del dueño único (requests.ts). Sin dependencias de dominio, para no crear ciclos de importación.

/** Efecto de una decisión sobre la entidad (oferta, página…). Se ejecuta dentro de la misma `tx`. */
export type DecisionHandler = (ctx: TenantContext, approval: Approval, decision: "APPROVED" | "REJECTED", tx: Tx) => Promise<void>;

export interface ResolveExtra {
  note: string | null;
  /** Regla que aprueba en nombre del dueño (marca la solicitud como automática). */
  autoApprovalRule?: string;
  auditMetadata?: Record<string, Prisma.InputJsonValue>;
}

/**
 * Cambio atómico `PENDING` → decisión, efecto y auditoría. Dos decisiones simultáneas no se aplican
 * dos veces: si la solicitud ya no está pendiente, lanza `PolicyError`.
 */
export async function resolvePendingApproval(
  ctx: TenantContext,
  approval: Approval,
  decision: "APPROVED" | "REJECTED",
  handler: DecisionHandler,
  extra: ResolveExtra,
  tx: Tx,
): Promise<Approval> {
  const { count } = await tx.approval.updateMany({
    where: { id: approval.id, organizationId: ctx.organizationId, status: "PENDING" },
    data: {
      status: decision,
      decidedByUserId: ctx.userId,
      decidedAt: new Date(),
      decisionNote: extra.note,
      autoApproved: Boolean(extra.autoApprovalRule),
      autoApprovalRule: extra.autoApprovalRule ?? null,
    },
  });
  if (count === 0) throw new PolicyError("Esta solicitud ya no está pendiente.");
  await handler(ctx, approval, decision, tx);
  await audit(ctx, {
    action: decision === "APPROVED" ? "approval.approve" : "approval.reject",
    entityType: "Approval",
    entityId: approval.id,
    riskLevel: approval.riskLevel,
    metadata: { target: approval.entityType, targetId: approval.entityId, action: approval.action, ...extra.auditMetadata },
  }, tx);
  return tx.approval.findUniqueOrThrow({ where: { id: approval.id } });
}
