import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { AppError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import {
  compareByMargin,
  productStockAlert,
  profitability,
  stockAlert,
  supplierCostStatus,
  unitEconomics,
  variantEconomics,
} from "@/server/modules/products/calculations";
import { optionalCountry, optionalDays, optionalPercent, optionalSafeUrl, safeUrl } from "@/server/validation";
import {
  addSupplierLink,
  addVariant,
  createProduct,
  deleteSupplierLink,
  getProduct,
  markSupplierCostChecked,
  updateVariant,
  listProducts,
  setProductStatus,
  updateProduct,
} from "@/server/modules/products/service";
import { createSupplier } from "@/server/modules/suppliers/service";
import { addMember, createTestTenant } from "./helpers";

const baseInput = {
  name: "Curso de fotografía",
  type: "DIGITAL",
  currency: "cop",
  price: "199000",
  unitCost: "15000",
  otherUnitCosts: "5000",
  features: "12 lecciones\nPlantillas de edición",
  benefits: "Fotos profesionales con el móvil",
};

describe("unitEconomics", () => {
  it("calcula margen y ratio con decimales exactos", () => {
    const result = unitEconomics({ price: "100.10", unitCost: "40.05", shippingCost: "10.02", otherUnitCosts: "0.03" });
    expect(result.variableCost).toBe("50.10");
    expect(result.unitMargin).toBe("50.00");
    expect(result.marginRatio).toBeCloseTo(50 / 100.1, 6);
    expect(result.sellsAtLoss).toBe(false);
  });

  it("detecta venta a pérdida y no inventa ratios con precio 0", () => {
    expect(unitEconomics({ price: "10", unitCost: "12" }).sellsAtLoss).toBe(true);
    const zero = unitEconomics({ price: "0", unitCost: "0" });
    expect(zero.marginRatio).toBeNull();
    expect(zero.markup).toBeNull();
  });
});

describe("profitability (CA-4, CA-5)", () => {
  const base = { price: "100000", unitCost: "40000", shippingCost: "10000", otherUnitCosts: "0" };

  it("calcula comisión, margen tras anuncios y precio de equilibrio con Decimal", () => {
    const result = profitability({ ...base, paymentFeePct: "3.5", adCostPerSale: "20000" });
    expect(result.paymentFee).toBe("3500.00");
    expect(result.marginAfterAds).toBe("26500.00");
    expect(result.marginAfterAdsRatio).toBeCloseTo(0.265, 10);
    expect(result.breakEvenPrice).toBe("72538.86");
    expect(result.missing).toEqual([]);
  });

  it("no trata un dato ausente como 0, pero sí acepta 0 explícito", () => {
    const sinPublicidad = profitability({ ...base, paymentFeePct: "3.5", adCostPerSale: null });
    expect(sinPublicidad.marginAfterAds).toBeNull();
    expect(sinPublicidad.breakEvenPrice).toBeNull();
    expect(sinPublicidad.paymentFee).toBe("3500.00");
    expect(sinPublicidad.missing).toEqual(["adCostPerSale"]);
    expect(profitability({ ...base, paymentFeePct: null, adCostPerSale: undefined }).missing).toEqual(["paymentFeePct", "adCostPerSale"]);
    const ceros = profitability({ ...base, paymentFeePct: "0", adCostPerSale: "0" });
    expect(ceros.marginAfterAds).toBe("50000.00");
    expect(ceros.breakEvenPrice).toBe("50000.00");
  });

  it("marca pérdida con margen negativo", () => {
    const result = profitability({ ...base, price: "60000", paymentFeePct: "10", adCostPerSale: "20000" });
    expect(result.marginAfterAds).toBe("-16000.00");
  });
});

describe("variantEconomics (CA-6)", () => {
  const product = { price: "100", unitCost: "40", shippingCost: "10", otherUnitCosts: "0", paymentFeePct: "0", adCostPerSale: "0" };

  it("usa precio y coste de la variante si existen y los del producto si no", () => {
    expect(variantEconomics(product, { price: "120", unitCost: "50" }).economics.unitMargin).toBe("60.00");
    expect(variantEconomics(product, { price: null, unitCost: null }).economics.unitMargin).toBe("50.00");
    expect(variantEconomics(product, { price: "120", unitCost: null }).profit.marginAfterAds).toBe("70.00");
  });
});

describe("stockAlert (CA-42)", () => {
  it("avisa con stock bajo o agotado y calla sin umbral o sin stock registrado", () => {
    expect(stockAlert(3, 5)).toBe("LOW");
    expect(stockAlert(5, 5)).toBe("LOW");
    expect(stockAlert(0, 5)).toBe("OUT");
    expect(stockAlert(0, null)).toBe("OUT");
    expect(stockAlert(3, null)).toBeNull();
    expect(stockAlert(null, 5)).toBeNull();
  });

  it("toma la peor alerta entre producto y variantes", () => {
    expect(productStockAlert({ stockQuantity: 10, lowStockThreshold: 5 }, [{ stock: 4 }, { stock: null }])).toBe("LOW");
    expect(productStockAlert({ stockQuantity: 3, lowStockThreshold: 5 }, [{ stock: 0 }])).toBe("OUT");
    expect(productStockAlert({ stockQuantity: null, lowStockThreshold: null })).toBeNull();
  });
});

describe("supplierCostStatus (CA-16)", () => {
  const now = new Date("2026-10-24T12:00:00Z");
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

  it("distingue comprobado, caducado, sin comprobar y no aplicable", () => {
    expect(supplierCostStatus("DROPSHIPPING", daysAgo(10), now)).toEqual({ kind: "OK", days: 10 });
    expect(supplierCostStatus("DROPSHIPPING", daysAgo(30), now)).toEqual({ kind: "OK", days: 30 });
    expect(supplierCostStatus("DROPSHIPPING", daysAgo(31), now)).toEqual({ kind: "STALE", days: 31 });
    expect(supplierCostStatus("DROPSHIPPING", null, now)).toEqual({ kind: "UNCHECKED", days: null });
    expect(supplierCostStatus("OWN", null, now)).toEqual({ kind: "NOT_APPLICABLE", days: null });
    expect(supplierCostStatus(null, daysAgo(40), now).kind).toBe("STALE");
  });
});

describe("compareByMargin", () => {
  it("ordena con Decimal y deja los desconocidos al final", () => {
    const items = [{ unitMargin: "10.5" }, { unitMargin: null }, { unitMargin: "-3" }, { unitMargin: "10.49" }];
    expect([...items].sort((a, b) => compareByMargin(a, b, "asc")).map((i) => i.unitMargin)).toEqual(["-3", "10.49", "10.5", null]);
    expect([...items].sort((a, b) => compareByMargin(a, b, "desc")).map((i) => i.unitMargin)).toEqual(["10.5", "10.49", "-3", null]);
  });
});

describe("validación de URL, país, porcentaje y días", () => {
  it("safeUrl solo admite http/https sin credenciales y respeta el modo https", () => {
    expect(safeUrl().safeParse("https://tienda.example/p/1").success).toBe(true);
    expect(safeUrl().safeParse("http://tienda.example").success).toBe(true);
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x.example", "https://user:pass@x.example", "no es url"]) {
      expect(safeUrl().safeParse(bad).success, bad).toBe(false);
    }
    expect(safeUrl({ httpsOnly: true }).safeParse("http://x.example/a.jpg").success).toBe(false);
    expect(safeUrl({ max: 30 }).safeParse(`https://x.example/${"a".repeat(40)}`).success).toBe(false);
    expect(optionalSafeUrl().parse("")).toBeNull();
  });

  it("optionalCountry, optionalPercent y optionalDays", () => {
    expect(optionalCountry.parse("cn")).toBe("CN");
    expect(optionalCountry.safeParse("COL").success).toBe(false);
    expect(optionalPercent().parse("3,5")).toBe("3.5");
    expect(optionalPercent().safeParse("100").success).toBe(false);
    expect(optionalPercent().safeParse("-1").success).toBe(false);
    expect(optionalPercent().safeParse("1.234").success).toBe(false);
    expect(optionalDays.parse("12")).toBe(12);
    expect(optionalDays.safeParse("366").success).toBe(false);
    expect(optionalDays.safeParse("1.5").success).toBe(false);
  });
});

