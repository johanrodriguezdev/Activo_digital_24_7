import "server-only";
import { z } from "zod";
import type { Approval, Prisma } from "@/generated/prisma/client";
import { ApprovalStatus } from "@/generated/prisma/enums";
import { label } from "@/lib/labels";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { ForbiddenError, NotFoundError, parseInput, PolicyError } from "@/server/errors";
import { applyOfferVersionDecision } from "@/server/modules/offers/service";
import { applyComplementaryOfferDecision, complementApprovalTargets, COMPLEMENT_ENTITY, revertPendingComplement } from "@/server/modules/offers/complementary";
import { applySalesPageDecision, revertPendingPage } from "@/server/modules/sales-pages/service";
import { assertCan, type TenantContext } from "@/server/permissions";
import { optionalText } from "@/server/validation";
import { resolvePendingApproval, type DecisionHandler } from "./resolve";

export type { DecisionHandler };

/** Efecto de cada tipo de aprobación. Una aprobación sin manejador no puede decidirse. */
const HANDLERS: Record<string, DecisionHandler> = {
  "OfferVersion:offer.approve": applyOfferVersionDecision,
  "SalesPage:content.publish": applySalesPageDecision,
  [`${COMPLEMENT_ENTITY}:offer.approve`]: applyComplementaryOfferDecision,
};

export function registerApprovalHandler(entityType: string, action: string, handler: DecisionHandler) {
  HANDLERS[`${entityType}:${action}`] = handler;
}

export const decisionSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"], { error: "Elige aprobar o rechazar." }),
  note: optionalText(1000),
});

export async function listApprovals(ctx: TenantContext, filters: { status?: string } = {}) {
  assertCan(ctx, "data:read");
  const where: Prisma.ApprovalWhereInput = { organizationId: ctx.organizationId };
  if (filters.status === "AUTO") {
    // Pestaña «Automáticas»: aprobadas por la regla del dueño único.
    where.status = "APPROVED";
    where.autoApproved = true;
  } else {
    const status = z.enum(ApprovalStatus).safeParse(filters.status);
    where.status = status.success ? status.data : "PENDING";
  }
  return db.approval.findMany({ where, orderBy: [{ riskLevel: "desc" }, { createdAt: "desc" }], take: 200 });
}

/**
 * Nombres de las personas que solicitaron o decidieron cada aprobación (en las automáticas, el dueño en
 * cuyo nombre aprobó la regla). Solo miembros de la organización.
 */
export async function requesterNames(ctx: TenantContext, approvals: Approval[]) {
  const ids = [...new Set(approvals.flatMap((a) => [a.requestedByUserId, a.decidedByUserId]).filter((id): id is string => Boolean(id)))];
  if (!ids.length) return new Map<string, string>();
  const members = await db.membership.findMany({ where: { organizationId: ctx.organizationId, userId: { in: ids } }, select: { userId: true, user: { select: { name: true } } } });
  return new Map(members.map((m) => [m.userId, m.user.name]));
}

export async function countPendingApprovals(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  return db.approval.count({ where: { organizationId: ctx.organizationId, status: "PENDING" } });
}

/** Comprueba si existe una aprobación concedida para la entidad y acción. */
export async function isApproved(ctx: TenantContext, entityType: string, entityId: string, action: string, client: Tx = db) {
  const approval = await client.approval.findFirst({
    where: { organizationId: ctx.organizationId, entityType, entityId, action, status: "APPROVED" },
    select: { id: true },
  });
  return approval !== null;
}

/** Resultado de una decisión, para reaccionar a ella después de confirmar la transacción. */
export interface ApprovalDecisionResult {
  approvalId: string;
  entityType: string;
  entityId: string;
  action: string;
  decision: "APPROVED" | "REJECTED";
}

/**
 * Decide una aprobación pendiente. Solo personas con permiso `approvals:decide` (OWNER/ADMIN);
 * los agentes nunca aprueban. El cambio de estado es atómico: dos decisiones simultáneas no se aplican dos veces.
 */
