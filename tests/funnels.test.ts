import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, PolicyError, ValidationError } from "@/server/errors";
import { decideApproval } from "@/server/modules/approvals/service";
import { carryParams, readUtm, rate, recordPublicEvent } from "@/server/modules/funnels/analytics";
import { captureLead } from "@/server/modules/funnels/capture";
import {
  addFunnelStep,
  createFunnel,
  funnelReadiness,
  funnelStats,
  getFunnel,
  listFunnelCampaigns,
  moveFunnelStep,
  removeFunnelStep,
  requestFunnelPublish,
} from "@/server/modules/funnels/service";
import { cloneAndLaunch, launchFunnel } from "@/server/modules/launch/service";
import { createOffer, submitOfferForApproval } from "@/server/modules/offers/service";
import { createProduct } from "@/server/modules/products/service";
import { hasPlaceholder, publishProblems, videoEmbedUrl, EMPTY_CONTENT, isSafeImageUrl } from "@/server/modules/sales-pages/content";
import { accentForeground, readDesign } from "@/server/modules/sales-pages/design";
import {
  addSection,
  createSalesPage,
  duplicatePage,
  duplicateSection,
  generateWithCopywriter,
  getPublishedPage,
  getSalesPage,
  removeSection,
  requestPublish,
  updatePageDesign,
  updateSection,
} from "@/server/modules/sales-pages/service";
import { FUNNEL_TEMPLATES, funnelTemplatesFor, PAGE_TEMPLATES, pageTemplate, templateSections } from "@/server/modules/sales-pages/templates";
import type { TenantContext } from "@/server/permissions";
import { hitRateLimit } from "@/server/rate-limit";
import { addMember, createTestTenant } from "./helpers";

const NO_UTM = readUtm({});
let ipCounter = 0;
const nextIp = () => `10.0.0.${++ipCounter}`;

async function setup() {
  // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
  const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
  const product = await createProduct(owner, {
    name: "Curso de café", type: "DIGITAL", currency: "COP", price: "200000", unitCost: "20000",
    features: "10 lecciones", benefits: "Café en casa",
  });
  const offer = await createOffer(owner, {
    name: "Lanzamiento", productId: product.id, valueProposition: "Aprende café", customerSegment: "Aficionados", price: "180000", currency: "COP",
  });
  const approval = await submitOfferForApproval(owner, offer.id);
  await decideApproval(owner, approval.id, { decision: "APPROVED" });
  await db.organization.update({ where: { id: owner.organizationId }, data: { privacyPolicyUrl: "https://example.com/privacidad" } });
  const org = await db.organization.findUniqueOrThrow({ where: { id: owner.organizationId }, select: { slug: true } });
  return { owner, product, offer, orgSlug: org.slug };
}

/** Sustituye el texto de plantilla de todas las secciones activas por texto humano válido. */
async function fillAll(ctx: TenantContext, pageId: string) {
  const page = await getSalesPage(ctx, pageId);
  for (const s of page.sections.filter((x) => x.enabled)) {
    const c = s.content;
    await updateSection(ctx, pageId, s.id, {
      enabled: "true",
      title: c.title ? `Título ${s.type}` : s.type === "HERO" ? "Titular" : "",
      body: c.body ? "Texto escrito por una persona." : "",
      items: s.type === "FAQ" ? "¿Cuánto dura? | Diez lecciones." : c.items.length ? "Punto uno\nPunto dos" : "",
      ctaLabel: c.ctaLabel ? "Continuar" : "",
      ctaUrl: c.ctaUrl ?? (s.type === "CTA" ? "https://example.com/pago" : ""),
      askPhone: c.askPhone ? "true" : "",
      marketingOptIn: c.marketingOptIn ? "true" : "",
    });
  }
}

async function publish(ctx: TenantContext, pageId: string) {
  const { approval } = await requestPublish(ctx, pageId);
  if (approval) await decideApproval(ctx, approval.id, { decision: "APPROVED" });
}

async function publishedFunnel(template = "captacion-gracias") {
  const base = await setup();
  const funnel = await createFunnel(base.owner, {
    name: "Embudo café", productId: base.product.id, offerId: base.offer.id, template, slugBase: `cafe-${Date.now()}`,
  });
  const detail = await getFunnel(base.owner, funnel.id);
  for (const p of detail.pages) {
    await fillAll(base.owner, p.id);
    await publish(base.owner, p.id);
  }
  const pages = (await getFunnel(base.owner, funnel.id)).pages;
  return { ...base, funnel, pages };
}

