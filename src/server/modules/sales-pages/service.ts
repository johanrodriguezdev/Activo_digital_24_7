import "server-only";
import { z } from "zod";
import type { Approval, Prisma } from "@/generated/prisma/client";
import { SalesPageKind, SalesPageStatus, SectionType } from "@/generated/prisma/enums";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { ForbiddenError, NotFoundError, parseInput, parseListInput, PolicyError, ValidationError } from "@/server/errors";
import { cancelPendingApprovals, requestApproval } from "@/server/modules/approvals/requests";
import { runAgent, type RunnerDeps } from "@/server/modules/agents/runner";
import type { ReviewSection } from "@/server/modules/agents/definitions/claims-review";
import type { OfferFacts } from "@/server/modules/agents/definitions/shared";
import { offerFacts } from "@/server/modules/offers/service";
import { complementHardProblems, complementPriceFacts } from "@/server/modules/offers/complementary-rules";
import { assertAgentMayPerform, assertCan, type TenantContext } from "@/server/permissions";
import { boolFromForm, id, idList, lines, optionalId, optionalText, requiredText, type BulkResult } from "@/server/validation";
import {
  COPY_SECTION_TYPES,
  OFFER_SECTION_TYPES,
  EMPTY_CONTENT,
  estimateWarning,
  hasPlaceholder,
  HUMAN_ONLY_SECTION_TYPES,
  isComplementPage,
  isEstimateWarning,
  isHumanAuthored,
  isSafeImageUrl,
  isSafeLink,
  NEXT_STEP_LINK,
  productImageId,
  productImageRef,
  publicContent,
  publishProblems,
  readContent,
  videoEmbedUrl,
  type SectionContent,
  URGENCY_NOTE,
} from "./content";
import { effectivePrivacyUrl, PRIVACY_PAGE_SLUG } from "@/lib/privacy";
import { IMAGE_BRIEF_MAX, IMAGE_PROMPT_MAX } from "./image-prompts";
import { sellingFacts } from "@/server/modules/products/selling-facts";
import { cashOnDeliveryFor } from "@/server/modules/followup-sequences/schema";
import { designInputSchema, readDesign, type PageDesign } from "./design";
import { pageTemplate, templateSections, type PageTemplate } from "./templates";

/**
 * Páginas de venta, captación y agradecimiento: borrador → (aprobación) → publicada → archivada.
 * El texto es editable por personas o redactado por el agente copywriter; el precio y las condiciones
 * siempre salen de la versión APROBADA de la oferta vinculada. Publicar es riesgo 2: un agente nunca publica
 * y, si la organización lo exige (por defecto sí), requiere aprobación de un propietario o administrador.
 * Una página publicada no se edita: se despublica, se corrige y se vuelve a solicitar.
 */

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SECTIONS = 30;

export const slugSchema = z
  .string({ error: "Indica la dirección (slug)." })
  .trim()
  .toLowerCase()
  .min(3, "Mínimo 3 caracteres.")
  .max(80, "Máximo 80 caracteres.")
  .regex(SLUG_RE, "Usa solo minúsculas, números y guiones (ej. curso-cafe).")
  .refine((v) => v !== PRIVACY_PAGE_SLUG, "Esa dirección está reservada para la política de privacidad.");

export const pageCreateSchema = z.object({
  title: requiredText(200, "Escribe el título interno de la página."),
  slug: slugSchema,
  productId: id,
  offerId: optionalId,
  template: optionalText(40),
});

const imageUrlField = optionalText(2000).refine((v) => v === null || isSafeImageUrl(v), "Usa una URL https:// de la imagen.");

export const pageUpdateSchema = z.object({
  title: requiredText(200, "Escribe el título interno de la página."),
  slug: slugSchema,
  offerId: optionalId,
  kind: z.enum(SalesPageKind).default("SALES"),
  seoTitle: optionalText(70),
  seoDescription: optionalText(160),
  ogImageUrl: imageUrlField,
});

export const sectionUpdateSchema = z.object({
  enabled: boolFromForm,
  title: optionalText(200),
  body: optionalText(5000),
  items: lines(20, 500),
  ctaLabel: optionalText(80),
  ctaUrl: optionalText(2000).refine((v) => v === null || isSafeLink(v), "Usa un enlace https://…, una ruta interna que empiece por / o #siguiente."),
  mediaUrl: optionalText(2000),
  askPhone: boolFromForm,
  marketingOptIn: boolFromForm,
});

