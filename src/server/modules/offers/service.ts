import "server-only";
import { z } from "zod";
import type { Approval, Prisma } from "@/generated/prisma/client";
import { ExperimentOutcome, OfferStatus } from "@/generated/prisma/enums";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { ForbiddenError, NotFoundError, parseInput, PolicyError, ValidationError } from "@/server/errors";
import { cancelPendingApprovals, requestApproval } from "@/server/modules/approvals/requests";
import { sellingFacts } from "@/server/modules/products/selling-facts";
import { runAgent, type RunnerDeps } from "@/server/modules/agents/runner";
import type { OfferFacts } from "@/server/modules/agents/definitions/shared";
import { formatMoney } from "@/lib/format";
import { dec } from "@/lib/money";
import { assertCan, type TenantContext } from "@/server/permissions";
import { currency, id, money, optionalDate, optionalId, optionalText, requiredText } from "@/server/validation";

/**
 * Ofertas versionadas. Las versiones son inmutables: cada cambio crea una versión nueva.
 * `currentVersionId` apunta a la última versión APROBADA (la que usan las páginas publicadas);
 * una versión más reciente sin aprobar es un cambio pendiente que no afecta a lo publicado.
 *
 * Estados: DRAFT → PENDING_APPROVAL → APPROVED → PUBLISHED → ARCHIVED.
 * Aprobar una versión (riesgo 3: precio y condiciones comerciales) exige una decisión humana en Aprobaciones.
 */

export const offerVersionSchema = z.object({
  valueProposition: requiredText(3000, "Describe la propuesta de valor."),
  customerSegment: requiredText(1000, "Describe el segmento de cliente."),
  price: money("Escribe el precio de la oferta."),
  currency,
  bundleDescription: optionalText(3000),
  addOns: optionalText(3000),
  purchaseConditions: optionalText(5000),
  guarantee: optionalText(2000),
  changeNote: optionalText(500),
});

export const offerCreateSchema = offerVersionSchema.extend({
  name: requiredText(200, "Escribe el nombre de la oferta."),
  productId: id,
  researchId: optionalId,
});

export const offerExperimentSchema = z.object({
  name: requiredText(200, "Escribe un nombre."),
  hypothesis: requiredText(2000, "Escribe la hipótesis."),
  metric: requiredText(300, "Indica la métrica que decidirá el resultado."),
  startAt: optionalDate,
  endAt: optionalDate,
});

export const offerExperimentResultSchema = z.object({
  outcome: z.enum(ExperimentOutcome),
  resultSummary: optionalText(5000),
});

const detailInclude = {
  product: { select: { id: true, name: true, price: true, currency: true, unitCost: true, shippingCost: true, otherUnitCosts: true } },
  research: { select: { id: true, title: true } },
  currentVersion: true,
  versions: { orderBy: { versionNumber: "desc" } },
  experiments: { orderBy: { createdAt: "desc" } },
} satisfies Prisma.OfferInclude;

export type OfferDetail = Prisma.OfferGetPayload<{ include: typeof detailInclude }>;

export async function listOffers(ctx: TenantContext, filters: { q?: string; status?: string } = {}) {
  assertCan(ctx, "data:read");
  const where: Prisma.OfferWhereInput = { organizationId: ctx.organizationId };
  if (filters.q) where.name = { contains: filters.q.slice(0, 100), mode: "insensitive" };
  const status = z.enum(OfferStatus).safeParse(filters.status);
  where.status = status.success ? status.data : { not: "ARCHIVED" };
  return db.offer.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: 200,
    include: {
      product: { select: { name: true } },
      currentVersion: { select: { versionNumber: true, price: true, currency: true } },
      versions: { orderBy: { versionNumber: "desc" }, take: 1, select: { id: true, versionNumber: true } },
    },
  });
}

