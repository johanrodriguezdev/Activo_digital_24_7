import { describe, expect, it } from "vitest";
import { bulkInput, bulkMessage } from "@/server/actions";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError, ValidationError } from "@/server/errors";
import { decideApproval } from "@/server/modules/approvals/service";
import {
  bulkCampaigns,
  campaignDeletionState,
  campaignResults,
  changeCampaignStatus,
  createCampaign,
  createVariant,
  deleteCampaign,
  generateVariants,
  getCampaign,
  listCampaigns,
  recordVariantResults,
  setVariantStatus,
  trackingUrl,
  updateCampaign,
  updateVariant,
  utmSlug,
} from "@/server/modules/campaigns/service";
import { createExpense } from "@/server/modules/finance/expenses";
import { createOrder } from "@/server/modules/finance/orders";
import { createOffer, submitOfferForApproval } from "@/server/modules/offers/service";
import { createProduct } from "@/server/modules/products/service";
import type { TenantContext } from "@/server/permissions";
import { addMember, createTestTenant } from "./helpers";

async function setup() {
  // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
  const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
  const product = await createProduct(owner, { name: "Curso", type: "DIGITAL", currency: "COP", price: "200000", unitCost: "20000" });
  const offer = await createOffer(owner, { name: "Lanzamiento", productId: product.id, valueProposition: "Aprende", customerSegment: "Aficionados", price: "180000", currency: "COP" });
  return { owner, product, offer };
}

async function approveOffer(owner: TenantContext, offerId: string) {
  const approval = await submitOfferForApproval(owner, offerId);
  await decideApproval(owner, approval.id, { decision: "APPROVED" });
}

const baseCampaign = { name: "Lanzamiento Navidad 2026", objective: "20 ventas", audience: "Aficionados al café", channel: "META" };

