import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SalesPageView } from "@/components/sales-page-view";
import { db } from "@/server/db";
import { NotFoundError, ValidationError } from "@/server/errors";
import { LocalFileStorage } from "@/server/integrations/storage/local";
import { decideApproval } from "@/server/modules/approvals/service";
import { createOffer, submitOfferForApproval } from "@/server/modules/offers/service";
import { addProductImageUpload, addProductImageUrl, getPublishedPageImage } from "@/server/modules/products/images";
import { createProduct } from "@/server/modules/products/service";
import { getSalesPageFlow, runSalesPageFlowStep, startSalesPageFlow } from "@/server/modules/sales-page-flow/service";
import { EMPTY_CONTENT, isPageImage, productImageId, productImageRef, publishProblems, referencedProductImageIds } from "@/server/modules/sales-pages/content";
import { createSalesPage, getSalesPage, pagePublishProblems, requestPublish, updateSection } from "@/server/modules/sales-pages/service";
import type { TenantContext } from "@/server/permissions";
import { createTestTenant } from "./helpers";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const signal = () => new AbortController().signal;

let root: string;
let storage: LocalFileStorage;

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "aros-page-images-"));
  storage = new LocalFileStorage(root);
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

async function setup(type = "DIGITAL") {
  // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
  const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
  const product = await createProduct(owner, { name: "Molinillo de café", type, currency: "COP", price: "200000", unitCost: "20000", benefits: "Café recién molido" });
  const offer = await createOffer(owner, { name: "Lanzamiento", productId: product.id, valueProposition: "Café recién molido", customerSegment: "Aficionados", price: "180000", currency: "COP" });
  const approval = await submitOfferForApproval(owner, offer.id);
  await decideApproval(owner, approval.id, { decision: "APPROVED" });
  return { owner, product, offer };
}

const upload = (ctx: TenantContext, productId: string) => addProductImageUpload(ctx, productId, { bytes: JPEG, fileName: "foto.jpg", altText: "Molinillo en la cocina" }, { storage });

describe("referencias a imágenes del producto (puras)", () => {
  it("distingue referencias, URL https y valores no válidos", () => {
    const ref = productImageRef("clabc1234567890");
    expect(productImageId(ref)).toBe("clabc1234567890");
    expect(isPageImage(ref)).toBe(true);
    expect(isPageImage("https://cdn.example.com/a.jpg")).toBe(true);
    expect(isPageImage("http://cdn.example.com/a.jpg")).toBe(false);
    expect(productImageId("producto:../../secreto")).toBeNull();
    const sections = [
      { enabled: true, content: { ...EMPTY_CONTENT, mediaUrl: ref } },
      { enabled: false, content: { ...EMPTY_CONTENT, mediaUrl: productImageRef("cloculta12345") } },
    ];
    expect(referencedProductImageIds(sections)).toEqual(["clabc1234567890"]);
  });

  it("no publica una referencia a una imagen que no es del producto", () => {
    const hero = { type: "HERO" as const, enabled: true, content: { ...EMPTY_CONTENT, title: "Titular", mediaUrl: productImageRef("clajena1234567") } };
    const form = { type: "LEAD_FORM" as const, enabled: true, content: EMPTY_CONTENT };
    const input = { kind: "OPTIN" as const, sections: [hero, form], offer: null, privacyPolicyUrl: "https://x.com/p" };
    expect(publishProblems(input).join()).toMatch(/ya no está en el producto/);
    expect(publishProblems({ ...input, productImageIds: ["clajena1234567"] })).toEqual([]);
  });

  it("la vista traduce la referencia con la ruta que recibe y, sin ruta, no la muestra", () => {
    const sections = [{ id: "h", type: "HERO" as const, content: { ...EMPTY_CONTENT, title: "Titular", mediaUrl: productImageRef("clabc1234567890") } }];
    const withRoute = renderToStaticMarkup(createElement(SalesPageView, { title: "x", offer: null, sections, productImageSrc: (id: string) => `/api/archivos/${id}` }));
    expect(withRoute).toContain('src="/api/archivos/clabc1234567890"');
    const without = renderToStaticMarkup(createElement(SalesPageView, { title: "x", offer: null, sections }));
    expect(without).not.toContain("<img");
  });
});

