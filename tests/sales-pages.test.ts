import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError, ValidationError } from "@/server/errors";
import { cancelApproval, decideApproval } from "@/server/modules/approvals/service";
import { createOffer, createOfferVersion, submitOfferForApproval } from "@/server/modules/offers/service";
import { createProduct } from "@/server/modules/products/service";
import { EMPTY_CONTENT, isSafeLink, mismatchedAmounts, publishProblems } from "@/server/modules/sales-pages/content";
import {
  applyReviewWarnings,
  changeSalesPageStatus,
  createSalesPage,
  generateWithCopywriter,
  getPublishedPage,
  getSalesPage,
  moveSection,
  requestPublish,
  updateSalesPage,
  updateSection,
} from "@/server/modules/sales-pages/service";
import type { TenantContext } from "@/server/permissions";
import { createTestTenant } from "./helpers";

async function setup({ approveOffer = true } = {}) {
  // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
  const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
  const product = await createProduct(owner, {
    name: "Curso de café", type: "DIGITAL", currency: "COP", price: "200000", unitCost: "20000",
    features: "10 lecciones en video", benefits: "Preparar café de especialidad en casa",
  });
  const offer = await createOffer(owner, {
    name: "Lanzamiento", productId: product.id, valueProposition: "Aprende a preparar café", customerSegment: "Aficionados", price: "180000", currency: "COP",
  });
  if (approveOffer) {
    const approval = await submitOfferForApproval(owner, offer.id);
    await decideApproval(owner, approval.id, { decision: "APPROVED" });
  }
  const page = await createSalesPage(owner, { title: "Página curso", slug: `curso-${Date.now()}`, productId: product.id, offerId: offer.id });
  return { owner, product, offer, page };
}

/** Rellena las secciones activas por defecto con texto humano válido. */
async function fillPage(ctx: TenantContext, pageId: string) {
  const page = await getSalesPage(ctx, pageId);
  const text: Record<string, Record<string, string>> = {
    HERO: { title: "Prepara café de especialidad en casa", body: "Un curso práctico." },
    VALUE_PROPOSITION: { title: "Por qué este curso", body: "Lecciones cortas y prácticas." },
    BENEFITS: { title: "Beneficios", items: "Mejor café cada mañana\nAhorra en cafeterías" },
    PRICING: { title: "Precio", body: "Pago único de 180.000 COP." },
    CTA: { title: "Empieza hoy", ctaLabel: "Comprar", ctaUrl: "https://example.com/checkout" },
  };
  for (const s of page.sections) {
    const fields = text[s.type];
    if (fields) await updateSection(ctx, pageId, s.id, { enabled: "true", ...fields });
  }
}

describe("reglas de publicación (puras)", () => {
  it("valida enlaces e importes", () => {
    expect(isSafeLink("https://example.com/x")).toBe(true);
    expect(isSafeLink("/contacto")).toBe(true);
    expect(isSafeLink("javascript:alert(1)")).toBe(false);
    expect(isSafeLink("//evil.example")).toBe(false);
    expect(isSafeLink("data:text/html,hi")).toBe(false);

    expect(mismatchedAmounts("Pago único de 180.000 COP", "180000.00")).toEqual([]);
    expect(mismatchedAmounts("Antes 250.000, ahora 180000", "180000.00")).toEqual(["250.000"]);
    expect(mismatchedAmounts("Solo 19,99 USD", "19.99")).toEqual([]);
    expect(mismatchedAmounts("Incluye 10 lecciones", "180000.00")).toEqual([]);
  });

  it("exige oferta aprobada, HERO y CTA, y bloquea afirmaciones no registradas", () => {
    expect(publishProblems({ sections: [], offer: null }).join(" ")).toMatch(/oferta/);
    const content = { ...EMPTY_CONTENT, title: "Hola", body: "Garantía de devolución de 30 días" };
    const problems = publishProblems({
      sections: [{ type: "HERO", enabled: true, content }],
      offer: { headline: "x", price: "1000.00", currency: "COP", bonuses: [], guarantee: null, archived: false },
    });
    expect(problems.join(" ")).toMatch(/CTA/);
    expect(problems.join(" ")).toMatch(/garantía/);
  });
});

