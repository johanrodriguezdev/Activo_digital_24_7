import "server-only";
import { z } from "zod";
import type { Approval, ComplementaryOffer, Prisma } from "@/generated/prisma/client";
import type { ComplementaryOfferKind, ComplementaryOfferStatus, SalesPageStatus } from "@/generated/prisma/enums";
import { formatMoney } from "@/lib/format";
import { label } from "@/lib/labels";
import { dec } from "@/lib/money";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { NotFoundError, parseInput, PolicyError, ValidationError } from "@/server/errors";
import { cancelPendingApprovals, requestApproval } from "@/server/modules/approvals/requests";
import type { DecisionHandler } from "@/server/modules/approvals/resolve";
import type { OfferComplementsOutput } from "@/server/modules/agents/definitions/offer-complements";
import { setComplementCheckout } from "@/server/modules/sales-pages/service";
import { assertCan, type TenantContext } from "@/server/permissions";
import { money, optionalText, requiredText } from "@/server/validation";
import { complementHardProblems, complementWarnings, downsellDistinctProblems, orderBumpCopyText, orderBumpRange, roundProposedPrice, type Money } from "./complementary-rules";

/**
 * Ofertas complementarias (order bump, upsell y downsell) de una oferta principal. Las propone el agente
 * `offer-complements` en el paso «Ofertas complementarias» del flujo «Crear embudo con IA»; una persona las
 * edita, pone el enlace de pago y pide su aprobación. El precio de la IA es una propuesta: páginas, texto
 * copiable y publicación solo usan `approvedPrice`, que se fija al aprobar (acción `offer.approve`, riesgo 3;
 * en modo dueño único la aprueba la regla sole-owner:v1 según su interruptor de ofertas). Un agente nunca
 * aprueba, nunca escribe `approvedPrice` ni el enlace de pago.
 */

export const COMPLEMENT_ENTITY = "ComplementaryOffer";
const KIND_ORDER: ComplementaryOfferKind[] = ["ORDER_BUMP", "UPSELL", "DOWNSELL"];

const kindName = (kind: ComplementaryOfferKind) => label("complementaryOfferKind", kind).toLowerCase();
const moneyText = (value: { toString(): string }, currency: string) => `${formatMoney(dec(value), currency)} ${currency}`;