describe("imágenes del producto en las páginas", () => {
  it("el flujo de IA coloca las imágenes del producto: la principal en la portada y otra en la sección de imagen", async () => {
    const { owner, product } = await setup("PHYSICAL");
    const primary = await upload(owner, product.id);
    await addProductImageUrl(owner, { productId: product.id, url: "https://cdn.example.com/molinillo-2.jpg", altText: "Detalle" });
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("SUCCEEDED");
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow.steps.find((s) => s.key === "design")?.message).toContain("Imágenes del producto colocadas");

    const main = await getSalesPage(owner, flow.salesPageId!);
    expect(main.sections.find((s) => s.type === "HERO")?.content.mediaUrl).toBe(productImageRef(primary.id));
    const image = main.sections.find((s) => s.type === "IMAGE")!;
    expect(image.enabled).toBe(true);
    expect(image.content).toMatchObject({ mediaUrl: "https://cdn.example.com/molinillo-2.jpg", title: "Detalle" });
    // Las imágenes no añaden problemas de publicación propios.
    expect(pagePublishProblems(main).join()).not.toMatch(/imagen/);
    // La página de gracias no lleva imagen en la portada.
    const thanks = await db.salesPage.findFirstOrThrow({ where: { funnelId: main.funnelId, kind: "THANK_YOU" }, include: { sections: true } });
    expect(thanks.sections.every((s) => !(s.content as { mediaUrl?: string | null }).mediaUrl)).toBe(true);
  });

  it("sin imágenes, el flujo deja la portada sin imagen y lo indica", async () => {
    const { owner, product } = await setup("PHYSICAL");
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    await runSalesPageFlowStep(owner, flowId, signal());
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow.steps.find((s) => s.key === "design")?.message).toContain("no tiene imágenes");
    const main = await getSalesPage(owner, flow.salesPageId!);
    expect(main.sections.find((s) => s.type === "HERO")?.content.mediaUrl).toBeNull();
    expect(main.sections.find((s) => s.type === "IMAGE")?.enabled).toBe(false);
  });

  it("una persona elige imágenes del producto de la página, nunca de otro producto", async () => {
    const { owner, product, offer } = await setup();
    const own = await upload(owner, product.id);
    const other = await createProduct(owner, { name: "Otro", type: "DIGITAL", currency: "COP", price: "1000", unitCost: "100" });
    const foreign = await upload(owner, other.id);
    const page = await createSalesPage(owner, { title: "Página", slug: `imagenes-${Date.now()}`, productId: product.id, offerId: offer.id });
    const hero = (await getSalesPage(owner, page.id)).sections.find((s) => s.type === "HERO")!;

    await expect(updateSection(owner, page.id, hero.id, { enabled: "true", title: "Titular", mediaUrl: productImageRef(foreign.id) })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateSection(owner, page.id, hero.id, { enabled: "true", title: "Titular", mediaUrl: "http://inseguro.example/a.jpg" })).rejects.toBeInstanceOf(ValidationError);
    await updateSection(owner, page.id, hero.id, { enabled: "true", title: "Titular", mediaUrl: productImageRef(own.id) });
    expect((await getSalesPage(owner, page.id)).sections.find((s) => s.id === hero.id)?.content.mediaUrl).toBe(productImageRef(own.id));
    await updateSection(owner, page.id, hero.id, { enabled: "true", title: "Titular", mediaUrl: "https://cdn.example.com/portada.jpg" });
    expect((await getSalesPage(owner, page.id)).sections.find((s) => s.id === hero.id)?.content.mediaUrl).toBe("https://cdn.example.com/portada.jpg");
  });

  it("la ruta pública solo sirve imágenes que usa una página publicada", async () => {
    const { owner, product, offer } = await setup();
    const used = await upload(owner, product.id);
    const unused = await upload(owner, product.id);
    const page = await createSalesPage(owner, { title: "Página", slug: `publica-${Date.now()}`, productId: product.id, offerId: offer.id });
    const text: Record<string, Record<string, string>> = {
      HERO: { title: "Café recién molido en casa", body: "Un molinillo práctico.", mediaUrl: productImageRef(used.id) },
      VALUE_PROPOSITION: { title: "Por qué", body: "Muele al momento." },
      BENEFITS: { title: "Beneficios", items: "Más aroma\nMás sabor" },
      PRICING: { title: "Precio", body: "Pago único de 180.000 COP." },
      CTA: { title: "Pide hoy", ctaLabel: "Comprar", ctaUrl: "https://example.com/checkout" },
    };
    for (const s of (await getSalesPage(owner, page.id)).sections) {
      if (text[s.type]) await updateSection(owner, page.id, s.id, { enabled: "true", ...text[s.type] });
    }
    const orgSlug = (await db.organization.findUniqueOrThrow({ where: { id: owner.organizationId } })).slug;
    // En borrador no se sirve sin sesión.
    await expect(getPublishedPageImage(orgSlug, page.slug, used.id, { storage })).rejects.toBeInstanceOf(NotFoundError);

    const { approval } = await requestPublish(owner, page.id);
    await decideApproval(owner, approval!.id, { decision: "APPROVED" });
    const file = await getPublishedPageImage(orgSlug, page.slug, used.id, { storage });
    expect(file.mime).toBe("image/jpeg");
    expect(file.body.byteLength).toBe(JPEG.byteLength);
    // Otra imagen del producto que la página no usa, u otra organización: 404.
    await expect(getPublishedPageImage(orgSlug, page.slug, unused.id, { storage })).rejects.toBeInstanceOf(NotFoundError);
    await expect(getPublishedPageImage("otra-org", page.slug, used.id, { storage })).rejects.toBeInstanceOf(NotFoundError);
  });
});
