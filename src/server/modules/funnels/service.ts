import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { ForbiddenError, NotFoundError, parseInput, parseListInput, PolicyError, ValidationError } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { boolFromForm, id, idList, optionalId, optionalText, optionalUrl, requiredText, type BulkResult } from "@/server/validation";
import { applyLayout, assertOfferOfProduct, deletePagesTx, freeSlug, getSalesPage, insertSalesPage, isUniqueViolation, pageDeletionBlockers, pagePublishProblems, requestPublish, slugSchema, type PageLayout } from "../sales-pages/service";
import { isEstimateWarning, readContent, type SectionContent } from "../sales-pages/content";
import { designInputSchema, readDesign } from "../sales-pages/design";
import { funnelTemplate, pageTemplate, templateSections, templateSectionTypes } from "../sales-pages/templates";
import { pageEventStats, rate } from "./analytics";

/**
 * Embudos: una secuencia ordenada de páginas. El embudo no se publica: cada página sigue sus propias
 * reglas y aprobaciones. Los botones con «#siguiente» y los formularios llevan al siguiente paso publicado.
 */

const MAX_STEPS = 10;

export const funnelCreateSchema = z.object({
  name: requiredText(200, "Escribe el nombre del embudo."),
  description: optionalText(1000),
  productId: id,
  offerId: optionalId,
  template: z.string({ error: "Elige una plantilla." }).max(40),
  slugBase: slugSchema.refine((v) => v.length <= 60, "Máximo 60 caracteres."),
  /** Enlace de pago o de pedido (https) para los botones de las páginas de venta. */
  checkoutUrl: optionalUrl.refine((v) => v === null || /^https:\/\/[^\s]+$/i.test(v), "El enlace de pago debe empezar por https:// y no tener espacios."),
});

export const funnelUpdateSchema = z.object({
  name: requiredText(200, "Escribe el nombre del embudo."),
  description: optionalText(1000),
});

const stepPagesSelect = {
  id: true, title: true, slug: true, status: true, kind: true, funnelStep: true, simulated: true, updatedAt: true,
} satisfies Prisma.SalesPageSelect;

async function getFunnelRow(ctx: TenantContext, funnelId: string, client: Tx = db) {
  const funnel = await client.funnel.findFirst({ where: { id: funnelId, organizationId: ctx.organizationId } });
  if (!funnel) throw new NotFoundError("El embudo");
  return funnel;
}

