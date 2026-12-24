import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError } from "@/server/errors";
import { decideApproval } from "@/server/modules/approvals/service";
import { createOrder } from "@/server/modules/finance/orders";
import { createOffer, submitOfferForApproval } from "@/server/modules/offers/service";
import { getProductSalesPath, listProductSalesProgress } from "@/server/modules/products/sales-path";
import { createProduct } from "@/server/modules/products/service";
import { publishSalesPage } from "@/server/modules/sales-pages/publish";
import { createSalesPage, getSalesPage, updateSection } from "@/server/modules/sales-pages/service";
import type { TenantContext } from "@/server/permissions";
import { addMember, createTestTenant } from "./helpers";

async function setup() {
  // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
  const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
  const product = await createProduct(owner, { name: "Curso de café", type: "DIGITAL", currency: "COP", price: "200000", unitCost: "20000" });
  const offer = await createOffer(owner, {
    name: "Lanzamiento", productId: product.id, valueProposition: "Aprende a preparar café", customerSegment: "Aficionados", price: "180000", currency: "COP",
  });
  return { owner, product, offer };
}

async function approve(ctx: TenantContext, offerId: string) {
  const approval = await submitOfferForApproval(ctx, offerId);
  await decideApproval(ctx, approval.id, { decision: "APPROVED" });
}

/** Página con las secciones activas rellenas con texto humano válido (lista para publicar). */
async function readyPage(ctx: TenantContext, productId: string, offerId: string) {
  const page = await createSalesPage(ctx, { title: "Página curso", slug: `curso-${Date.now()}-${Math.round(Math.random() * 1e6)}`, productId, offerId });
  const text: Record<string, Record<string, string>> = {
    HERO: { title: "Prepara café de especialidad en casa", body: "Un curso práctico." },
    VALUE_PROPOSITION: { title: "Por qué este curso", body: "Lecciones cortas y prácticas." },
    BENEFITS: { title: "Beneficios", items: "Mejor café cada mañana\nAhorra en cafeterías" },
    PRICING: { title: "Precio", body: "Pago único de 180.000 COP." },
    CTA: { title: "Empieza hoy", ctaLabel: "Comprar", ctaUrl: "https://example.com/checkout" },
  };
  for (const s of (await getSalesPage(ctx, page.id)).sections) {
    const fields = text[s.type];
    if (fields) await updateSection(ctx, page.id, s.id, { enabled: "true", ...fields });
  }
  return page;
}

describe("publicación en un clic", () => {
  it("quien puede aprobar publica aunque la organización exija aprobación, y la decisión queda a su nombre", async () => {
    const { owner, product, offer } = await setup();
    await approve(owner, offer.id);
    const page = await readyPage(owner, product.id, offer.id);
    const result = await publishSalesPage(owner, page.id);
    expect(result.published).toBe(true);
    expect((await getSalesPage(owner, page.id)).status).toBe("PUBLISHED");
    const approval = await db.approval.findFirstOrThrow({ where: { organizationId: owner.organizationId, entityType: "SalesPage", entityId: page.id } });
    expect(approval).toMatchObject({ status: "APPROVED", requestedByUserId: owner.userId, decidedByUserId: owner.userId });
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "sales_page.publish", entityId: page.id } })).toBe(1);
  });

  it("un miembro sin permiso de aprobación solo deja la solicitud pendiente", async () => {
    const { owner, product, offer } = await setup();
    await approve(owner, offer.id);
    const member = await addMember(owner, "MEMBER");
    const page = await readyPage(owner, product.id, offer.id);
    const result = await publishSalesPage(member, page.id);
    expect(result.published).toBe(false);
    expect((await getSalesPage(owner, page.id)).status).toBe("PENDING_APPROVAL");
    expect(await db.approval.count({ where: { organizationId: owner.organizationId, entityType: "SalesPage", status: "PENDING" } })).toBe(1);
  });

  it("un agente nunca publica y las reglas de publicación se siguen aplicando", async () => {
    const { owner, product, offer } = await setup();
    const page = await readyPage(owner, product.id, offer.id);
    await expect(publishSalesPage({ ...owner, actorType: "AGENT" }, page.id)).rejects.toBeInstanceOf(ForbiddenError);
    // Oferta sin aprobar: no se publica aunque quien lo pida pueda aprobar.
    await expect(publishSalesPage(owner, page.id)).rejects.toThrow(/aprobada/);
    expect((await getSalesPage(owner, page.id)).status).toBe("DRAFT");
  });
});

describe("ruta a la venta del producto", () => {
  it("avanza con datos guardados y solo cuenta ventas reales confirmadas", async () => {
    const { owner, product, offer } = await setup();
    let path = await getProductSalesPath(owner, product.id);
    expect(path.steps.map((s) => s.done)).toEqual([false, false, false, false, false]);
    expect(path.steps[0]!.detail).toContain("descripción");
    expect(path.next?.key).toBe("ficha");

    await approve(owner, offer.id);
    const page = await readyPage(owner, product.id, offer.id);
    path = await getProductSalesPath(owner, product.id);
    expect(path.steps.map((s) => s.done)).toEqual([false, true, true, false, false]);
    expect(path.draftPageId).toBe(page.id);
    expect(path.steps[3]).toMatchObject({ href: `/paginas/${page.id}`, action: "Revisar y publicar" });

    await publishSalesPage(owner, page.id);
    path = await getProductSalesPath(owner, product.id);
    expect(path.steps[3]!.done).toBe(true);
    expect(path.publishedPath).toMatch(new RegExp(`^/p/.+/${page.slug}$`));

    // Pedidos de prueba o sin confirmar no son la primera venta.
    const test = await createOrder(owner, { dataOrigin: "TEST", items: [{ productId: product.id, quantity: "1" }] });
    await db.order.update({ where: { id: test.id }, data: { status: "CONFIRMED" } });
    await createOrder(owner, { items: [{ productId: product.id, quantity: "1" }] });
    expect((await getProductSalesPath(owner, product.id)).steps[4]!.done).toBe(false);

    const real = await createOrder(owner, { items: [{ productId: product.id, quantity: "1" }] });
    await db.order.update({ where: { id: real.id }, data: { status: "CONFIRMED" } });
    path = await getProductSalesPath(owner, product.id);
    expect(path.steps[4]!.done).toBe(true);

    const progress = await listProductSalesProgress(owner, [product.id]);
    expect(progress.get(product.id)).toEqual({ oferta: true, pagina: true, publicada: true, venta: true });
  });

  it("no ve productos ni páginas de otra organización", async () => {
    const { product } = await setup();
    const stranger = await createTestTenant();
    await expect(getProductSalesPath(stranger, product.id)).rejects.toThrow();
    expect((await listProductSalesProgress(stranger, [product.id])).get(product.id)).toEqual({ oferta: false, pagina: false, publicada: false, venta: false });
  });
});