describe("campañas", () => {
  it("genera UTM por defecto, valida los manuales y vincula producto por la oferta", async () => {
    const { owner, product, offer } = await setup();
    expect(utmSlug("Lanzamiento Café — Ñandú!")).toBe("lanzamiento-cafe-nandu");

    const campaign = await createCampaign(owner, { ...baseCampaign, offerId: offer.id, budget: "500000" });
    expect(campaign).toMatchObject({ status: "DRAFT", utmSource: "meta", utmMedium: "paid_social", utmCampaign: "lanzamiento-navidad-2026", productId: product.id, currency: "COP" });

    const custom = await createCampaign(owner, { ...baseCampaign, channel: "EMAIL", utmSource: " Boletin ", utmCampaign: "nov_2026" });
    expect(custom).toMatchObject({ utmSource: "boletin", utmMedium: "email", utmCampaign: "nov_2026" });

    await expect(createCampaign(owner, { ...baseCampaign, utmSource: "con espacios" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createCampaign(owner, { ...baseCampaign, channel: "" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createCampaign(owner, { ...baseCampaign, startAt: "2026-12-10", endAt: "2026-12-01" })).rejects.toBeInstanceOf(ValidationError);

    const other = await createProduct(owner, { name: "Otro", type: "DIGITAL", currency: "COP", price: "1", unitCost: "0" });
    await expect(createCampaign(owner, { ...baseCampaign, offerId: offer.id, productId: other.id })).rejects.toBeInstanceOf(ValidationError);
  });

  it("solo se activa con una variante aprobada y por una persona", async () => {
    const { owner } = await setup();
    const campaign = await createCampaign(owner, baseCampaign);
    await expect(changeCampaignStatus(owner, campaign.id, "ACTIVE")).rejects.toBeInstanceOf(PolicyError);
    await expect(changeCampaignStatus(owner, campaign.id, "PAUSED")).rejects.toBeInstanceOf(PolicyError);

    const variant = await createVariant(owner, campaign.id, { kind: "AD", label: "A — beneficio", body: "Aprende a preparar café." });
    const agent: TenantContext = { ...owner, actorType: "AGENT" };
    await expect(setVariantStatus(agent, campaign.id, variant.id, "APPROVED")).rejects.toBeInstanceOf(ForbiddenError);
    await setVariantStatus(owner, campaign.id, variant.id, "APPROVED");
    await expect(updateVariant(owner, campaign.id, variant.id, { kind: "AD", label: "x", body: "y" })).rejects.toBeInstanceOf(PolicyError);

    await expect(changeCampaignStatus(agent, campaign.id, "ACTIVE")).rejects.toBeInstanceOf(ForbiddenError);
    await changeCampaignStatus(owner, campaign.id, "ACTIVE");
    await changeCampaignStatus(owner, campaign.id, "PAUSED");
    await changeCampaignStatus(owner, campaign.id, "COMPLETED");
    await changeCampaignStatus(owner, campaign.id, "ARCHIVED");
    await expect(updateCampaign(owner, campaign.id, baseCampaign)).rejects.toBeInstanceOf(PolicyError);
    await expect(createVariant(owner, campaign.id, { kind: "AD", label: "B", body: "z" })).rejects.toBeInstanceOf(PolicyError);

    const logged = await db.auditLog.findMany({ where: { organizationId: owner.organizationId, entityId: campaign.id, action: "campaign.status" } });
    expect(logged).toHaveLength(4);
  });

  it("valida resultados manuales y los reserva a personas", async () => {
    const { owner } = await setup();
    const campaign = await createCampaign(owner, baseCampaign);
    const variant = await createVariant(owner, campaign.id, { kind: "AD", label: "A", body: "Texto" });
    await expect(recordVariantResults(owner, campaign.id, variant.id, { impressions: "10", clicks: "20" })).rejects.toBeInstanceOf(ValidationError);
    await expect(recordVariantResults(owner, campaign.id, variant.id, { clicks: "5", conversions: "6" })).rejects.toBeInstanceOf(ValidationError);
    await expect(recordVariantResults({ ...owner, actorType: "AGENT" }, campaign.id, variant.id, { impressions: "1" })).rejects.toBeInstanceOf(ForbiddenError);
    await recordVariantResults(owner, campaign.id, variant.id, { impressions: "1000", clicks: "40", conversions: "2" });
    expect(await db.contentVariant.findUniqueOrThrow({ where: { id: variant.id } })).toMatchObject({ impressions: 1000, clicks: 40, conversions: 2 });
  });

  it("el presupuesto de una campaña en marcha solo lo cambia una persona", async () => {
    const { owner } = await setup();
    const campaign = await createCampaign(owner, { ...baseCampaign, budget: "100" });
    const variant = await createVariant(owner, campaign.id, { kind: "AD", label: "A", body: "Texto" });
    await setVariantStatus(owner, campaign.id, variant.id, "APPROVED");
    await changeCampaignStatus(owner, campaign.id, "ACTIVE");
    await expect(updateCampaign({ ...owner, actorType: "AGENT" }, campaign.id, { ...baseCampaign, budget: "900" })).rejects.toBeInstanceOf(ForbiddenError);
    // Mismo importe escrito de otra forma: no cuenta como cambio.
    await updateCampaign({ ...owner, actorType: "AGENT" }, campaign.id, { ...baseCampaign, budget: "100.00" });
    const updated = await updateCampaign(owner, campaign.id, { ...baseCampaign, budget: "150" });
    expect(updated.budget?.toFixed(2)).toBe("150.00");
  });

  it("genera borradores simulados con el proveedor de prueba y no permite aprobarlos sin editar", async () => {
    const { owner, offer } = await setup();
    const noOffer = await createCampaign(owner, baseCampaign);
    await expect(generateVariants(owner, noOffer.id, { kinds: "AD" })).rejects.toBeInstanceOf(PolicyError);

    const campaign = await createCampaign(owner, { ...baseCampaign, offerId: offer.id });
    // Oferta sin versión aprobada: no se generan textos.
    await expect(generateVariants(owner, campaign.id, { kinds: "AD" })).rejects.toBeInstanceOf(PolicyError);
    await expect(generateVariants(owner, campaign.id, {})).rejects.toBeInstanceOf(ValidationError);

    await approveOffer(owner, offer.id);
    const result = await generateVariants(owner, campaign.id, { kinds: ["AD", "EMAIL"], variantsPerKind: "1" });
    expect(result.status).toBe("SUCCEEDED");
    expect(result.simulated).toBe(true);
    expect(result.created).toBeGreaterThan(0);

    const { variants } = await getCampaign(owner, campaign.id);
    expect(variants).toHaveLength(result.created);
    for (const v of variants) expect(v).toMatchObject({ status: "DRAFT", simulated: true, agentRunId: result.runId });

    const first = variants[0]!;
    await expect(setVariantStatus(owner, campaign.id, first.id, "APPROVED")).rejects.toBeInstanceOf(PolicyError);
    await updateVariant(owner, campaign.id, first.id, { kind: first.kind, label: first.label, body: "Texto revisado por una persona." });
    await setVariantStatus(owner, campaign.id, first.id, "APPROVED");
  });

  it("construye enlaces con UTM solo para http(s)", () => {
    const utm = { utmSource: "meta", utmMedium: "paid_social", utmCampaign: "nov" };
    const url = trackingUrl("https://ejemplo.com/p/org/curso?ref=1#precio", utm, "A — beneficio");
    const parsed = new URL(url!);
    expect(parsed.searchParams.get("ref")).toBe("1");
    expect(parsed.searchParams.get("utm_source")).toBe("meta");
    expect(parsed.searchParams.get("utm_medium")).toBe("paid_social");
    expect(parsed.searchParams.get("utm_campaign")).toBe("nov");
    expect(parsed.searchParams.get("utm_content")).toBeTruthy();
    expect(trackingUrl("javascript:alert(1)", utm)).toBeNull();
    expect(trackingUrl("no es una url", utm)).toBeNull();
  });

  it("atribuye pedidos y gastos reales, aísla organizaciones y valida la campaña del pedido", async () => {
    const { owner, product } = await setup();
    const campaign = await createCampaign(owner, baseCampaign);
    await createOrder(owner, { campaignId: campaign.id, items: [{ productId: product.id, quantity: "1" }] });
    await createOrder(owner, { campaignId: campaign.id, dataOrigin: "TEST", items: [{ productId: product.id, quantity: "5" }] });
    await createExpense(owner, { category: "ADVERTISING", description: "Anuncios", amount: "50000", currency: "COP", campaignId: campaign.id });

    const [real] = await campaignResults(owner, campaign.id);
    expect(real).toMatchObject({ currency: "COP", orders: 1, netRevenue: "200000.00", advertising: "50000.00" });
    expect((await listCampaigns(owner)).find((c) => c.id === campaign.id)?._count.orders).toBe(2);

    const intruder = await createTestTenant();
    await expect(getCampaign(intruder, campaign.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(createVariant(intruder, campaign.id, { kind: "AD", label: "A", body: "x" })).rejects.toBeInstanceOf(NotFoundError);
    expect(await listCampaigns(intruder)).toHaveLength(0);
    const intruderProduct = await createProduct(intruder, { name: "P", type: "DIGITAL", currency: "COP", price: "1", unitCost: "0" });
    await expect(createOrder(intruder, { campaignId: campaign.id, items: [{ productId: intruderProduct.id }] })).rejects.toBeInstanceOf(ValidationError);
  });
});

// --- Archivar, restaurar y eliminar ---

const campaignEvent = (organizationId: string, campaignId: string, dataOrigin: "REAL" | "TEST" | "DEMO") =>
  db.analyticsEvent.create({ data: { organizationId, campaignId, type: "page_view", dataOrigin } });

/** Campaña con una variante aprobada, ya activa. */
async function activeCampaign(owner: TenantContext, name = "En marcha") {
  const campaign = await createCampaign(owner, { ...baseCampaign, name });
  const variant = await createVariant(owner, campaign.id, { kind: "AD", label: "A", body: "Texto" });
  await setVariantStatus(owner, campaign.id, variant.id, "APPROVED");
  await changeCampaignStatus(owner, campaign.id, "ACTIVE");
  return campaign;
}

describe("archivar, restaurar y eliminar campañas", () => {
  it("restaura una archivada como borrador y explica por qué no se archiva una en marcha", async () => {
    const { owner } = await setup();
    const draft = await createCampaign(owner, baseCampaign);
    await changeCampaignStatus(owner, draft.id, "ARCHIVED");
    await changeCampaignStatus(owner, draft.id, "DRAFT");
    expect((await getCampaign(owner, draft.id)).status).toBe("DRAFT");
    const logs = await db.auditLog.findMany({ where: { organizationId: owner.organizationId, entityId: draft.id, action: "campaign.status" } });
    expect(logs.find((l) => (l.metadata as { to?: string } | null)?.to === "DRAFT")).toMatchObject({ riskLevel: 2, metadata: { from: "ARCHIVED", to: "DRAFT" } });

    const active = await activeCampaign(owner);
    await expect(changeCampaignStatus(owner, active.id, "ARCHIVED")).rejects.toThrow("Está en marcha: márcala como terminada antes de archivarla.");
    await changeCampaignStatus(owner, active.id, "PAUSED");
    await expect(changeCampaignStatus(owner, active.id, "ARCHIVED")).rejects.toThrow("Está en marcha");
    // Un borrador no se «restaura»: se mantiene el mensaje genérico.
    await expect(changeCampaignStatus(owner, draft.id, "DRAFT")).rejects.toThrow("Ese cambio de estado no está permitido.");
  });

  it("no cambia variantes de una campaña archivada, pero sí registra resultados", async () => {
    const { owner } = await setup();
    const campaign = await createCampaign(owner, baseCampaign);
    const variant = await createVariant(owner, campaign.id, { kind: "AD", label: "A", body: "Texto" });
    await changeCampaignStatus(owner, campaign.id, "ARCHIVED");
    await expect(setVariantStatus(owner, campaign.id, variant.id, "APPROVED")).rejects.toThrow("La campaña está archivada.");
    await expect(setVariantStatus(owner, campaign.id, variant.id, "ARCHIVED")).rejects.toBeInstanceOf(PolicyError);
    await recordVariantResults(owner, campaign.id, variant.id, { impressions: "10" });
  });

  it("elimina un borrador sin datos reales: borra variantes y eventos de prueba, desvincula pedidos y gastos de prueba y lo audita", async () => {
    const { owner, product } = await setup();
    const campaign = await createCampaign(owner, { ...baseCampaign, budget: "500000" });
    const variant = await createVariant(owner, campaign.id, { kind: "AD", label: "A", body: "Texto" });
    await campaignEvent(owner.organizationId, campaign.id, "TEST");
    await campaignEvent(owner.organizationId, campaign.id, "DEMO");
    const order = await createOrder(owner, { campaignId: campaign.id, dataOrigin: "TEST", items: [{ productId: product.id, quantity: "1" }] });
    const expense = await createExpense(owner, { category: "ADVERTISING", description: "Prueba", amount: "1000", currency: "COP", campaignId: campaign.id, dataOrigin: "TEST" });
    expect(await campaignDeletionState(owner, campaign.id)).toEqual({ deletable: true, reasons: [] });

    await expect(deleteCampaign(owner, campaign.id)).resolves.toEqual({ name: baseCampaign.name });
    expect(await db.campaign.findUnique({ where: { id: campaign.id } })).toBeNull();
    expect(await db.contentVariant.findUnique({ where: { id: variant.id } })).toBeNull();
    expect(await db.analyticsEvent.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    expect(await db.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({ campaignId: null });
    expect(await db.expense.findUniqueOrThrow({ where: { id: expense.id } })).toMatchObject({ campaignId: null });

    const log = await db.auditLog.findFirstOrThrow({ where: { organizationId: owner.organizationId, action: "campaign.delete" } });
    expect(log).toMatchObject({ entityType: "Campaign", entityId: campaign.id, riskLevel: 2 });
    expect(log.metadata).toMatchObject({ name: baseCampaign.name, status: "DRAFT", channel: "META", budget: "500000.00", currency: "COP", variants: 1, unlinkedTestOrders: 1, unlinkedTestExpenses: 1 });
  });

  it("no elimina campañas con datos reales, resultados registrados o en marcha, y no borra nada", async () => {
    const { owner, product } = await setup();
    const withOrder = await createCampaign(owner, { ...baseCampaign, name: "Con pedido" });
    await createOrder(owner, { campaignId: withOrder.id, items: [{ productId: product.id, quantity: "1" }] });
    const withExpense = await createCampaign(owner, { ...baseCampaign, name: "Con gasto" });
    await createExpense(owner, { category: "ADVERTISING", description: "Anuncios", amount: "1000", currency: "COP", campaignId: withExpense.id });
    const withEvent = await createCampaign(owner, { ...baseCampaign, name: "Con visita" });
    await campaignEvent(owner.organizationId, withEvent.id, "REAL");
    await campaignEvent(owner.organizationId, withEvent.id, "TEST");
    const withResults = await createCampaign(owner, { ...baseCampaign, name: "Con resultados" });
    const variant = await createVariant(owner, withResults.id, { kind: "AD", label: "A", body: "Texto" });
    await recordVariantResults(owner, withResults.id, variant.id, { clicks: "3" });
    const active = await activeCampaign(owner, "Activa");

    const cases: [string, string][] = [
      [withOrder.id, "«Con pedido» tiene pedidos reales: archívala para conservar el historial."],
      [withExpense.id, "«Con gasto» tiene gastos reales: archívala para conservar el historial."],
      [withEvent.id, "«Con visita» tiene visitas o eventos reales: archívala para conservar el historial."],
      [withResults.id, "«Con resultados» tiene resultados registrados en sus variantes: archívala para conservar el historial."],
      [active.id, "«Activa» está en marcha: márcala como terminada y archívala antes de eliminarla."],
    ];
    for (const [campaignId, reason] of cases) {
      expect(await campaignDeletionState(owner, campaignId)).toEqual({ deletable: false, reasons: [reason] });
      await expect(deleteCampaign(owner, campaignId)).rejects.toThrow(reason);
      expect(await db.campaign.findUnique({ where: { id: campaignId } })).not.toBeNull();
    }
    // Si el borrado se rechaza, no se toca nada: ni eventos de prueba ni variantes.
    expect(await db.analyticsEvent.count({ where: { campaignId: withEvent.id } })).toBe(2);
    expect(await db.contentVariant.count({ where: { campaignId: withResults.id } })).toBe(1);

    // Terminada: hay que archivarla. Archivada con un pedido real: sigue sin poder borrarse.
    await changeCampaignStatus(owner, active.id, "COMPLETED");
    expect((await campaignDeletionState(owner, active.id)).reasons).toEqual(["«Activa» está terminada: archívala antes de eliminarla."]);
    await changeCampaignStatus(owner, withOrder.id, "ARCHIVED");
    await expect(deleteCampaign(owner, withOrder.id)).rejects.toBeInstanceOf(PolicyError);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "campaign.delete" } })).toBe(0);
  });

  it("solo una persona con permiso de escritura elimina o cambia en bloque, y nunca en otra organización", async () => {
    const { owner } = await setup();
    const campaign = await createCampaign(owner, baseCampaign);
    const agent: TenantContext = { ...owner, actorType: "AGENT" };
    await expect(deleteCampaign(agent, campaign.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(bulkCampaigns(agent, { intent: "archive", ids: [campaign.id] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(changeCampaignStatus(agent, campaign.id, "ARCHIVED")).rejects.toBeInstanceOf(ForbiddenError);

    const viewer = await addMember(owner, "VIEWER");
    await expect(deleteCampaign(viewer, campaign.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(bulkCampaigns(viewer, { intent: "delete", ids: [campaign.id] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(changeCampaignStatus(viewer, campaign.id, "ARCHIVED")).rejects.toBeInstanceOf(ForbiddenError);

    const intruder = await createTestTenant();
    await expect(deleteCampaign(intruder, campaign.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(campaignDeletionState(intruder, campaign.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await bulkCampaigns(intruder, { intent: "delete", ids: [campaign.id] })).toEqual({ intent: "delete", done: 0, skipped: ["Una campaña ya no existe."] });
    expect(await bulkCampaigns(intruder, { intent: "archive", ids: [campaign.id] })).toMatchObject({ done: 0 });

    expect(await getCampaign(owner, campaign.id)).toMatchObject({ status: "DRAFT" });
    expect(await db.auditLog.count({ where: { entityId: campaign.id, action: { in: ["campaign.delete", "campaign.status"] } } })).toBe(0);
  });

  it("aplica las acciones en bloque una a una y explica las omitidas", async () => {
    const { owner, product } = await setup();
    const draft = await createCampaign(owner, { ...baseCampaign, name: "Borrador" });
    const active = await activeCampaign(owner, "Activa");
    const withOrder = await createCampaign(owner, { ...baseCampaign, name: "Con pedido" });
    await createOrder(owner, { campaignId: withOrder.id, items: [{ productId: product.id, quantity: "1" }] });

    // Archivar: la activa se omite con su motivo; un id repetido cuenta una sola vez.
    const archived = await bulkCampaigns(owner, { intent: "archive", ids: [draft.id, active.id, withOrder.id, draft.id] });
    expect(archived).toEqual({ intent: "archive", done: 2, skipped: ["«Activa»: Está en marcha: márcala como terminada antes de archivarla."] });

    // Restaurar: solo las archivadas.
    const restored = await bulkCampaigns(owner, { intent: "restore", ids: [draft.id, active.id] });
    expect(restored).toEqual({ intent: "restore", done: 1, skipped: ["«Activa»: Solo se restauran campañas archivadas."] });
    expect((await getCampaign(owner, draft.id)).status).toBe("DRAFT");

    // Eliminar: se borra el borrador; la activa y la que tiene pedidos reales se omiten sin repetir el nombre.
    const deleted = await bulkCampaigns(owner, { intent: "delete", ids: [draft.id, active.id, withOrder.id, "no-existe"] });
    expect(deleted.done).toBe(1);
    expect(deleted.skipped).toEqual([
      "«Activa» está en marcha: márcala como terminada y archívala antes de eliminarla.",
      "«Con pedido» tiene pedidos reales, así que no se puede eliminar.",
      "Una campaña ya no existe.",
    ]);
    expect(await db.campaign.findUnique({ where: { id: draft.id } })).toBeNull();
    expect(await db.campaign.count({ where: { id: { in: [active.id, withOrder.id] } } })).toBe(2);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "campaign.delete" } })).toBe(1);

    expect(bulkMessage(deleted, ["campaña", "campañas"], ["eliminada", "eliminadas"])).toMatch(/^1 campaña eliminada\. No se aplicó a 3: «Activa» está en marcha/);
    expect(() => bulkMessage({ done: 0, skipped: ["«Activa»: x"] }, ["campaña", "campañas"], ["archivada", "archivadas"])).toThrow(PolicyError);
  });

  it("valida la lista de ids y la acción del bloque", async () => {
    const { owner } = await setup();
    await expect(bulkCampaigns(owner, { intent: "delete", ids: [] })).rejects.toThrow("Marca al menos una campaña.");
    await expect(bulkCampaigns(owner, { intent: "delete" })).rejects.toBeInstanceOf(ValidationError);
    const many = Array.from({ length: 101 }, (_, i) => `id-${i}`);
    await expect(bulkCampaigns(owner, { intent: "archive", ids: many })).rejects.toThrow("Como máximo 100 a la vez.");
    await expect(bulkCampaigns(owner, { intent: "publish", ids: ["x"] })).rejects.toThrow("Acción no válida.");

    // Una fila desde la lista: «delete:<id>» llega como una lista de uno.
    const campaign = await createCampaign(owner, baseCampaign);
    const fd = new FormData();
    fd.set("intent", `delete:${campaign.id}`);
    expect(await bulkCampaigns(owner, bulkInput(fd))).toEqual({ intent: "delete", done: 1, skipped: [] });
  });
});
