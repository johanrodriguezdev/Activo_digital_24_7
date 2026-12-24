import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { CampaignChannel, CampaignStatus, ContentKind, ContentStatus, DataOrigin } from "@/generated/prisma/enums";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { ForbiddenError, NotFoundError, parseInput, parseListInput, PolicyError, ValidationError } from "@/server/errors";
import { runAgent, type RunnerDeps } from "@/server/modules/agents/runner";
import { readAdKit, storedAdKitSchema, type AdKit, type AdKitRead } from "./ad-kit";
import { dec } from "@/lib/money";
import { summarizeByCurrency } from "@/server/modules/finance/calculations";
import { offerFacts } from "@/server/modules/offers/service";
import { assertCan, type TenantContext } from "@/server/permissions";
import { currency, idList, optionalDate, optionalId, optionalInt, optionalMoney, optionalText, requiredText, type BulkResult } from "@/server/validation";

// Campañas: planificación, variantes de contenido y enlaces con UTM. La aplicación no publica
// anuncios ni gasta presupuesto: el presupuesto es informativo y el gasto real se registra como gasto.

const FIELD = "Revisa los campos marcados.";
const UTM = /^[a-z0-9._-]{1,100}$/;
const UTM_MESSAGE = "Solo minúsculas, números, punto, guion y guion bajo (sin espacios).";

export function utmSlug(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

const utmField = z.preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : v), z.string().regex(UTM, UTM_MESSAGE).optional().or(z.literal("").transform(() => undefined)));

export const campaignInputSchema = z.object({
  name: requiredText(200, "Pon un nombre a la campaña."),
  objective: requiredText(1000, "Describe el objetivo."),
  audience: requiredText(1000, "Describe la audiencia."),
  channel: z.enum(CampaignChannel, { error: "Elige un canal." }),
  budget: optionalMoney(),
  currency: currency.optional(),
  startAt: optionalDate,
  endAt: optionalDate,
  productId: optionalId,
  offerId: optionalId,
  salesPageId: optionalId,
  utmSource: utmField,
  utmMedium: utmField,
  utmCampaign: utmField,
});

const DEFAULT_MEDIUM: Record<CampaignChannel, string> = {
  META: "paid_social", GOOGLE: "cpc", TIKTOK: "paid_social", EMAIL: "email", WHATSAPP: "messaging", ORGANIC: "social", OTHER: "referral",
};

export const variantInputSchema = z.object({
  kind: z.enum(ContentKind, { error: "Elige el tipo de contenido." }),
  label: requiredText(100, "Pon una etiqueta (ej. «A — beneficio»)."),
  title: optionalText(300),
  body: requiredText(5000, "Escribe el texto."),
});

export const variantResultsSchema = z
  .object({ impressions: optionalInt(), clicks: optionalInt(), conversions: optionalInt() })
  .superRefine((v, ctx) => {
    if (v.impressions !== null && v.clicks !== null && v.clicks > v.impressions) ctx.addIssue({ code: "custom", path: ["clicks"], message: "No puede haber más clics que impresiones." });
    if (v.clicks !== null && v.conversions !== null && v.conversions > v.clicks) ctx.addIssue({ code: "custom", path: ["conversions"], message: "Las conversiones no pueden superar los clics registrados." });
  });

export const generateVariantsSchema = z.object({
  kinds: z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.enum(ContentKind)).min(1, "Elige al menos un tipo de contenido.").max(6)),
  variantsPerKind: z.coerce.number().int().min(1).max(3).default(2),
});

/**
 * Transiciones manuales. Activar significa que una persona la ejecuta fuera de la aplicación. Restaurar
 * una archivada la devuelve a borrador: su estado anterior no se guarda.
 */
const TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = {
  DRAFT: ["ACTIVE", "ARCHIVED"],
  ACTIVE: ["PAUSED", "COMPLETED"],
  PAUSED: ["ACTIVE", "COMPLETED"],
  COMPLETED: ["ARCHIVED"],
  ARCHIVED: ["DRAFT"],
};

export function allowedCampaignTransitions(status: CampaignStatus): CampaignStatus[] {
  return TRANSITIONS[status];
}

