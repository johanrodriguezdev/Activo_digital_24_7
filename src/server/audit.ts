import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "./db";
import type { TenantContext } from "./permissions";

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  riskLevel?: number;
  metadata?: Prisma.InputJsonValue;
}

/** Registra una operación en el registro de auditoría de la organización. */
export async function audit(ctx: TenantContext, entry: AuditEntry, client: Tx = db) {
  await client.auditLog.create({
    data: {
      organizationId: ctx.organizationId,
      actorType: ctx.actorType,
      actorUserId: ctx.userId,
      agentRunId: ctx.agentRunId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      riskLevel: entry.riskLevel ?? null,
      metadata: entry.metadata,
      correlationId: ctx.correlationId,
    },
  });
}