describe("páginas de venta", () => {
  it("crea con secciones por defecto, valida slug único y oferta del mismo producto", async () => {
    const { owner, product, page } = await setup({ approveOffer: false });
    const detail = await getSalesPage(owner, page.id);
    expect(detail.sections.map((s) => s.type)).toEqual(["HERO", "VALUE_PROPOSITION", "BENEFITS", "FEATURES", "DEMO", "FAQ", "PRICING", "TERMS", "CTA"]);
    await expect(createSalesPage(owner, { title: "Otra", slug: page.slug, productId: product.id })).rejects.toBeInstanceOf(ValidationError);
    await expect(createSalesPage(owner, { title: "Otra", slug: "Mal Slug!", productId: product.id })).rejects.toBeInstanceOf(ValidationError);

    const other = await createProduct(owner, { name: "Otro", type: "DIGITAL", currency: "COP", price: "1000", unitCost: "0" });
    const otherOffer = await createOffer(owner, { name: "O", productId: other.id, valueProposition: "x", customerSegment: "y", price: "1000", currency: "COP" });
    await expect(updateSalesPage(owner, page.id, { title: "x", slug: page.slug, offerId: otherOffer.id })).rejects.toBeInstanceOf(ValidationError);

    await expect(updateSection(owner, page.id, detail.sections[8]!.id, { enabled: "true", ctaLabel: "Ir", ctaUrl: "javascript:alert(1)" })).rejects.toBeInstanceOf(ValidationError);

    await moveSection(owner, page.id, detail.sections[8]!.id, "up");
    const moved = await getSalesPage(owner, page.id);
    expect(moved.sections.at(-2)?.type).toBe("CTA");
  });

  it("no publica sin oferta aprobada ni con importes distintos; con aprobación humana sí", async () => {
    const { owner, page } = await setup({ approveOffer: false });
    await fillPage(owner, page.id);
    await expect(requestPublish(owner, page.id)).rejects.toThrow(/versión aprobada/);
    await expect(generateWithCopywriter(owner, page.id)).rejects.toBeInstanceOf(PolicyError);

    const ok = await setup();
    await fillPage(ok.owner, ok.page.id);
    const pricing = (await getSalesPage(ok.owner, ok.page.id)).sections.find((s) => s.type === "PRICING")!;
    await updateSection(ok.owner, ok.page.id, pricing.id, { enabled: "true", title: "Precio", body: "Antes 250.000, hoy 180.000 COP" });
    await expect(requestPublish(ok.owner, ok.page.id)).rejects.toThrow(/importes distintos/);
    await updateSection(ok.owner, ok.page.id, pricing.id, { enabled: "true", title: "Precio", body: "Pago único de 180.000 COP." });

    const agentCtx: TenantContext = { ...ok.owner, actorType: "AGENT" };
    await expect(requestPublish(agentCtx, ok.page.id)).rejects.toBeInstanceOf(ForbiddenError);

    const { approval } = await requestPublish(ok.owner, ok.page.id);
    expect(approval).toMatchObject({ status: "PENDING", action: "content.publish", riskLevel: 2 });
    expect((await getSalesPage(ok.owner, ok.page.id)).status).toBe("PENDING_APPROVAL");
    const orgSlug = (await db.organization.findUniqueOrThrow({ where: { id: ok.owner.organizationId } })).slug;
    expect(await getPublishedPage(orgSlug, ok.page.slug)).toBeNull();

    await decideApproval(ok.owner, approval!.id, { decision: "APPROVED" });
    const published = await getSalesPage(ok.owner, ok.page.id);
    expect(published.status).toBe("PUBLISHED");
    expect(published.publishedAt).not.toBeNull();

    const pub = await getPublishedPage(orgSlug, ok.page.slug);
    expect(pub?.offer?.price).toBe("180000");
    expect(pub?.sections.map((s) => s.type)).toEqual(["HERO", "VALUE_PROPOSITION", "BENEFITS", "PRICING", "CTA"]);
    expect(await getPublishedPage("otra-org", ok.page.slug)).toBeNull();

    // Publicada: no editable hasta despublicar.
    await expect(updateSection(ok.owner, ok.page.id, pricing.id, { enabled: "true", body: "x" })).rejects.toBeInstanceOf(PolicyError);

    // Si cambia el precio aprobado, la página deja de mostrarse porque su texto menciona el precio anterior.
    await createOfferVersion(ok.owner, ok.offer.id, { valueProposition: "x", customerSegment: "y", price: "190000", currency: "COP" });
    const priceApproval = await submitOfferForApproval(ok.owner, ok.offer.id);
    await decideApproval(ok.owner, priceApproval.id, { decision: "APPROVED" });
    expect(await getPublishedPage(orgSlug, ok.page.slug)).toBeNull();

    await changeSalesPageStatus(ok.owner, ok.page.id, "unpublish");
    expect((await getSalesPage(ok.owner, ok.page.id)).status).toBe("DRAFT");
    const actions = (await db.auditLog.findMany({ where: { organizationId: ok.owner.organizationId, entityType: "SalesPage" }, select: { action: true } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["sales_page.create", "sales_page.publish", "sales_page.unpublish"]));
  });

  it("editar una página pendiente retira la solicitud; rechazar o retirar la devuelve a borrador", async () => {
    const { owner, page } = await setup();
    await fillPage(owner, page.id);
    const first = await requestPublish(owner, page.id);
    const hero = (await getSalesPage(owner, page.id)).sections[0]!;
    await updateSection(owner, page.id, hero.id, { enabled: "true", title: "Nuevo titular" });
    expect((await getSalesPage(owner, page.id)).status).toBe("DRAFT");
    expect((await db.approval.findUniqueOrThrow({ where: { id: first.approval!.id } })).status).toBe("CANCELLED");

    const second = await requestPublish(owner, page.id);
    await decideApproval(owner, second.approval!.id, { decision: "REJECTED", note: "Cambiar tono" });
    expect((await getSalesPage(owner, page.id)).status).toBe("DRAFT");

    const third = await requestPublish(owner, page.id);
    await cancelApproval(owner, third.approval!.id);
    expect((await getSalesPage(owner, page.id)).status).toBe("DRAFT");
  });

  it("publica directamente si la organización no exige aprobación (solo personas)", async () => {
    const { owner, page } = await setup();
    await db.organization.update({ where: { id: owner.organizationId }, data: { requireApprovalToPublish: false } });
    await fillPage(owner, page.id);
    const result = await requestPublish(owner, page.id);
    expect(result.published).toBe(true);
    expect((await getSalesPage(owner, page.id)).status).toBe("PUBLISHED");
  });

  it("el copywriter simulado redacta, marca simulado y bloquea la publicación hasta revisión humana", async () => {
    const { owner, page } = await setup();
    await fillPage(owner, page.id);
    const result = await generateWithCopywriter(owner, page.id);
    expect(result.status).toBe("SUCCEEDED");
    expect(result.simulated).toBe(true);
    let detail = await getSalesPage(owner, page.id);
    expect(detail.simulated).toBe(true);
    const cta = detail.sections.find((s) => s.type === "CTA")!;
    expect(cta.content).toMatchObject({ simulated: true, agentRunId: result.runId, ctaUrl: "https://example.com/checkout" });
    await expect(requestPublish(owner, page.id)).rejects.toThrow(/simulado/);

    await fillPage(owner, page.id);
    detail = await getSalesPage(owner, page.id);
    expect(detail.simulated).toBe(false);
    expect(detail.sections.every((s) => !s.enabled || !s.content.simulated)).toBe(true);
  });

  it("guarda los avisos del revisor por sección y los borra cuando una persona guarda la sección (CA-16)", async () => {
    const { owner, page } = await setup();
    const hero = (await getSalesPage(owner, page.id)).sections.find((s) => s.type === "HERO")!;
    expect(await applyReviewWarnings(owner, page.id, new Map([[hero.id, ["«Garantía total»: No registrada."]]]))).toBe(1);
    let saved = (await getSalesPage(owner, page.id)).sections.find((s) => s.id === hero.id)!;
    expect(saved.content.reviewWarnings).toEqual(["«Garantía total»: No registrada."]);
    // Un contexto que no es una persona conserva los avisos.
    await updateSection({ ...owner, actorType: "SYSTEM" }, page.id, hero.id, { enabled: "true", title: "Titular" });
    saved = (await getSalesPage(owner, page.id)).sections.find((s) => s.id === hero.id)!;
    expect(saved.content.reviewWarnings).toHaveLength(1);
    await updateSection(owner, page.id, hero.id, { enabled: "true", title: "Titular revisado" });
    saved = (await getSalesPage(owner, page.id)).sections.find((s) => s.id === hero.id)!;
    expect(saved.content.reviewWarnings).toEqual([]);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "sales_page.review" } })).toBe(1);
  });

  it("aísla organizaciones", async () => {
    const { page } = await setup();
    const stranger = await createTestTenant();
    await expect(getSalesPage(stranger, page.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(requestPublish(stranger, page.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(changeSalesPageStatus(stranger, page.id, "archive")).rejects.toBeInstanceOf(NotFoundError);
  });
});
