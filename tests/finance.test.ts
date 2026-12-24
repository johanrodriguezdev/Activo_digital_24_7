import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError, ValidationError } from "@/server/errors";
import { decideApproval } from "@/server/modules/approvals/service";
import { createContact } from "@/server/modules/crm/contacts";
import { createLead } from "@/server/modules/crm/leads";
import { customerAcquisitionCost, orderTotals, returnOnAdSpend, summarizeByCurrency } from "@/server/modules/finance/calculations";
import { createExpense, deleteExpense, listExpenses } from "@/server/modules/finance/expenses";
import { addPayment, addRefund, changeOrderStatus, createOrder, getOrder, itemRowsFromForm, listOrders, setPaymentStatus } from "@/server/modules/finance/orders";
import { onboardingSteps, workQueue } from "@/server/modules/dashboard/service";
import { aiUsageSummary, financeSummary } from "@/server/modules/finance/summary";
import { createOffer, submitOfferForApproval } from "@/server/modules/offers/service";
import { createProduct } from "@/server/modules/products/service";
import { createTestTenant } from "./helpers";

const baseOrder = { status: "CONFIRMED", currency: "COP", discountTotal: "0", shippingCost: "0", paymentProcessingFee: "0", commission: "0", otherCosts: "0", payments: [], refunds: [] };

describe("cálculos de rentabilidad", () => {
  it("calcula totales de un pedido con precisión decimal", () => {
    const t = orderTotals({
      ...baseOrder,
      discountTotal: "10.00",
      shippingCost: "5.10",
      paymentProcessingFee: "3.20",
      commission: "1.00",
      otherCosts: "0.70",
      items: [{ quantity: 3, unitPrice: "19.99", unitCost: "4.10" }, { quantity: 1, unitPrice: "0.10", unitCost: "0.20" }],
      payments: [{ amount: "30.00", status: "CONFIRMED" }, { amount: "10.00", status: "PENDING" }, { amount: "99", status: "FAILED" }],
      refunds: [{ amount: "5.00" }],
    });
    expect(t.subtotal.toFixed(2)).toBe("60.07");
    expect(t.total.toFixed(2)).toBe("50.07");
    expect(t.productCost.toFixed(2)).toBe("12.50");
    expect(t.variableCosts.toFixed(2)).toBe("22.50");
    expect(t.netRevenue.toFixed(2)).toBe("45.07");
    expect(t.contribution.toFixed(2)).toBe("22.57");
    expect(t.confirmedPayments.toFixed(2)).toBe("30.00");
    expect(t.pendingPayments.toFixed(2)).toBe("10.00");
    expect(t.balanceDue.toFixed(2)).toBe("20.07");
    expect(t.netCollected.toFixed(2)).toBe("25.00");
  });

  it("resume por moneda sin mezclar monedas, excluye cancelados y separa gastos estimados", () => {
    const summary = summarizeByCurrency(
      [
        { ...baseOrder, items: [{ quantity: 1, unitPrice: "100", unitCost: "30" }] },
        { ...baseOrder, status: "CANCELLED", items: [{ quantity: 1, unitPrice: "999", unitCost: "1" }] },
        { ...baseOrder, currency: "USD", items: [{ quantity: 2, unitPrice: "10", unitCost: "1" }] },
      ],
      [
        { category: "ADVERTISING", amount: "20", currency: "COP", isEstimate: false },
        { category: "SOFTWARE", amount: "15", currency: "COP", isEstimate: true },
        { category: "OTHER", amount: "7", currency: "EUR", isEstimate: false },
      ],
    );
    expect(summary.map((s) => s.currency)).toEqual(["COP", "EUR", "USD"]);
    const cop = summary.find((s) => s.currency === "COP")!;
    expect(cop).toMatchObject({ orders: 1, grossRevenue: "100.00", netRevenue: "100.00", contribution: "70.00", expenses: "20.00", estimatedExpenses: "15.00", advertising: "20.00", profit: "50.00", profitWithEstimates: "35.00" });
    expect(cop.contributionRatio).toBeCloseTo(0.7);
    expect(summary.find((s) => s.currency === "EUR")).toMatchObject({ orders: 0, profit: "-7.00", contributionRatio: null });
    expect(summary.find((s) => s.currency === "USD")).toMatchObject({ netRevenue: "20.00", contribution: "18.00" });
  });

  it("CAC y ROAS solo cuando hay datos, explicando qué falta", () => {
    expect(customerAcquisitionCost("0", 0)).toMatchObject({ value: null, missing: expect.stringContaining("ni clientes") });
    expect(customerAcquisitionCost("100", 0)).toMatchObject({ value: null, missing: expect.stringContaining("clientes nuevos") });
    expect(customerAcquisitionCost("0", 4)).toMatchObject({ value: null, missing: expect.stringContaining("gasto") });
    expect(customerAcquisitionCost("100", 3)).toEqual({ value: "33.33", missing: null });
    expect(returnOnAdSpend("500", "0")).toBeNull();
    expect(returnOnAdSpend("500", "100")).toBe(5);
  });

  it("convierte los campos indexados del formulario en líneas ordenadas e ignora las vacías", () => {
    const rows = itemRowsFromForm({
      "items.10.description": "Extra", "items.10.unitPrice": "5", "items.10.quantity": "1",
      "items.0.productId": "p1", "items.0.quantity": "2",
      "items.1.quantity": "1",
      "items.2.hack": "x", "otro": "y",
    });
    expect(rows).toEqual([{ productId: "p1", quantity: "2" }, { description: "Extra", unitPrice: "5", quantity: "1" }]);
  });
});

