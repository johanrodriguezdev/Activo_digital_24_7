import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { NotFoundError } from "@/server/errors";
import { changeOrderStatus, createOrder } from "@/server/modules/finance/orders";
import { getProductPriceHistory, priceChangesFromAudit } from "@/server/modules/products/history";
import { listProductSales, parseSalesOrigin } from "@/server/modules/products/sales";
import { createProduct, updateProduct } from "@/server/modules/products/service";
import { addMember, createTestTenant } from "./helpers";

const productInput = {
  name: "Curso de fotografía",
  type: "DIGITAL",
  currency: "COP",
  price: "49000",
  unitCost: "0",
};

describe("priceChangesFromAudit", () => {
  it("devuelve solo los campos de la lista blanca que cambian", () => {
    const changes = priceChangesFromAudit({
      before: { price: "49000", unitCost: "0", status: "DRAFT", supplierId: null, paymentFeePct: null, secret: "x" },
      after: { price: "59000", unitCost: "0.00", status: "ACTIVE", supplierId: "s1", paymentFeePct: "3.5", secret: "y" },
    });
    expect(changes).toEqual([
      { field: "price", before: "49000", after: "59000" },
      { field: "paymentFeePct", before: null, after: "3.5" },
    ]);
  });

  it("tolera registros antiguos y metadatos no válidos (CA-33)", () => {
    // Registro antiguo: solo precio, coste y estado.
    expect(priceChangesFromAudit({ before: { price: "10", unitCost: "1", status: "DRAFT" }, after: { price: "10", unitCost: "2", status: "DRAFT" } })).toEqual([
      { field: "unitCost", before: "1", after: "2" },
    ]);
    expect(priceChangesFromAudit(null)).toEqual([]);
    expect(priceChangesFromAudit("texto")).toEqual([]);
    expect(priceChangesFromAudit({ before: "x", after: [1] })).toEqual([]);
    expect(priceChangesFromAudit({ before: { price: { $gt: 1 } }, after: { price: "1" } })).toEqual([]);
  });
});

describe("historial de precio y coste", () => {
  it("muestra dos cambios de precio con actor y omite los que solo cambian el estado; un lector lo ve (CA-32)", async () => {
    const owner = await createTestTenant();
    const viewer = await addMember(owner, "VIEWER");
    const product = await createProduct(owner, productInput);
    await updateProduct(owner, product.id, { ...productInput, price: "55000" });
    await updateProduct(owner, product.id, { ...productInput, price: "59000" });
    await updateProduct(owner, product.id, { ...productInput, price: "59000", status: "ACTIVE" });

    const { entries, limited } = await getProductPriceHistory(viewer, product.id);
    expect(limited).toBe(false);
    expect(entries).toHaveLength(2);
    expect(entries[0].changes).toEqual([{ field: "price", before: "55000", after: "59000" }]);
    expect(entries[1].changes).toEqual([{ field: "price", before: "49000", after: "55000" }]);
    const ownerName = (await db.user.findUniqueOrThrow({ where: { id: owner.userId } })).name;
    expect(entries[0].actor).toBe(ownerName);
    expect(entries[0].at).toBeInstanceOf(Date);
    // Solo se exponen campos de la lista blanca, nunca el JSON completo (CA-33).
    expect(Object.keys(entries[0])).toEqual(["id", "at", "actor", "changes"]);
  });

  it("muestra «Usuario (ya no es miembro)», «Agente» y «Sistema» sin filtrar nombres ajenos", async () => {
    const owner = await createTestTenant();
    const editor = await addMember(owner, "ADMIN");
    const product = await createProduct(owner, productInput);
    await updateProduct(editor, product.id, { ...productInput, price: "50000" });
    await db.membership.deleteMany({ where: { organizationId: owner.organizationId, userId: editor.userId } });
    const base = { organizationId: owner.organizationId, entityType: "Product", entityId: product.id, action: "product.update" };
    await db.auditLog.create({ data: { ...base, actorType: "AGENT", metadata: { before: { price: "50000" }, after: { price: "51000" } } } });
    await db.auditLog.create({ data: { ...base, actorType: "SYSTEM", metadata: { before: { price: "51000" }, after: { price: "52000" } } } });

    const { entries } = await getProductPriceHistory(owner, product.id);
    expect(entries.map((e) => e.actor).sort()).toEqual(["Agente", "Sistema", "Usuario (ya no es miembro)"]);
  });

  it("no da acceso al historial de otra organización", async () => {
    const orgA = await createTestTenant();
    const orgB = await createTestTenant();
    const product = await createProduct(orgA, productInput);
    await expect(getProductPriceHistory(orgB, product.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("ventas del producto", () => {
  it("muestra REAL por defecto, separa TEST y excluye cancelados de los totales (CA-34)", async () => {
    const owner = await createTestTenant();
    const viewer = await addMember(owner, "VIEWER");
    const product = await createProduct(owner, productInput);
    await createOrder(owner, { items: [{ productId: product.id, quantity: "2" }] });
    const cancelled = await createOrder(owner, { items: [{ productId: product.id, quantity: "1" }] });
    await changeOrderStatus(owner, cancelled.id, "CANCELLED");
    await createOrder(owner, { dataOrigin: "TEST", items: [{ productId: product.id, quantity: "5" }] });

    const real = await listProductSales(viewer, product.id);
    expect(real.origin).toBe("REAL");
    expect(real.lines).toHaveLength(2);
    expect(real.lines.every((l) => l.order.dataOrigin === "REAL")).toBe(true);
    expect(real.totals).toEqual([{ currency: "COP", units: 2, revenue: "98000.00" }]);
    expect(real.limited).toBe(false);

    const test = await listProductSales(owner, product.id, "TEST");
    expect(test.lines).toHaveLength(1);
    expect(test.lines[0]).toMatchObject({ quantity: 5, unitPrice: "49000.00", total: "245000.00" });
    expect(test.totals).toEqual([{ currency: "COP", units: 5, revenue: "245000.00" }]);

    const demo = await listProductSales(owner, product.id, "DEMO");
    expect(demo.lines).toHaveLength(0);
    expect(demo.totals).toEqual([]);

    expect(parseSalesOrigin("otro")).toBe("REAL");
    expect((await listProductSales(owner, product.id, "'; DROP")).origin).toBe("REAL");
  });

  it("nunca muestra pedidos de otra organización (CA-35)", async () => {
    const orgA = await createTestTenant();
    const orgB = await createTestTenant();
    const product = await createProduct(orgA, productInput);
    await createOrder(orgA, { items: [{ productId: product.id, quantity: "1" }] });
    // Un pedido de otra organización que apunta al producto (dato manipulado en la base de datos).
    const foreign = await createOrder(orgB, { items: [{ description: "Ajeno", unitPrice: "1000" }] });
    await db.orderItem.updateMany({ where: { orderId: foreign.id }, data: { productId: product.id } });

    const sales = await listProductSales(orgA, product.id);
    expect(sales.lines).toHaveLength(1);
    expect(sales.totals).toEqual([{ currency: "COP", units: 1, revenue: "49000.00" }]);
    await expect(listProductSales(orgB, product.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});
