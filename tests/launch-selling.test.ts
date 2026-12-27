import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { formatPriceMentions } from "@/lib/format";
import { decideApproval } from "@/server/modules/approvals/service";
import { answerLaunchQuestions, approveLaunch, confirmLaunchEstimates, getCommandCenter, sendMessage, startLaunch } from "@/server/modules/command-center/service";
import { captureLead } from "@/server/modules/funnels/capture";
import { captureOrder } from "@/server/modules/funnels/order-capture";
import { readUtm } from "@/server/modules/funnels/analytics";
import { runNextJob } from "@/server/modules/jobs/service";
import { createOffer, submitOfferForApproval } from "@/server/modules/offers/service";
import { getPublicPrivacyContact } from "@/server/modules/organizations/service";
import { sellingDescription, sellingFacts, sellingPoints } from "@/server/modules/products/selling-facts";
import { createProduct, setSellingTerms } from "@/server/modules/products/service";
import { publishProblems, readContent } from "@/server/modules/sales-pages/content";
import { accentVars, contrast, PREMIUM_PANEL, THEMES } from "@/server/modules/sales-pages/design";
import { getPublishedPage, getSalesPage, updateSection } from "@/server/modules/sales-pages/service";
import { pageEditor } from "@/server/modules/agents/definitions/page-editor";
import { createTestTenant } from "./helpers";

type Ctx = Awaited<ReturnType<typeof createTestTenant>>;
const NO_UTM = readUtm({});
let ipCounter = 0;
const meta = (test = false) => ({ ip: `10.9.0.${++ipCounter}`, test, utm: NO_UTM });
const ORDER = { firstName: "Ana Ruiz", phone: "300 123 4567", city: "Medellín", address: "Calle 10 # 20-30", quantity: "2", consent: "on" };

beforeEach(async () => {
  await db.job.updateMany({ where: { status: { in: ["PENDING", "RUNNING"] } }, data: { status: "CANCELLED" } });
});

async function drain(max = 25) {
  for (let i = 0; i < max && (await runNextJob("prueba")); i += 1);
}

/** Simula que el texto ya es real: quita la marca y los marcadores de plantilla. */
async function humanTexts(ctx: Ctx) {
  for (const section of await db.salesPageSection.findMany({ where: { page: { organizationId: ctx.organizationId } } })) {
    const text = JSON.stringify({ ...(section.content as object), simulated: false }).replace(/\[[^\]"]*[a-záéíóúñ][^\]"]*\](?=[^,}]*")/gi, "texto");
    await db.salesPageSection.update({ where: { id: section.id }, data: { content: JSON.parse(text) } });
  }
}

/** Producto físico con oferta aprobada a 110.900, como uno importado de un proveedor. */
async function setup() {
  const ctx = await createTestTenant();
  const product = await createProduct(ctx, { name: "Intercomunicador BT12B", type: "PHYSICAL", currency: "COP", price: "110900", unitCost: "50000", otherUnitCosts: "5000", shippingCost: "12000", features: "Bluetooth 5.0", benefits: "Habla sin soltar el manubrio" });
  const offer = await createOffer(ctx, { name: "Intercomunicador", productId: product.id, valueProposition: "Habla en ruta", customerSegment: "Motociclistas", price: "110900", currency: "COP" });
  const approval = await submitOfferForApproval(ctx, offer.id);
  if (approval.status === "PENDING") await decideApproval(ctx, approval.id, { decision: "APPROVED" });
  return { ctx, product, offer };
}

async function launch(ctx: Ctx, cashOnDelivery = true) {
  const { workflowId } = await sendMessage(ctx, { message: "Intercomunicador BT12B a 120.000 pesos" });
  const { proposal } = await getCommandCenter(ctx, workflowId);
  await startLaunch(ctx, workflowId, { name: proposal!.name, price: "120.000", cashOnDelivery: String(cashOnDelivery), budgetUsd: "0.50" });
  return { workflowId, proposal: proposal! };
}

