import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { ActorType } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { assertCan, type TenantContext } from "@/server/permissions";

const PAGE_SIZE = 50;

export interface AuditFilters {
  action?: string;
  entityType?: string;
  actorType?: string;
  minRisk?: string;
  /** Cursor: id del último registro de la página anterior. */
  before?: string;
}

/** Registro de auditoría de la organización, del más reciente al más antiguo. */
export async function listAuditLogs(ctx: TenantContext, filters: AuditFilters = {}) {
  assertCan(ctx, "audit:read");
  const where: Prisma.AuditLogWhereInput = { organizationId: ctx.organizationId };
  if (filters.action) where.action = { startsWith: filters.action.slice(0, 60) };
  if (filters.entityType) where.entityType = filters.entityType.slice(0, 60);
  const actor = z.enum(ActorType).safeParse(filters.actorType);
  if (actor.success) where.actorType = actor.data;
  const risk = Number(filters.minRisk);
  if ([1, 2, 3].includes(risk)) where.riskLevel = { gte: risk };

  // El cursor solo se acepta si pertenece a esta organización.
  const cursor = filters.before
    ? await db.auditLog.findFirst({ where: { id: filters.before.slice(0, 40), organizationId: ctx.organizationId }, select: { id: true } })
    : null;
  const rows = await db.auditLog.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
    ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
  });
  const entries = rows.slice(0, PAGE_SIZE);
  const userIds = [...new Set(entries.map((e) => e.actorUserId).filter((id): id is string => !!id))];
  const users = userIds.length ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }) : [];
  return {
    entries,
    users: new Map(users.map((u) => [u.id, u.name || u.email])),
    nextCursor: rows.length > PAGE_SIZE ? entries.at(-1)?.id : undefined,
  };
}

export async function auditEntityTypes(ctx: TenantContext) {
  assertCan(ctx, "audit:read");
  const rows = await db.auditLog.findMany({ where: { organizationId: ctx.organizationId }, distinct: ["entityType"], select: { entityType: true }, orderBy: { entityType: "asc" } });
  return rows.map((r) => r.entityType);
}