function assertHuman(ctx: TenantContext, what: string) {
  if (ctx.actorType !== "USER") throw new ForbiddenError(`Solo una persona puede ${what}.`);
}

async function resolveLinks(ctx: TenantContext, input: { productId: string | null; offerId: string | null; salesPageId: string | null }) {
  const org = ctx.organizationId;
  let productId = input.productId;
  if (input.offerId) {
    const offer = await db.offer.findFirst({ where: { id: input.offerId, organizationId: org }, select: { productId: true } });
    if (!offer) throw new ValidationError(FIELD, { offerId: ["Oferta no encontrada."] });
    if (productId && productId !== offer.productId) throw new ValidationError(FIELD, { offerId: ["La oferta es de otro producto."] });
    productId = offer.productId;
  }
  if (productId && !(await db.product.findFirst({ where: { id: productId, organizationId: org }, select: { id: true } }))) {
    throw new ValidationError(FIELD, { productId: ["Producto no encontrado."] });
  }
  if (input.salesPageId) {
    const page = await db.salesPage.findFirst({ where: { id: input.salesPageId, organizationId: org }, select: { productId: true } });
    if (!page) throw new ValidationError(FIELD, { salesPageId: ["Página no encontrada."] });
    if (productId && page.productId !== productId) throw new ValidationError(FIELD, { salesPageId: ["La página es de otro producto."] });
  }
  return { productId, offerId: input.offerId, salesPageId: input.salesPageId };
}

async function campaignData(ctx: TenantContext, raw: unknown) {
  const input = parseInput(campaignInputSchema, raw);
  if (input.startAt && input.endAt && input.endAt < input.startAt) throw new ValidationError(FIELD, { endAt: ["La fecha de fin es anterior al inicio."] });
  const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { currency: true } });
  const links = await resolveLinks(ctx, input);
  return {
    name: input.name,
    objective: input.objective,
    audience: input.audience,
    channel: input.channel,
    budget: input.budget,
    currency: input.currency ?? org.currency,
    startAt: input.startAt,
    endAt: input.endAt,
    ...links,
    utmSource: input.utmSource ?? input.channel.toLowerCase(),
    utmMedium: input.utmMedium ?? DEFAULT_MEDIUM[input.channel],
    utmCampaign: input.utmCampaign ?? (utmSlug(input.name) || "campana"),
  };
}

export async function createCampaign(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const data = await campaignData(ctx, raw);
  return db.$transaction(async (tx) => {
    const campaign = await tx.campaign.create({ data: { ...data, organizationId: ctx.organizationId, createdById: ctx.userId } });
    await audit(ctx, { action: "campaign.create", entityType: "Campaign", entityId: campaign.id, riskLevel: 1, metadata: { channel: data.channel, budget: data.budget } }, tx);
    return campaign;
  });
}

async function findCampaign(ctx: TenantContext, campaignId: string) {
  const campaign = await db.campaign.findFirst({ where: { id: campaignId, organizationId: ctx.organizationId } });
  if (!campaign) throw new NotFoundError("La campaña");
  return campaign;
}

export async function updateCampaign(ctx: TenantContext, campaignId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const current = await findCampaign(ctx, campaignId);
  if (current.status === "ARCHIVED") throw new PolicyError("La campaña está archivada.");
  const data = await campaignData(ctx, raw);
  // Cambiar el presupuesto de una campaña en marcha es una decisión económica: solo una persona.
  const budgetChanged = current.budget === null || data.budget === null ? current.budget !== data.budget : !dec(current.budget).equals(dec(data.budget));
  if (current.status !== "DRAFT" && budgetChanged) assertHuman(ctx, "cambiar el presupuesto de una campaña activa");
  return db.$transaction(async (tx) => {
    const campaign = await tx.campaign.update({ where: { id: campaignId }, data });
    await audit(ctx, { action: "campaign.update", entityType: "Campaign", entityId: campaignId, riskLevel: 1 }, tx);
    return campaign;
  });
}