describe("productos", () => {
  it("crea un producto con características, beneficios y auditoría", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, { ...baseInput, categoryName: "Cursos" });
    const detail = await getProduct(ctx, product.id);
    expect(detail.currency).toBe("COP");
    expect(detail.price.toString()).toBe("199000");
    expect(detail.category?.name).toBe("Cursos");
    expect(detail.features.filter((f) => f.kind === "FEATURE").map((f) => f.text)).toEqual(["12 lecciones", "Plantillas de edición"]);
    expect(detail.features.filter((f) => f.kind === "BENEFIT")).toHaveLength(1);
    const log = await db.auditLog.findFirst({ where: { organizationId: ctx.organizationId, action: "product.create" } });
    expect(log?.entityId).toBe(product.id);
  });

  it("valida importes, moneda y campos obligatorios", async () => {
    const ctx = await createTestTenant();
    const error = await createProduct(ctx, { ...baseInput, name: "", price: "-5", currency: "pesos" }).catch((e) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(Object.keys((error as ValidationError).fieldErrors ?? {})).toEqual(expect.arrayContaining(["name", "price", "currency"]));
    await expect(createProduct(ctx, { ...baseInput, price: "10.999" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("acepta coma decimal y deja vacíos los campos que no aplican al tipo", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, { ...baseInput, price: "19,99", currency: "USD", stockQuantity: "10", shippingCost: "3" });
    expect(product.price.toString()).toBe("19.99");
    expect(product.stockQuantity).toBeNull(); // digital: sin inventario
    expect(product.shippingCost.toString()).toBe("0");
  });

  it("un lector no puede crear ni editar productos", async () => {
    const owner = await createTestTenant();
    const viewer = await addMember(owner, "VIEWER");
    await expect(createProduct(viewer, baseInput)).rejects.toBeInstanceOf(ForbiddenError);
    const product = await createProduct(owner, baseInput);
    await expect(updateProduct(viewer, product.id, baseInput)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listProducts(viewer)).map((p) => p.id)).toContain(product.id);
  });

  it("aísla los productos entre organizaciones", async () => {
    const orgA = await createTestTenant();
    const orgB = await createTestTenant();
    const product = await createProduct(orgA, baseInput);

    expect(await listProducts(orgB)).toHaveLength(0);
    await expect(getProduct(orgB, product.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateProduct(orgB, product.id, { ...baseInput, price: "1" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(setProductStatus(orgB, product.id, "ARCHIVED")).rejects.toBeInstanceOf(NotFoundError);
    await expect(addVariant(orgB, { productId: product.id, name: "Hackeo" })).rejects.toBeInstanceOf(NotFoundError);

    const untouched = await getProduct(orgA, product.id);
    expect(untouched.price.toString()).toBe("199000");
    expect(untouched.status).toBe("DRAFT");
  });

  it("actualiza reemplazando características y registra antes/después", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, baseInput);
    await updateProduct(ctx, product.id, { ...baseInput, price: "149000", features: "Solo una" });
    const detail = await getProduct(ctx, product.id);
    expect(detail.price.toString()).toBe("149000");
    expect(detail.features.filter((f) => f.kind === "FEATURE").map((f) => f.text)).toEqual(["Solo una"]);
    const log = await db.auditLog.findFirst({ where: { entityId: product.id, action: "product.update" } });
    expect(log?.metadata).toMatchObject({ before: { price: "199000" }, after: { price: "149000" } });
  });

  it("los archivados no aparecen en el listado por defecto", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, baseInput);
    await setProductStatus(ctx, product.id, "ARCHIVED");
    expect(await listProducts(ctx)).toHaveLength(0);
    expect(await listProducts(ctx, { status: "ARCHIVED" })).toHaveLength(1);
    await expect(setProductStatus(ctx, product.id, "BORRADO")).rejects.toBeInstanceOf(AppError);
  });
});

describe("proveedor y abastecimiento del producto", () => {
  const physical = { ...baseInput, type: "PHYSICAL", shippingCost: "8000" };

  it("guarda origen, SKU del proveedor, plazos, país, comisión, publicidad y umbral (CA-14)", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, {
      ...physical,
      sourcing: "DROPSHIPPING",
      supplierSku: "SZ-001",
      leadTimeMinDays: "5",
      leadTimeMaxDays: "12",
      shipsFromCountry: "cn",
      paymentFeePct: "3,49",
      adCostPerSale: "12000",
      lowStockThreshold: "4",
      stockQuantity: "20",
    });
    const detail = await getProduct(ctx, product.id);
    expect(detail).toMatchObject({ sourcing: "DROPSHIPPING", supplierSku: "SZ-001", leadTimeMinDays: 5, leadTimeMaxDays: 12, shipsFromCountry: "CN", lowStockThreshold: 4 });
    expect(detail.paymentFeePct?.toString()).toBe("3.49");
    expect(detail.adCostPerSale?.toString()).toBe("12000");

    // Vacíos = desconocido (null), no 0.
    const empty = await createProduct(ctx, { ...physical, sourcing: "", paymentFeePct: "", adCostPerSale: "", lowStockThreshold: "" });
    expect(empty).toMatchObject({ sourcing: null, paymentFeePct: null, adCostPerSale: null, lowStockThreshold: null });
  });

  it("rechaza plazo mín. > máx., país de más de 2 letras y comisión fuera de rango (CA-14)", async () => {
    const ctx = await createTestTenant();
    const error = await createProduct(ctx, {
      ...physical,
      leadTimeMinDays: "10",
      leadTimeMaxDays: "3",
      shipsFromCountry: "CHN",
      paymentFeePct: "100",
      sourcing: "INVENTADO",
    }).catch((e) => e);
    expect(error).toBeInstanceOf(ValidationError);
    const fields = (error as ValidationError).fieldErrors ?? {};
    expect(Object.keys(fields)).toEqual(expect.arrayContaining(["shipsFromCountry", "paymentFeePct", "sourcing"]));
    await expect(createProduct(ctx, { ...physical, paymentFeePct: "-1" })).rejects.toBeInstanceOf(ValidationError);
    const order = await createProduct(ctx, { ...physical, leadTimeMinDays: "10", leadTimeMaxDays: "3" }).catch((e) => e);
    expect((order as ValidationError).fieldErrors?.leadTimeMaxDays).toEqual(["El plazo máximo no puede ser menor que el mínimo."]);
  });

  it("no asocia un proveedor de otra organización (CA-12)", async () => {
    const orgA = await createTestTenant();
    const orgB = await createTestTenant();
    const foreign = await createSupplier(orgB, { name: "Ajeno" });
    const error = await createProduct(orgA, { ...physical, supplierId: foreign.id }).catch((e) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).fieldErrors?.supplierId).toEqual(["Elige un proveedor de la lista."]);
    expect(await db.product.count({ where: { organizationId: orgA.organizationId } })).toBe(0);

    const product = await createProduct(orgA, physical);
    await expect(updateProduct(orgA, product.id, { ...physical, supplierId: foreign.id })).rejects.toBeInstanceOf(ValidationError);
    expect((await getProduct(orgA, product.id)).supplierId).toBeNull();
  });

  it("«o crea uno nuevo» crea el proveedor o reutiliza el existente en la misma operación (CA-13)", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, { ...physical, newSupplierName: "Taller Medellín" });
    const detail = await getProduct(ctx, product.id);
    expect(detail.supplier?.name).toBe("Taller Medellín");
    expect(await db.auditLog.count({ where: { organizationId: ctx.organizationId, action: "supplier.create" } })).toBe(1);

    // Mismo nombre con otras mayúsculas: se reutiliza y no se duplica.
    const second = await createProduct(ctx, { ...physical, name: "Otro", newSupplierName: "taller medellín" });
    expect(second.supplierId).toBe(detail.supplierId);
    expect(await db.supplier.count({ where: { organizationId: ctx.organizationId } })).toBe(1);

    // Si la validación del producto falla, no se crea el proveedor.
    await expect(createProduct(ctx, { ...physical, price: "", newSupplierName: "Fantasma" })).rejects.toBeInstanceOf(ValidationError);
    expect(await db.supplier.count({ where: { organizationId: ctx.organizationId, name: "Fantasma" } })).toBe(0);
  });

  it("registra antes/después de precio, costes, comisión, publicidad y proveedor (CA-17)", async () => {
    const ctx = await createTestTenant();
    const supplier = await createSupplier(ctx, { name: "Proveedor A" });
    const product = await createProduct(ctx, { ...physical, paymentFeePct: "3", adCostPerSale: "1000" });
    await updateProduct(ctx, product.id, {
      ...physical,
      price: "210000",
      unitCost: "16000",
      shippingCost: "9000",
      otherUnitCosts: "6000",
      paymentFeePct: "4,5",
      adCostPerSale: "",
      supplierId: supplier.id,
    });
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: product.id, action: "product.update" } });
    expect(log.riskLevel).toBe(2);
    expect(log.metadata).toEqual({
      before: { price: "199000", unitCost: "15000", shippingCost: "8000", otherUnitCosts: "5000", paymentFeePct: "3", adCostPerSale: "1000", supplierId: null, status: "DRAFT", cashOnDelivery: false },
      after: { price: "210000", unitCost: "16000", shippingCost: "9000", otherUnitCosts: "6000", paymentFeePct: "4.5", adCostPerSale: null, supplierId: supplier.id, status: "DRAFT", cashOnDelivery: false },
    });
  });
});