describe("datos limpios para vender", () => {
  it("quita el material interno del proveedor sin tocar lo demás", () => {
    expect(sellingDescription("Intercomunicador para casco.\nBatería de 8 horas.\nPOLÍTICA DE GARANTÍAS\nTodo reclamo se hace en 5 días.")).toBe("Intercomunicador para casco.\nBatería de 8 horas.");
    expect(sellingDescription("Suena claro. Despachos de lunes a viernes.")).toBe("Suena claro.");
    expect(sellingPoints(["✅ Manos libres", "DESPACHOS", "Horario: 8 am a 5 pm", "Garantía de 30 días por defecto de fábrica", "Resiste lluvia"])).toEqual(["Manos libres", "Resiste lluvia"]);
    expect(sellingPoints(["Evita el mal uso del cableado", "Reemplazo de baterías sencillo"])).toHaveLength(2);
    expect(sellingFacts({ type: "SERVICE", description: "Atención de lunes a viernes", features: [] }).description).toBe("Atención de lunes a viernes");
  });

  it("da formato solo al precio registrado", () => {
    const nice = (s: string) => formatPriceMentions(s, "120000", "COP").replace(/\s/g, " ");
    expect(nice("Llévalo por 120000 COP hoy")).toBe("Llévalo por $ 120.000 hoy");
    expect(nice("$120.000 y 120.000 COP")).toBe("$ 120.000 y $ 120.000");
    expect(nice("Cuesta 99000 COP o 1120000")).toBe("Cuesta 99000 COP o 1120000");
  });
});

it("tema premium: el acento se lee siempre, también con colores difíciles", () => {
  for (const accent of ["#000000", "#ffffff", "#ffee00", "#1e3a8a", "#ff5a1f", "#808080"]) {
    const dark = accentVars(accent, THEMES.premium);
    const light = accentVars(accent, PREMIUM_PANEL);
    expect(contrast(dark["--accent"], "#0c0c0d")).toBeGreaterThanOrEqual(3);
    expect(contrast(dark["--accent"], dark["--accent-fg"])).toBeGreaterThanOrEqual(4.5);
    for (const key of ["--accent-ink", "--accent-ink-2"] as const) {
      expect(contrast(dark[key], "#0c0c0d")).toBeGreaterThanOrEqual(4.5);
      expect(contrast(light[key], "#f5f5f3")).toBeGreaterThanOrEqual(4.5);
    }
  }
});

describe("lanzar con el precio escrito y contra entrega", () => {
  it("usa el precio de la persona, no el de la ficha, y publica sin enlace de pago", async () => {
    const { ctx, product, offer } = await setup();
    const { workflowId, proposal } = await launch(ctx);
    expect(proposal).toMatchObject({ productId: product.id, price: "120000", currentPrice: "110900" });
    const after = await db.product.findUniqueOrThrow({ where: { id: product.id } });
    expect([after.price.toString(), after.cashOnDelivery]).toEqual(["120000", true]);
    const current = await db.offer.findUniqueOrThrow({ where: { id: offer.id }, include: { currentVersion: true } });
    expect(current.currentVersion!.price.toString()).toBe("120000");

    await drain();
    const view = await getCommandCenter(ctx, workflowId);
    expect(view.status).toBe("WAITING_APPROVAL");
    expect(view.needsPhoto).toBe(true);
    const { page, offer: shown } = view.result!.preview!;
    expect(shown!.price).toBe("120000");
    const types = page.sections.map((s) => s.type);
    expect(types[types.indexOf("PRICING") + 1]).toBe("LEAD_FORM");
    expect(page.sections.filter((s) => s.content.ctaUrl === "#pedido").length).toBeGreaterThan(0);
    expect(view.result!.tech).toMatchObject({ needsCheckout: false, needsPrivacy: true, cashOnDelivery: true });

    // Editar los textos del formulario no lo convierte en uno de captación.
    const form = page.sections.find((s) => s.content.orderForm)!;
    await updateSection(ctx, page.id, form.id, { enabled: "true", title: "Pide el tuyo", body: form.content.body ?? "", ctaLabel: "Pedir", askPhone: "true" });
    expect(readContent((await db.salesPageSection.findUniqueOrThrow({ where: { id: form.id } })).content).orderForm).toBe(true);

    await expect(approveLaunch(ctx, workflowId, {})).rejects.toMatchObject({ fieldErrors: { privacyContactEmail: expect.any(Array) } });
    await humanTexts(ctx);
    await approveLaunch(ctx, workflowId, { privacyContactEmail: "datos@example.com" });
    expect((await getCommandCenter(ctx, workflowId)).status).toBe("COMPLETED");
    const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId } });
    expect(await getPublicPrivacyContact(org.slug)).toMatchObject({ email: "datos@example.com" });
    expect((await getSalesPage(ctx, page.id)).organization.privacyPolicyUrl).toBe(`/p/${org.slug}/politica-de-privacidad`);
  });

  it("solo una persona cambia el precio", async () => {
    const { ctx, product } = await setup();
    await expect(setSellingTerms({ ...ctx, actorType: "AGENT" }, product.id, { price: "1", cashOnDelivery: "true" })).rejects.toThrow("persona");
  });

  it("un botón al formulario sin formulario activo no se publica", () => {
    const content = { ...readContent(null), title: "Precio", ctaLabel: "Pedir", ctaUrl: "#pedido" };
    expect(publishProblems({ sections: [{ type: "PRICING", enabled: true, content }], offer: null }).join()).toContain("formulario de pedido");
  });
});