/** Opciones para selectores de otros módulos (páginas, campañas, CRM). */
export async function listOfferOptions(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  return db.offer.findMany({
    where: { organizationId: ctx.organizationId, status: { not: "ARCHIVED" } },
    select: { id: true, name: true, status: true, productId: true, currentVersionId: true, product: { select: { name: true } } },
    orderBy: { name: "asc" },
  });
}

export async function getOffer(ctx: TenantContext, offerId: string): Promise<OfferDetail> {
  assertCan(ctx, "data:read");
  const offer = await db.offer.findFirst({ where: { id: offerId, organizationId: ctx.organizationId }, include: detailInclude });
  if (!offer) throw new NotFoundError("La oferta");
  return offer;
}

/** Solicitud pendiente y último rechazo de una versión (para la interfaz). */
export async function versionApprovalState(ctx: TenantContext, versionId: string | undefined) {
  assertCan(ctx, "data:read");
  if (!versionId) return { pendingApproval: null, lastRejection: null };
  const where = { organizationId: ctx.organizationId, entityType: "OfferVersion", entityId: versionId };
  const [pendingApproval, lastRejection] = await Promise.all([
    db.approval.findFirst({ where: { ...where, status: "PENDING" }, select: { id: true } }),
    db.approval.findFirst({ where: { ...where, status: "REJECTED" }, orderBy: { decidedAt: "desc" }, select: { decisionNote: true } }),
  ]);
  return { pendingApproval, lastRejection };
}

/** Datos verificables de la versión aprobada, para los agentes de contenido. */
export function offerFacts(name: string, version: { valueProposition: string; price: { toString(): string }; currency: string; addOns: string | null; guarantee: string | null; purchaseConditions: string | null }): OfferFacts {
  return {
    headline: name,
    promise: version.valueProposition,
    price: version.price.toString(),
    currency: version.currency,
    bonuses: (version.addOns ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 10),
    guarantee: version.guarantee,
    terms: version.purchaseConditions,
  };
}

/** Las garantías son compromisos legales: solo puede registrarlas una persona. */
function assertGuaranteeByHuman(ctx: TenantContext, guarantee: string | null) {
  if (guarantee && ctx.actorType !== "USER") {
    throw new ForbiddenError("Solo una persona puede registrar una garantía en la oferta.");
  }
}

async function loadOffer(ctx: TenantContext, offerId: string, client: Tx = db) {
  const offer = await client.offer.findFirst({
    where: { id: offerId, organizationId: ctx.organizationId },
    include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
  });
  if (!offer) throw new NotFoundError("La oferta");
  return { offer, latest: offer.versions[0] ?? null };
}