export async function changeCampaignStatus(ctx: TenantContext, campaignId: string, status: string) {
  assertCan(ctx, "data:write");
  assertHuman(ctx, "cambiar el estado de una campaña");
  const target = z.enum(CampaignStatus).parse(status);
  const current = await findCampaign(ctx, campaignId);
  if (!TRANSITIONS[current.status].includes(target)) {
    if (target === "ARCHIVED" && (current.status === "ACTIVE" || current.status === "PAUSED")) {
      throw new PolicyError("Está en marcha: márcala como terminada antes de archivarla.");
    }
    throw new PolicyError("Ese cambio de estado no está permitido.");
  }
  if (target === "ACTIVE") {
    const approved = await db.contentVariant.count({ where: { organizationId: ctx.organizationId, campaignId, status: "APPROVED" } });
    if (approved === 0) throw new PolicyError("Aprueba al menos una variante de contenido antes de activar la campaña.");
  }
  return db.$transaction(async (tx) => {
    const updated = await tx.campaign.updateMany({ where: { id: campaignId, organizationId: ctx.organizationId, status: current.status }, data: { status: target } });
    if (updated.count === 0) throw new PolicyError("La campaña cambió mientras tanto. Recarga la página.");
    await audit(ctx, { action: "campaign.status", entityType: "Campaign", entityId: campaignId, riskLevel: 2, metadata: { from: current.status, to: target } }, tx);
  });
}

const DELETABLE_STATUSES: CampaignStatus[] = ["DRAFT", "ARCHIVED"];

/**
 * Motivos por los que no se pueden borrar estas campañas (vacío si se puede). Solo se borran borradores o
 * archivadas sin pedidos, gastos ni eventos REALES y sin resultados registrados a mano en sus variantes
 * (se copian de la plataforma real). En ese caso se archivan para conservar el historial.
 */