describe("enlaces, coste comprobado y variantes", () => {
  it("añade hasta 10 enlaces, rechaza el undécimo y audita solo el dominio (CA-15)", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, baseInput);
    await expect(addSupplierLink(ctx, { productId: product.id, url: "javascript:alert(1)" })).rejects.toBeInstanceOf(ValidationError);
    await expect(addSupplierLink(ctx, { productId: product.id, url: "https://user:pw@tienda.example.com/x" })).rejects.toBeInstanceOf(ValidationError);
    await expect(addSupplierLink(ctx, { productId: product.id, url: "https://tienda.example.com", label: "x".repeat(81) })).rejects.toBeInstanceOf(ValidationError);

    // Altas concurrentes: el bloqueo de la fila evita superar el máximo.
    const results = await Promise.allSettled(
      Array.from({ length: 11 }, (_, i) => addSupplierLink(ctx, { productId: product.id, url: `https://tienda.example.com/p/${i}?ref=abc`, label: `Enlace ${i}` })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(10);
    const rejected = results.find((r) => r.status === "rejected");
    expect((rejected as PromiseRejectedResult).reason).toBeInstanceOf(ValidationError);
    expect((await getProduct(ctx, product.id)).supplierLinks).toHaveLength(10);

    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: product.id, action: "product.link.create" } });
    expect(log.metadata).toEqual({ host: "tienda.example.com" });

    const link = (await getProduct(ctx, product.id)).supplierLinks[0];
    const other = await createTestTenant();
    await expect(deleteSupplierLink(other, link.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(addSupplierLink(other, { productId: product.id, url: "https://x.example.com" })).rejects.toBeInstanceOf(NotFoundError);
    await deleteSupplierLink(ctx, link.id);
    expect((await getProduct(ctx, product.id)).supplierLinks).toHaveLength(9);
    expect(await db.auditLog.count({ where: { entityId: product.id, action: "product.link.delete" } })).toBe(1);
  });

  it("marca el coste del proveedor como comprobado con la hora del servicio (CA-16)", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, { ...baseInput, sourcing: "DROPSHIPPING" });
    const now = new Date("2026-10-24T15:00:00Z");
    await markSupplierCostChecked(ctx, product.id, now);
    const detail = await getProduct(ctx, product.id);
    expect(detail.supplierCostCheckedAt?.toISOString()).toBe(now.toISOString());
    expect(supplierCostStatus(detail.sourcing, detail.supplierCostCheckedAt, new Date("2026-11-03T15:00:00Z")).kind).toBe("OK");
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: product.id, action: "product.supplierCost.checked" } });
    expect(log.metadata).toEqual({ at: now.toISOString() });
    const viewer = await addMember(ctx, "VIEWER");
    await expect(markSupplierCostChecked(viewer, product.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(markSupplierCostChecked(await createTestTenant(), product.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("edita el stock y los datos de una variante y audita los cambios (CA-18)", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, { ...baseInput, type: "PHYSICAL" });
    const variant = await addVariant(ctx, { productId: product.id, name: "Talla M", price: "210000" });
    const updated = await updateVariant(ctx, { variantId: variant.id, name: "Talla M", price: "210000", unitCost: "20000", stock: "3" });
    expect(updated.stock).toBe(3);
    expect(updated.unitCost?.toString()).toBe("20000");
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: product.id, action: "product.variant.update" } });
    expect(log.metadata).toEqual({
      variant: "Talla M",
      variantId: variant.id,
      changes: { unitCost: { before: null, after: "20000" }, stock: { before: null, after: 3 } },
    });
    await expect(updateVariant(ctx, { variantId: variant.id, name: "Talla M", stock: "-1" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateVariant(await createTestTenant(), { variantId: variant.id, name: "Hackeo" })).rejects.toBeInstanceOf(NotFoundError);
    const viewer = await addMember(ctx, "VIEWER");
    await expect(updateVariant(viewer, { variantId: variant.id, name: "X" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