const pageInclude = {
  product: {
    select: {
      id: true,
      name: true,
      assets: { where: { kind: "IMAGE" }, select: { id: true, externalUrl: true, altText: true, fileName: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
    },
  },
  offer: { include: { currentVersion: true } },
  sections: { orderBy: { position: "asc" } },
  organization: { select: { slug: true, name: true, privacyPolicyUrl: true, privacyContactEmail: true, currency: true } },
  // Páginas UPSELL y DOWNSELL: su oferta complementaria, el precio vigente de la principal y el upsell activo
  // (para las reglas duras del downsell). El precio de la página sale de aquí, nunca de `offer`.
  complementaryOffer: {
    select: {
      id: true, kind: true, status: true, name: true, includes: true, rationale: true, price: true, approvedPrice: true, currency: true, checkoutUrl: true, offerId: true,
      offer: {
        select: {
          name: true,
          status: true,
          currentVersion: { select: { price: true, currency: true } },
          complementaryOffers: { where: { kind: "UPSELL", status: { not: "ARCHIVED" } }, select: { name: true, includes: true, price: true, approvedPrice: true, currency: true }, take: 1 },
        },
      },
    },
  },
  funnel: {
    select: {
      id: true,
      name: true,
      archivedAt: true,
      pages: { select: { id: true, slug: true, title: true, status: true, kind: true, funnelStep: true }, orderBy: [{ funnelStep: "asc" }, { createdAt: "asc" }] },
    },
  },
} satisfies Prisma.SalesPageInclude;

type PageRow = Prisma.SalesPageGetPayload<{ include: typeof pageInclude }>;

export type SalesPageDetail = Omit<PageRow, "sections" | "design"> & {
  design: PageDesign;
  sections: (Omit<PageRow["sections"][number], "content"> & { content: SectionContent })[];
};

function withContent(page: PageRow): SalesPageDetail {
  const organization = { ...page.organization, privacyPolicyUrl: effectivePrivacyUrl(page.organization) };
  return { ...page, organization, design: readDesign(page.design), sections: page.sections.map((s) => ({ ...s, content: readContent(s.content) })) };
}

/**
 * Paso siguiente del embudo (cualquier estado), o null si la página es la última o no está en un embudo. El
 * downsell solo se alcanza desde el «No, gracias» del upsell: desde cualquier otra página se salta.
 */
export function nextFunnelStep(page: Pick<SalesPageDetail, "id" | "funnel">) {
  const pages = page.funnel?.pages ?? [];
  const index = pages.findIndex((p) => p.id === page.id);
  if (index < 0) return null;
  const fromUpsell = pages[index]!.kind === "UPSELL";
  return pages.slice(index + 1).find((p, i) => p.kind !== "DOWNSELL" || (fromUpsell && i === 0)) ?? null;
}

/**
 * Paso siguiente que puede ver un visitante: siempre una página publicada, posterior a la actual (nunca la
 * misma ni una anterior, así que no hay bucles). Desde el upsell, el downsell solo si está publicado; si no lo
 * está (borrador o archivado), se salta. El resto de pasos no se saltan: si el siguiente no está publicado,
 * no hay paso siguiente (null) y el botón «siguiente» no se muestra.
 */
export function publishedNextFunnelStep(page: Pick<SalesPageDetail, "id" | "funnel">) {
  if (!page.funnel || page.funnel.archivedAt) return null;
  const pages = page.funnel.pages;
  const index = pages.findIndex((p) => p.id === page.id);
  if (index < 0) return null;
  const later = pages.slice(index + 1).filter((p) => p.id !== page.id);
  const first = later[0];
  if (pages[index]!.kind === "UPSELL" && first?.kind === "DOWNSELL" && first.status === "PUBLISHED") return first;
  const next = later.find((p) => p.kind !== "DOWNSELL");
  return next && next.status === "PUBLISHED" ? next : null;
}

const FUNNEL_STEP_LABEL: Record<SalesPageKind, string> = { OPTIN: "Registro", SALES: "Oferta", THANK_YOU: "Confirmación", UPSELL: "Oferta adicional", DOWNSELL: "Oferta adicional" };

/**
 * Pasos del embudo para orientar al visitante («Registro → Oferta → Confirmación»), o null si la página no
 * está en un embudo de varios pasos. Con `publishedOnly`, solo los pasos que un visitante puede ver.
 */
export function funnelStepsOf(page: Pick<SalesPageDetail, "id" | "funnel">, options: { publishedOnly?: boolean } = {}) {
  if (!page.funnel || page.funnel.archivedAt) return null;
  // El downsell solo aparece en su propia cabecera: el resto del embudo no lo anuncia.
  const pages = page.funnel.pages.filter((p) => p.id === page.id || ((!options.publishedOnly || p.status === "PUBLISHED") && p.kind !== "DOWNSELL"));
  if (pages.length < 2) return null;
  return pages.map((p) => ({ label: FUNNEL_STEP_LABEL[p.kind], current: p.id === page.id }));
}

/** Datos aprobados de la oferta que se muestran en la página (precio con 2 decimales para comparar importes). */
export function approvedOfferFacts(offer: PageRow["offer"]): (OfferFacts & { archived: boolean }) | null {
  if (!offer?.currentVersion) return null;
  const facts = offerFacts(offer.name, offer.currentVersion);
  return { ...facts, price: offer.currentVersion.price.toFixed(2), archived: offer.status === "ARCHIVED" };
}

/** Precio de una página UPSELL o DOWNSELL: el aprobado de su oferta complementaria (null sin aprobar). */
export function complementPageFacts(page: Pick<SalesPageDetail, "complementaryOffer">) {
  return complementPriceFacts(page.complementaryOffer);
}

/** Datos de la oferta complementaria de la página para `publishProblems` (null si la página no tiene). */
function publishComplement(page: SalesPageDetail) {
  const c = page.complementaryOffer;
  if (!c) return null;
  const main = c.offer.currentVersion ? { amount: c.offer.currentVersion.price, currency: c.offer.currentVersion.currency } : null;
  const up = c.offer.complementaryOffers[0];
  const hardProblems = complementHardProblems({
    kind: c.kind,
    // Se publica el precio aprobado; sin él, ya hay un problema de aprobación.
    self: { amount: c.approvedPrice ?? c.price, currency: c.currency, name: c.name, includes: c.includes, rationale: c.rationale },
    main,
    upsell: up ? { amount: up.approvedPrice ?? up.price, currency: up.currency, name: up.name, includes: up.includes } : null,
  });
  if (c.status === "ARCHIVED") hardProblems.push("La oferta complementaria está archivada.");
  if (c.offer.status === "ARCHIVED") hardProblems.push("La oferta principal está archivada.");
  return { approved: complementPriceFacts(c) !== null, checkoutUrl: c.checkoutUrl, hardProblems };
}

/** Oferta que muestra la vista (editor y vista completa): la complementaria aprobada o la versión aprobada. */
export function pageViewOffer(page: SalesPageDetail): { price: string; currency: string; terms: string | null; guarantee: string | null; bonuses: string[] } | null {
  if (isComplementPage(page.kind)) {
    const facts = complementPageFacts(page);
    return facts ? { price: facts.price, currency: facts.currency, terms: null, guarantee: null, bonuses: [] } : null;
  }
  const version = page.offer?.currentVersion;
  return version
    ? { price: version.price.toString(), currency: version.currency, terms: version.purchaseConditions, guarantee: version.guarantee, bonuses: (version.addOns ?? "").split("\n").map((l) => l.trim()).filter(Boolean) }
    : null;
}

export function pagePublishProblems(page: SalesPageDetail, options: { assumeNextStep?: boolean } = {}): string[] {
  const complement = isComplementPage(page.kind);
  return publishProblems({
    kind: page.kind,
    complement: complement ? publishComplement(page) : null,
    sections: page.sections,
    // En upsell y downsell, el precio es el de la oferta complementaria aprobada, nunca el de la principal.
    offer: complement ? complementPageFacts(page) : approvedOfferFacts(page.offer),
    hasNextStep: options.assumeNextStep || nextFunnelStep(page) !== null,
    privacyPolicyUrl: page.organization.privacyPolicyUrl,
    ogImageUrl: page.ogImageUrl,
    productImageIds: uploadedImageIds(page.product.assets),
  });
}

/** Imágenes subidas (no externas) del producto: las únicas que se referencian como «producto:<id>». */
function uploadedImageIds(assets: { id: string; externalUrl: string | null }[]): string[] {
  return assets.filter((a) => a.externalUrl === null).map((a) => a.id);
}

export async function listSalesPages(ctx: TenantContext, filters: { q?: string; status?: string; kind?: string } = {}) {
  assertCan(ctx, "data:read");
  const where: Prisma.SalesPageWhereInput = { organizationId: ctx.organizationId };
  if (filters.q) where.title = { contains: filters.q.slice(0, 100), mode: "insensitive" };
  const status = z.enum(SalesPageStatus).safeParse(filters.status);
  where.status = status.success ? status.data : { not: "ARCHIVED" };
  const kind = z.enum(SalesPageKind).safeParse(filters.kind);
  if (kind.success) where.kind = kind.data;
  return db.salesPage.findMany({
    where,
    include: { product: { select: { name: true } }, offer: { select: { name: true } }, funnel: { select: { id: true, name: true } } },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
}

export async function getSalesPage(ctx: TenantContext, pageId: string): Promise<SalesPageDetail> {
  assertCan(ctx, "data:read");
  const page = await db.salesPage.findFirst({ where: { id: pageId, organizationId: ctx.organizationId }, include: pageInclude });
  if (!page) throw new NotFoundError("La página");
  return withContent(page);
}

/** Solicitud pendiente y último rechazo de publicación (para la interfaz). */
export async function pageApprovalState(ctx: TenantContext, pageId: string) {
  assertCan(ctx, "data:read");
  const where = { organizationId: ctx.organizationId, entityType: "SalesPage", entityId: pageId, action: "content.publish" };
  const [pendingApproval, lastRejection] = await Promise.all([
    db.approval.findFirst({ where: { ...where, status: "PENDING" } }),
    db.approval.findFirst({ where: { ...where, status: "REJECTED" }, orderBy: { decidedAt: "desc" } }),
  ]);
  return { pendingApproval, lastRejection };
}

export async function assertSlugFree(ctx: TenantContext, slug: string, exceptId?: string, client: Tx = db) {
  const existing = await client.salesPage.findFirst({ where: { organizationId: ctx.organizationId, slug, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  if (existing) throw new ValidationError("Revisa los campos marcados.", { slug: ["Ya existe una página con esta dirección."] });
}

export function isUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

export async function assertOfferOfProduct(ctx: TenantContext, offerId: string | null, productId: string) {
  if (!offerId) return;
  const offer = await db.offer.findFirst({ where: { id: offerId, organizationId: ctx.organizationId }, select: { productId: true } });
  if (!offer) throw new NotFoundError("La oferta");
  if (offer.productId !== productId) throw new ValidationError("Revisa los campos marcados.", { offerId: ["La oferta debe ser del mismo producto."] });
}

export async function createSalesPage(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(pageCreateSchema, raw);
  if (isComplementPage(pageTemplate(input.template).kind)) {
    throw new ValidationError("Revisa los campos marcados.", { template: ["Las páginas de upsell y downsell se crean con «Crear embudo con IA», junto a su oferta complementaria."] });
  }
  const product = await db.product.findFirst({ where: { id: input.productId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!product) throw new NotFoundError("El producto");
  await assertOfferOfProduct(ctx, input.offerId, input.productId);
  await assertSlugFree(ctx, input.slug);
  try {
    return await db.$transaction((tx) => insertSalesPage(ctx, input, tx));
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("Revisa los campos marcados.", { slug: ["Ya existe una página con esta dirección."] });
    throw error;
  }
}

/** Orden, activación y diseño elegidos por el diseñador de páginas (se revalidan aquí). */
export interface PageLayout {
  order: SectionType[];
  enabled: Partial<Record<SectionType, boolean>>;
  design: unknown;
}

/**
 * Secciones de la plantilla en el orden indicado. Las que no aparecen en `order` van al final,
 * desactivadas, para no perder ninguna; los tipos ajenos a la plantilla se ignoran.
 */
export function applyLayout(sections: ReturnType<typeof templateSections>, layout: Pick<PageLayout, "order" | "enabled">) {
  const byType = new Map(sections.map((s) => [s.type, s]));
  const ordered = [...new Set(layout.order)].flatMap((type) => {
    const section = byType.get(type);
    return section ? [{ ...section, enabled: layout.enabled[type] ?? section.enabled }] : [];
  });
  const listed = new Set(ordered.map((s) => s.type));
  const rest = sections.filter((s) => !listed.has(s.type)).map((s) => ({ ...s, enabled: false }));
  return [...ordered, ...rest].map((s, position) => ({ ...s, position }));
}

/**
 * Crea la página (con las secciones de su plantilla) y la audita dentro de la transacción recibida.
 * Las comprobaciones de producto, oferta y dirección las hace quien llama.
 */
export async function insertSalesPage(
  ctx: TenantContext,
  input: { title: string; slug: string; productId: string; offerId: string | null; template: string | null },
  tx: Tx,
  layout?: PageLayout,
) {
  const template: PageTemplate = pageTemplate(input.template);
  // El tipo de producto elige la variante del texto guía (p. ej. «Venta PAS» digital o física).
  const product = await tx.product.findFirst({ where: { id: input.productId, organizationId: ctx.organizationId }, select: { type: true } });
  const base = templateSections(template, { inFunnel: false, isLastStep: true, productType: product?.type ?? null });
  const design = layout ? parseInput(designInputSchema, layout.design) : null;
  const page = await tx.salesPage.create({
    data: {
      organizationId: ctx.organizationId,
      productId: input.productId,
      offerId: input.offerId,
      title: input.title,
      slug: input.slug,
      kind: template.kind,
      createdById: ctx.userId,
      ...(design ? { design: { ...design, accent: design.accent.toLowerCase() } } : {}),
      sections: { create: layout ? applyLayout(base, layout) : base },
    },
  });
  await audit(ctx, { action: "sales_page.create", entityType: "SalesPage", entityId: page.id, riskLevel: 1, metadata: { template: template.key, ...(layout ? { layout: "agent" } : {}) } }, tx);
  return page;
}

/**
 * Solo se editan páginas en borrador. Editar una página pendiente de aprobación retira la solicitud
 * (lo aprobado debe ser exactamente lo que se publica).
 */
async function ensureEditable(ctx: TenantContext, pageId: string, tx: Tx) {
  const page = await tx.salesPage.findFirst({ where: { id: pageId, organizationId: ctx.organizationId } });
  if (!page) throw new NotFoundError("La página");
  if (page.status === "PUBLISHED") throw new PolicyError("La página está publicada. Despublícala para editarla.");
  if (page.status === "ARCHIVED") throw new PolicyError("La página está archivada. Restáurala para editarla.");
  if (page.status === "PENDING_APPROVAL") {
    await cancelPendingApprovals(ctx, { entityType: "SalesPage", entityIds: [page.id] }, tx);
    await tx.salesPage.update({ where: { id: page.id }, data: { status: "DRAFT" } });
  }
  return page;
}

export async function updateSalesPage(ctx: TenantContext, pageId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(pageUpdateSchema, raw);
  const current = await getSalesPage(ctx, pageId);
  // Upsell y downsell van ligadas a su oferta complementaria: no cambian de tipo ni usan la oferta principal.
  if (isComplementPage(current.kind) !== isComplementPage(input.kind) || (isComplementPage(current.kind) && current.kind !== input.kind)) {
    throw new ValidationError("Revisa los campos marcados.", { kind: ["Las páginas de upsell y downsell no cambian de tipo, y ninguna otra página puede pasar a serlo."] });
  }
  if (isComplementPage(current.kind)) input.offerId = null;
  await assertOfferOfProduct(ctx, input.offerId, current.productId);
  await assertSlugFree(ctx, input.slug, pageId);
  try {
    await db.$transaction(async (tx) => {
      await ensureEditable(ctx, pageId, tx);
      await tx.salesPage.update({
        where: { id: pageId },
        data: { title: input.title, slug: input.slug, offerId: input.offerId, kind: input.kind, seoTitle: input.seoTitle, seoDescription: input.seoDescription, ogImageUrl: input.ogImageUrl },
      });
      await audit(ctx, { action: "sales_page.update", entityType: "SalesPage", entityId: pageId, riskLevel: 1 }, tx);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("Revisa los campos marcados.", { slug: ["Ya existe una página con esta dirección."] });
    throw error;
  }
}

/** Tema, color, tipografía y ancho: solo valores de la lista cerrada (ver design.ts). */
export async function updatePageDesign(ctx: TenantContext, pageId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(designInputSchema, raw);
  await db.$transaction(async (tx) => {
    await ensureEditable(ctx, pageId, tx);
    await tx.salesPage.update({ where: { id: pageId }, data: { design: { ...input, accent: input.accent.toLowerCase() } } });
    await audit(ctx, { action: "sales_page.design", entityType: "SalesPage", entityId: pageId, riskLevel: 1, metadata: input }, tx);
  });
}

async function refreshSimulatedFlag(pageId: string, tx: Tx) {
  const sections = await tx.salesPageSection.findMany({ where: { pageId }, select: { content: true } });
  await tx.salesPage.update({ where: { id: pageId }, data: { simulated: sections.some((s) => readContent(s.content).simulated) } });
}

/** Secciones que admiten imagen: la portada (opcional, junto al titular) y la sección de imagen. */
const IMAGE_SECTIONS: SectionType[] = ["HERO", "IMAGE"];

function mediaProblem(type: SectionType, mediaUrl: string | null, productImageIds: string[]): string | null {
  if (!mediaUrl) return null;
  const imageId = productImageId(mediaUrl);
  if (IMAGE_SECTIONS.includes(type) && imageId) return productImageIds.includes(imageId) ? null : "Esa imagen no es del producto de la página.";
  if (IMAGE_SECTIONS.includes(type) && !isSafeImageUrl(mediaUrl)) return "Usa una URL https:// de la imagen o elige una imagen del producto.";
  if (type === "VIDEO" && !videoEmbedUrl(mediaUrl)) return "Usa un enlace https de YouTube o Vimeo.";
  return null;
}

/** Edición humana de una sección: el texto pasa a ser revisado (deja de estar marcado como simulado). */
export async function updateSection(ctx: TenantContext, pageId: string, sectionId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(sectionUpdateSchema, raw);
  await db.$transaction(async (tx) => {
    const page = await ensureEditable(ctx, pageId, tx);
    const section = await tx.salesPageSection.findFirst({ where: { id: sectionId, pageId } });
    if (!section) throw new NotFoundError("La sección");
    // Prueba social y urgencia: solo una persona escribe su texto (la exención «testimonio» de la
    // publicación se basa en que nadie más pueda dejar texto sin `agentRunId`).
    if (HUMAN_ONLY_SECTION_TYPES.includes(section.type) && ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede escribir la prueba social o la urgencia.");
    const images = await tx.productAsset.findMany({ where: { productId: page.productId, kind: "IMAGE", externalUrl: null }, select: { id: true } });
    const problem = mediaProblem(section.type, input.mediaUrl, images.map((i) => i.id));
    if (problem) throw new ValidationError("Revisa los campos marcados.", { mediaUrl: [problem] });
    const previous = readContent(section.content);
    const humanEdit = ctx.actorType === "USER";
    const content: SectionContent = {
      title: input.title,
      body: input.body,
      items: input.items,
      ctaLabel: input.ctaLabel,
      // El rechazo («No, gracias») siempre lleva al siguiente paso del embudo: su enlace no se edita.
      ctaUrl: section.type === "DECLINE" ? NEXT_STEP_LINK : input.ctaUrl,
      mediaUrl: IMAGE_SECTIONS.includes(section.type) || section.type === "VIDEO" ? input.mediaUrl : null,
      askPhone: section.type === "LEAD_FORM" ? input.askPhone : false,
      marketingOptIn: section.type === "LEAD_FORM" ? input.marketingOptIn : false,
      orderForm: previous.orderForm,
      simulated: humanEdit ? false : previous.simulated,
      needsReview: humanEdit ? false : previous.needsReview,
      agentRunId: humanEdit ? null : previous.agentRunId,
      // Una persona que guarda la sección ya ha revisado sus afirmaciones.
      reviewWarnings: humanEdit ? [] : previous.reviewWarnings,
      // La imagen sugerida no se edita a mano: se conserva al guardar (solo lectura en el editor).
      imageBrief: previous.imageBrief,
      imagePrompt: previous.imagePrompt,
    };
    await tx.salesPageSection.update({ where: { id: sectionId }, data: { enabled: input.enabled, content } });
    await refreshSimulatedFlag(pageId, tx);
    await audit(ctx, { action: "sales_page.section.update", entityType: "SalesPage", entityId: pageId, riskLevel: 1, metadata: { sectionId, type: section.type } }, tx);
  });
}

async function renumber(pageId: string, ordered: { id: string; position: number }[], tx: Tx) {
  for (const [position, s] of ordered.entries()) {
    if (s.position !== position) await tx.salesPageSection.update({ where: { id: s.id }, data: { position } });
  }
}

export async function moveSection(ctx: TenantContext, pageId: string, sectionId: string, direction: "up" | "down") {
  assertCan(ctx, "data:write");
  await db.$transaction(async (tx) => {
    await ensureEditable(ctx, pageId, tx);
    const sections = await tx.salesPageSection.findMany({ where: { pageId }, orderBy: { position: "asc" } });
    const index = sections.findIndex((s) => s.id === sectionId);
    if (index === -1) throw new NotFoundError("La sección");
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= sections.length) return;
    const reordered = [...sections];
    [reordered[index], reordered[target]] = [reordered[target]!, reordered[index]!];
    await renumber(pageId, reordered, tx);
  });
}

const addSectionSchema = z.object({ type: z.enum(SectionType, { error: "Elige el tipo de sección." }) });

/** Añade una sección vacía y visible al final de la página. */
export async function addSection(ctx: TenantContext, pageId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const { type } = parseInput(addSectionSchema, raw);
  return db.$transaction(async (tx) => {
    await ensureEditable(ctx, pageId, tx);
    const sections = await tx.salesPageSection.findMany({ where: { pageId }, orderBy: { position: "asc" }, select: { id: true, position: true } });
    if (sections.length >= MAX_SECTIONS) throw new PolicyError(`Una página admite como máximo ${MAX_SECTIONS} secciones.`);
    await renumber(pageId, sections, tx);
    const section = await tx.salesPageSection.create({ data: { pageId, type, position: sections.length, enabled: true, content: EMPTY_CONTENT } });
    await audit(ctx, { action: "sales_page.section.add", entityType: "SalesPage", entityId: pageId, riskLevel: 1, metadata: { sectionId: section.id, type } }, tx);
    return section;
  });
}

export async function duplicateSection(ctx: TenantContext, pageId: string, sectionId: string) {
  assertCan(ctx, "data:write");
  return db.$transaction(async (tx) => {
    await ensureEditable(ctx, pageId, tx);
    const sections = await tx.salesPageSection.findMany({ where: { pageId }, orderBy: { position: "asc" } });
    if (sections.length >= MAX_SECTIONS) throw new PolicyError(`Una página admite como máximo ${MAX_SECTIONS} secciones.`);
    const index = sections.findIndex((s) => s.id === sectionId);
    if (index === -1) throw new NotFoundError("La sección");
    const source = sections[index]!;
    const copy = await tx.salesPageSection.create({
      data: { pageId, type: source.type, enabled: source.enabled, position: sections.length, content: readContent(source.content) },
    });
    const ordered = [...sections.slice(0, index + 1), copy, ...sections.slice(index + 1)];
    await renumber(pageId, ordered, tx);
    await refreshSimulatedFlag(pageId, tx);
    await audit(ctx, { action: "sales_page.section.duplicate", entityType: "SalesPage", entityId: pageId, riskLevel: 1, metadata: { sectionId, copyId: copy.id } }, tx);
    return copy;
  });
}

export async function removeSection(ctx: TenantContext, pageId: string, sectionId: string) {
  assertCan(ctx, "data:write");
  await db.$transaction(async (tx) => {
    await ensureEditable(ctx, pageId, tx);
    const section = await tx.salesPageSection.findFirst({ where: { id: sectionId, pageId } });
    if (!section) throw new NotFoundError("La sección");
    await tx.salesPageSection.delete({ where: { id: sectionId } });
    const rest = await tx.salesPageSection.findMany({ where: { pageId }, orderBy: { position: "asc" }, select: { id: true, position: true } });
    await renumber(pageId, rest, tx);
    await refreshSimulatedFlag(pageId, tx);
    // El contenido borrado queda en la auditoría para poder recuperarlo a mano.
    await audit(ctx, {
      action: "sales_page.section.remove",
      entityType: "SalesPage",
      entityId: pageId,
      riskLevel: 1,
      metadata: { sectionId, type: section.type, content: readContent(section.content) },
    }, tx);
  });
}

/** Busca una dirección libre a partir de `base` (base, base-2, base-3…). */
export async function freeSlug(ctx: TenantContext, base: string, client: Tx = db): Promise<string> {
  const root = base.slice(0, 72).replace(/-+$/, "");
  const taken = new Set(
    (await client.salesPage.findMany({ where: { organizationId: ctx.organizationId, slug: { startsWith: root } }, select: { slug: true } })).map((p) => p.slug),
  );
  if (!taken.has(root)) return root;
  for (let n = 2; n < 1000; n++) {
    if (!taken.has(`${root}-${n}`)) return `${root}-${n}`;
  }
  throw new PolicyError("No se encontró una dirección libre. Cambia el título o la dirección.");
}

/** Copia una página (en borrador, fuera de cualquier embudo) con sus secciones y su diseño. */
export async function duplicatePage(ctx: TenantContext, pageId: string) {
  assertCan(ctx, "data:write");
  const source = await getSalesPage(ctx, pageId);
  return db.$transaction(async (tx) => {
    const slug = await freeSlug(ctx, `${source.slug}-copia`, tx);
    const page = await tx.salesPage.create({
      data: {
        organizationId: ctx.organizationId,
        productId: source.productId,
        offerId: source.offerId,
        title: `${source.title} (copia)`.slice(0, 200),
        slug,
        kind: source.kind,
        design: source.design,
        seoTitle: source.seoTitle,
        seoDescription: source.seoDescription,
        ogImageUrl: source.ogImageUrl,
        simulated: source.simulated,
        createdById: ctx.userId,
        sections: { create: source.sections.map((s) => ({ type: s.type, enabled: s.enabled, position: s.position, content: s.content })) },
      },
    });
    await audit(ctx, { action: "sales_page.duplicate", entityType: "SalesPage", entityId: page.id, riskLevel: 1, metadata: { sourceId: pageId } }, tx);
    return page;
  });
}

type PageSection = SalesPageDetail["sections"][number];

/**
 * Prueba social o urgencia con texto real escrito por una persona (sin marcadores): la IA no la envía al
 * modelo, no la pisa y no la revisa.
 */
function isHumanTrustSection(s: PageSection): boolean {
  const texts = [s.content.title, s.content.body, ...s.content.items];
  return HUMAN_ONLY_SECTION_TYPES.includes(s.type) && isHumanAuthored(s.content) && texts.some(Boolean) && !texts.some(hasPlaceholder);
}

/**
 * Secciones que se envían al copywriter: activas, con texto y, si dependen de la oferta, solo con oferta
 * aprobada. Nunca la urgencia (no hay urgencia registrable: la escribe una persona) ni una prueba social
 * escrita por una persona (no se pisa un testimonio real).
 */
function copyTargets(page: SalesPageDetail, hasOffer: boolean): PageSection[] {
  return page.sections.filter((s) => s.enabled && COPY_SECTION_TYPES.includes(s.type) && (hasOffer || !OFFER_SECTION_TYPES.includes(s.type))
    && s.type !== "URGENCY" && !s.content.orderForm && !isHumanTrustSection(s));
}

/** Urgencias activas que no escribió una persona: se desactivan con la nota en lugar de redactarse. */
function urgencyToDisable(page: SalesPageDetail): PageSection[] {
  return page.sections.filter((s) => s.enabled && s.type === "URGENCY" && !isHumanTrustSection(s));
}

async function disableUrgency(sections: PageSection[], tx: Tx) {
  for (const section of sections) {
    const content: SectionContent = { ...section.content, body: URGENCY_NOTE, agentRunId: null, simulated: false };
    await tx.salesPageSection.update({ where: { id: section.id }, data: { enabled: false, content } });
  }
}

/**
 * Redacta las secciones activas con el copywriter usando solo la versión aprobada de la oferta.
 * Conserva botones y listas; marca el texto como simulado si el proveedor es el simulado. Guarda la imagen
 * sugerida de cada sección (vacía: null). La urgencia nunca se redacta: si está activa y no la escribió
 * una persona, se desactiva con la nota «Activa esta sección solo si tienes una urgencia real…».
 */
export async function generateWithCopywriter(ctx: TenantContext, pageId: string, options: { tone?: string | null; feedback?: string | null; previous?: ReviewSection[] | null; deps?: RunnerDeps } = {}) {
  assertCan(ctx, "data:write");
  const page = await getSalesPage(ctx, pageId);
  if (page.status === "PUBLISHED" || page.status === "ARCHIVED") throw new PolicyError("Solo se redactan páginas en borrador.");
  if (isComplementPage(page.kind)) throw new PolicyError("Las páginas de upsell y downsell las redacta el estratega de ofertas complementarias en «Crear embudo con IA»: edita su texto a mano.");
  const offer = page.offer?.currentVersion ? page.offer : null;
  // En venta, el texto se basa en precio y condiciones decididos por una persona. Captación y gracias
  // pueden redactarse sin oferta, pero entonces no se tocan las secciones que dependen de ella.
  if (!offer && page.kind === "SALES") throw new PolicyError("Vincula una oferta con una versión aprobada antes de redactar con IA: el texto debe basarse en precio y condiciones decididos por una persona.");
  const enabled = copyTargets(page, Boolean(offer));
  const urgency = urgencyToDisable(page);
  if (enabled.length === 0) {
    if (urgency.length) {
      await db.$transaction(async (tx) => {
        await ensureEditable(ctx, pageId, tx);
        await disableUrgency(urgency, tx);
        await audit(ctx, { action: "sales_page.section.urgency_disabled", entityType: "SalesPage", entityId: pageId, riskLevel: 1, metadata: { sectionIds: urgency.map((s) => s.id) } }, tx);
      });
      throw new PolicyError("Activa al menos una sección con texto. La urgencia se desactivó: actívala solo si tienes una urgencia real.");
    }
    throw new PolicyError("Activa al menos una sección con texto.");
  }
  const product = await db.product.findFirstOrThrow({
    where: { id: page.productId, organizationId: ctx.organizationId },
    include: { features: { orderBy: { position: "asc" } } },
  });

  // Contexto del embudo: posición de la página y qué paso viene después, para que el texto sea coherente.
  let funnel = null;
  if (page.funnelId) {
    const [owner, steps] = await Promise.all([
      db.funnel.findFirst({ where: { id: page.funnelId, organizationId: ctx.organizationId }, select: { name: true } }),
      db.salesPage.findMany({
        where: { funnelId: page.funnelId, organizationId: ctx.organizationId, status: { not: "ARCHIVED" } },
        orderBy: { funnelStep: "asc" },
        select: { id: true, kind: true, title: true },
      }),
    ]);
    const index = steps.findIndex((s) => s.id === page.id);
    if (owner && index >= 0) {
      funnel = {
        name: owner.name.slice(0, 200),
        step: index + 1,
        totalSteps: steps.length,
        previousKind: steps[index - 1]?.kind ?? null,
        nextKind: steps[index + 1]?.kind ?? null,
        nextTitle: steps[index + 1]?.title.slice(0, 200) ?? null,
      };
    }
  }

  const result = await runAgent(ctx, "copywriter", {
    product: {
      name: product.name,
      type: product.type,
      ...sellingFacts(product),
      price: (offer?.currentVersion?.price ?? product.price).toString(),
      currency: offer?.currentVersion?.currency ?? product.currency,
      sourcing: product.sourcing,
      leadTimeMinDays: product.leadTimeMinDays,
      leadTimeMaxDays: product.leadTimeMaxDays,
      shipsFromCountry: product.shipsFromCountry,
      cashOnDelivery: cashOnDeliveryFor(product),
      targetAudience: product.targetAudience,
    },
    offer: offer?.currentVersion ? offerFacts(offer.name, offer.currentVersion) : null,
    pageKind: page.kind,
    sections: [...new Set(enabled.map((s) => s.type))],
    tone: options.tone ?? null,
    feedback: options.feedback ?? null,
    previous: options.previous ?? null,
    funnel,
    // Color de marca para la paleta de los prompts de imagen (el producto no registra colores).
    accent: page.design.accent ?? null,
  }, { deps: options.deps });
  if (result.status !== "SUCCEEDED" || !result.output) return { ...result, urgencyDisabled: false };

  const { sections: written, estimates } = result.output;
  const generated = new Map(written.map((s) => [s.type, s]));
  await db.$transaction(async (tx) => {
    await ensureEditable(ctx, pageId, tx);
    for (const section of enabled) {
      const text = generated.get(section.type);
      if (!text) continue;
      const content: SectionContent = {
        ...section.content,
        title: text.title.slice(0, 200) || null,
        body: text.body.slice(0, 5000) || null,
        // Listas y texto del botón solo si el agente los propone; el enlace nunca lo decide la IA.
        items: text.items.length ? text.items.map((i) => i.trim().slice(0, 500)).filter(Boolean).slice(0, 20) : section.content.items,
        ctaLabel: text.ctaLabel.trim() ? text.ctaLabel.trim().slice(0, 80) : section.content.ctaLabel,
        simulated: result.simulated,
        needsReview: false,
        agentRunId: result.runId,
        // Texto nuevo: los avisos anteriores ya no corresponden (el revisor vuelve a ejecutarse aparte). Los
        // valores que el agente estimó quedan como avisos para que una persona los confirme.
        reviewWarnings: estimates.filter((e) => e.sectionType === section.type).map((e) => estimateWarning(e.value, e.reason)).slice(0, 10),
        // Imagen sugerida de la nueva redacción (vacía: null, no se conserva la de un texto anterior).
        imageBrief: text.imageBrief.trim().slice(0, IMAGE_BRIEF_MAX) || null,
        imagePrompt: text.imagePrompt.trim().slice(0, IMAGE_PROMPT_MAX) || null,
      };
      await tx.salesPageSection.update({ where: { id: section.id }, data: { content } });
    }
    await disableUrgency(urgency, tx);
    await refreshSimulatedFlag(pageId, tx);
    await audit(ctx, { action: "sales_page.generate", entityType: "SalesPage", entityId: pageId, riskLevel: 1, metadata: { agentRunId: result.runId, simulated: result.simulated, urgencyDisabled: urgency.length > 0 } }, tx);
  });
  return { ...result, urgencyDisabled: urgency.length > 0 };
}

/**
 * Coloca las imágenes del producto en páginas recién creadas (flujo de IA), dentro de la transacción
 * recibida: la principal en la portada de las páginas de venta y captación, y en la sección de imagen
 * (que se activa) la segunda; con una sola foto esa sección no se activa, porque repetiría la portada. No pisa imágenes ya elegidas. Las imágenes
 * externas se guardan por su URL https y las subidas como referencia «producto:<id>». Devuelve cuántas
 * secciones recibieron imagen.
 */
export async function attachProductImages(ctx: TenantContext, productId: string, pageIds: string[], tx: Tx): Promise<number> {
  const images = await tx.productAsset.findMany({
    where: { productId, kind: "IMAGE", product: { organizationId: ctx.organizationId } },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: { id: true, externalUrl: true, altText: true },
  });
  if (!images.length) return 0;
  const value = (image: (typeof images)[number]) => image.externalUrl ?? productImageRef(image.id);
  const [main, second] = [images[0]!, images[1]];
  const pages = await tx.salesPage.findMany({
    where: { id: { in: pageIds }, organizationId: ctx.organizationId, status: "DRAFT" },
    select: { id: true, kind: true, product: { select: { name: true } }, sections: { select: { id: true, type: true, enabled: true, content: true } } },
  });
  let placed = 0;
  for (const page of pages) {
    for (const section of page.sections) {
      const content = readContent(section.content);
      if (content.mediaUrl) continue;
      if (section.type === "HERO" && page.kind !== "THANK_YOU") {
        await tx.salesPageSection.update({ where: { id: section.id }, data: { content: { ...content, mediaUrl: value(main) } } });
        placed += 1;
      } else if (section.type === "IMAGE" && second) {
        // El título es el texto alternativo: el de la imagen o, si no tiene, el nombre del producto.
        const title = (second.altText ?? page.product.name).slice(0, 200);
        await tx.salesPageSection.update({ where: { id: section.id }, data: { enabled: true, content: { ...content, title, mediaUrl: value(second) } } });
        placed += 1;
      }
    }
  }
  return placed;
}

/** ¿El copywriter ya redactó todas las secciones activas con texto? (Sirve para no repetir trabajo al reanudar.) */
export function isPageCopywritten(page: SalesPageDetail): boolean {
  const sections = copyTargets(page, Boolean(page.offer?.currentVersion));
  return sections.length > 0 && sections.every((s) => Boolean(s.content.agentRunId));
}

/**
 * Texto de las secciones activas con texto, para el revisor de afirmaciones. La prueba social y la urgencia
 * escritas por una persona no se envían: no las generó la IA y son testimonios o condiciones reales.
 */
export async function readSalesPageForReview(ctx: TenantContext, pageId: string) {
  const page = await getSalesPage(ctx, pageId);
  const sections = page.sections
    .filter((s) => s.enabled && COPY_SECTION_TYPES.includes(s.type) && !isHumanTrustSection(s))
    .map((s) => ({ id: s.id, type: s.type, title: s.content.title, body: s.content.body, items: s.content.items, ctaLabel: s.content.ctaLabel }));
  return { page, sections };
}

/** La persona confirma los valores que la IA estimó: se retiran sus avisos; el texto no cambia. */
export async function confirmEstimates(ctx: TenantContext, pageIds: string[]): Promise<number> {
  assertCan(ctx, "data:write");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Los datos estimados los confirma una persona.");
  return db.$transaction(async (tx) => {
    let confirmed = 0;
    for (const pageId of pageIds) {
      await ensureEditable(ctx, pageId, tx);
      for (const section of await tx.salesPageSection.findMany({ where: { pageId }, select: { id: true, content: true } })) {
        const content = readContent(section.content);
        const rest = content.reviewWarnings.filter((w) => !isEstimateWarning(w));
        if (rest.length === content.reviewWarnings.length) continue;
        confirmed += content.reviewWarnings.length - rest.length;
        await tx.salesPageSection.update({ where: { id: section.id }, data: { content: { ...content, reviewWarnings: rest } } });
      }
      await audit(ctx, { action: "sales_page.estimates_confirmed", entityType: "SalesPage", entityId: pageId, riskLevel: 1 }, tx);
    }
    return confirmed;
  });
}

/**
 * Guarda los avisos del revisor en cada sección (clave: id de sección). Las secciones que no aparecen
 * quedan sin avisos. No cambia el texto ni el estado de la página.
 */
export async function applyReviewWarnings(ctx: TenantContext, pageId: string, bySection: Map<string, string[]>, client?: Tx) {
  assertCan(ctx, "data:write");
  const run = async (tx: Tx) => {
    await ensureEditable(ctx, pageId, tx);
    const sections = await tx.salesPageSection.findMany({ where: { pageId }, select: { id: true, content: true } });
    let total = 0;
    for (const section of sections) {
      const previous = readContent(section.content);
      // Los avisos de valores estimados por el copywriter se conservan hasta que una persona edite la sección.
      const estimates = previous.reviewWarnings.filter(isEstimateWarning);
      const fresh = (bySection.get(section.id) ?? []).map((w) => w.slice(0, 300)).filter((w) => !estimates.includes(w));
      const warnings = [...estimates, ...fresh].slice(0, 10);
      if (!warnings.length && !previous.reviewWarnings.length) continue;
      total += fresh.length;
      const content: SectionContent = { ...previous, reviewWarnings: warnings };
      await tx.salesPageSection.update({ where: { id: section.id }, data: { content } });
    }
    await audit(ctx, { action: "sales_page.review", entityType: "SalesPage", entityId: pageId, riskLevel: 1, metadata: { warnings: total } }, tx);
    return total;
  };
  return client ? run(client) : db.$transaction(run);
}

async function loadForPublish(ctx: TenantContext, pageId: string, tx: Tx) {
  const page = await tx.salesPage.findFirst({ where: { id: pageId, organizationId: ctx.organizationId }, include: pageInclude });
  if (!page) throw new NotFoundError("La página");
  return withContent(page);
}

function assertPublishable(page: SalesPageDetail) {
  const problems = pagePublishProblems(page);
  if (problems.length) throw new PolicyError(`La página no se puede publicar todavía: ${problems.join(" ")}`);
}

async function publishNow(ctx: TenantContext, pageId: string, tx: Tx) {
  await tx.salesPage.update({ where: { id: pageId }, data: { status: "PUBLISHED", publishedAt: new Date() } });
  await audit(ctx, { action: "sales_page.publish", entityType: "SalesPage", entityId: pageId, riskLevel: 2 }, tx);
}

function publishSummary(page: SalesPageDetail) {
  const version = page.offer?.currentVersion;
  const offerText = version ? ` con la oferta «${page.offer!.name}» (versión ${version.versionNumber}, ${version.price.toString()} ${version.currency})` : " sin oferta vinculada";
  const forms = page.sections.some((s) => s.enabled && s.type === "LEAD_FORM") ? " Incluye un formulario que recoge datos personales." : "";
  return `Publicar la página «${page.title}» en /p/…/${page.slug}${offerText}.${forms}`;
}

/**
 * Solicita publicar. Si la organización exige aprobación (por defecto), crea la solicitud y deja la
 * página pendiente; si no, publica directamente (solo una persona). Un agente nunca publica.
 * En modo dueño único con «Publicar páginas» activado, la regla del dueño aprueba en la misma `tx`
 * y la página queda publicada (las reglas de publicación se vuelven a comprobar en el manejador).
 */
export async function requestPublish(
  ctx: TenantContext,
  pageId: string,
): Promise<{ published: true; approval: Approval | null } | { published: false; approval: Approval }> {
  assertCan(ctx, "data:write");
  assertAgentMayPerform(ctx, "content.publish");
  return db.$transaction(async (tx) => {
    const page = await loadForPublish(ctx, pageId, tx);
    if (page.status !== "DRAFT") throw new PolicyError("Solo se puede solicitar la publicación de una página en borrador.");
    assertPublishable(page);
    const org = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { requireApprovalToPublish: true } });
    if (!org.requireApprovalToPublish) {
      await publishNow(ctx, pageId, tx);
      return { published: true as const, approval: null };
    }
    // Primero pendiente: el manejador de la regla del dueño espera la página en PENDING_APPROVAL.
    await tx.salesPage.update({ where: { id: pageId }, data: { status: "PENDING_APPROVAL" } });
    const approval = await requestApproval(ctx, { entityType: "SalesPage", entityId: pageId, action: "content.publish", summary: publishSummary(page) }, tx, { handler: applySalesPageDecision });
    if (approval.status === "APPROVED") return { published: true as const, approval };
    return { published: false as const, approval };
  });
}

/** Efecto de la decisión sobre `content.publish`. Las reglas se vuelven a comprobar al aprobar. */
export async function applySalesPageDecision(ctx: TenantContext, approval: Approval, decision: "APPROVED" | "REJECTED", tx: Tx) {
  const page = await loadForPublish(ctx, approval.entityId, tx);
  if (decision === "REJECTED") {
    if (page.status === "PENDING_APPROVAL") await tx.salesPage.update({ where: { id: page.id }, data: { status: "DRAFT" } });
    return;
  }
  if (page.status !== "PENDING_APPROVAL") throw new PolicyError("La página ya no está pendiente de aprobación.");
  assertPublishable(page);
  await publishNow(ctx, page.id, tx);
}

export type PageTransition = "unpublish" | "archive" | "restore";

export async function changeSalesPageStatus(ctx: TenantContext, pageId: string, transition: PageTransition) {
  assertCan(ctx, "data:write");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede cambiar el estado de una página.");
  await db.$transaction(async (tx) => {
    const page = await tx.salesPage.findFirst({ where: { id: pageId, organizationId: ctx.organizationId } });
    if (!page) throw new NotFoundError("La página");
    let status: SalesPageStatus;
    if (transition === "unpublish") {
      if (page.status !== "PUBLISHED") throw new PolicyError("La página no está publicada.");
      status = "DRAFT";
    } else if (transition === "archive") {
      if (page.status === "ARCHIVED") throw new PolicyError("La página ya está archivada.");
      await cancelPendingApprovals(ctx, { entityType: "SalesPage", entityIds: [page.id] }, tx);
      status = "ARCHIVED";
    } else {
      if (page.status !== "ARCHIVED") throw new PolicyError("Solo se restauran páginas archivadas.");
      status = "DRAFT";
    }
    await tx.salesPage.update({ where: { id: pageId }, data: { status } });
    await audit(ctx, { action: `sales_page.${transition}`, entityType: "SalesPage", entityId: pageId, riskLevel: 1 }, tx);
  });
}

const DELETABLE_STATUSES: SalesPageStatus[] = ["DRAFT", "ARCHIVED"];

/**
 * Motivos por los que no se pueden borrar estas páginas (vacío si se puede). Solo se borran borradores o
 * archivadas, sin visitas REALES ni campañas: en ese caso se archivan para conservar el historial.
 */
export async function pageDeletionBlockers(ctx: TenantContext, pageIds: string[], tx: Tx) {
  if (pageIds.length === 0) return [];
  const pages = await tx.salesPage.findMany({
    where: { id: { in: pageIds }, organizationId: ctx.organizationId },
    select: {
      title: true,
      status: true,
      _count: { select: { campaigns: true, events: { where: { dataOrigin: "REAL" } } } },
    },
    orderBy: [{ funnelStep: "asc" }, { createdAt: "asc" }],
  });
  const reasons: string[] = [];
  for (const page of pages) {
    if (!DELETABLE_STATUSES.includes(page.status)) {
      reasons.push(`«${page.title}» está ${page.status === "PUBLISHED" ? "publicada: despublícala o archívala" : "pendiente de aprobación: archívala"} antes de eliminarla.`);
    } else if (page._count.events > 0) {
      reasons.push(`«${page.title}» tiene visitas o eventos reales: archívala para conservar el historial.`);
    } else if (page._count.campaigns > 0) {
      reasons.push(`«${page.title}» está enlazada a ${page._count.campaigns === 1 ? "una campaña" : `${page._count.campaigns} campañas`}: archívala o cambia la campaña.`);
    }
  }
  return reasons;
}

/**
 * Borra páginas ya comprobadas con `pageDeletionBlockers`: cancela sus aprobaciones pendientes y borra sus
 * eventos de prueba o demo (los reales impiden el borrado). Las secciones se borran en cascada.
 */
export async function deletePagesTx(ctx: TenantContext, pageIds: string[], tx: Tx) {
  if (pageIds.length === 0) return;
  await cancelPendingApprovals(ctx, { entityType: "SalesPage", entityIds: pageIds }, tx);
  await tx.analyticsEvent.deleteMany({ where: { organizationId: ctx.organizationId, salesPageId: { in: pageIds }, dataOrigin: { not: "REAL" } } });
  await tx.salesPage.deleteMany({ where: { id: { in: pageIds }, organizationId: ctx.organizationId } });
}

/** Elimina una página (borrador o archivada) de forma definitiva. Si estaba en un embudo, renumera los pasos. */
export async function deleteSalesPage(ctx: TenantContext, pageId: string) {
  assertCan(ctx, "data:write");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede eliminar una página.");
  return db.$transaction(async (tx) => {
    const page = await tx.salesPage.findFirst({ where: { id: pageId, organizationId: ctx.organizationId }, include: { _count: { select: { sections: true } } } });
    if (!page) throw new NotFoundError("La página");
    const reasons = await pageDeletionBlockers(ctx, [pageId], tx);
    if (reasons.length > 0) throw new PolicyError(reasons.join(" "));
    await deletePagesTx(ctx, [pageId], tx);
    if (page.funnelId) {
      const rest = await tx.salesPage.findMany({ where: { funnelId: page.funnelId }, orderBy: [{ funnelStep: "asc" }, { createdAt: "asc" }], select: { id: true } });
      for (const [step, row] of rest.entries()) await tx.salesPage.update({ where: { id: row.id }, data: { funnelStep: step } });
    }
    await audit(ctx, {
      action: "sales_page.delete",
      entityType: "SalesPage",
      entityId: pageId,
      riskLevel: 2,
      metadata: { title: page.title, slug: page.slug, kind: page.kind, status: page.status, productId: page.productId, funnelId: page.funnelId, sections: page._count.sections },
    }, tx);
    return { funnelId: page.funnelId };
  });
}

export const pageBulkSchema = z.object({
  intent: z.enum(["archive", "restore", "delete"], { error: "Acción no válida." }),
  ids: idList("Marca al menos una página."),
});

/**
 * Archiva, restaura o elimina varias páginas, una a una y con las mismas reglas que por separado. Las que
 * no cumplen las reglas se omiten con su motivo; el resto se aplica igualmente.
 */
export async function bulkSalesPages(ctx: TenantContext, raw: unknown): Promise<BulkResult & { intent: PageTransition | "delete" }> {
  assertCan(ctx, "data:write");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede cambiar varias páginas a la vez.");
  const { intent, ids } = parseListInput(pageBulkSchema, raw);
  const unique = [...new Set(ids)];
  const titles = new Map((await db.salesPage.findMany({ where: { id: { in: unique }, organizationId: ctx.organizationId }, select: { id: true, title: true } })).map((p) => [p.id, p.title]));
  const result: BulkResult = { done: 0, skipped: [] };
  for (const pageId of unique) {
    const title = titles.get(pageId);
    if (!title) {
      result.skipped.push("Una página ya no existe.");
      continue;
    }
    try {
      if (intent === "delete") await deleteSalesPage(ctx, pageId);
      else await changeSalesPageStatus(ctx, pageId, intent);
      result.done++;
    } catch (error) {
      if (!(error instanceof PolicyError || error instanceof NotFoundError)) throw error;
      result.skipped.push(error.message.startsWith("«") ? error.message : `«${title}»: ${error.message}`);
    }
  }
  return { intent, ...result };
}

/** Texto de una página de upsell o downsell redactado por el estratega de ofertas complementarias. */
export interface ComplementPageCopy {
  headline: string;
  whyNow: string;
  includesItems: string[];
  sections: { type: "HERO" | "VALUE_PROPOSITION" | "FEATURES"; imageBrief: string; imagePrompt: string }[];
  runId: string;
  simulated: boolean;
}

/**
 * Escribe, dentro de la transacción recibida, el texto del agente en una página UPSELL o DOWNSELL recién creada:
 * titular (HERO), por qué ahora (VALUE_PROPOSITION), qué incluye (FEATURES) y la imagen sugerida de cada una.
 * El precio y los dos botones no se tocan (precio aprobado, enlace humano y «No, gracias» fijo).
 */
export async function writeComplementCopy(ctx: TenantContext, pageId: string, copy: ComplementPageCopy, tx: Tx) {
  const page = await tx.salesPage.findFirst({ where: { id: pageId, organizationId: ctx.organizationId }, select: { id: true, kind: true, sections: true } });
  if (!page) throw new NotFoundError("La página");
  if (!isComplementPage(page.kind)) throw new PolicyError("Solo se escribe así en páginas de upsell o downsell.");
  const images = new Map<SectionType, ComplementPageCopy["sections"][number]>(copy.sections.map((s) => [s.type, s]));
  for (const section of page.sections) {
    const previous = readContent(section.content);
    const text: Partial<SectionContent> | null = section.type === "HERO" ? { title: copy.headline.slice(0, 200), body: null }
      : section.type === "VALUE_PROPOSITION" ? { body: copy.whyNow.slice(0, 5000) }
      : section.type === "FEATURES" ? { items: copy.includesItems.map((i) => i.trim().slice(0, 500)).filter(Boolean).slice(0, 20) }
      : null;
    if (!text) continue;
    const image = images.get(section.type);
    const content: SectionContent = {
      ...previous,
      ...text,
      simulated: copy.simulated,
      needsReview: false,
      agentRunId: copy.runId,
      reviewWarnings: [],
      imageBrief: image?.imageBrief.trim().slice(0, IMAGE_BRIEF_MAX) || null,
      imagePrompt: image?.imagePrompt.trim().slice(0, IMAGE_PROMPT_MAX) || null,
    };
    await tx.salesPageSection.update({ where: { id: section.id }, data: { content } });
  }
  await refreshSimulatedFlag(pageId, tx);
}

/**
 * Pone el enlace de pago de la oferta complementaria en el «Sí, lo quiero» (sección de precio) de su página, si
 * está en borrador o pendiente (en ese caso retira la solicitud, como cualquier edición). Una página publicada no
 * se toca: hay que despublicarla y volver a solicitar su publicación. Devuelve si se aplicó.
 */
export async function setComplementCheckout(ctx: TenantContext, pageId: string, checkoutUrl: string | null, tx: Tx): Promise<boolean> {
  const page = await tx.salesPage.findFirst({ where: { id: pageId, organizationId: ctx.organizationId }, select: { id: true, kind: true, status: true } });
  if (!page || !isComplementPage(page.kind) || page.status === "PUBLISHED" || page.status === "ARCHIVED") return false;
  await ensureEditable(ctx, pageId, tx);
  const sections = await tx.salesPageSection.findMany({ where: { pageId, type: "PRICING" }, select: { id: true, content: true } });
  for (const section of sections) {
    const content = readContent(section.content);
    if (content.ctaUrl !== checkoutUrl) await tx.salesPageSection.update({ where: { id: section.id }, data: { content: { ...content, ctaUrl: checkoutUrl } } });
  }
  return true;
}

/** Vuelve a borrador una página cuya solicitud se retiró. */
export async function revertPendingPage(ctx: TenantContext, pageId: string, tx: Tx) {
  await tx.salesPage.updateMany({ where: { id: pageId, organizationId: ctx.organizationId, status: "PENDING_APPROVAL" }, data: { status: "DRAFT" } });
}

export interface PublicSalesPage {
  id: string;
  organizationId: string;
  organizationName: string;
  privacyPolicyUrl: string | null;
  funnelId: string | null;
  productId: string;
  offerId: string | null;
  /** Moneda para los prospectos creados desde la página: la de la oferta o, si no hay, la de la organización. */
  currency: string;
  title: string;
  kind: SalesPageKind;
  productName: string;
  design: PageDesign;
  seo: { title: string | null; description: string | null; image: string | null };
  offer: OfferFacts | null;
  /** Ruta pública del siguiente paso publicado del embudo, o null. */
  nextStepPath: string | null;
  /** Pasos publicados del embudo, para la cabecera de la página. */
  funnelSteps: { label: string; current: boolean }[] | null;
  sections: { id: string; type: SectionType; content: SectionContent }[];
}

/** Ruta pública de una página. */
export function publicPagePath(orgSlug: string, pageSlug: string) {
  return `/p/${orgSlug}/${pageSlug}`;
}

/**
 * Lectura pública (sin sesión) de una página publicada. Si las reglas dejaron de cumplirse (p. ej. cambió
 * el precio aprobado y el texto menciona el anterior, o se archivó la oferta), no se muestra hasta que
 * alguien la revise. Los cambios en el embudo no la ocultan: el botón «siguiente» desaparece si no hay
 * un paso posterior publicado.
 */
export async function getPublishedPage(orgSlug: string, pageSlug: string): Promise<PublicSalesPage | null> {
  const pageParsed = slugSchema.safeParse(pageSlug);
  if (!pageParsed.success || !/^[a-z0-9-]{1,100}$/.test(orgSlug)) return null;
  const row = await db.salesPage.findFirst({
    where: { slug: pageParsed.data, status: "PUBLISHED", organization: { slug: orgSlug } },
    include: pageInclude,
  });
  if (!row) return null;
  const page = withContent(row);
  const complement = isComplementPage(page.kind);
  const offer = complement ? complementPageFacts(page) : approvedOfferFacts(page.offer);
  if (pagePublishProblems(page, { assumeNextStep: true }).length > 0) return null;
  const next = publishedNextFunnelStep(page);
  return {
    id: page.id,
    organizationId: page.organizationId,
    organizationName: page.organization.name,
    privacyPolicyUrl: page.organization.privacyPolicyUrl,
    funnelId: page.funnel && !page.funnel.archivedAt ? page.funnel.id : null,
    productId: page.productId,
    offerId: offer && !complement ? page.offerId : null,
    currency: complement ? (offer?.currency ?? page.organization.currency) : (page.offer?.currentVersion?.currency ?? page.organization.currency),
    title: page.title,
    kind: page.kind,
    productName: page.product.name,
    design: page.design,
    seo: { title: page.seoTitle, description: page.seoDescription, image: page.ogImageUrl },
    offer: offer ? { ...offer, price: complement ? offer.price : page.offer!.currentVersion!.price.toString() } : null,
    nextStepPath: next ? publicPagePath(orgSlug, next.slug) : null,
    funnelSteps: funnelStepsOf(page, { publishedOnly: true }),
    // Sin la imagen sugerida (material de trabajo interno): nunca llega a la página pública.
    sections: page.sections.filter((s) => s.enabled).map((s) => ({ id: s.id, type: s.type, content: publicContent(s.content) })),
  };
}

export { NEXT_STEP_LINK };