export async function campaignDeletionBlockers(ctx: TenantContext, campaignIds: string[], client: Tx = db) {
  if (campaignIds.length === 0) return [];
  const campaigns = await client.campaign.findMany({
    where: { id: { in: campaignIds }, organizationId: ctx.organizationId },
    select: {
      name: true,
      status: true,
      _count: {
        select: {
          orders: { where: { dataOrigin: "REAL" } },
          expenses: { where: { dataOrigin: "REAL" } },
          events: { where: { dataOrigin: "REAL" } },
          variants: { where: { OR: [{ impressions: { not: null } }, { clicks: { not: null } }, { conversions: { not: null } }] } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });
  const reasons: string[] = [];
  for (const c of campaigns) {
    if (!DELETABLE_STATUSES.includes(c.status)) {
      reasons.push(c.status === "COMPLETED"
        ? `«${c.name}» está terminada: archívala antes de eliminarla.`
        : `«${c.name}» está en marcha: márcala como terminada y archívala antes de eliminarla.`);
    }
    const data = [
      c._count.orders > 0 ? "pedidos reales" : null,
      c._count.expenses > 0 ? "gastos reales" : null,
      c._count.events > 0 ? "visitas o eventos reales" : null,
      c._count.variants > 0 ? "resultados registrados en sus variantes" : null,
    ].filter((x): x is string => x !== null);
    if (data.length > 0) {
      const list = data.length === 1 ? data[0] : `${data.slice(0, -1).join(", ")} y ${data.at(-1)}`;
      reasons.push(c.status === "ARCHIVED"
        ? `«${c.name}» tiene ${list}, así que no se puede eliminar.`
        : `«${c.name}» tiene ${list}: archívala para conservar el historial.`);
    }
  }
  return reasons;
}

/** Para la ficha: si la campaña se puede eliminar y, si no, por qué. */
export async function campaignDeletionState(ctx: TenantContext, campaignId: string) {
  assertCan(ctx, "data:read");
  await findCampaign(ctx, campaignId);
  const reasons = await campaignDeletionBlockers(ctx, [campaignId]);
  return { deletable: reasons.length === 0, reasons };
}

/**
 * Elimina una campaña (borrador o archivada) de forma definitiva. Las variantes caen en cascada, sus
 * eventos de prueba o demo se borran y sus pedidos y gastos de prueba quedan sin campaña (nunca se borran).
 */
export async function deleteCampaign(ctx: TenantContext, campaignId: string) {
  assertCan(ctx, "data:write");
  assertHuman(ctx, "eliminar una campaña");
  const org = ctx.organizationId;
  return db.$transaction(async (tx) => {
    const campaign = await tx.campaign.findFirst({ where: { id: campaignId, organizationId: org } });
    if (!campaign) throw new NotFoundError("La campaña");
    // Los motivos se recalculan dentro de la transacción: si entra un dato real entre medias, no se borra.
    const reasons = await campaignDeletionBlockers(ctx, [campaignId], tx);
    if (reasons.length > 0) throw new PolicyError(reasons.join(" "));
    const variants = await tx.contentVariant.count({ where: { organizationId: org, campaignId } });
    const unlinkedTestOrders = await tx.order.count({ where: { organizationId: org, campaignId, dataOrigin: { not: "REAL" } } });
    const unlinkedTestExpenses = await tx.expense.count({ where: { organizationId: org, campaignId, dataOrigin: { not: "REAL" } } });
    await tx.analyticsEvent.deleteMany({ where: { organizationId: org, campaignId, dataOrigin: { not: "REAL" } } });
    const deleted = await tx.campaign.deleteMany({ where: { id: campaignId, organizationId: org } });
    if (deleted.count === 0) throw new PolicyError("La campaña cambió mientras tanto. Recarga la página.");
    await audit(ctx, {
      action: "campaign.delete",
      entityType: "Campaign",
      entityId: campaignId,
      riskLevel: 2,
      metadata: {
        name: campaign.name,
        status: campaign.status,
        channel: campaign.channel,
        budget: campaign.budget?.toFixed(2) ?? null,
        currency: campaign.currency,
        variants,
        unlinkedTestOrders,
        unlinkedTestExpenses,
      },
    }, tx);
    return { name: campaign.name };
  });
}

export const campaignBulkSchema = z.object({
  intent: z.enum(["archive", "restore", "delete"], { error: "Acción no válida." }),
  ids: idList("Marca al menos una campaña."),
});

/**
 * Archiva, restaura o elimina varias campañas, una a una y con las mismas reglas que por separado. Las que
 * no cumplen las reglas se omiten con su motivo; el resto se aplica igualmente.
 */
export async function bulkCampaigns(ctx: TenantContext, raw: unknown): Promise<BulkResult & { intent: z.infer<typeof campaignBulkSchema>["intent"] }> {
  assertCan(ctx, "data:write");
  assertHuman(ctx, "cambiar varias campañas a la vez");
  const { intent, ids } = parseListInput(campaignBulkSchema, raw);
  const unique = [...new Set(ids)];
  const rows = await db.campaign.findMany({ where: { id: { in: unique }, organizationId: ctx.organizationId }, select: { id: true, name: true, status: true } });
  const byId = new Map(rows.map((c) => [c.id, c]));
  const result: BulkResult = { done: 0, skipped: [] };
  for (const campaignId of unique) {
    const campaign = byId.get(campaignId);
    if (!campaign) {
      result.skipped.push("Una campaña ya no existe.");
      continue;
    }
    try {
      if (intent === "delete") await deleteCampaign(ctx, campaignId);
      else if (intent === "archive") await changeCampaignStatus(ctx, campaignId, "ARCHIVED");
      else {
        if (campaign.status !== "ARCHIVED") throw new PolicyError("Solo se restauran campañas archivadas.");
        await changeCampaignStatus(ctx, campaignId, "DRAFT");
      }
      result.done++;
    } catch (error) {
      if (!(error instanceof PolicyError || error instanceof NotFoundError)) throw error;
      result.skipped.push(error.message.startsWith("«") ? error.message : `«${campaign.name}»: ${error.message}`);
    }
  }
  return { intent, ...result };
}

export interface CampaignFilters {
  q?: string;
  status?: string;
}

export async function listCampaigns(ctx: TenantContext, filters: CampaignFilters = {}) {
  assertCan(ctx, "data:read");
  const where: Prisma.CampaignWhereInput = { organizationId: ctx.organizationId };
  const status = z.enum(CampaignStatus).safeParse(filters.status);
  where.status = status.success ? status.data : { not: "ARCHIVED" };
  if (filters.q) where.name = { contains: filters.q.slice(0, 100), mode: "insensitive" };
  return db.campaign.findMany({
    where,
    include: { product: { select: { name: true } }, _count: { select: { variants: true, orders: true } } },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
}

export async function listCampaignOptions(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  return db.campaign.findMany({
    where: { organizationId: ctx.organizationId, status: { not: "ARCHIVED" } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

export async function getCampaign(ctx: TenantContext, campaignId: string) {
  assertCan(ctx, "data:read");
  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, organizationId: ctx.organizationId },
    include: {
      product: { select: { id: true, name: true } },
      offer: { select: { id: true, name: true, currentVersionId: true } },
      salesPage: { select: { id: true, title: true, slug: true, status: true } },
      variants: { orderBy: [{ status: "asc" }, { createdAt: "asc" }] },
    },
  });
  if (!campaign) throw new NotFoundError("La campaña");
  // El anuncio gancho se lee validado: un JSON con otro formato no rompe la pantalla.
  const adKitView: AdKitRead = readAdKit(campaign.adKit);
  return { ...campaign, adKitView };
}

/** Resultados atribuidos a la campaña (pedidos y gastos con la campaña asignada), por tipo de dato y moneda. */
export async function campaignResults(ctx: TenantContext, campaignId: string, origin: DataOrigin = "REAL") {
  assertCan(ctx, "data:read");
  const where = { organizationId: ctx.organizationId, campaignId, dataOrigin: origin };
  const [orders, expenses] = await Promise.all([
    db.order.findMany({
      where,
      include: { items: { select: { quantity: true, unitPrice: true, unitCost: true } }, payments: { select: { amount: true, status: true } }, refunds: { select: { amount: true } } },
    }),
    db.expense.findMany({ where, select: { category: true, amount: true, currency: true, isEstimate: true } }),
  ]);
  return summarizeByCurrency(orders, expenses);
}

/** URL de destino con parámetros UTM. `utm_content` identifica la variante. */
export function trackingUrl(baseUrl: string, campaign: { utmSource: string; utmMedium: string; utmCampaign: string }, variantLabel?: string): string | null {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  url.searchParams.set("utm_source", campaign.utmSource);
  url.searchParams.set("utm_medium", campaign.utmMedium);
  url.searchParams.set("utm_campaign", campaign.utmCampaign);
  if (variantLabel) url.searchParams.set("utm_content", utmSlug(variantLabel) || "variante");
  return url.toString();
}

// --- Variantes de contenido ---

async function findVariant(ctx: TenantContext, campaignId: string, variantId: string) {
  const variant = await db.contentVariant.findFirst({ where: { id: variantId, campaignId, organizationId: ctx.organizationId } });
  if (!variant) throw new NotFoundError("La variante");
  return variant;
}

export async function createVariant(ctx: TenantContext, campaignId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const campaign = await findCampaign(ctx, campaignId);
  if (campaign.status === "ARCHIVED") throw new PolicyError("La campaña está archivada.");
  const input = parseInput(variantInputSchema, raw);
  return db.$transaction(async (tx) => {
    const variant = await tx.contentVariant.create({ data: { ...input, organizationId: ctx.organizationId, campaignId, offerId: campaign.offerId } });
    await audit(ctx, { action: "content.create", entityType: "ContentVariant", entityId: variant.id, riskLevel: 1 }, tx);
    return variant;
  });
}

/** Solo los borradores se editan; editar a mano quita la marca de simulado. */
export async function updateVariant(ctx: TenantContext, campaignId: string, variantId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const variant = await findVariant(ctx, campaignId, variantId);
  if (variant.status !== "DRAFT") throw new PolicyError("Solo se editan variantes en borrador. Archiva esta y crea otra.");
  const input = parseInput(variantInputSchema, raw);
  return db.$transaction(async (tx) => {
    const updated = await tx.contentVariant.update({ where: { id: variantId }, data: { ...input, simulated: ctx.actorType === "USER" ? false : variant.simulated } });
    await audit(ctx, { action: "content.update", entityType: "ContentVariant", entityId: variantId, riskLevel: 1 }, tx);
    return updated;
  });
}

export async function setVariantStatus(ctx: TenantContext, campaignId: string, variantId: string, status: string) {
  assertCan(ctx, "data:write");
  assertHuman(ctx, "aprobar o archivar contenido");
  const target = z.enum(ContentStatus).parse(status);
  const campaign = await findCampaign(ctx, campaignId);
  if (campaign.status === "ARCHIVED") throw new PolicyError("La campaña está archivada.");
  const variant = await findVariant(ctx, campaignId, variantId);
  const allowed: Record<ContentStatus, ContentStatus[]> = { DRAFT: ["APPROVED", "ARCHIVED"], APPROVED: ["ARCHIVED"], ARCHIVED: [] };
  if (!allowed[variant.status].includes(target)) throw new PolicyError("Ese cambio de estado no está permitido.");
  if (target === "APPROVED" && variant.simulated) throw new PolicyError("Es un texto simulado (sin proveedor de IA real). Edítalo antes de aprobarlo.");
  await db.$transaction(async (tx) => {
    await tx.contentVariant.update({ where: { id: variantId }, data: { status: target } });
    await audit(ctx, { action: target === "APPROVED" ? "content.approve" : "content.archive", entityType: "ContentVariant", entityId: variantId, riskLevel: target === "APPROVED" ? 2 : 1 }, tx);
  });
}

/** Resultados copiados a mano de la plataforma del anuncio. */
export async function recordVariantResults(ctx: TenantContext, campaignId: string, variantId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  assertHuman(ctx, "registrar resultados");
  await findVariant(ctx, campaignId, variantId);
  const input = parseInput(variantResultsSchema, raw);
  await db.$transaction(async (tx) => {
    await tx.contentVariant.update({ where: { id: variantId }, data: input });
    await audit(ctx, { action: "content.results", entityType: "ContentVariant", entityId: variantId, riskLevel: 1, metadata: input }, tx);
  });
}

/**
 * Genera borradores de variantes con el asistente de campañas a partir de la versión aprobada de la
 * oferta. Los textos quedan en borrador: una persona los revisa y aprueba.
 */
/** Valor UTM propuesto por el agente si es válido; si no, el de respaldo. */
function safeUtm(value: string | undefined, fallback: string): string {
  const v = value?.trim().toLowerCase();
  return v && UTM.test(v) ? v : fallback;
}

type AgentVariant = { kind: ContentKind; title: string; body: string; callToAction: string; angle: string };

/** Variantes de un resultado del asistente de campañas (como mucho 18), etiquetadas A, B, C… a partir de `existing`. */
async function insertVariants(
  ctx: TenantContext,
  tx: Tx,
  a: { campaignId: string; offerId: string; existing: number; runId: string; simulated: boolean; variants: AgentVariant[] },
) {
  const variants = a.variants.slice(0, 18);
  for (const [i, v] of variants.entries()) {
    const body = [v.body, v.callToAction ? `\n${v.callToAction}` : ""].join("").slice(0, 5000);
    await tx.contentVariant.create({
      data: {
        organizationId: ctx.organizationId,
        campaignId: a.campaignId,
        offerId: a.offerId,
        kind: v.kind,
        label: `${String.fromCharCode(65 + ((a.existing + i) % 26))} — ${v.angle}`.slice(0, 100),
        title: v.title.slice(0, 300) || null,
        body,
        agentRunId: a.runId,
        simulated: a.simulated,
      },
    });
  }
  await audit(ctx, { action: "content.generate", entityType: "Campaign", entityId: a.campaignId, riskLevel: 1, metadata: { agentRunId: a.runId, simulated: a.simulated, count: variants.length } }, tx);
  return variants.length;
}

/** Contenidos que prepara el flujo «Crear embudo con IA» para su campaña: anuncio, publicación y email. */
export const FUNNEL_CAMPAIGN_KINDS = ["AD", "SOCIAL_POST", "EMAIL"] as const satisfies readonly ContentKind[];

export interface FunnelCampaignDraft {
  name: string;
  objective: string;
  audience: string;
  channel: CampaignChannel;
  currency: string;
  productId: string;
  offerId: string;
  salesPageId: string | null;
}

/**
 * Crea, dentro de la transacción del flujo, una campaña en BORRADOR con las variantes del asistente y
 * los UTM que propuso (validados). Sin presupuesto ni fechas: una persona los decide antes de activarla.
 * Si el asistente generó el anuncio gancho, se guarda validado en `adKit` y queda en la auditoría de
 * `campaign.create`. La aplicación no publica anuncios ni gasta dinero.
 */
export async function insertFunnelCampaign(
  ctx: TenantContext,
  tx: Tx,
  draft: FunnelCampaignDraft,
  agent: { runId: string; simulated: boolean; output: { variants: AgentVariant[]; utm: { source: string; medium: string; campaign: string }; adKit?: AdKit } },
) {
  assertCan(ctx, "data:write");
  const name = draft.name.slice(0, 200);
  const adKit = agent.output.adKit
    ? parseInput(storedAdKitSchema, { version: 1, agentRunId: agent.runId, simulated: agent.simulated, ...agent.output.adKit })
    : null;
  const campaign = await tx.campaign.create({
    data: {
      organizationId: ctx.organizationId,
      name,
      objective: draft.objective.slice(0, 1000),
      audience: draft.audience.slice(0, 1000),
      channel: draft.channel,
      status: "DRAFT",
      budget: null,
      currency: draft.currency,
      productId: draft.productId,
      offerId: draft.offerId,
      salesPageId: draft.salesPageId,
      utmSource: safeUtm(agent.output.utm.source, draft.channel.toLowerCase()),
      utmMedium: safeUtm(agent.output.utm.medium, DEFAULT_MEDIUM[draft.channel]),
      utmCampaign: safeUtm(agent.output.utm.campaign, utmSlug(name) || "campana"),
      ...(adKit ? { adKit } : {}),
      createdById: ctx.userId,
    },
  });
  await audit(ctx, {
    action: "campaign.create",
    entityType: "Campaign",
    entityId: campaign.id,
    riskLevel: 1,
    metadata: {
      channel: draft.channel,
      budget: null,
      source: "sales-page-flow",
      agentRunId: agent.runId,
      adKit: adKit ? { format: adKit.format, hooks: adKit.hooks.length, simulated: adKit.simulated } : null,
    },
  }, tx);
  const created = await insertVariants(ctx, tx, { campaignId: campaign.id, offerId: draft.offerId, existing: 0, runId: agent.runId, simulated: agent.simulated, variants: agent.output.variants });
  return { campaign, created };
}

export async function generateVariants(ctx: TenantContext, campaignId: string, raw: unknown, options: { deps?: RunnerDeps } = {}) {
  assertCan(ctx, "data:write");
  const input = parseInput(generateVariantsSchema, raw);
  const campaign = await findCampaign(ctx, campaignId);
  if (campaign.status === "ARCHIVED" || campaign.status === "COMPLETED") throw new PolicyError("La campaña ya terminó.");
  const offer = campaign.offerId
    ? await db.offer.findFirst({ where: { id: campaign.offerId, organizationId: ctx.organizationId }, include: { currentVersion: true } })
    : null;
  if (!offer?.currentVersion) throw new PolicyError("Vincula una oferta con una versión aprobada: los textos deben basarse en precio y condiciones decididos por una persona.");

  const result = await runAgent(ctx, "campaign-assistant", {
    campaign: { name: campaign.name, objective: campaign.objective, audience: campaign.audience, channel: campaign.channel },
    offer: offerFacts(offer.name, offer.currentVersion),
    kinds: input.kinds,
    variantsPerKind: input.variantsPerKind,
  }, { deps: options.deps });
  if (result.status !== "SUCCEEDED" || !result.output) return { ...result, created: 0 };

  const existing = await db.contentVariant.count({ where: { organizationId: ctx.organizationId, campaignId } });
  const output = result.output;
  const created = await db.$transaction((tx) =>
    insertVariants(ctx, tx, { campaignId, offerId: offer.id, existing, runId: result.runId, simulated: result.simulated, variants: output.variants }),
  );
  return { ...result, created };
}