/** Crea el embudo y sus páginas (en borrador) a partir de una plantilla. */
export async function createFunnel(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(funnelCreateSchema, raw);
  const template = funnelTemplate(input.template);
  if (!template) throw new ValidationError("Revisa los campos marcados.", { template: ["Elige una plantilla."] });
  const product = await db.product.findFirst({ where: { id: input.productId, organizationId: ctx.organizationId }, select: { id: true, type: true } });
  if (!product) throw new NotFoundError("El producto");
  await assertOfferOfProduct(ctx, input.offerId, input.productId);

  const slugs = template.steps.map((step) => `${input.slugBase}-${step.slugSuffix}`);
  const taken = await db.salesPage.findMany({ where: { organizationId: ctx.organizationId, slug: { in: slugs } }, select: { slug: true } });
  if (taken.length) throw new ValidationError("Revisa los campos marcados.", { slugBase: [`Ya existen páginas con estas direcciones: ${taken.map((t) => t.slug).join(", ")}.`] });

  try {
    return await db.$transaction(async (tx) => {
      const funnel = await tx.funnel.create({
        data: { organizationId: ctx.organizationId, productId: input.productId, name: input.name, description: input.description, createdById: ctx.userId },
      });
      for (const [index, step] of template.steps.entries()) {
        const pageTpl = pageTemplate(step.template);
        await tx.salesPage.create({
          data: {
            organizationId: ctx.organizationId,
            productId: input.productId,
            offerId: input.offerId,
            title: `${input.name} · ${step.title}`.slice(0, 200),
            slug: slugs[index]!,
            kind: pageTpl.kind,
            funnelId: funnel.id,
            funnelStep: index,
            createdById: ctx.userId,
            sections: { create: templateSections(pageTpl, { inFunnel: true, isLastStep: index === template.steps.length - 1, checkoutUrl: input.checkoutUrl, productType: product.type }) },
          },
        });
      }
      await audit(ctx, { action: "funnel.create", entityType: "Funnel", entityId: funnel.id, riskLevel: 1, metadata: { template: template.key, steps: template.steps.length, checkoutUrl: Boolean(input.checkoutUrl) } }, tx);
      return funnel;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("Revisa los campos marcados.", { slugBase: ["Alguna dirección ya está en uso. Prueba otra base."] });
    throw error;
  }
}

/** Paso principal de una plantilla de embudo: la página de venta o, si no hay, la primera. */
export function mainStepIndex(templateKey: string): number {
  const template = funnelTemplate(templateKey);
  if (!template) return 0;
  const index = template.steps.findIndex((step) => pageTemplate(step.template).kind === "SALES");
  return index >= 0 ? index : 0;
}

/** Disposición de un embudo diseñado por el flujo de IA. */
export interface FunnelLayouts {
  /** Estilo común (tema, tipografía, ancho y acento): el de la página principal. Se valida con designInputSchema. */
  design: unknown;
  /** Una disposición por paso de la plantilla, en orden. `null` = secciones de la plantilla sin cambios. */
  pages: (Pick<PageLayout, "order" | "enabled"> | null)[];
}

/**
 * Crea, dentro de la transacción recibida, un embudo completo en borrador a partir de la plantilla que
 * eligió el flujo de IA. Cada página recibe la disposición que propuso el diseñador para su paso y todas
 * comparten la apariencia de la principal. Las direcciones se buscan libres. Las comprobaciones de
 * producto y oferta las hace quien llama. Devuelve el embudo y la página principal.
 */
export async function insertFunnelFromTemplate(
  ctx: TenantContext,
  input: { template: string; name: string; description: string | null; productId: string; offerId: string; slugBase: string },
  tx: Tx,
  layouts: FunnelLayouts,
) {
  const template = funnelTemplate(input.template);
  if (!template) throw new ValidationError("La plantilla de embudo no existe.");
  if (layouts.pages.length !== template.steps.length) throw new ValidationError("El diseño no corresponde a los pasos del embudo.");
  const design = parseInput(designInputSchema, layouts.design);
  const main = mainStepIndex(template.key);
  const product = await tx.product.findFirst({ where: { id: input.productId, organizationId: ctx.organizationId }, select: { type: true } });
  const funnel = await tx.funnel.create({
    data: { organizationId: ctx.organizationId, productId: input.productId, name: input.name.slice(0, 200), description: input.description?.slice(0, 1000) ?? null, createdById: ctx.userId },
  });
  let mainPageId: string | null = null;
  for (const [index, step] of template.steps.entries()) {
    const pageTpl = pageTemplate(step.template);
    const sections = templateSections(pageTpl, { inFunnel: true, isLastStep: index === template.steps.length - 1, productType: product?.type ?? null });
    const layout = layouts.pages[index];
    const page = await tx.salesPage.create({
      data: {
        organizationId: ctx.organizationId,
        productId: input.productId,
        offerId: input.offerId,
        title: `${input.name} · ${step.title}`.slice(0, 200),
        slug: await freeSlug(ctx, `${input.slugBase}-${step.slugSuffix}`, tx),
        kind: pageTpl.kind,
        funnelId: funnel.id,
        funnelStep: index,
        createdById: ctx.userId,
        design: { ...design, accent: design.accent.toLowerCase() },
        sections: { create: layout ? applyLayout(sections, layout) : sections },
      },
    });
    if (index === main) mainPageId = page.id;
  }
  await audit(ctx, { action: "funnel.create", entityType: "Funnel", entityId: funnel.id, riskLevel: 1, metadata: { template: template.key, steps: template.steps.length, source: "agent", designedPages: layouts.pages.filter(Boolean).length } }, tx);
  return { funnel, mainPageId: mainPageId! };
}

const checkoutUrlSchema = z.object({
  checkoutUrl: z.string().trim().max(2000).regex(/^https:\/\/[^\s"'<>]+$/i, "El enlace de pago debe empezar por https:// y no tener espacios."),
});

/** Secciones de una página de venta cuyo botón lleva al pago o al pedido. */
function isCheckoutButton(type: string, content: SectionContent): boolean {
  return type === "CTA" || ((type === "HERO" || type === "PRICING") && Boolean(content.ctaLabel));
}

/**
 * Pone el enlace de pago o de pedido (https) en los botones de compra de las páginas de venta en borrador
 * del embudo. Lo indica siempre una persona: los agentes nunca deciden enlaces. Devuelve cuántas páginas
 * se actualizaron y cuántas se omitieron por no estar en borrador.
 */
export async function setFunnelCheckoutUrl(ctx: TenantContext, funnelId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const { checkoutUrl } = parseInput(checkoutUrlSchema, raw);
  return db.$transaction(async (tx) => {
    await getFunnelRow(ctx, funnelId, tx);
    const pages = await tx.salesPage.findMany({
      where: { funnelId, organizationId: ctx.organizationId, kind: "SALES", status: { not: "ARCHIVED" } },
      select: { id: true, status: true, sections: { select: { id: true, type: true, content: true } } },
    });
    let updated = 0;
    let skipped = 0;
    for (const page of pages) {
      if (page.status !== "DRAFT") {
        skipped += 1;
        continue;
      }
      for (const section of page.sections) {
        const content = readContent(section.content);
        if (!isCheckoutButton(section.type, content) || content.ctaUrl === checkoutUrl) continue;
        await tx.salesPageSection.update({ where: { id: section.id }, data: { content: { ...content, ctaUrl: checkoutUrl } } });
      }
      updated += 1;
    }
    if (pages.length === 0) throw new PolicyError("El embudo no tiene páginas de venta: el enlace de pago solo se usa en ellas.");
    await audit(ctx, { action: "funnel.checkout_url", entityType: "Funnel", entityId: funnelId, riskLevel: 1, metadata: { pages: updated, skipped } }, tx);
    return { updated, skipped };
  });
}

/** Valores estimados por la IA que siguen sin confirmar en las páginas del embudo. */
export function pendingEstimates(funnel: Pick<FunnelDetail, "pages">): number {
  return funnel.pages.reduce((n, page) => n + page.sections.reduce((m, s) => m + readContent(s.content).reviewWarnings.filter(isEstimateWarning).length, 0), 0);
}

export const funnelCloneSchema = funnelCreateSchema.omit({ template: true }).extend({
  /** Redactar con IA las páginas copiadas (lo encola `cloneAndLaunch`). */
  copywrite: boolFromForm.default(false),
  tone: optionalText(200),
});

/** Sufijo de cada dirección: lo que queda tras el prefijo común de las páginas (o «paso-N»). */
function stepSuffixes(slugs: string[]): string[] {
  let prefix = slugs[0] ?? "";
  for (const slug of slugs) while (!slug.startsWith(prefix)) prefix = prefix.slice(0, -1);
  const cut = prefix.lastIndexOf("-") + 1;
  const suffixes = slugs.map((slug, i) => slug.slice(cut) || `paso-${i + 1}`);
  return new Set(suffixes).size === suffixes.length && slugs.length > 1 ? suffixes : slugs.map((_, i) => `paso-${i + 1}`);
}

/**
 * Duplica un embudo (estructura, diseño, textos y botones) como borradores nuevos, para el mismo u otro
 * producto. Para otro producto, los textos quedan marcados para revisar, y los enlaces externos, imágenes
 * y videos del producto original se quitan (o el enlace de pago se sustituye por el indicado): nunca se
 * reutiliza el enlace de pago ni la imagen de otro producto. «#siguiente» y las rutas internas se conservan.
 */
export async function cloneFunnel(ctx: TenantContext, funnelId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(funnelCloneSchema, raw);
  if (input.copywrite) assertCan(ctx, "ai:run");
  const source = await getFunnelRow(ctx, funnelId);
  const product = await db.product.findFirst({ where: { id: input.productId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!product) throw new NotFoundError("El producto");
  await assertOfferOfProduct(ctx, input.offerId, input.productId);
  const pages = await db.salesPage.findMany({
    where: { funnelId, organizationId: ctx.organizationId, status: { not: "ARCHIVED" } },
    include: { sections: { orderBy: { position: "asc" } } },
    orderBy: [{ funnelStep: "asc" }, { createdAt: "asc" }],
  });
  if (pages.length === 0) throw new PolicyError("El embudo no tiene páginas que copiar.");
  const otherProduct = source.productId !== input.productId;

  const slugs = stepSuffixes(pages.map((p) => p.slug)).map((suffix) => `${input.slugBase}-${suffix}`.slice(0, 80).replace(/-+$/, ""));
  const taken = await db.salesPage.findMany({ where: { organizationId: ctx.organizationId, slug: { in: slugs } }, select: { slug: true } });
  if (taken.length) throw new ValidationError("Revisa los campos marcados.", { slugBase: [`Ya existen páginas con estas direcciones: ${taken.map((t) => t.slug).join(", ")}.`] });

  const copyContent = (raw: unknown) => {
    const c = readContent(raw);
    const external = Boolean(c.ctaUrl && /^https?:\/\//i.test(c.ctaUrl));
    const ctaUrl = external ? (input.checkoutUrl ?? (otherProduct ? null : c.ctaUrl)) : c.ctaUrl;
    const hasText = Boolean(c.title || c.body || c.items.length || c.ctaLabel);
    return {
      ...c,
      ctaUrl,
      mediaUrl: otherProduct ? null : c.mediaUrl,
      needsReview: c.needsReview || (otherProduct && hasText),
      // Las imágenes sugeridas describen el producto original: no sirven para otro.
      imageBrief: otherProduct ? null : c.imageBrief,
      imagePrompt: otherProduct ? null : c.imagePrompt,
    };
  };

  let funnel;
  try {
    funnel = await db.$transaction(async (tx) => {
      const created = await tx.funnel.create({
        data: { organizationId: ctx.organizationId, productId: input.productId, name: input.name, description: input.description, createdById: ctx.userId },
      });
      for (const [index, page] of pages.entries()) {
        await tx.salesPage.create({
          data: {
            organizationId: ctx.organizationId,
            productId: input.productId,
            // Upsell y downsell no usan la oferta principal (su precio es el de su oferta complementaria).
            offerId: page.kind === "UPSELL" || page.kind === "DOWNSELL" ? null : input.offerId,
            title: `${input.name} · ${page.title.includes(" · ") ? page.title.split(" · ").slice(1).join(" · ") : page.title}`.slice(0, 200),
            slug: slugs[index]!,
            kind: page.kind,
            design: page.design ?? {},
            seoTitle: otherProduct ? null : page.seoTitle,
            seoDescription: otherProduct ? null : page.seoDescription,
            ogImageUrl: otherProduct ? null : page.ogImageUrl,
            simulated: page.simulated,
            funnelId: created.id,
            funnelStep: index,
            createdById: ctx.userId,
            sections: { create: page.sections.map((s) => ({ type: s.type, enabled: s.enabled, position: s.position, content: copyContent(s.content) })) },
          },
        });
      }
      await audit(ctx, { action: "funnel.clone", entityType: "Funnel", entityId: created.id, riskLevel: 1, metadata: { sourceId: funnelId, steps: pages.length, otherProduct, checkoutUrl: Boolean(input.checkoutUrl) } }, tx);
      return created;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("Revisa los campos marcados.", { slugBase: ["Alguna dirección ya está en uso. Prueba otra base."] });
    throw error;
  }
  return { funnelId: funnel.id, otherProduct, copywrite: input.copywrite, tone: input.tone };
}

export async function listFunnels(ctx: TenantContext, filters: { archived?: boolean; productId?: string } = {}) {
  assertCan(ctx, "data:read");
  return db.funnel.findMany({
    where: { organizationId: ctx.organizationId, archivedAt: filters.archived ? { not: null } : null, ...(filters.productId ? { productId: filters.productId } : {}) },
    include: {
      product: { select: { id: true, name: true } },
      pages: { select: stepPagesSelect, orderBy: [{ funnelStep: "asc" }, { createdAt: "asc" }] },
    },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
}

export async function getFunnel(ctx: TenantContext, funnelId: string) {
  assertCan(ctx, "data:read");
  const funnel = await db.funnel.findFirst({
    where: { id: funnelId, organizationId: ctx.organizationId },
    include: {
      product: { select: { id: true, name: true } },
      pages: { select: { ...stepPagesSelect, offer: { select: { currentVersionId: true } }, sections: { select: { type: true, enabled: true, content: true } } }, orderBy: [{ funnelStep: "asc" }, { createdAt: "asc" }] },
    },
  });
  if (!funnel) throw new NotFoundError("El embudo");
  return funnel;
}

export type FunnelDetail = Awaited<ReturnType<typeof getFunnel>>;

export async function updateFunnel(ctx: TenantContext, funnelId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(funnelUpdateSchema, raw);
  await db.$transaction(async (tx) => {
    await getFunnelRow(ctx, funnelId, tx);
    await tx.funnel.update({ where: { id: funnelId }, data: input });
    await audit(ctx, { action: "funnel.update", entityType: "Funnel", entityId: funnelId, riskLevel: 1 }, tx);
  });
}

/** Archivar un embudo no despublica sus páginas, pero los botones «siguiente» dejan de enlazar pasos. */
export async function setFunnelArchived(ctx: TenantContext, funnelId: string, archived: boolean) {
  assertCan(ctx, "data:write");
  await db.$transaction(async (tx) => {
    const funnel = await getFunnelRow(ctx, funnelId, tx);
    if (Boolean(funnel.archivedAt) === archived) throw new PolicyError(archived ? "El embudo ya está archivado." : "El embudo no está archivado.");
    await tx.funnel.update({ where: { id: funnelId }, data: { archivedAt: archived ? new Date() : null } });
    await audit(ctx, { action: archived ? "funnel.archive" : "funnel.restore", entityType: "Funnel", entityId: funnelId, riskLevel: 1 }, tx);
  });
}

/**
 * Elimina el embudo y todas sus páginas de forma definitiva. Solo si todas las páginas se pueden borrar
 * (borradores o archivadas, sin visitas reales ni campañas) y el embudo no tiene eventos reales; si no,
 * lista los motivos. Los eventos de prueba o demo del embudo se borran con él.
 */
export async function deleteFunnel(ctx: TenantContext, funnelId: string) {
  assertCan(ctx, "data:write");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede eliminar un embudo.");
  await db.$transaction(async (tx) => {
    const funnel = await getFunnelRow(ctx, funnelId, tx);
    const pages = await tx.salesPage.findMany({ where: { funnelId, organizationId: ctx.organizationId }, select: { id: true, title: true } });
    const pageIds = pages.map((p) => p.id);
    const reasons = await pageDeletionBlockers(ctx, pageIds, tx);
    const realEvents = await tx.analyticsEvent.count({ where: { funnelId, organizationId: ctx.organizationId, dataOrigin: "REAL", salesPageId: { notIn: pageIds } } });
    if (realEvents > 0) reasons.push("El embudo tiene eventos reales: archívalo para conservar el historial.");
    if (reasons.length > 0) throw new PolicyError(`No se puede eliminar el embudo. ${reasons.join(" ")}`);
    await deletePagesTx(ctx, pageIds, tx);
    await tx.analyticsEvent.deleteMany({ where: { funnelId, organizationId: ctx.organizationId, dataOrigin: { not: "REAL" } } });
    await tx.funnel.delete({ where: { id: funnelId } });
    await audit(ctx, {
      action: "funnel.delete",
      entityType: "Funnel",
      entityId: funnelId,
      riskLevel: 2,
      metadata: { name: funnel.name, productId: funnel.productId, pages: pages.map((p) => ({ id: p.id, title: p.title })) },
    }, tx);
  });
}

export const funnelBulkSchema = z.object({
  intent: z.enum(["archive", "restore", "delete"], { error: "Acción no válida." }),
  ids: idList("Marca al menos un embudo."),
});

/** Archiva, restaura o elimina varios embudos, uno a uno y con las mismas reglas; los que no pueden, se omiten con su motivo. */
export async function bulkFunnels(ctx: TenantContext, raw: unknown): Promise<BulkResult & { intent: "archive" | "restore" | "delete" }> {
  assertCan(ctx, "data:write");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede cambiar varios embudos a la vez.");
  const { intent, ids } = parseListInput(funnelBulkSchema, raw);
  const unique = [...new Set(ids)];
  const names = new Map((await db.funnel.findMany({ where: { id: { in: unique }, organizationId: ctx.organizationId }, select: { id: true, name: true } })).map((f) => [f.id, f.name]));
  const result: BulkResult = { done: 0, skipped: [] };
  for (const funnelId of unique) {
    const name = names.get(funnelId);
    if (!name) {
      result.skipped.push("Un embudo ya no existe.");
      continue;
    }
    try {
      if (intent === "delete") await deleteFunnel(ctx, funnelId);
      else await setFunnelArchived(ctx, funnelId, intent === "archive");
      result.done++;
    } catch (error) {
      if (!(error instanceof PolicyError || error instanceof NotFoundError)) throw error;
      result.skipped.push(`«${name}»: ${error.message}`);
    }
  }
  return { intent, ...result };
}

/** Numera los pasos del embudo de 0 a n−1 (en el orden recibido o en el guardado), solo en la organización. */
async function renumberSteps(ctx: TenantContext, funnelId: string, tx: Tx, ordered?: { id: string }[]) {
  const pages = ordered ?? (await tx.salesPage.findMany({ where: { funnelId, organizationId: ctx.organizationId }, orderBy: [{ funnelStep: "asc" }, { createdAt: "asc" }], select: { id: true } }));
  for (const [step, page] of pages.entries()) await tx.salesPage.updateMany({ where: { id: page.id, organizationId: ctx.organizationId }, data: { funnelStep: step } });
}

/**
 * Añade, dentro de la transacción recibida, las páginas de upsell y downsell (en borrador, sin oferta principal)
 * justo después de la página de venta del embudo y renumera: … venta → upsell → downsell → resto. Comparten el
 * diseño de la página de venta. Los textos los escribe quien llama (writeComplementCopy). Devuelve sus ids.
 */
export async function insertComplementSteps(
  ctx: TenantContext,
  tx: Tx,
  input: { funnelId: string; productId: string; name: string; slugBase: string; complementCheckoutUrl?: { upsell: string | null; downsell: string | null } },
): Promise<{ upsellPageId: string; downsellPageId: string }> {
  await getFunnelRow(ctx, input.funnelId, tx);
  const pages = await tx.salesPage.findMany({
    where: { funnelId: input.funnelId, organizationId: ctx.organizationId },
    orderBy: [{ funnelStep: "asc" }, { createdAt: "asc" }],
    select: { id: true, kind: true, design: true },
  });
  const salesIndex = pages.findIndex((p) => p.kind === "SALES");
  if (salesIndex < 0) throw new PolicyError("El embudo no tiene página de venta: no admite upsell ni downsell.");
  if (pages.some((p) => p.kind === "UPSELL" || p.kind === "DOWNSELL")) throw new PolicyError("El embudo ya tiene páginas de upsell o downsell.");
  if (pages.length + 2 > MAX_STEPS) throw new PolicyError(`Un embudo admite como máximo ${MAX_STEPS} pasos.`);
  const design = readDesign(pages[salesIndex]!.design);
  const created: string[] = [];
  for (const [template, title, suffix] of [["upsell", "Upsell", "upsell"], ["downsell", "Downsell", "downsell"]] as const) {
    const page = await insertSalesPage(ctx, {
      title: `${input.name} · ${title}`.slice(0, 200),
      slug: await freeSlug(ctx, `${input.slugBase}-${suffix}`, tx),
      productId: input.productId,
      offerId: null,
      template,
    }, tx, { order: templateSectionTypes(template), enabled: {}, design });
    const checkoutUrl = input.complementCheckoutUrl?.[template] ?? null;
    if (checkoutUrl) {
      const pricing = await tx.salesPageSection.findFirst({ where: { pageId: page.id, type: "PRICING" }, select: { id: true, content: true } });
      if (pricing) await tx.salesPageSection.update({ where: { id: pricing.id }, data: { content: { ...readContent(pricing.content), ctaUrl: checkoutUrl } } });
    }
    await tx.salesPage.updateMany({ where: { id: page.id, organizationId: ctx.organizationId }, data: { funnelId: input.funnelId } });
    await audit(ctx, { action: "funnel.step.add", entityType: "Funnel", entityId: input.funnelId, riskLevel: 1, metadata: { pageId: page.id, kind: template === "upsell" ? "UPSELL" : "DOWNSELL" } }, tx);
    created.push(page.id);
  }
  const [upsellPageId, downsellPageId] = created as [string, string];
  const ordered = [...pages.slice(0, salesIndex + 1), { id: upsellPageId }, { id: downsellPageId }, ...pages.slice(salesIndex + 1)];
  await renumberSteps(ctx, input.funnelId, tx, ordered);
  return { upsellPageId, downsellPageId };
}

const addStepSchema = z.object({ pageId: id });

/** Añade una página existente como último paso. Una página solo puede estar en un embudo. */
export async function addFunnelStep(ctx: TenantContext, funnelId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const { pageId } = parseInput(addStepSchema, raw);
  await db.$transaction(async (tx) => {
    await getFunnelRow(ctx, funnelId, tx);
    const page = await tx.salesPage.findFirst({ where: { id: pageId, organizationId: ctx.organizationId } });
    if (!page) throw new NotFoundError("La página");
    if (page.funnelId) throw new PolicyError(page.funnelId === funnelId ? "La página ya está en este embudo." : "La página ya pertenece a otro embudo. Quítala de él primero.");
    const count = await tx.salesPage.count({ where: { funnelId } });
    if (count >= MAX_STEPS) throw new PolicyError(`Un embudo admite como máximo ${MAX_STEPS} pasos.`);
    await tx.salesPage.update({ where: { id: pageId }, data: { funnelId, funnelStep: count } });
    await audit(ctx, { action: "funnel.step.add", entityType: "Funnel", entityId: funnelId, riskLevel: 1, metadata: { pageId } }, tx);
  });
}

/** Quita una página del embudo (no la borra ni la despublica). */
export async function removeFunnelStep(ctx: TenantContext, funnelId: string, pageId: string) {
  assertCan(ctx, "data:write");
  await db.$transaction(async (tx) => {
    await getFunnelRow(ctx, funnelId, tx);
    const page = await tx.salesPage.findFirst({ where: { id: pageId, organizationId: ctx.organizationId, funnelId } });
    if (!page) throw new NotFoundError("El paso");
    await tx.salesPage.update({ where: { id: pageId }, data: { funnelId: null, funnelStep: null } });
    await renumberSteps(ctx, funnelId, tx);
    await audit(ctx, { action: "funnel.step.remove", entityType: "Funnel", entityId: funnelId, riskLevel: 1, metadata: { pageId } }, tx);
  });
}

export async function moveFunnelStep(ctx: TenantContext, funnelId: string, pageId: string, direction: "up" | "down") {
  assertCan(ctx, "data:write");
  await db.$transaction(async (tx) => {
    await getFunnelRow(ctx, funnelId, tx);
    const pages = await tx.salesPage.findMany({ where: { funnelId, organizationId: ctx.organizationId }, orderBy: [{ funnelStep: "asc" }, { createdAt: "asc" }], select: { id: true } });
    const index = pages.findIndex((p) => p.id === pageId);
    if (index === -1) throw new NotFoundError("El paso");
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= pages.length) return;
    [pages[index], pages[target]] = [pages[target]!, pages[index]!];
    await renumberSteps(ctx, funnelId, tx, pages);
    await audit(ctx, { action: "funnel.step.move", entityType: "Funnel", entityId: funnelId, riskLevel: 1, metadata: { pageId, direction } }, tx);
  });
}

/** Páginas que se pueden añadir a un embudo (sin embudo y no archivadas). */
/** Campañas que llevan tráfico a alguna página del embudo. */
export async function listFunnelCampaigns(ctx: TenantContext, pageIds: string[]) {
  assertCan(ctx, "data:read");
  if (pageIds.length === 0) return [];
  return db.campaign.findMany({
    where: { organizationId: ctx.organizationId, salesPageId: { in: pageIds } },
    select: { id: true, name: true, status: true, channel: true },
    orderBy: { createdAt: "desc" },
  });
}

/** Qué le falta a cada página en borrador del embudo para poder publicarse. */
export async function funnelReadiness(ctx: TenantContext, funnelId: string) {
  const funnel = await getFunnel(ctx, funnelId);
  const pages = [];
  for (const step of funnel.pages) {
    const problems = step.status === "DRAFT" ? pagePublishProblems(await getSalesPage(ctx, step.id)) : [];
    pages.push({ id: step.id, title: step.title, kind: step.kind, status: step.status, problems });
  }
  return { pages, ready: pages.filter((p) => p.status === "DRAFT" && p.problems.length === 0).length };
}

/**
 * Solicita la publicación de todas las páginas en borrador que ya cumplen las reglas. Si la organización
 * exige aprobación, cada página queda pendiente de una persona; nunca se salta la aprobación.
 */
export async function requestFunnelPublish(ctx: TenantContext, funnelId: string) {
  assertCan(ctx, "data:write");
  const { pages } = await funnelReadiness(ctx, funnelId);
  const outcome = { published: 0, pending: 0, blocked: 0 };
  for (const page of pages) {
    if (page.status !== "DRAFT") continue;
    if (page.problems.length) {
      outcome.blocked += 1;
      continue;
    }
    const result = await requestPublish(ctx, page.id);
    if (result.published) outcome.published += 1;
    else outcome.pending += 1;
  }
  return outcome;
}

export async function listPagesWithoutFunnel(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  return db.salesPage.findMany({
    where: { organizationId: ctx.organizationId, funnelId: null, status: { not: "ARCHIVED" } },
    select: { id: true, title: true, slug: true, kind: true },
    orderBy: { title: "asc" },
    take: 200,
  });
}

/**
 * Métricas por paso: visitas, clics y registros, con la conversión respecto al paso anterior
 * (visitas del paso / visitas del paso previo). Sin datos, las tasas son null («sin datos»).
 */
export async function funnelStats(ctx: TenantContext, funnel: Pick<FunnelDetail, "pages">, filters: { from: Date | null; to: Date | null; origin?: string }) {
  const stats = await pageEventStats(ctx, funnel.pages.map((p) => p.id), filters);
  const steps = funnel.pages.map((page, index) => {
    const s = stats.get(page.id)!;
    const previous = index > 0 ? stats.get(funnel.pages[index - 1]!.id)! : null;
    return {
      pageId: page.id,
      ...s,
      clickRate: rate(s.clicks, s.views),
      leadRate: rate(s.leads, s.views),
      fromPrevious: previous ? rate(s.views, previous.views) : null,
    };
  });
  const firstViews = steps[0]?.views ?? 0;
  const lastViews = steps.at(-1)?.views ?? 0;
  const leads = steps.reduce((sum, s) => sum + s.leads, 0);
  return { steps, totals: { firstViews, lastViews, leads, overall: steps.length > 1 ? rate(lastViews, firstViews) : null } };
}