describe("editor de calidad y ruta hasta vender", () => {
  afterEach(() => vi.restoreAllMocks());
  const copyRuns = (ctx: Ctx) => db.agentRun.count({ where: { organizationId: ctx.organizationId, agentKey: "copywriter" } });

  it("hace reescribir como máximo dos veces, avisa de lo pendiente y conserva el formulario", async () => {
    const { ctx } = await setup();
    const spy = vi.spyOn(pageEditor, "mock").mockReturnValue({ buyerReaction: "Genérica", ready: false, issues: [{ sectionType: "HERO", problem: "Genérico", fix: "Nombra el casco" }], missingFacts: [] });
    const { workflowId } = await launch(ctx);
    await drain();
    const view = await getCommandCenter(ctx, workflowId);
    expect(view.status).toBe("WAITING_APPROVAL");
    expect(view.steps.find((s) => s.key === "quality")!.message).toContain("sugerencias");
    // Por cada página: el texto inicial y dos reescrituras; el editor lee tres veces.
    expect(await copyRuns(ctx)).toBe(spy.mock.calls.length);
    expect(spy.mock.calls.length % 3).toBe(0);
    expect(view.result!.preview!.page.sections.some((s) => s.content.orderForm)).toBe(true);
  });

  it("las respuestas de la persona se guardan en la ficha y llegan al redactor", async () => {
    const { ctx, product } = await setup();
    const spy = vi.spyOn(pageEditor, "mock").mockReturnValue({ buyerReaction: "Bien", ready: true, issues: [], missingFacts: ["¿Cuánto tarda el envío?", "¿Qué trae la caja?", "sin forma de pregunta"] });
    const { workflowId } = await launch(ctx);
    await drain();
    expect((await getCommandCenter(ctx, workflowId)).result!.questions).toEqual(["¿Cuánto tarda el envío?", "¿Qué trae la caja?"]);
    await expect(answerLaunchQuestions(ctx, workflowId, {})).rejects.toThrow("al menos una");
    spy.mockReturnValue({ buyerReaction: "Bien", ready: true, issues: [], missingFacts: [] });
    await answerLaunchQuestions(ctx, workflowId, { answer0: "Despacho en 2 días hábiles" });
    await drain();
    const view = await getCommandCenter(ctx, workflowId);
    expect([view.status, view.result!.questions]).toEqual(["WAITING_APPROVAL", []]);
    const saved = await db.product.findUniqueOrThrow({ where: { id: product.id }, include: { features: { orderBy: { position: "asc" } } } });
    expect(sellingFacts(saved).features[0]).toBe("¿Cuánto tarda el envío? Despacho en 2 días hábiles");
    const last = await db.agentRun.findFirstOrThrow({ where: { organizationId: ctx.organizationId, agentKey: "copywriter" }, orderBy: { startedAt: "desc" } });
    expect(JSON.stringify(last.input)).toContain("2 días hábiles");
  });

  it("si la página está lista no la toca; la ruta dice lo que falta y las estimaciones se confirman", async () => {
    const { ctx } = await setup();
    const { workflowId } = await launch(ctx);
    await drain();
    let { result } = await getCommandCenter(ctx, workflowId);
    const done = () => Object.fromEntries(result!.path.map((s) => [s.key, s.done]));
    expect(done()).toMatchObject({ photo: false, publish: false, "test-order": false, domain: false, ads: false, "first-order": false });
    expect(result!.estimateList.length).toBeGreaterThan(0);
    await expect(confirmLaunchEstimates({ ...ctx, actorType: "AGENT" }, workflowId)).rejects.toThrow();
    await confirmLaunchEstimates(ctx, workflowId);
    ({ result } = await getCommandCenter(ctx, workflowId));
    expect(result!.estimateList).toEqual([]);
    expect(done().estimates).toBe(true);
  });
});

