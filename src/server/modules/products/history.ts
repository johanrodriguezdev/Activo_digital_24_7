import "server-only";
import { z } from "zod";
import type { ActorType } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { NotFoundError } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { dec } from "@/lib/money";

/** Campos de precio y coste que se muestran en el historial (lista blanca, E4). */
export const PRICE_HISTORY_FIELDS = ["price", "unitCost", "shippingCost", "otherUnitCosts", "paymentFeePct", "adCostPerSale"] as const;
export type PriceHistoryField = (typeof PRICE_HISTORY_FIELDS)[number];

export const PRICE_HISTORY_LIMIT = 50;

export interface PriceChange {
  field: PriceHistoryField;
  before: string | null;
  after: string | null;
}

export interface PriceHistoryEntry {
  id: string;
  at: Date;
  actor: string;
  changes: PriceChange[];
}

// Solo se leen `before` y `after`; el resto del JSON se ignora y nunca llega a la vista.
const snapshot = z.record(z.string(), z.unknown()).catch({});
const metadataSchema = z.object({ before: snapshot, after: snapshot }).partial();

function fieldValue(record: Record<string, unknown> | undefined, field: PriceHistoryField): string | null | undefined {
  if (!record || !(field in record)) return undefined;
  const value = record[field];
  if (value === null) return null;
  if (typeof value === "string" || typeof value === "number") return String(value);
  return undefined;
}

function sameAmount(a: string | null, b: string | null) {
  if (a === null || b === null) return a === b;
  try {
    return dec(a).equals(dec(b));
  } catch {
    return a === b;
  }
}

/** Extrae de un `metadata` de `product.update` los campos de la lista blanca que cambiaron. Función pura. */
export function priceChangesFromAudit(metadata: unknown): PriceChange[] {
  const parsed = metadataSchema.safeParse(metadata);
  if (!parsed.success) return [];
  const { before, after } = parsed.data;
  const changes: PriceChange[] = [];
  for (const field of PRICE_HISTORY_FIELDS) {
    const prev = fieldValue(before, field);
    const next = fieldValue(after, field);
    // Los registros antiguos no tienen todos los campos: si falta en algún lado, no se puede comparar.
    if (prev === undefined || next === undefined) continue;
    if (!sameAmount(prev, next)) changes.push({ field, before: prev, after: next });
  }
  return changes;
}

function actorName(actorType: ActorType, userId: string | null, names: Map<string, string>) {
  if (actorType === "AGENT") return "Agente";
  if (actorType === "SYSTEM" || !userId) return "Sistema";
  return names.get(userId) ?? "Usuario (ya no es miembro)";
}

/** Historial de cambios de precio y coste del producto (E4): los 50 registros más recientes con cambios. */
export async function getProductPriceHistory(ctx: TenantContext, productId: string): Promise<{ entries: PriceHistoryEntry[]; limited: boolean }> {
  assertCan(ctx, "data:read");
  const product = await db.product.findFirst({ where: { id: productId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!product) throw new NotFoundError("El producto");
  const logs = await db.auditLog.findMany({
    where: { organizationId: ctx.organizationId, entityType: "Product", entityId: productId, action: "product.update" },
    orderBy: { createdAt: "desc" },
    take: PRICE_HISTORY_LIMIT,
    select: { id: true, createdAt: true, actorType: true, actorUserId: true, metadata: true },
  });
  // Nombres solo de miembros de esta organización: no se exponen usuarios ajenos.
  const userIds = [...new Set(logs.map((l) => l.actorUserId).filter((v): v is string => Boolean(v)))];
  const members = userIds.length
    ? await db.membership.findMany({
        where: { organizationId: ctx.organizationId, userId: { in: userIds } },
        select: { userId: true, user: { select: { name: true } } },
      })
    : [];
  const names = new Map(members.map((m) => [m.userId, m.user.name]));
  const entries = logs
    .map((log) => ({
      id: log.id,
      at: log.createdAt,
      actor: actorName(log.actorType, log.actorUserId, names),
      changes: priceChangesFromAudit(log.metadata),
    }))
    .filter((entry) => entry.changes.length > 0);
  return { entries, limited: logs.length === PRICE_HISTORY_LIMIT };
}