async function setup() {
  // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
  const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
  const product = await createProduct(owner, { name: "Curso", type: "DIGITAL", currency: "COP", price: "200000", unitCost: "20000", otherUnitCosts: "5000" });
  const offer = await createOffer(owner, { name: "Lanzamiento", productId: product.id, valueProposition: "x", customerSegment: "y", price: "180000", currency: "COP" });
  const approval = await submitOfferForApproval(owner, offer.id);
  await decideApproval(owner, approval.id, { decision: "APPROVED" });
  const contact = await createContact(owner, { firstName: "Ana" });
  return { owner, product, offer, contact };
}

describe("pedidos, pagos y devoluciones", () => {
  it("crea pedidos con precios de la oferta aprobada o del producto y coste copiado del producto", async () => {
    const { owner, product, offer, contact } = await setup();
    const order = await createOrder(owner, {
      contactId: contact.id,
      discountTotal: "10000",
      items: [{ offerId: offer.id, quantity: "2" }, { productId: product.id }, { description: "Envío express", unitPrice: "15000", unitCost: "12000" }],
    });
    expect(order).toMatchObject({ number: "P-00001", currency: "COP", status: "PENDING", dataOrigin: "REAL" });
    const detail = await getOrder(owner, order.id);
    expect(detail.items.map((i) => [i.description, i.quantity, i.unitPrice.toFixed(0), i.unitCost.toFixed(0)])).toEqual([
      ["Curso · Lanzamiento", 2, "180000", "25000"],
      ["Curso", 1, "200000", "25000"],
      ["Envío express", 1, "15000", "12000"],
    ]);
    expect(detail.totals.total.toFixed(0)).toBe("565000");
    expect((await createOrder(owner, { items: [{ productId: product.id }] })).number).toBe("P-00002");
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "order.create" } })).toBe(2);
  });

  it("valida moneda, descuento, líneas y pertenencia", async () => {
    const { owner, product, contact } = await setup();
    await expect(createOrder(owner, { items: [] })).rejects.toBeInstanceOf(ValidationError);
    await expect(createOrder(owner, { items: [{ description: "Sin precio" }] })).rejects.toThrow(/precio unitario/);
    await expect(createOrder(owner, { currency: "USD", items: [{ productId: product.id }] })).rejects.toThrow(/no se convierten monedas/);
    await expect(createOrder(owner, { discountTotal: "300000", items: [{ productId: product.id }] })).rejects.toBeInstanceOf(ValidationError);
    await expect(createOrder(owner, { orderedAt: "2999-01-01", items: [{ productId: product.id }] })).rejects.toBeInstanceOf(ValidationError);
    const other = await createContact(owner, { firstName: "Luis" });
    const lead = await createLead(owner, { title: "x", contactId: contact.id });
    await expect(createOrder(owner, { contactId: other.id, leadId: lead.id, items: [{ productId: product.id }] })).rejects.toBeInstanceOf(ValidationError);
    const viaLead = await createOrder(owner, { leadId: lead.id, items: [{ productId: product.id }] });
    expect(viaLead.contactId).toBe(contact.id);
    expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).stage).toBe("NEW");
    await expect(createOrder({ ...owner, actorType: "AGENT" }, { items: [{ productId: product.id }] })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("limita pagos a lo facturado y devoluciones a lo cobrado; no cancela con cobros sin devolver", async () => {
    const { owner, product } = await setup();
    const order = await createOrder(owner, { items: [{ productId: product.id }] });
    await expect(addPayment(owner, order.id, { amount: "200000.01" })).rejects.toBeInstanceOf(ValidationError);
    await expect(addPayment(owner, order.id, { amount: "0" })).rejects.toBeInstanceOf(ValidationError);
    const pending = await addPayment(owner, order.id, { amount: "50000", status: "PENDING" });
    await addPayment(owner, order.id, { amount: "150000", method: "Transferencia" });
    await expect(addPayment(owner, order.id, { amount: "1" })).rejects.toMatchObject({ fieldErrors: { amount: [expect.stringMatching(/Supera lo pendiente/)] } });
    await expect(addRefund(owner, order.id, { amount: "150000.01", reason: "x" })).rejects.toBeInstanceOf(ValidationError);
    await expect(addRefund(owner, order.id, { amount: "1000" })).rejects.toBeInstanceOf(ValidationError);

    await expect(changeOrderStatus(owner, order.id, "CANCELLED")).rejects.toThrow(/cobros sin devolver/);
    await addRefund(owner, order.id, { amount: "150000", reason: "Cliente desistió" });
    await expect(changeOrderStatus(owner, order.id, "CANCELLED")).rejects.toThrow(/pagos pendientes/);
    await setPaymentStatus(owner, pending.id, "FAILED");
    await expect(setPaymentStatus(owner, pending.id, "CONFIRMED")).rejects.toBeInstanceOf(PolicyError);
    await changeOrderStatus(owner, order.id, "CANCELLED");
    await expect(changeOrderStatus(owner, order.id, "PENDING")).rejects.toBeInstanceOf(PolicyError);
    await expect(addPayment(owner, order.id, { amount: "1" })).rejects.toBeInstanceOf(PolicyError);

    const detail = await getOrder(owner, order.id);
    expect(detail.totals.netCollected.toFixed(2)).toBe("0.00");
    expect(detail.payments.map((p) => p.dataOrigin)).toEqual(["REAL", "REAL"]);
  });

  it("los pagos simultáneos no superan el total (bloqueo de fila)", async () => {
    const { owner, product } = await setup();
    const order = await createOrder(owner, { items: [{ productId: product.id }] });
    const results = await Promise.allSettled(Array.from({ length: 4 }, () => addPayment(owner, order.id, { amount: "100000" })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect((await getOrder(owner, order.id)).totals.confirmedPayments.toFixed(0)).toBe("200000");
  });

  it("lista solo datos reales por defecto y aísla organizaciones", async () => {
    const { owner, product } = await setup();
    const real = await createOrder(owner, { items: [{ productId: product.id }] });
    const test = await createOrder(owner, { dataOrigin: "TEST", items: [{ productId: product.id }] });
    expect((await listOrders(owner)).map((o) => o.id)).toEqual([real.id]);
    expect((await listOrders(owner, { origin: "TEST" })).map((o) => o.id)).toEqual([test.id]);
    expect((await listOrders(owner, { q: real.number })).map((o) => o.id)).toEqual([real.id]);
    const stranger = await createTestTenant();
    await expect(getOrder(stranger, real.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(addPayment(stranger, real.id, { amount: "1" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(createOrder(stranger, { items: [{ productId: product.id }] })).rejects.toThrow(/producto no encontrado/);
  });
});

describe("gastos y resumen del periodo", () => {
  it("gestiona gastos con auditoría y restricciones", async () => {
    const { owner } = await setup();
    await expect(createExpense(owner, { category: "ADVERTISING", description: "Anuncios", amount: "-5" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createExpense(owner, { category: "ADVERTISING", description: "Futuro", amount: "5", incurredAt: "2999-01-01" })).rejects.toBeInstanceOf(ValidationError);
    await createExpense(owner, { category: "SOFTWARE", description: "Plan futuro", amount: "5", incurredAt: "2999-01-01", isEstimate: "true" });
    const e = await createExpense(owner, { category: "ADVERTISING", description: "Anuncios", amount: "50000" });
    expect(e).toMatchObject({ currency: "COP", isEstimate: false, dataOrigin: "REAL" });
    await expect(createExpense({ ...owner, actorType: "AGENT" }, { category: "OTHER", description: "x", amount: "1" })).rejects.toBeInstanceOf(ForbiddenError);
    await deleteExpense(owner, e.id);
    expect((await listExpenses(owner)).map((x) => x.description)).toEqual(["Plan futuro"]);
    const log = await db.auditLog.findFirstOrThrow({ where: { organizationId: owner.organizationId, action: "expense.delete" } });
    expect(log).toMatchObject({ riskLevel: 2, metadata: expect.objectContaining({ description: "Anuncios", amount: "50000.00" }) });
  });

  it("calcula el resumen con clientes nuevos y CAC solo con datos reales del periodo", async () => {
    const { owner, product, contact } = await setup();
    const from = new Date(Date.now() - 7 * 86400_000);
    // Cliente antiguo: su primer pedido es anterior al periodo, no cuenta como nuevo.
    const veteran = await createContact(owner, { firstName: "Vera" });
    await createOrder(owner, { contactId: veteran.id, orderedAt: new Date(Date.now() - 60 * 86400_000).toISOString(), items: [{ productId: product.id }] });
    await createOrder(owner, { contactId: veteran.id, items: [{ productId: product.id }] });

    let summary = await financeSummary(owner, { from });
    let cop = summary.currencies.find((c) => c.currency === "COP")!;
    expect(cop.newCustomers).toBe(0);
    expect(cop.cac.value).toBeNull();

    await createOrder(owner, { contactId: contact.id, items: [{ productId: product.id }] });
    await createOrder(owner, { dataOrigin: "TEST", items: [{ productId: product.id, unitPrice: "1" }] });
    await createExpense(owner, { category: "ADVERTISING", description: "Anuncios", amount: "40000" });
    await createExpense(owner, { category: "ADVERTISING", description: "Estimado", amount: "99999", isEstimate: "true" });

    summary = await financeSummary(owner, { from });
    cop = summary.currencies.find((c) => c.currency === "COP")!;
    expect(summary.origin).toBe("REAL");
    expect(cop).toMatchObject({ orders: 2, netRevenue: "400000.00", contribution: "350000.00", advertising: "40000.00", profit: "310000.00", newCustomers: 1 });
    expect(cop.cac).toEqual({ value: "40000.00", missing: null });
    expect(cop.roas).toBe(10);
    const testSummary = await financeSummary(owner, { from, origin: "TEST" });
    expect(testSummary.currencies[0]).toMatchObject({ orders: 1, netRevenue: "1.00" });
  });
});

describe("rangos de fechas por zona horaria", () => {
  it("interpreta días locales y hace exclusivo el final", async () => {
    const { dateRange, currentMonth, zonedDayStart } = await import("@/lib/dates");
    const r = dateRange("2026-03-01", "2026-03-31", "America/Bogota");
    expect(r.from?.toISOString()).toBe("2026-03-01T05:00:00.000Z");
    expect(r.to?.toISOString()).toBe("2026-04-01T05:00:00.000Z");
    expect(zonedDayStart("2026-07-01", "Europe/Madrid")?.toISOString()).toBe("2026-06-30T22:00:00.000Z");
    expect(zonedDayStart("2026-02-30", "UTC")).toBeNull();
    expect(dateRange("x", undefined, "UTC")).toEqual({ from: null, to: null, fromYmd: undefined, toYmd: undefined });
    expect(currentMonth(new Date("2026-03-01T03:00:00Z"), "America/Bogota")).toEqual({ fromYmd: "2026-02-01", toYmd: "2026-02-28" });
  });
});

describe("uso de IA y pendientes del panel", () => {
  it("suma solo costes conocidos y cuenta los desconocidos y simulados por separado", async () => {
    const ctx = await createTestTenant();
    const other = await createTestTenant();
    const base = { module: "agents", inputTokens: 100, outputTokens: 50, latencyMs: 10, success: true };
    await db.aiUsage.createMany({
      data: [
        { ...base, organizationId: ctx.organizationId, provider: "anthropic", model: "m", costUsd: "0.0125", costStatus: "CALCULATED" },
        { ...base, organizationId: ctx.organizationId, provider: "anthropic", model: "m", costUsd: null, costStatus: "UNKNOWN" },
        { ...base, organizationId: ctx.organizationId, provider: "mock", model: "mock", costUsd: "0", costStatus: "FREE" },
        { ...base, organizationId: ctx.organizationId, provider: "anthropic", model: "m", costUsd: "9", costStatus: "CALCULATED", createdAt: new Date("2020-01-01") },
        { ...base, organizationId: other.organizationId, provider: "anthropic", model: "m", costUsd: "7", costStatus: "CALCULATED" },
      ],
    });
    const ai = await aiUsageSummary(ctx, { from: new Date("2025-01-01") });
    expect(ai).toEqual({ calls: 3, knownCostUsd: "0.0125", unknownCostCalls: 1, simulatedCalls: 1, inputTokens: 300, outputTokens: 150 });
    expect((await aiUsageSummary(ctx)).calls).toBe(4);
  });

  it("cuenta pendientes por tipo de dato y aislados por organización", async () => {
    const { owner, contact } = await setup();
    await createLead(owner, { contactId: contact.id, title: "Real" });
    await createLead(owner, { contactId: contact.id, title: "Prueba", dataOrigin: "TEST" });
    await db.crmTask.create({ data: { organizationId: owner.organizationId, title: "Llamar", dueAt: new Date("2020-01-01"), createdByType: "USER" } });
    expect(await workQueue(owner, "REAL")).toMatchObject({ openLeads: 1, overdueTasks: 1, escalatedConversations: 0 });
    expect(await workQueue(owner, "TEST")).toMatchObject({ openLeads: 1 });
    const other = await createTestTenant();
    expect(await workQueue(other, "REAL")).toEqual({ pendingApprovals: 0, escalatedConversations: 0, openLeads: 0, overdueTasks: 0 });
  });

  it("marca los primeros pasos solo con datos guardados de la propia organización", async () => {
    const owner = await createTestTenant();
    const done = async (ctx: typeof owner) => (await onboardingSteps(ctx)).filter((s) => s.done).map((s) => s.key);
    expect(await done(owner)).toEqual([]);
    await db.organization.update({ where: { id: owner.organizationId }, data: { privacyPolicyUrl: "https://example.com/privacidad" } });
    await createProduct(owner, { name: "Guía", type: "DIGITAL", currency: "COP", price: "49000" });
    await createContact(owner, { firstName: "Ana", email: `ana-${Date.now()}@example.com`, source: "MANUAL" });
    expect(await done(owner)).toEqual(["privacy", "product"]);
    expect(await done(await createTestTenant())).toEqual([]);
  });
});