describe("pedido contra entrega desde la página pública", () => {
  async function published() {
    const { ctx } = await setup();
    const { workflowId } = await launch(ctx);
    await drain();
    await humanTexts(ctx);
    await approveLaunch(ctx, workflowId, { privacyContactEmail: "datos@example.com" });
    const pageId = (await getCommandCenter(ctx, workflowId)).result!.preview!.page.id;
    const { slug, organization } = await db.salesPage.findUniqueOrThrow({ where: { id: pageId }, include: { organization: true } });
    const page = (await getPublishedPage(organization.slug, slug))!;
    return { ctx, page, sectionId: page.sections.find((s) => s.content.orderForm)!.id };
  }

  it("registra pedido pendiente con el precio aprobado, contacto, consentimientos y tarea", async () => {
    const { ctx, page, sectionId } = await published();
    const where = { organizationId: ctx.organizationId };
    expect(await captureOrder(page, sectionId, { ...ORDER, consent: undefined }, meta())).toMatchObject({ status: "error", fieldErrors: { consent: expect.any(Array) } });
    expect(await captureOrder(page, sectionId, { ...ORDER, quantity: "500" }, meta())).toMatchObject({ status: "error" });
    expect((await captureOrder(page, sectionId, { ...ORDER, website: "spam" }, meta())).status).toBe("ok");
    expect(await captureLead(page, sectionId, { firstName: "Ana", email: "a@example.com", consent: "on" }, { ...meta(), orgSlug: "x" })).toMatchObject({ status: "error" });
    expect(await db.order.count({ where })).toBe(0);

    expect((await captureOrder(page, sectionId, { ...ORDER, unitPrice: "1", price: "1" }, meta())).status).toBe("ok");
    const order = await db.order.findFirstOrThrow({ where, include: { items: true, contact: { include: { consents: true } }, payments: true } });
    expect(order).toMatchObject({ status: "PENDING", dataOrigin: "REAL", payments: [] });
    expect(order.items[0]).toMatchObject({ quantity: 2 });
    expect([order.items[0]!.unitPrice.toString(), order.items[0]!.unitCost.toString(), order.shippingCost.toString()]).toEqual(["120000", "55000", "12000"]);
    expect(order.notes).toContain("Calle 10 # 20-30");
    expect(order.contact!.consents.map((c) => c.purpose).sort()).toEqual(["DATA_PROCESSING", "SALES_CONTACT"]);
    expect(await db.crmTask.count({ where: { ...where, title: { contains: order.number } } })).toBe(1);

    // Mismo celular: no modifica el contacto y avisa de verificar.
    await captureOrder(page, sectionId, { ...ORDER, firstName: "Otra Persona" }, meta());
    expect(await db.contact.count({ where })).toBe(1);
    expect((await db.contact.findFirstOrThrow({ where })).firstName).toBe("Ana Ruiz");
    expect(await db.order.count({ where: { ...where, notes: { contains: "verifica la identidad" } } })).toBe(1);

    // Prueba: pedido TEST que no se enlaza al contacto real.
    await captureOrder(page, sectionId, ORDER, meta(true));
    expect(await db.order.findFirstOrThrow({ where: { ...where, dataOrigin: "TEST" } })).toMatchObject({ contactId: null, leadId: null });
    // Límite por celular.
    expect(await captureOrder(page, sectionId, ORDER, meta())).toMatchObject({ status: "error" });
  });

  it("dos pedidos a la vez reciben números distintos", async () => {
    const { ctx, page, sectionId } = await published();
    const results = await Promise.all(["3001112233", "3004445566"].map((phone) => captureOrder(page, sectionId, { ...ORDER, phone }, meta())));
    expect(results.map((r) => r.status)).toEqual(["ok", "ok"]);
    const numbers = (await db.order.findMany({ where: { organizationId: ctx.organizationId } })).map((o) => o.number);
    expect(new Set(numbers).size).toBe(2);
  });
});