/** Bloquea la fila de la oferta principal (serializa dos flujos del mismo producto). Filtra por organización. */
async function lockOffer(ctx: TenantContext, offerId: string, tx: Tx) {
  const rows = await tx.$queryRaw<{ id: string; productId: string }[]>`SELECT "id", "productId" FROM "Offer" WHERE "id" = ${offerId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  if (!rows[0]) throw new NotFoundError("La oferta");
  return rows[0];
}

/** ¿La oferta ya tiene ofertas complementarias sin archivar? */
export async function hasActiveComplements(ctx: TenantContext, offerId: string, tx: Tx = db): Promise<boolean> {
  const count = await tx.complementaryOffer.count({ where: { organizationId: ctx.organizationId, offerId, status: { not: "ARCHIVED" } } });
  return count > 0;
}

/**
 * Guarda en BORRADOR, dentro de la transacción del flujo, las 3 propuestas del agente: precio propuesto
 * (`priceProposed`), sin precio aprobado ni enlace de pago, y audita cada una en la misma transacción. Bloquea la
 * oferta principal: si ya tiene ofertas complementarias sin archivar, `PolicyError` (como máximo una por tipo).
 */
export async function insertFlowComplements(
  ctx: TenantContext,
  tx: Tx,
  input: { offerId: string; productId: string; flowId: string; currency: string; runId: string; simulated: boolean; output: OfferComplementsOutput },
): Promise<Record<ComplementaryOfferKind, ComplementaryOffer>> {
  assertCan(ctx, "data:write");
  const offer = await lockOffer(ctx, input.offerId, tx);
  if (offer.productId !== input.productId) throw new ValidationError("La oferta no es del producto del flujo.");
  const flow = await tx.salesPageFlow.findFirst({ where: { id: input.flowId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!flow) throw new NotFoundError("El flujo");
  if (await hasActiveComplements(ctx, input.offerId, tx)) throw new PolicyError("La oferta ya tiene ofertas complementarias: revísalas en la ficha de la oferta.");
  const { orderBump, upsell, downsell } = input.output;
  const rows: [ComplementaryOfferKind, Omit<Prisma.ComplementaryOfferUncheckedCreateInput, "organizationId" | "offerId" | "productId" | "kind" | "currency" | "createdByType">][] = [
    ["ORDER_BUMP", {
      name: orderBump.name, includes: orderBump.includes, rationale: orderBump.rationale, price: roundProposedPrice(orderBump.proposedPrice, input.currency), priceNote: orderBump.priceNote,
      bumpHeadline: orderBump.headline, bumpValueLine: orderBump.valueLine, imageBrief: orderBump.imageBrief || null, imagePrompt: orderBump.imagePrompt || null,
    }],
    ["UPSELL", { name: upsell.name, includes: upsell.includes, rationale: upsell.rationale, price: roundProposedPrice(upsell.proposedPrice, input.currency), priceNote: upsell.priceNote }],
    ["DOWNSELL", {
      name: downsell.name, includes: downsell.includes, rationale: [downsell.rationale, downsell.differsFromUpsell].map((t) => t.trim()).filter(Boolean).join("\n"),
      price: roundProposedPrice(downsell.proposedPrice, input.currency), priceNote: downsell.priceNote,
    }],
  ];
  const created = {} as Record<ComplementaryOfferKind, ComplementaryOffer>;
  for (const [kind, data] of rows) {
    const row = await tx.complementaryOffer.create({
      data: {
        ...data,
        organizationId: ctx.organizationId,
        offerId: input.offerId,
        productId: input.productId,
        kind,
        status: "DRAFT",
        currency: input.currency,
        // Precio de la IA: una propuesta. Ni precio aprobado ni enlace de pago: los decide una persona.
        priceProposed: true,
        approvedPrice: null,
        checkoutUrl: null,
        flowId: input.flowId,
        agentRunId: input.runId,
        simulated: input.simulated,
        createdByType: "AGENT",
        createdById: ctx.userId,
      },
    });
    await audit(ctx, {
      action: "complementary_offer.create",
      entityType: COMPLEMENT_ENTITY,
      entityId: row.id,
      riskLevel: 1,
      metadata: { offerId: input.offerId, kind, flowId: input.flowId, agentRunId: input.runId, simulated: input.simulated, proposedPrice: row.price.toString(), currency: input.currency },
    }, tx);
    created[kind] = row;
  }
  return created;
}

/** Enlaza la página UPSELL o DOWNSELL creada por el flujo con su oferta complementaria (misma transacción). */
export async function attachComplementPage(ctx: TenantContext, tx: Tx, complementId: string, pageId: string) {
  const { count } = await tx.complementaryOffer.updateMany({ where: { id: complementId, organizationId: ctx.organizationId }, data: { salesPageId: pageId } });
  if (count === 0) throw new NotFoundError("La oferta complementaria");
}

/** Idempotencia del paso del flujo: las ofertas complementarias que creó este flujo. */
export async function findFlowComplements(ctx: TenantContext, flowId: string) {
  assertCan(ctx, "data:read");
  return db.complementaryOffer.findMany({ where: { organizationId: ctx.organizationId, flowId }, orderBy: { createdAt: "asc" } });
}

/** Resumen para la pantalla del flujo: cuántas creó, cuántas aprobadas y pendientes, y la oferta principal. */
export async function flowComplementsSummary(ctx: TenantContext, flowId: string): Promise<{ offerId: string; count: number; approved: number; pending: number } | null> {
  const rows = await findFlowComplements(ctx, flowId);
  if (!rows.length) return null;
  return {
    offerId: rows[0]!.offerId,
    count: rows.length,
    approved: rows.filter((r) => r.status === "APPROVED").length,
    pending: rows.filter((r) => r.status === "PENDING_APPROVAL").length,
  };
}

export interface ComplementaryOfferView {
  id: string;
  kind: ComplementaryOfferKind;
  status: ComplementaryOfferStatus;
  name: string;
  includes: string;
  rationale: string;
  /** Precio vigente del borrador (el propuesto por la IA o el que fijó una persona). */
  price: string;
  priceProposed: boolean;
  approvedPrice: string | null;
  currency: string;
  priceNote: string | null;
  checkoutUrl: string | null;
  bumpHeadline: string | null;
  bumpValueLine: string | null;
  imageBrief: string | null;
  imagePrompt: string | null;
  simulated: boolean;
  agentRunId: string | null;
  approvedAt: Date | null;
  /** Texto para el checkout: solo con la oferta aprobada (lleva el precio aprobado). */
  copyText: string | null;
  /** Avisos de reglas: el rango recomendado del bump y las reglas duras con los precios vigentes. */
  warnings: string[];
  page: { id: string; title: string; status: SalesPageStatus } | null;
}

export interface ComplementaryOffersState {
  /** Activas (no archivadas), en orden: order bump, upsell y downsell. */
  items: ComplementaryOfferView[];
  archived: ComplementaryOfferView[];
  /** Precio vigente (aprobado) de la oferta principal; null si no tiene versión aprobada. */
  main: { price: string; currency: string } | null;
  /** Rango recomendado del order bump (10–30 % del precio principal); null sin precio principal aprobado. */
  bumpRange: { min: string; max: string; currency: string } | null;
}

/** Ofertas complementarias de una oferta, para su ficha. Otra organización obtiene «no encontrado». */
export async function listComplementaryOffers(ctx: TenantContext, offerId: string): Promise<ComplementaryOffersState> {
  assertCan(ctx, "data:read");
  const offer = await db.offer.findFirst({ where: { id: offerId, organizationId: ctx.organizationId }, select: { id: true, currentVersion: { select: { price: true, currency: true } } } });
  if (!offer) throw new NotFoundError("La oferta");
  const rows = await db.complementaryOffer.findMany({
    where: { organizationId: ctx.organizationId, offerId },
    include: { salesPage: { select: { id: true, title: true, status: true } } },
    orderBy: { createdAt: "asc" },
  });
  const main: Money | null = offer.currentVersion ? { amount: offer.currentVersion.price, currency: offer.currentVersion.currency } : null;
  const active = rows.filter((r) => r.status !== "ARCHIVED").sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const warnings = complementWarnings(main, active.map((r) => ({ kind: r.kind, price: r.approvedPrice ?? r.price, currency: r.currency, name: r.name, includes: r.includes, rationale: r.rationale })));
  const toView = (r: (typeof rows)[number], withWarnings: boolean): ComplementaryOfferView => ({
    id: r.id,
    kind: r.kind,
    status: r.status,
    name: r.name,
    includes: r.includes,
    rationale: r.rationale,
    price: r.price.toString(),
    priceProposed: r.priceProposed,
    approvedPrice: r.approvedPrice?.toString() ?? null,
    currency: r.currency,
    priceNote: r.priceNote,
    checkoutUrl: r.checkoutUrl,
    bumpHeadline: r.bumpHeadline,
    bumpValueLine: r.bumpValueLine,
    imageBrief: r.imageBrief,
    imagePrompt: r.imagePrompt,
    simulated: r.simulated,
    agentRunId: r.agentRunId,
    approvedAt: r.approvedAt,
    copyText: r.kind === "ORDER_BUMP" ? orderBumpCopyText(r) : null,
    warnings: withWarnings ? warnings[r.kind] : [],
    page: r.salesPage,
  });
  const range = main ? orderBumpRange(main.amount) : null;
  return {
    items: active.map((r) => toView(r, true)),
    archived: rows.filter((r) => r.status === "ARCHIVED").map((r) => toView(r, false)),
    main: main ? { price: dec(main.amount).toString(), currency: main.currency } : null,
    bumpRange: range && main ? { min: range.min.toString(), max: range.max.toString(), currency: main.currency } : null,
  };
}

/** Oferta complementaria con lo necesario para sus reglas duras: el precio vigente de la principal y el upsell activo. */
async function loadComplement(ctx: TenantContext, id: string, tx: Tx) {
  const row = await tx.complementaryOffer.findFirst({
    where: { id, organizationId: ctx.organizationId },
    include: { offer: { select: { id: true, name: true, status: true, currentVersion: { select: { price: true, currency: true } } } } },
  });
  if (!row) throw new NotFoundError("La oferta complementaria");
  const upsell = row.kind === "DOWNSELL"
    ? await tx.complementaryOffer.findFirst({ where: { organizationId: ctx.organizationId, offerId: row.offerId, kind: "UPSELL", status: { not: "ARCHIVED" } } })
    : null;
  return { row, upsell };
}

/** Reglas duras con el precio que se aprobaría (`price`), frente a la principal vigente y al upsell activo. */
function hardProblems(c: Awaited<ReturnType<typeof loadComplement>>, override: { price?: string; name?: string; includes?: string; rationale?: string } = {}): string[] {
  const { row, upsell } = c;
  const main = row.offer.currentVersion ? { amount: row.offer.currentVersion.price, currency: row.offer.currentVersion.currency } : null;
  return complementHardProblems({
    kind: row.kind,
    self: { amount: override.price ?? row.price, currency: row.currency, name: override.name ?? row.name, includes: override.includes ?? row.includes, rationale: override.rationale ?? row.rationale },
    main,
    upsell: upsell ? { amount: upsell.approvedPrice ?? upsell.price, currency: upsell.currency, name: upsell.name, includes: upsell.includes } : null,
  });
}

const httpsLink = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^https:\/\/[^\s"'<>]+$/i.test(v), "Usa un enlace que empiece por https:// y sin espacios.");

/** Tres formularios: el enlace de pago (no reabre la aprobación), el precio y los textos comerciales. */
export const complementUpdateSchema = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("link"), checkoutUrl: httpsLink }),
  z.object({ intent: z.literal("price"), price: money("Escribe un precio mayor que 0.").refine((v) => dec(v).gt(0), "Escribe un precio mayor que 0.") }),
  z.object({
    intent: z.literal("texts"),
    name: requiredText(120, "Escribe el nombre."),
    includes: requiredText(1000, "Describe qué incluye."),
    rationale: optionalText(1000),
  }),
], { error: "Acción no válida." });

/**
 * Edición de una persona (o de un servicio con permiso). Cambiar el precio o los textos de una oferta pendiente
 * o aprobada la devuelve a borrador, cancela la solicitud y quita el precio aprobado; cambiar el precio quita la
 * marca de «precio propuesto». Las reglas duras (upsell mayor que la principal, downsell menor que el upsell y
 * distinto) también se exigen al editar. El enlace de pago no reabre la aprobación: se copia al «Sí, lo quiero» de
 * su página si no está publicada. Todo se audita en la misma transacción.
 */
export async function updateComplementaryOffer(ctx: TenantContext, id: string, raw: unknown): Promise<{ reopened: boolean; pageUpdated: boolean | null }> {
  assertCan(ctx, "data:write");
  const input = parseInput(complementUpdateSchema, raw);
  return db.$transaction(async (tx) => {
    const loaded = await loadComplement(ctx, id, tx);
    const { row } = loaded;
    if (row.status === "ARCHIVED") throw new PolicyError("La oferta complementaria está archivada.");
    if (row.offer.status === "ARCHIVED") throw new PolicyError("La oferta principal está archivada; restáurala antes de modificar sus ofertas complementarias.");

    if (input.intent === "link") {
      if (input.checkoutUrl === row.checkoutUrl) return { reopened: false, pageUpdated: null };
      await tx.complementaryOffer.update({ where: { id: row.id }, data: { checkoutUrl: input.checkoutUrl } });
      const pageUpdated = row.salesPageId ? await setComplementCheckout(ctx, row.salesPageId, input.checkoutUrl, tx) : null;
      await audit(ctx, { action: "complementary_offer.update", entityType: COMPLEMENT_ENTITY, entityId: row.id, riskLevel: 1, metadata: { fields: ["checkoutUrl"], pageUpdated } }, tx);
      return { reopened: false, pageUpdated };
    }

    const data: Prisma.ComplementaryOfferUpdateInput = {};
    const fields: string[] = [];
    if (input.intent === "price") {
      const price = dec(input.price);
      if (!price.eq(row.price)) {
        const problems = hardProblems(loaded, { price: input.price });
        if (problems.length) throw new ValidationError("Revisa los campos marcados.", { price: problems });
        data.price = price;
        data.priceProposed = false;
        fields.push("price");
      }
    } else {
      const rationale = input.rationale ?? "";
      const changed = input.name !== row.name || input.includes !== row.includes || rationale !== row.rationale;
      if (changed) {
        if (row.kind === "DOWNSELL" && loaded.upsell) {
          const problems = downsellDistinctProblems(loaded.upsell, { name: input.name, includes: input.includes, rationale });
          if (problems.length) throw new ValidationError("Revisa los campos marcados.", { name: problems });
        }
        Object.assign(data, { name: input.name, includes: input.includes, rationale });
        fields.push("texts");
      }
    }
    if (!fields.length) return { reopened: false, pageUpdated: null };
    const reopened = row.status === "PENDING_APPROVAL" || row.status === "APPROVED";
    if (reopened) {
      await cancelPendingApprovals(ctx, { entityType: COMPLEMENT_ENTITY, entityIds: [row.id] }, tx);
      Object.assign(data, { status: "DRAFT", approvedPrice: null, approvedAt: null });
    }
    await tx.complementaryOffer.update({ where: { id: row.id }, data });
    await audit(ctx, { action: "complementary_offer.update", entityType: COMPLEMENT_ENTITY, entityId: row.id, riskLevel: 1, metadata: { fields, reopened, from: row.status } }, tx);
    return { reopened, pageUpdated: null };
  });
}

/**
 * Pide aprobar el precio y las condiciones de una oferta complementaria en borrador (acción `offer.approve`,
 * riesgo 3). Exige la oferta principal aprobada y las reglas duras. Primero el estado pendiente (un UPDATE) y
 * después `requestApproval`, ANTES de cualquier INSERT de la transacción (contrato de approvals/requests.ts). En
 * modo dueño único con su interruptor de ofertas, la regla sole-owner:v1 la aprueba en esta misma transacción.
 * No envía importe: no es un gasto y no consume el tope mensual en COP.
 */
export async function submitComplementaryOffer(ctx: TenantContext, id: string): Promise<Approval> {
  assertCan(ctx, "data:write");
  return db.$transaction(async (tx) => {
    const loaded = await loadComplement(ctx, id, tx);
    const { row } = loaded;
    if (row.status !== "DRAFT") throw new PolicyError("Solo se pide la aprobación de una oferta complementaria en borrador.");
    if (row.offer.status === "ARCHIVED") throw new PolicyError("La oferta principal está archivada.");
    const problems = hardProblems(loaded);
    if (problems.length) throw new PolicyError(problems.join(" "));
    await tx.complementaryOffer.update({ where: { id: row.id }, data: { status: "PENDING_APPROVAL" } });
    const origin = row.priceProposed ? "precio propuesto por la IA" : "precio fijado por una persona";
    return requestApproval(ctx, {
      entityType: COMPLEMENT_ENTITY,
      entityId: row.id,
      action: "offer.approve",
      summary: `Aprobar el ${kindName(row.kind)} «${row.name}» de la oferta «${row.offer.name}» por ${moneyText(row.price, row.currency)} (${origin}).${row.simulated ? " Contiene texto generado por la IA simulada." : ""}`,
    }, tx, { handler: applyComplementaryOfferDecision });
  });
}

/**
 * Efecto de la decisión. Aprobada: vuelve a comprobar las reglas duras con los precios vigentes y fija
 * `approvedPrice = price`. Rechazada: vuelve a borrador sin precio aprobado. No toca páginas: el precio se pinta
 * desde `approvedPrice` al mostrarlas. Solo la llaman la decisión de una persona y la regla del dueño único.
 */
export const applyComplementaryOfferDecision: DecisionHandler = async (ctx, approval, decision, tx) => {
  const loaded = await loadComplement(ctx, approval.entityId, tx);
  const { row } = loaded;
  if (decision === "APPROVED") {
    const problems = hardProblems(loaded);
    if (problems.length) throw new PolicyError(`No se puede aprobar: ${problems.join(" ")}`);
    const { count } = await tx.complementaryOffer.updateMany({
      where: { id: row.id, organizationId: ctx.organizationId, status: "PENDING_APPROVAL" },
      data: { status: "APPROVED", approvedPrice: row.price, approvedAt: new Date() },
    });
    if (count === 0) throw new PolicyError("La oferta complementaria ya no está pendiente de aprobación.");
    return;
  }
  await tx.complementaryOffer.updateMany({
    where: { id: row.id, organizationId: ctx.organizationId, status: "PENDING_APPROVAL" },
    data: { status: "DRAFT", approvedPrice: null, approvedAt: null },
  });
};

/** Vuelve a borrador una oferta complementaria cuya solicitud se retiró (desde Aprobaciones). */
export async function revertPendingComplement(ctx: TenantContext, id: string, tx: Tx) {
  await tx.complementaryOffer.updateMany({ where: { id, organizationId: ctx.organizationId, status: "PENDING_APPROVAL" }, data: { status: "DRAFT" } });
}

/** Archiva una oferta complementaria: cancela su solicitud pendiente. Su página no se borra, pero no podrá publicarse. */
export async function archiveComplementaryOffer(ctx: TenantContext, id: string) {
  assertCan(ctx, "data:write");
  await db.$transaction(async (tx) => {
    const { row } = await loadComplement(ctx, id, tx);
    if (row.status === "ARCHIVED") throw new PolicyError("La oferta complementaria ya está archivada.");
    await cancelPendingApprovals(ctx, { entityType: COMPLEMENT_ENTITY, entityIds: [row.id] }, tx);
    await tx.complementaryOffer.update({ where: { id: row.id }, data: { status: "ARCHIVED" } });
    await audit(ctx, { action: "complementary_offer.archive", entityType: COMPLEMENT_ENTITY, entityId: row.id, riskLevel: 1, metadata: { kind: row.kind, from: row.status } }, tx);
  });
}

/** Enlaces de la interfaz para las aprobaciones de ofertas complementarias (ficha de la oferta, #complementarias). */
export async function complementApprovalTargets(ctx: TenantContext, ids: string[]) {
  if (!ids.length) return [];
  return db.complementaryOffer.findMany({ where: { id: { in: ids }, organizationId: ctx.organizationId }, select: { id: true, offerId: true, kind: true, name: true } });
}

/** Ofertas complementarias activas de la oferta vigente de un producto (enlace de la ficha del producto). */
export async function productComplementsOfferId(ctx: TenantContext, productId: string): Promise<string | null> {
  assertCan(ctx, "data:read");
  const row = await db.complementaryOffer.findFirst({
    where: { organizationId: ctx.organizationId, productId, status: { not: "ARCHIVED" } },
    orderBy: { createdAt: "desc" },
    select: { offerId: true },
  });
  return row?.offerId ?? null;
}