export async function decideApproval(ctx: TenantContext, approvalId: string, raw: unknown): Promise<ApprovalDecisionResult> {
  assertCan(ctx, "approvals:decide");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede decidir aprobaciones.");
  const input = parseInput(decisionSchema, raw);
  return db.$transaction(async (tx) => {
    const approval = await tx.approval.findFirst({ where: { id: approvalId, organizationId: ctx.organizationId } });
    if (!approval) throw new NotFoundError("La aprobación");
    const handler = HANDLERS[`${approval.entityType}:${approval.action}`];
    if (!handler) throw new PolicyError("Este tipo de aprobación no tiene un efecto definido.");
    await resolvePendingApproval(ctx, approval, input.decision, handler, { note: input.note }, tx);
    return { approvalId, entityType: approval.entityType, entityId: approval.entityId, action: approval.action, decision: input.decision };
  });
}

/** Quien la solicitó (o un aprobador) puede retirar una solicitud pendiente. */
export async function cancelApproval(ctx: TenantContext, approvalId: string) {
  assertCan(ctx, "data:write");
  await db.$transaction(async (tx) => {
    const approval = await tx.approval.findFirst({ where: { id: approvalId, organizationId: ctx.organizationId } });
    if (!approval) throw new NotFoundError("La aprobación");
    const isRequester = approval.requestedByUserId !== null && approval.requestedByUserId === ctx.userId;
    if (!isRequester) assertCan(ctx, "approvals:decide");
    const { count } = await tx.approval.updateMany({
      where: { id: approvalId, status: "PENDING" },
      data: { status: "CANCELLED", decidedByUserId: ctx.userId, decidedAt: new Date(), decisionNote: "Retirada." },
    });
    if (count === 0) throw new PolicyError("Esta solicitud ya no está pendiente.");
    if (approval.entityType === "OfferVersion") {
      // La oferta vuelve a borrador si esperaba esta aprobación.
      const version = await tx.offerVersion.findFirst({ where: { id: approval.entityId, organizationId: ctx.organizationId }, select: { offerId: true } });
      if (version) await tx.offer.updateMany({ where: { id: version.offerId, status: "PENDING_APPROVAL" }, data: { status: "DRAFT" } });
    }
    if (approval.entityType === "SalesPage") await revertPendingPage(ctx, approval.entityId, tx);
    // La oferta complementaria vuelve a borrador (su precio sigue sin aprobar).
    if (approval.entityType === COMPLEMENT_ENTITY) await revertPendingComplement(ctx, approval.entityId, tx);
    await audit(ctx, { action: "approval.cancel", entityType: "Approval", entityId: approvalId, riskLevel: 1 }, tx);
  });
}

/** Enlace a la entidad afectada para la interfaz. */
export async function approvalTargets(ctx: TenantContext, approvals: Approval[]) {
  const versionIds = approvals.filter((a) => a.entityType === "OfferVersion").map((a) => a.entityId);
  const versions = versionIds.length
    ? await db.offerVersion.findMany({ where: { id: { in: versionIds }, organizationId: ctx.organizationId }, select: { id: true, offerId: true, versionNumber: true } })
    : [];
  const map = new Map<string, { href: string; label: string }>();
  for (const v of versions) map.set(v.id, { href: `/ofertas/${v.offerId}#v${v.versionNumber}`, label: `Oferta · versión ${v.versionNumber}` });
  const pageIds = approvals.filter((a) => a.entityType === "SalesPage").map((a) => a.entityId);
  const pages = pageIds.length
    ? await db.salesPage.findMany({ where: { id: { in: pageIds }, organizationId: ctx.organizationId }, select: { id: true, title: true } })
    : [];
  for (const p of pages) map.set(p.id, { href: `/paginas/${p.id}`, label: `Página · ${p.title}` });
  const complements = await complementApprovalTargets(ctx, approvals.filter((a) => a.entityType === COMPLEMENT_ENTITY).map((a) => a.entityId));
  for (const c of complements) map.set(c.id, { href: `/ofertas/${c.offerId}#complementarias`, label: `${label("complementaryOfferKind", c.kind)} · ${c.name}` });
  return map;
}