export async function createOffer(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(offerCreateSchema, raw);
  assertGuaranteeByHuman(ctx, input.guarantee);
  const product = await db.product.findFirst({ where: { id: input.productId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!product) throw new ValidationError("Revisa los campos marcados.", { productId: ["El producto no existe."] });
  if (input.researchId) {
    const research = await db.research.findFirst({ where: { id: input.researchId, organizationId: ctx.organizationId }, select: { id: true } });
    if (!research) throw new ValidationError("Revisa los campos marcados.", { researchId: ["La investigación no existe."] });
  }
  return db.$transaction((tx) => createOfferInTx(ctx, input, tx));
}

/**
 * Crea la oferta con su versión 1 y la audita dentro de la transacción recibida. Valida la entrada y
 * la garantía; la existencia del producto y de la investigación la comprueba quien llama.
 */
export async function createOfferInTx(ctx: TenantContext, raw: unknown, tx: Tx) {
  assertCan(ctx, "data:write");
  const input = parseInput(offerCreateSchema, raw);
  assertGuaranteeByHuman(ctx, input.guarantee);
  const { name, productId, researchId, ...version } = input;
  const offer = await tx.offer.create({ data: { organizationId: ctx.organizationId, name, productId, researchId, createdById: ctx.userId } });
  await tx.offerVersion.create({
    data: { ...version, organizationId: ctx.organizationId, offerId: offer.id, versionNumber: 1, createdByType: ctx.actorType, createdById: ctx.userId },
  });
  await audit(ctx, { action: "offer.create", entityType: "Offer", entityId: offer.id, riskLevel: 1 }, tx);
  return offer;
}

/**
 * Oferta que usará el flujo «Crear página de venta con IA» para un producto: la aprobada más reciente
 * no archivada; si no hay, la abierta más reciente; si no, null. Incluye la última versión y su
 * aprobación pendiente.
 */
export async function findFlowOfferState(ctx: TenantContext, productId: string) {
  assertCan(ctx, "data:read");
  const base = { organizationId: ctx.organizationId, productId, status: { not: "ARCHIVED" as const } };
  const include = { versions: { orderBy: { versionNumber: "desc" as const }, take: 1 } };
  const offer = await db.offer.findFirst({ where: { ...base, currentVersionId: { not: null } }, orderBy: { updatedAt: "desc" }, include })
    ?? await db.offer.findFirst({ where: base, orderBy: { updatedAt: "desc" }, include });
  if (!offer) return null;
  const latest = offer.versions[0] ?? null;
  const pending = latest
    ? await db.approval.findFirst({ where: { organizationId: ctx.organizationId, entityType: "OfferVersion", entityId: latest.id, status: "PENDING" }, select: { id: true } })
    : null;
  return { offer: { id: offer.id, name: offer.name, status: offer.status, currentVersionId: offer.currentVersionId }, latest, pendingApprovalId: pending?.id ?? null };
}

/** Estado de aprobación de la oferta de un flujo: última versión, solicitud pendiente y último rechazo. */
export async function offerApprovalSnapshot(ctx: TenantContext, offerId: string) {
  assertCan(ctx, "data:read");
  const offer = await db.offer.findFirst({
    where: { id: offerId, organizationId: ctx.organizationId },
    include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
  });
  if (!offer) return null;
  const latest = offer.versions[0] ?? null;
  const { pendingApproval, lastRejection } = await versionApprovalState(ctx, latest?.id);
  return {
    offer: { id: offer.id, name: offer.name, status: offer.status, currentVersionId: offer.currentVersionId },
    latest,
    pendingApprovalId: pendingApproval?.id ?? null,
    lastRejectionNote: lastRejection ? (lastRejection.decisionNote ?? "") : null,
  };
}

export async function renameOffer(ctx: TenantContext, offerId: string, rawName: unknown) {
  assertCan(ctx, "data:write");
  const name = parseInput(z.object({ name: requiredText(200, "Escribe el nombre de la oferta.") }), { name: rawName }).name;
  await loadOffer(ctx, offerId);
  await db.$transaction(async (tx) => {
    await tx.offer.update({ where: { id: offerId }, data: { name } });
    await audit(ctx, { action: "offer.rename", entityType: "Offer", entityId: offerId, riskLevel: 1 }, tx);
  });
}

/**
 * Lleva la oferta del producto al precio que la persona acaba de confirmar: copia la última versión con el
 * precio nuevo y, si ya había una versión aprobada, solicita la aprobación de esta. Devuelve la aprobación
 * pendiente (null si no hace falta o si la regla del dueño ya la aprobó).
 */
export async function repriceProductOffer(ctx: TenantContext, productId: string, price: string): Promise<{ pendingApprovalId: string | null }> {
  if (ctx.actorType !== "USER") throw new ForbiddenError("El precio lo decide una persona.");
  const state = await findFlowOfferState(ctx, productId);
  if (!state?.latest) return { pendingApprovalId: null };
  const { offer, latest } = state;
  const samePrice = dec(latest.price).equals(dec(price));
  if (samePrice && (latest.id === offer.currentVersionId || !offer.currentVersionId)) return { pendingApprovalId: null };
  if (!samePrice) {
    await createOfferVersion(ctx, offer.id, {
      valueProposition: latest.valueProposition, customerSegment: latest.customerSegment, price, currency: latest.currency,
      bundleDescription: latest.bundleDescription, addOns: latest.addOns, purchaseConditions: latest.purchaseConditions, guarantee: latest.guarantee,
      changeNote: "Precio confirmado al lanzar desde el Centro de mando.",
    }, { agentRunId: latest.agentRunId ?? undefined, simulated: latest.simulated });
  }
  // Sin versión aprobada, el propio lanzamiento sigue con el estratega y la aprobación.
  if (!offer.currentVersionId) return { pendingApprovalId: null };
  const approval = await submitOfferForApproval(ctx, offer.id);
  return { pendingApprovalId: approval.status === "PENDING" ? approval.id : null };
}

interface VersionOrigin {
  agentRunId?: string;
  simulated?: boolean;
}

/** Crea una versión nueva (inmutable). Cancela las aprobaciones pendientes de versiones anteriores. */
export async function createOfferVersion(ctx: TenantContext, offerId: string, raw: unknown, origin: VersionOrigin = {}) {
  assertCan(ctx, "data:write");
  const input = parseInput(offerVersionSchema, raw);
  assertGuaranteeByHuman(ctx, input.guarantee);
  return db.$transaction(async (tx) => {
    const { offer, latest } = await loadOffer(ctx, offerId, tx);
    if (offer.status === "ARCHIVED") throw new PolicyError("La oferta está archivada; restáurala antes de modificarla.");
    const version = await tx.offerVersion.create({
      data: {
        ...input,
        organizationId: ctx.organizationId,
        offerId,
        versionNumber: (latest?.versionNumber ?? 0) + 1,
        createdByType: ctx.actorType,
        createdById: ctx.userId,
        agentRunId: origin.agentRunId ?? null,
        simulated: origin.simulated ?? false,
      },
    });
    const olderIds = (await tx.offerVersion.findMany({ where: { offerId, id: { not: version.id } }, select: { id: true } })).map((v) => v.id);
    await cancelPendingApprovals(ctx, { entityType: "OfferVersion", entityIds: olderIds }, tx);
    if (offer.status === "PENDING_APPROVAL") await tx.offer.update({ where: { id: offerId }, data: { status: "DRAFT" } });
    else await tx.offer.update({ where: { id: offerId }, data: { updatedAt: new Date() } });
    await audit(ctx, { action: "offer.version.create", entityType: "OfferVersion", entityId: version.id, riskLevel: 1, metadata: { offerId, versionNumber: version.versionNumber } }, tx);
    return version;
  });
}

/**
 * Solicita aprobar la última versión. La decisión la toma OWNER/ADMIN en Aprobaciones o, en modo dueño
 * único con su interruptor de ofertas activado, la regla del dueño en esta misma transacción.
 */
export async function submitOfferForApproval(ctx: TenantContext, offerId: string) {
  assertCan(ctx, "data:write");
  return db.$transaction(async (tx) => {
    const { offer, latest } = await loadOffer(ctx, offerId, tx);
    if (!latest) throw new PolicyError("La oferta no tiene versiones.");
    if (offer.status === "ARCHIVED") throw new PolicyError("La oferta está archivada.");
    if (offer.currentVersionId === latest.id) throw new PolicyError("La última versión ya está aprobada.");
    const current = offer.currentVersionId ? await tx.offerVersion.findUnique({ where: { id: offer.currentVersionId } }) : null;
    const priceChange = current && (current.price.toString() !== latest.price.toString() || current.currency !== latest.currency)
      ? ` Cambia el precio de ${formatMoney(current.price, current.currency)} ${current.currency} a ${formatMoney(latest.price, latest.currency)} ${latest.currency}${offer.status === "PUBLISHED" ? " en una oferta publicada" : ""}.`
      : "";
    // Primero el estado pendiente: si la regla del dueño la aprueba, el manejador fija la versión y el estado.
    if (offer.status === "DRAFT") await tx.offer.update({ where: { id: offerId }, data: { status: "PENDING_APPROVAL" } });
    return requestApproval(ctx, {
      entityType: "OfferVersion",
      entityId: latest.id,
      action: "offer.approve",
      summary: `Aprobar la versión ${latest.versionNumber} de la oferta "${offer.name}" (${formatMoney(latest.price, latest.currency)} ${latest.currency}).${priceChange}${latest.guarantee ? " Incluye garantía." : ""}${latest.simulated ? " Contiene texto generado por la IA simulada." : ""}`,
    }, tx, { handler: applyOfferVersionDecision });
  });
}

/**
 * Aplica la decisión de una aprobación de versión de oferta. Solo la llaman approvals/service.ts (decisión
 * de una persona) y la regla del dueño único (approvals/requests.ts), dentro de su transacción.
 */
export async function applyOfferVersionDecision(ctx: TenantContext, approval: Approval, decision: "APPROVED" | "REJECTED", tx: Tx) {
  const version = await tx.offerVersion.findFirst({ where: { id: approval.entityId, organizationId: ctx.organizationId }, include: { offer: true } });
  if (!version) throw new NotFoundError("La versión de la oferta");
  const offer = version.offer;
  if (decision === "APPROVED") {
    const status = offer.status === "PUBLISHED" ? "PUBLISHED" : "APPROVED";
    await tx.offer.update({ where: { id: offer.id }, data: { currentVersionId: version.id, status } });
  } else if (offer.status === "PENDING_APPROVAL") {
    await tx.offer.update({ where: { id: offer.id }, data: { status: "DRAFT" } });
  }
}

const TRANSITIONS: Record<"publish" | "unpublish" | "archive" | "restore", { from: OfferStatus[]; to: OfferStatus; action: string; risk: number }> = {
  publish: { from: ["APPROVED"], to: "PUBLISHED", action: "offer.publish", risk: 2 },
  unpublish: { from: ["PUBLISHED"], to: "APPROVED", action: "offer.unpublish", risk: 2 },
  archive: { from: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "PUBLISHED"], to: "ARCHIVED", action: "offer.archive", risk: 2 },
  restore: { from: ["ARCHIVED"], to: "DRAFT", action: "offer.restore", risk: 1 },
};

export async function changeOfferStatus(ctx: TenantContext, offerId: string, transition: keyof typeof TRANSITIONS) {
  assertCan(ctx, "data:write");
  const rule = TRANSITIONS[transition];
  if (!rule) throw new ValidationError("Transición no válida.");
  await db.$transaction(async (tx) => {
    const { offer } = await loadOffer(ctx, offerId, tx);
    if (!rule.from.includes(offer.status)) throw new PolicyError("La oferta no está en un estado que permita esta acción.");
    if (transition === "publish" && !offer.currentVersionId) throw new PolicyError("Solo se puede publicar una oferta con una versión aprobada.");
    if (ctx.actorType !== "USER" && rule.risk > 1) throw new ForbiddenError("Un agente no puede cambiar el estado de publicación de una oferta.");
    let to = rule.to;
    // Al restaurar, si ya tenía una versión aprobada vuelve a "aprobada" (no publicada).
    if (transition === "restore" && offer.currentVersionId) to = "APPROVED";
    if (transition === "archive") {
      const ids = (await tx.offerVersion.findMany({ where: { offerId }, select: { id: true } })).map((v) => v.id);
      await cancelPendingApprovals(ctx, { entityType: "OfferVersion", entityIds: ids }, tx);
    }
    await tx.offer.update({ where: { id: offerId }, data: { status: to } });
    await audit(ctx, { action: rule.action, entityType: "Offer", entityId: offerId, riskLevel: rule.risk, metadata: { from: offer.status, to } }, tx);
  });
}

export async function addOfferExperiment(ctx: TenantContext, offerId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(offerExperimentSchema, raw);
  if (input.startAt && input.endAt && input.endAt < input.startAt) {
    throw new ValidationError("Revisa los campos marcados.", { endAt: ["La fecha de fin es anterior a la de inicio."] });
  }
  await loadOffer(ctx, offerId);
  return db.$transaction(async (tx) => {
    const experiment = await tx.offerExperiment.create({ data: { ...input, organizationId: ctx.organizationId, offerId } });
    await audit(ctx, { action: "offer.experiment.add", entityType: "OfferExperiment", entityId: experiment.id, riskLevel: 1 }, tx);
    return experiment;
  });
}

export async function recordOfferExperimentResult(ctx: TenantContext, experimentId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(offerExperimentResultSchema, raw);
  const experiment = await db.offerExperiment.findFirst({ where: { id: experimentId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!experiment) throw new NotFoundError("El experimento");
  if (input.outcome !== "PENDING" && !input.resultSummary) {
    throw new ValidationError("Revisa los campos marcados.", { resultSummary: ["Resume los datos que justifican el resultado."] });
  }
  await db.$transaction(async (tx) => {
    await tx.offerExperiment.update({ where: { id: experimentId }, data: input });
    await audit(ctx, { action: "offer.experiment.result", entityType: "OfferExperiment", entityId: experimentId, riskLevel: 1, metadata: { outcome: input.outcome } }, tx);
  });
}

/**
 * El estratega propone un planteamiento y se guarda como una versión NUEVA en borrador.
 * El precio, la moneda, las condiciones y la garantía se copian de la última versión: el agente no los decide.
 */
export async function draftOfferVersionWithAgent(ctx: TenantContext, offerId: string, deps?: RunnerDeps) {
  assertCan(ctx, "data:write");
  const offer = await getOffer(ctx, offerId);
  const latest = offer.versions[0];
  if (!latest) throw new PolicyError("La oferta no tiene versiones.");
  const product = await db.product.findFirstOrThrow({
    where: { id: offer.productId, organizationId: ctx.organizationId },
    include: { features: { orderBy: { position: "asc" } } },
  });
  const findings = offer.researchId
    ? await db.researchFinding.findMany({ where: { researchId: offer.researchId, organizationId: ctx.organizationId }, orderBy: { createdAt: "asc" }, take: 30 })
    : [];

  const result = await runAgent(ctx, "offer-strategist", {
    product: {
      name: product.name,
      type: product.type,
      ...sellingFacts(product),
      price: latest.price.toString(),
      currency: latest.currency,
      unitCost: product.unitCost.toString(),
    },
    audience: latest.customerSegment,
    findings: findings.map((f) => `[${f.kind}] ${f.statement}`.slice(0, 1000)),
  }, { deps });

  if (result.status !== "SUCCEEDED" || !result.output) return { ...result, versionId: null };
  const out = result.output;
  const objections = out.objections.map((o) => `- ${o.objection} → ${o.response}`).join("\n");
  const version = await createOfferVersion(ctx, offerId, {
    valueProposition: `${out.headline}\n\n${out.promise}`.slice(0, 3000),
    customerSegment: out.targetAudience.slice(0, 1000),
    price: latest.price.toString(),
    currency: latest.currency,
    bundleDescription: latest.bundleDescription,
    addOns: latest.addOns,
    purchaseConditions: latest.purchaseConditions,
    guarantee: latest.guarantee,
    changeNote: `Propuesta del estratega IA${result.simulated ? " (simulada)" : ""}. Precio: ${out.priceObservation}. Objeciones:\n${objections}\nRiesgos: ${out.risks.join("; ")}`.slice(0, 500),
  }, { agentRunId: result.runId, simulated: result.simulated });
  return { ...result, versionId: version.id };
}