describe("reglas puras de páginas", () => {
  it("valida imágenes, videos y texto de plantilla", () => {
    expect(isSafeImageUrl("https://cdn.example.com/a.png")).toBe(true);
    expect(isSafeImageUrl("http://cdn.example.com/a.png")).toBe(false);
    expect(isSafeImageUrl("https://x.com/a\".png")).toBe(false);
    expect(videoEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(videoEmbedUrl("https://youtu.be/dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(videoEmbedUrl("https://vimeo.com/123456")).toBe("https://player.vimeo.com/video/123456");
    expect(videoEmbedUrl("https://evil.example/embed/x")).toBeNull();
    expect(videoEmbedUrl("http://youtube.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(hasPlaceholder("[Escribe aquí]")).toBe(true);
    expect(hasPlaceholder("Precio final")).toBe(false);
  });

  it("exige formulario y política de privacidad en captación, y paso siguiente para #siguiente", () => {
    const hero = { type: "HERO" as const, enabled: true, content: { ...EMPTY_CONTENT, title: "Hola" } };
    const form = { type: "LEAD_FORM" as const, enabled: true, content: { ...EMPTY_CONTENT, title: "Regístrate", ctaLabel: "Enviar" } };
    expect(publishProblems({ kind: "OPTIN", sections: [hero], offer: null }).join()).toMatch(/formulario/);
    expect(publishProblems({ kind: "OPTIN", sections: [hero, form], offer: null }).join()).toMatch(/política de privacidad/);
    expect(publishProblems({ kind: "OPTIN", sections: [hero, form], offer: null, privacyPolicyUrl: "https://x.com/p" })).toEqual([]);
    const next = { type: "CTA" as const, enabled: true, content: { ...EMPTY_CONTENT, title: "Sigue", ctaLabel: "Ir", ctaUrl: "#siguiente" } };
    expect(publishProblems({ kind: "THANK_YOU", sections: [hero, next], offer: null }).join()).toMatch(/paso posterior/);
    expect(publishProblems({ kind: "THANK_YOU", sections: [hero, next], offer: null, hasNextStep: true })).toEqual([]);
  });

  it("plantillas: claves únicas, pasos válidos y #siguiente solo en agradecimiento intermedio", () => {
    expect(new Set(PAGE_TEMPLATES.map((t) => t.key)).size).toBe(PAGE_TEMPLATES.length);
    for (const f of FUNNEL_TEMPLATES) for (const step of f.steps) expect(PAGE_TEMPLATES.some((t) => t.key === step.template)).toBe(true);
    const thanks = pageTemplate("gracias");
    const middle = templateSections(thanks, { inFunnel: true, isLastStep: false });
    expect(middle.find((s) => s.type === "CTA")!.content.ctaUrl).toBe("#siguiente");
    const last = templateSections(thanks, { inFunnel: true, isLastStep: true });
    expect(last.find((s) => s.type === "CTA")!.content.ctaUrl).toBeNull();
    expect(pageTemplate("no-existe").key).toBe("en-blanco");
  });

  it("diseño: valores no válidos vuelven al defecto y el texto del acento es legible", () => {
    const d = readDesign({ theme: "inventado", accent: "rojo" });
    expect(d).toEqual(readDesign({}));
    expect(accentForeground("#ffffff")).toBe("#0f172a");
    expect(accentForeground("#000000")).toBe("#ffffff");
    expect(accentForeground("#4f46e5")).toBe("#ffffff");
  });

  it("UTM y tasas", () => {
    const utm = readUtm({ utm_source: "Facebook", utm_campaign: "lanza<script>" });
    expect(utm.utmSource).toBe("facebook");
    expect(utm.utmCampaign).toBeNull();
    expect(carryParams(utm, true)).toBe("?utm_source=facebook&prueba=1");
    expect(carryParams(NO_UTM, false)).toBe("");
    expect(rate(1, 3)).toBe(33.3);
    expect(rate(5, 0)).toBeNull();
  });
});

describe("límite de solicitudes", () => {
  it("bloquea al superar el límite y se reinicia al caducar la ventana", async () => {
    const scope = `prueba-${Date.now()}`;
    const t0 = new Date("2026-01-01T00:00:00Z");
    for (let i = 0; i < 2; i++) expect((await hitRateLimit({ scope, subject: "1.2.3.4", limit: 2, windowSeconds: 60 }, t0)).allowed).toBe(true);
    expect((await hitRateLimit({ scope, subject: "1.2.3.4", limit: 2, windowSeconds: 60 }, t0)).allowed).toBe(false);
    expect((await hitRateLimit({ scope, subject: "5.6.7.8", limit: 2, windowSeconds: 60 }, t0)).allowed).toBe(true);
    const later = new Date(t0.getTime() + 61_000);
    expect((await hitRateLimit({ scope, subject: "1.2.3.4", limit: 2, windowSeconds: 60 }, later)).count).toBe(1);
    const stored = await db.rateLimitBucket.findMany({ where: { key: { startsWith: scope } } });
    expect(stored.every((b) => !b.key.includes("1.2.3.4"))).toBe(true);
  });
});

describe("embudos", () => {
  it("crea las páginas de la plantilla en borrador, enlazadas y en orden", async () => {
    const { owner, product, offer } = await setup();
    const slugBase = `curso-${Date.now()}`;
    const funnel = await createFunnel(owner, { name: "Lanzamiento", productId: product.id, offerId: offer.id, template: "captacion-venta-gracias", slugBase });
    const detail = await getFunnel(owner, funnel.id);
    expect(detail.pages.map((p) => [p.slug, p.kind, p.status, p.funnelStep])).toEqual([
      [`${slugBase}-registro`, "OPTIN", "DRAFT", 0],
      [`${slugBase}-oferta`, "SALES", "DRAFT", 1],
      [`${slugBase}-gracias`, "THANK_YOU", "DRAFT", 2],
    ]);
    await expect(createFunnel(owner, { name: "Otro", productId: product.id, template: "captacion-gracias", slugBase })).rejects.toBeInstanceOf(ValidationError);
    await expect(createFunnel(owner, { name: "Otro", productId: product.id, template: "inventada", slugBase: "otra" })).rejects.toBeInstanceOf(ValidationError);
    const viewer = await addMember(owner, "VIEWER");
    await expect(createFunnel(viewer, { name: "X", productId: product.id, template: "captacion-gracias", slugBase: "x" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("añade, mueve y quita pasos; una página no puede estar en dos embudos", async () => {
    const { owner, product, offer } = await setup();
    const a = await createFunnel(owner, { name: "A", productId: product.id, template: "captacion-gracias", slugBase: `a-${Date.now()}` });
    const b = await createFunnel(owner, { name: "B", productId: product.id, template: "captacion-gracias", slugBase: `b-${Date.now()}` });
    const loose = await createSalesPage(owner, { title: "Suelta", slug: `suelta-${Date.now()}`, productId: product.id, offerId: offer.id });
    await addFunnelStep(owner, a.id, { pageId: loose.id });
    await expect(addFunnelStep(owner, b.id, { pageId: loose.id })).rejects.toBeInstanceOf(PolicyError);

    let pages = (await getFunnel(owner, a.id)).pages;
    expect(pages.at(-1)!.id).toBe(loose.id);
    await moveFunnelStep(owner, a.id, loose.id, "up");
    pages = (await getFunnel(owner, a.id)).pages;
    expect(pages.map((p) => p.funnelStep)).toEqual([0, 1, 2]);
    expect(pages[1]!.id).toBe(loose.id);

    await removeFunnelStep(owner, a.id, pages[0]!.id);
    pages = (await getFunnel(owner, a.id)).pages;
    expect(pages.map((p) => p.funnelStep)).toEqual([0, 1]);
    expect(pages[0]!.id).toBe(loose.id);
    await expect(addFunnelStep(owner, a.id, { pageId: loose.id })).rejects.toThrow(/ya está en este embudo/);
  });

  it("la página pública conoce el siguiente paso publicado", async () => {
    const { orgSlug, pages } = await publishedFunnel();
    const first = await getPublishedPage(orgSlug, pages[0]!.slug);
    expect(first?.nextStepPath).toBe(`/p/${orgSlug}/${pages[1]!.slug}`);
    expect(first?.funnelId).not.toBeNull();
    const last = await getPublishedPage(orgSlug, pages[1]!.slug);
    expect(last?.nextStepPath).toBeNull();
  });
});

describe("captación de prospectos", () => {
  async function optin() {
    const f = await publishedFunnel();
    const page = (await getPublishedPage(f.orgSlug, f.pages[0]!.slug))!;
    const form = page.sections.find((s) => s.type === "LEAD_FORM")!;
    return { ...f, page, formId: form.id };
  }
  const meta = (orgSlug: string, test = false) => ({ ip: nextIp(), test, utm: NO_UTM, orgSlug });

  it("crea contacto, consentimientos, prospecto y tarea, y redirige al siguiente paso", async () => {
    const { owner, page, formId, orgSlug, pages } = await optin();
    const email = `ana-${Date.now()}@example.com`;
    const result = await captureLead(page, formId, { firstName: "Ana", email, consent: "on" }, meta(orgSlug));
    expect(result).toEqual({ status: "ok", redirectTo: `/p/${orgSlug}/${pages[1]!.slug}` });
    const contact = await db.contact.findFirstOrThrow({ where: { organizationId: owner.organizationId, emailNormalized: email }, include: { consents: true } });
    expect(contact.dataOrigin).toBe("REAL");
    expect(contact.consents.map((c) => c.purpose).sort()).toEqual(["DATA_PROCESSING", "SALES_CONTACT"]);
    expect(contact.consents[0]!.source).toMatch(/sin verificar/);
    expect(await db.lead.count({ where: { contactId: contact.id } })).toBe(1);
    expect(await db.crmTask.count({ where: { contactId: contact.id } })).toBe(1);
    expect(await db.analyticsEvent.count({ where: { salesPageId: page.id, type: "lead_submit" } })).toBe(1);
  });

  it("sin consentimiento devuelve error; el campo trampa responde éxito sin guardar", async () => {
    const { owner, page, formId, orgSlug } = await optin();
    const bad = await captureLead(page, formId, { firstName: "Ana", email: "ana@example.com" }, meta(orgSlug));
    expect(bad.status).toBe("error");
    if (bad.status === "error") expect(bad.fieldErrors?.consent).toBeDefined();
    const bot = await captureLead(page, formId, { firstName: "Bot", email: "bot@example.com", consent: "on", website: "spam" }, meta(orgSlug));
    expect(bot.status).toBe("ok");
    expect(await db.contact.count({ where: { organizationId: owner.organizationId } })).toBe(0);
  });

  it("un contacto existente no se modifica ni recibe consentimientos; se crea una tarea de verificación", async () => {
    const { owner, page, formId, orgSlug } = await optin();
    const contact = await db.contact.create({
      data: { organizationId: owner.organizationId, firstName: "Original", email: "existe@example.com", emailNormalized: "existe@example.com", source: "MANUAL" },
    });
    const result = await captureLead(page, formId, { firstName: "Impostor", email: "Existe@Example.com", consent: "on", marketing: "on" }, meta(orgSlug));
    expect(result.status).toBe("ok");
    const after = await db.contact.findUniqueOrThrow({ where: { id: contact.id }, include: { consents: true } });
    expect(after.firstName).toBe("Original");
    expect(after.consents).toHaveLength(0);
    const task = await db.crmTask.findFirstOrThrow({ where: { contactId: contact.id } });
    expect(task.title).toMatch(/verifica/);
  });

  it("en modo prueba marca los datos como TEST y no toca contactos existentes", async () => {
    const { owner, page, formId, orgSlug } = await optin();
    const result = await captureLead(page, formId, { firstName: "Test", email: "nuevo-test@example.com", consent: "on" }, meta(orgSlug, true));
    expect(result.status === "ok" && result.redirectTo).toMatch(/\?prueba=1$/);
    const contact = await db.contact.findFirstOrThrow({ where: { organizationId: owner.organizationId, emailNormalized: "nuevo-test@example.com" } });
    expect(contact.dataOrigin).toBe("TEST");
    const existing = await db.contact.create({
      data: { organizationId: owner.organizationId, firstName: "Real", email: "real@example.com", emailNormalized: "real@example.com", source: "MANUAL" },
    });
    await captureLead(page, formId, { firstName: "Test", email: "real@example.com", consent: "on" }, meta(orgSlug, true));
    expect(await db.crmTask.count({ where: { contactId: existing.id } })).toBe(0);
    expect(await db.analyticsEvent.count({ where: { salesPageId: page.id, dataOrigin: "TEST" } })).toBe(2);
  });

  it("limita los envíos por email", async () => {
    const { page, formId, orgSlug } = await optin();
    const send = () => captureLead(page, formId, { firstName: "Ana", email: "limite@example.com", consent: "on" }, meta(orgSlug));
    for (let i = 0; i < 3; i++) expect((await send()).status).toBe("ok");
    expect((await send()).status).toBe("error");
  });

  it("las métricas del embudo separan datos REAL y TEST", async () => {
    const { owner, funnel, pages, page } = await optin();
    const base = { organizationId: owner.organizationId, funnelId: funnel.id, utm: NO_UTM };
    for (let i = 0; i < 4; i++) await recordPublicEvent({ ...base, salesPageId: pages[0]!.id, type: "page_view", origin: "REAL", ip: nextIp() });
    await recordPublicEvent({ ...base, salesPageId: pages[1]!.id, type: "page_view", origin: "REAL", ip: nextIp() });
    await recordPublicEvent({ ...base, salesPageId: pages[0]!.id, type: "page_view", origin: "TEST", ip: nextIp() });
    await recordPublicEvent({ ...base, salesPageId: page.id, type: "lead_submit", origin: "REAL", ip: nextIp() });
    const detail = await getFunnel(owner, funnel.id);
    const real = await funnelStats(owner, detail, { from: null, to: null, origin: "REAL" });
    expect(real.steps.map((s) => s.views)).toEqual([4, 1]);
    expect(real.steps[0]!.leadRate).toBe(25);
    expect(real.steps[1]!.fromPrevious).toBe(25);
    expect(real.totals.overall).toBe(25);
    const test = await funnelStats(owner, detail, { from: null, to: null, origin: "TEST" });
    expect(test.steps.map((s) => s.views)).toEqual([1, 0]);
  });
});

describe("edición de secciones y páginas", () => {
  it("añade, duplica y quita secciones; duplica la página y guarda el diseño", async () => {
    const { owner, product, offer } = await setup();
    const page = await createSalesPage(owner, { title: "Base", slug: `base-${Date.now()}`, productId: product.id, offerId: offer.id });
    const before = (await getSalesPage(owner, page.id)).sections.length;
    await addSection(owner, page.id, { type: "STEPS" });
    let detail = await getSalesPage(owner, page.id);
    expect(detail.sections).toHaveLength(before + 1);
    const hero = detail.sections.find((s) => s.type === "HERO")!;
    await updateSection(owner, page.id, hero.id, { enabled: "true", title: "Titular original" });
    await duplicateSection(owner, page.id, hero.id);
    detail = await getSalesPage(owner, page.id);
    expect(detail.sections.filter((s) => s.content.title === "Titular original")).toHaveLength(2);
    expect(detail.sections.map((s) => s.position)).toEqual(detail.sections.map((_, i) => i));
    await removeSection(owner, page.id, detail.sections.at(-1)!.id);
    expect((await getSalesPage(owner, page.id)).sections).toHaveLength(before + 1);

    await updatePageDesign(owner, page.id, { theme: "oscuro", accent: "#ff0000", font: "serif", width: "ancho" });
    expect((await getSalesPage(owner, page.id)).design).toMatchObject({ theme: "oscuro", accent: "#ff0000" });
    await expect(updatePageDesign(owner, page.id, { theme: "oscuro", accent: "rojo", font: "serif", width: "ancho" })).rejects.toBeInstanceOf(ValidationError);

    const copy = await duplicatePage(owner, page.id);
    const copyDetail = await getSalesPage(owner, copy.id);
    expect(copyDetail.status).toBe("DRAFT");
    expect(copyDetail.slug).not.toBe(page.slug);
    expect(copyDetail.sections).toHaveLength(before + 1);
    expect(copyDetail.funnel).toBeNull();
  });
});

describe("copywriter en páginas de embudo", () => {
  it("en captación sin oferta redacta listas y botones, no toca enlaces ni secciones de oferta", async () => {
    const { owner, product } = await setup();
    const page = await createSalesPage(owner, { title: "Guía", slug: `guia-${Date.now()}`, productId: product.id, template: "captacion" });
    const before = await getSalesPage(owner, page.id);
    expect(before.kind).toBe("OPTIN");
    const pricing = await addSection(owner, page.id, { type: "PRICING" }).then(() => getSalesPage(owner, page.id)).then((d) => d.sections.find((s) => s.type === "PRICING")!);
    await updateSection(owner, page.id, pricing.id, { enabled: "true", title: "Precio escrito a mano" });
    const form = before.sections.find((s) => s.type === "LEAD_FORM")!;
    await updateSection(owner, page.id, form.id, { enabled: "true", title: "Recíbelo", ctaLabel: "Enviar", ctaUrl: "/gracias" });

    const result = await generateWithCopywriter(owner, page.id);
    expect(result.status).toBe("SUCCEEDED");
    const after = await getSalesPage(owner, page.id);
    const benefits = after.sections.find((s) => s.type === "BENEFITS")!;
    expect(benefits.content.items.length).toBeGreaterThan(0);
    expect(benefits.content.items.some((i) => i.includes("["))).toBe(false);
    const newForm = after.sections.find((s) => s.id === form.id)!;
    expect(newForm.content.ctaLabel).toBe("Quiero recibirlo");
    expect(newForm.content.ctaUrl).toBe("/gracias");
    expect(after.sections.find((s) => s.id === pricing.id)!.content.title).toBe("Precio escrito a mano");
    // Simulado: no se puede publicar hasta que una persona lo reescriba.
    await expect(requestPublish(owner, page.id)).rejects.toThrow(/simulado/);
  });

  it("una página de venta sin oferta aprobada no se redacta", async () => {
    const { owner, product } = await setup();
    const page = await createSalesPage(owner, { title: "Venta", slug: `venta-${Date.now()}`, productId: product.id });
    await expect(generateWithCopywriter(owner, page.id)).rejects.toBeInstanceOf(PolicyError);
  });
});

describe("lanzamiento de productos", () => {
  it("recomienda plantillas según el tipo de producto y aplica el enlace de pago solo a la venta", () => {
    expect(funnelTemplatesFor("PHYSICAL")[0]).toMatchObject({ template: { key: "producto-fisico-gracias" }, recommended: true });
    expect(funnelTemplatesFor("SERVICE")[0]!.template.productTypes).toContain("SERVICE");
    expect(funnelTemplatesFor(null).every((t) => !t.recommended)).toBe(true);
    expect(funnelTemplatesFor("DIGITAL")).toHaveLength(FUNNEL_TEMPLATES.length);
    for (const f of FUNNEL_TEMPLATES) expect(f.productTypes.length).toBeGreaterThan(0);

    const url = "https://pagos.example.com/checkout/1";
    const sales = templateSections(pageTemplate("producto-fisico"), { inFunnel: true, isLastStep: false, checkoutUrl: url });
    expect(sales.find((s) => s.type === "CTA")!.content.ctaUrl).toBe(url);
    expect(sales.find((s) => s.type === "HERO")!.content.ctaUrl).toBe(url);
    expect(sales.find((s) => s.type === "PRICING")!.content).toMatchObject({ ctaUrl: url, ctaLabel: expect.stringMatching(/^\[/) });
    const thanks = templateSections(pageTemplate("gracias"), { inFunnel: true, isLastStep: true, checkoutUrl: url });
    expect(thanks.some((s) => s.content.ctaUrl === url)).toBe(false);
    const service = templateSections(pageTemplate("servicio-solicitud"), { inFunnel: true, isLastStep: false, checkoutUrl: url });
    expect(service.some((s) => s.content.ctaUrl === url)).toBe(false);
    expect(service.find((s) => s.type === "LEAD_FORM")!.content.askPhone).toBe(true);
  });

  it("solo acepta enlaces de pago https", async () => {
    const { owner, product, offer } = await setup();
    const base = { name: "Taza", productId: product.id, offerId: offer.id, template: "producto-fisico-gracias" };
    await expect(createFunnel(owner, { ...base, slugBase: `taza-${Date.now()}`, checkoutUrl: "http://pagos.example.com" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createFunnel(owner, { ...base, slugBase: `taza-${Date.now()}`, checkoutUrl: "javascript:alert(1)" })).rejects.toBeInstanceOf(ValidationError);
    const funnel = await createFunnel(owner, { ...base, slugBase: `taza-${Date.now()}`, checkoutUrl: "https://wa.me/573000000000" });
    const sales = await getSalesPage(owner, (await getFunnel(owner, funnel.id)).pages[0]!.id);
    expect(sales.sections.find((s) => s.type === "CTA")!.content.ctaUrl).toBe("https://wa.me/573000000000");
  });

  it("crea embudo, campaña en borrador y redacción en cola sin dejar nada a medias", async () => {
    const { owner, product, offer } = await setup();
    const viewer = await addMember(owner, "VIEWER");
    const slugBase = `lanz-${Date.now()}`;
    const input = { name: "Lanzamiento", productId: product.id, template: "captacion-venta-gracias", slugBase };
    await expect(launchFunnel(viewer, input)).rejects.toBeInstanceOf(ForbiddenError);

    // Sin audiencia (ni en el producto ni en una oferta) la campaña no es válida y no se crea nada.
    await expect(launchFunnel(owner, { ...input, campaignChannel: "META" })).rejects.toBeInstanceOf(ValidationError);
    expect(await db.funnel.count({ where: { organizationId: owner.organizationId } })).toBe(0);

    // Con oferta, la audiencia sale de su segmento.
    const result = await launchFunnel(owner, { ...input, offerId: offer.id, campaignChannel: "META", copywrite: "true", tone: "cercano" });
    const funnel = await getFunnel(owner, result.funnelId);
    expect(funnel.pages.map((p) => p.status)).toEqual(["DRAFT", "DRAFT", "DRAFT"]);
    const campaign = await db.campaign.findUniqueOrThrow({ where: { id: result.campaignId! } });
    expect(campaign).toMatchObject({ status: "DRAFT", audience: "Aficionados", salesPageId: funnel.pages[0]!.id, utmSource: "meta", utmCampaign: "lanzamiento" });
    expect(campaign.budget).toBeNull();
    expect(await listFunnelCampaigns(owner, funnel.pages.map((p) => p.id))).toHaveLength(1);
    const job = await db.job.findUniqueOrThrow({ where: { id: result.jobId! } });
    expect(job).toMatchObject({ type: "funnel.copywrite", status: "PENDING", payload: { funnelId: result.funnelId, tone: "cercano" } });
    await db.job.update({ where: { id: job.id }, data: { status: "CANCELLED" } });

    // Sin campaña ni IA solo crea el embudo.
    const plain = await launchFunnel(owner, { ...input, slugBase: `${slugBase}-b`, copywrite: "false", campaignChannel: "" });
    expect(plain).toMatchObject({ campaignId: null, jobId: null });
  });

  it("muestra qué falta y solicita la publicación de las páginas listas, respetando la aprobación", async () => {
    const { owner, product, offer } = await setup();
    const funnel = await createFunnel(owner, { name: "Café", productId: product.id, offerId: offer.id, template: "captacion-gracias", slugBase: `pub-${Date.now()}` });
    const pages = (await getFunnel(owner, funnel.id)).pages;
    const before = await funnelReadiness(owner, funnel.id);
    expect(before.ready).toBe(0);
    expect(before.pages.every((p) => p.problems.some((x) => /plantilla/.test(x)))).toBe(true);

    await fillAll(owner, pages[0]!.id);
    const ready = await funnelReadiness(owner, funnel.id);
    expect(ready.ready).toBe(1);

    // La organización exige aprobación: la página queda pendiente, no publicada.
    expect(await requestFunnelPublish(owner, funnel.id)).toEqual({ published: 0, pending: 1, blocked: 1 });
    expect((await getSalesPage(owner, pages[0]!.id)).status).toBe("PENDING_APPROVAL");
    expect((await getSalesPage(owner, pages[1]!.id)).status).toBe("DRAFT");

    await db.organization.update({ where: { id: owner.organizationId }, data: { requireApprovalToPublish: false } });
    await fillAll(owner, pages[1]!.id);
    expect(await requestFunnelPublish(owner, funnel.id)).toEqual({ published: 1, pending: 0, blocked: 0 });
    expect((await getSalesPage(owner, pages[1]!.id)).status).toBe("PUBLISHED");
  });

  it("duplica un embudo para el mismo u otro producto sin reutilizar enlaces ni imágenes ajenos", async () => {
    const { owner, product, offer } = await setup();
    const viewer = await addMember(owner, "VIEWER");
    const stamp = Date.now();
    const source = await createFunnel(owner, { name: "Café", productId: product.id, offerId: offer.id, template: "captacion-venta-gracias", slugBase: `orig-${stamp}`, checkoutUrl: "https://pagos.example.com/cafe" });
    const sourcePages = (await getFunnel(owner, source.id)).pages;
    for (const p of sourcePages) await fillAll(owner, p.id);
    // La portada de captación lleva al siguiente paso: ese enlace interno se conserva siempre.
    const hero = (await getSalesPage(owner, sourcePages[0]!.id)).sections.find((s) => s.type === "HERO")!;
    await db.salesPageSection.update({ where: { id: hero.id }, data: { content: { ...hero.content, ctaLabel: "Seguir", ctaUrl: "#siguiente" } } });
    await expect(cloneAndLaunch(viewer, source.id, { name: "X", productId: product.id, slugBase: `v-${stamp}` })).rejects.toBeInstanceOf(ForbiddenError);

    // Mismo producto: se conserva todo, con direcciones nuevas y los mismos sufijos.
    const same = await cloneAndLaunch(owner, source.id, { name: "Café 2", productId: product.id, offerId: offer.id, slugBase: `copia-${stamp}` });
    expect(same).toMatchObject({ otherProduct: false, jobId: null });
    const samePages = (await getFunnel(owner, same.funnelId)).pages;
    expect(samePages.map((p) => p.slug)).toEqual(["registro", "oferta", "gracias"].map((s) => `copia-${stamp}-${s}`));
    expect(samePages.every((p) => p.status === "DRAFT")).toBe(true);
    const sameSales = await getSalesPage(owner, samePages[1]!.id);
    expect(sameSales.sections.find((s) => s.type === "CTA")!.content.ctaUrl).toBe("https://pagos.example.com/cafe");
    expect((await funnelReadiness(owner, same.funnelId)).pages.flatMap((p) => p.problems).some((x) => /otro producto/.test(x))).toBe(false);
    await expect(cloneAndLaunch(owner, source.id, { name: "Café 3", productId: product.id, slugBase: `copia-${stamp}` })).rejects.toBeInstanceOf(ValidationError);

    // Otro producto: sin el enlace de pago ni la oferta del original, y con los textos para revisar.
    const other = await createProduct(owner, { name: "Molinillo", type: "PHYSICAL", currency: "COP", price: "90000", unitCost: "40000" });
    await expect(cloneAndLaunch(owner, source.id, { name: "Molinillo", productId: other.id, offerId: offer.id, slugBase: `mol-${stamp}` })).rejects.toBeInstanceOf(ValidationError);
    const moved = await cloneAndLaunch(owner, source.id, { name: "Molinillo", productId: other.id, slugBase: `mol-${stamp}`, copywrite: "true" });
    expect(moved.otherProduct).toBe(true);
    expect(await db.job.findUniqueOrThrow({ where: { id: moved.jobId! } })).toMatchObject({ type: "funnel.copywrite", status: "PENDING" });
    await db.job.update({ where: { id: moved.jobId! }, data: { status: "CANCELLED" } });
    const movedPages = (await getFunnel(owner, moved.funnelId)).pages;
    const optin = await getSalesPage(owner, movedPages[0]!.id);
    expect(optin.productId).toBe(other.id);
    expect(optin.offerId).toBeNull();
    expect(optin.sections.find((s) => s.type === "HERO")!.content.ctaUrl).toBe("#siguiente");
    const sales = await getSalesPage(owner, movedPages[1]!.id);
    expect(sales.sections.every((s) => !s.content.ctaUrl?.startsWith("https://pagos.example.com"))).toBe(true);
    expect(sales.sections.every((s) => !s.content.mediaUrl)).toBe(true);
    const readiness = await funnelReadiness(owner, moved.funnelId);
    expect(readiness.ready).toBe(0);
    expect(readiness.pages[0]!.problems.some((x) => /otro producto/.test(x))).toBe(true);
    // Una persona revisa y guarda: la marca desaparece.
    await fillAll(owner, movedPages[0]!.id);
    expect((await funnelReadiness(owner, moved.funnelId)).pages[0]!.problems.some((x) => /otro producto/.test(x))).toBe(false);

    // Con enlace de pago nuevo, los botones de compra lo usan.
    const paid = await cloneAndLaunch(owner, source.id, { name: "Molinillo B", productId: other.id, slugBase: `molb-${stamp}`, checkoutUrl: "https://wa.me/570000000000" });
    const paidSales = await getSalesPage(owner, (await getFunnel(owner, paid.funnelId)).pages[1]!.id);
    expect(paidSales.sections.find((s) => s.type === "CTA")!.content.ctaUrl).toBe("https://wa.me/570000000000");
  });
});
