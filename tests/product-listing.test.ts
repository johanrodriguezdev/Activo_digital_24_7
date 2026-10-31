import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { CSV_EXPORT_LIMIT, CSV_TRUNCATED_LINE, exportProductsCsv } from "@/server/modules/products/export";
import { addProductImageUrl } from "@/server/modules/products/images";
import {
  addSupplierLink,
  addVariant,
  countActiveFilters,
  countStockAlerts,
  createProduct,
  duplicateProduct,
  getProduct,
  listProducts,
  markSupplierCostChecked,
  parseProductFilters,
} from "@/server/modules/products/service";
import { createSupplier } from "@/server/modules/suppliers/service";
import { addMember, createTestTenant } from "./helpers";

const base = { type: "PHYSICAL", currency: "COP", unitCost: "0" };

describe("parseProductFilters", () => {
  it("acepta los nombres de la URL, ignora los valores inválidos y omite el orden por defecto", () => {
    expect(
      parseProductFilters({
        q: "  taza ",
        estado: "ACTIVE",
        type: "PHYSICAL",
        categoria: "cat_1",
        proveedor: "sup-1",
        origen: "DROPSHIPPING",
        disponibilidad: "stock_bajo",
        orden: "margen_desc",
      }),
    ).toEqual({
      q: "taza",
      status: "ACTIVE",
      type: "PHYSICAL",
      categoryId: "cat_1",
      supplierId: "sup-1",
      sourcing: "DROPSHIPPING",
      availability: "stock_bajo",
      orden: "margen_desc",
    });
    expect(
      parseProductFilters({ estado: "BORRADO", origen: "x", disponibilidad: "pocas", orden: "nombre", categoria: "a b", proveedor: "'; drop" }),
    ).toEqual({});
    expect(parseProductFilters({ orden: "reciente", disponibilidad: "OUT_OF_STOCK" })).toEqual({ availability: "OUT_OF_STOCK" });
    expect(countActiveFilters({ q: "a", orden: "precio_asc", sourcing: "OWN" })).toBe(2);
  });
});

describe("listado de productos", () => {
  it("filtra por categoría, proveedor, origen y disponibilidad combinados con búsqueda, tipo y estado (CA-37)", async () => {
    const ctx = await createTestTenant();
    const supplier = await createSupplier(ctx, { name: "Proveedor Uno" });
    const a = await createProduct(ctx, {
      ...base,
      name: "Taza térmica",
      price: "50000",
      categoryName: "Cocina",
      supplierId: supplier.id,
      sourcing: "DROPSHIPPING",
      availability: "LIMITED",
      status: "ACTIVE",
    });
    const b = await createProduct(ctx, { ...base, name: "Taza de cerámica", price: "30000", categoryName: "Cocina", sourcing: "OWN" });
    const c = await createProduct(ctx, { ...base, name: "Libro", type: "DIGITAL", price: "20000", sourcing: "DIGITAL", availability: "PREORDER" });
    const categoryId = (await getProduct(ctx, a.id)).categoryId!;

    const ids = async (params: Record<string, string>) => (await listProducts(ctx, parseProductFilters(params))).map((p) => p.id).sort();
    expect(await ids({ categoria: categoryId })).toEqual([a.id, b.id].sort());
    expect(await ids({ proveedor: supplier.id })).toEqual([a.id]);
    expect(await ids({ origen: "DIGITAL" })).toEqual([c.id]);
    expect(await ids({ disponibilidad: "PREORDER" })).toEqual([c.id]);
    expect(await ids({ q: "taza", categoria: categoryId, origen: "OWN" })).toEqual([b.id]);
    expect(await ids({ q: "taza", estado: "ACTIVE" })).toEqual([a.id]);
    expect(await ids({ type: "DIGITAL", origen: "OWN" })).toEqual([]);
    // Un filtro inválido se ignora: no vacía el listado.
    expect(await ids({ origen: "PIRATA" })).toHaveLength(3);

    const [item] = await listProducts(ctx, { supplierId: supplier.id });
    expect(item.supplier).toEqual({ id: supplier.id, name: "Proveedor Uno" });
    expect(item.category?.name).toBe("Cocina");
    expect(item.economics.unitMargin).toBe("50000.00");
    expect(item.supplierCost.kind).toBe("UNCHECKED");
    expect(item.primaryImage).toBeNull();
  });

  it("ordena por precio y por margen en ambos sentidos (CA-38)", async () => {
    const ctx = await createTestTenant();
    // Precio: barato < medio < caro. Margen: medio (5000) < caro (8000) < barato (9000).
    const cheap = await createProduct(ctx, { ...base, name: "Barato", price: "10000", unitCost: "1000" });
    const mid = await createProduct(ctx, { ...base, name: "Medio", price: "20000", unitCost: "15000" });
    const dear = await createProduct(ctx, { ...base, name: "Caro", price: "30000", unitCost: "22000" });
    const order = async (orden: string) => (await listProducts(ctx, { orden })).map((p) => p.id);
    expect(await order("precio_asc")).toEqual([cheap.id, mid.id, dear.id]);
    expect(await order("precio_desc")).toEqual([dear.id, mid.id, cheap.id]);
    expect(await order("margen_asc")).toEqual([mid.id, dear.id, cheap.id]);
    expect(await order("margen_desc")).toEqual([cheap.id, dear.id, mid.id]);
    // «reciente» (por defecto): el último modificado primero.
    expect(await order("reciente")).toEqual([dear.id, mid.id, cheap.id]);
  });

  it("stock 3 con umbral 5 es «Stock bajo», stock 0 es «Sin stock» y sin umbral no avisa; el contador coincide (CA-42)", async () => {
    const ctx = await createTestTenant();
    const low = await createProduct(ctx, { ...base, name: "Bajo", price: "1000", stockQuantity: "3", lowStockThreshold: "5" });
    const out = await createProduct(ctx, { ...base, name: "Agotado", price: "1000", stockQuantity: "0" });
    await createProduct(ctx, { ...base, name: "Sin umbral", price: "1000", stockQuantity: "3" });
    await createProduct(ctx, { ...base, name: "Suficiente", price: "1000", stockQuantity: "9", lowStockThreshold: "5" });
    // Variante agotada en un producto con stock suficiente: cuenta como alerta (S-5).
    const variantOut = await createProduct(ctx, { ...base, name: "Variante agotada", price: "1000", stockQuantity: "20", lowStockThreshold: "2" });
    await addVariant(ctx, { productId: variantOut.id, name: "Talla S", stock: "0" });
    // Archivado con alerta: no cuenta.
    await createProduct(ctx, { ...base, name: "Archivado", price: "1000", stockQuantity: "0", status: "ARCHIVED" });

    const all = await listProducts(ctx);
    const alertOf = (id: string) => all.find((p) => p.id === id)?.stockAlert;
    expect(alertOf(low.id)).toBe("LOW");
    expect(alertOf(out.id)).toBe("OUT");
    expect(all.find((p) => p.name === "Sin umbral")?.stockAlert).toBeNull();
    expect(all.find((p) => p.name === "Suficiente")?.stockAlert).toBeNull();
    expect(alertOf(variantOut.id)).toBe("OUT");
    expect(all.find((p) => p.id === variantOut.id)?.lowStockVariantCount).toBe(1);

    const filtered = await listProducts(ctx, { availability: "stock_bajo" });
    expect(filtered.map((p) => p.id).sort()).toEqual([low.id, out.id, variantOut.id].sort());
    expect(await countStockAlerts(ctx)).toBe(3);
    expect(await countStockAlerts(await createTestTenant())).toBe(0);
  });
});

describe("duplicar producto (CA-39)", () => {
  it("crea una copia en borrador con datos, características, variantes, enlaces e imágenes por URL, sin las subidas", async () => {
    const ctx = await createTestTenant();
    const supplier = await createSupplier(ctx, { name: "Proveedor Dos" });
    const source = await createProduct(ctx, {
      ...base,
      name: "Lámpara de escritorio",
      status: "ACTIVE",
      price: "80000",
      unitCost: "30000",
      shippingCost: "5000",
      paymentFeePct: "3.5",
      adCostPerSale: "9000",
      categoryName: "Hogar",
      supplierId: supplier.id,
      sourcing: "DROPSHIPPING",
      supplierSku: "LMP-1",
      leadTimeMinDays: "5",
      leadTimeMaxDays: "12",
      shipsFromCountry: "cn",
      stockQuantity: "7",
      lowStockThreshold: "2",
      features: "Luz cálida\nUSB-C",
      benefits: "Menos fatiga visual",
    });
    await markSupplierCostChecked(ctx, source.id);
    await addVariant(ctx, { productId: source.id, name: "Negra", price: "85000", stock: "3" });
    await addSupplierLink(ctx, { productId: source.id, url: "https://proveedor.example/lampara", label: "Tienda" });
    // Imagen subida (sin archivo: no se lee en esta prueba) y una por URL.
    await db.productAsset.create({
      data: { productId: source.id, kind: "IMAGE", storageKey: "org/x/abc.jpg", fileName: "foto.jpg", mimeType: "image/jpeg", sizeBytes: 10, position: 0 },
    });
    await addProductImageUrl(ctx, { productId: source.id, url: "https://cdn.example/lampara.webp", altText: "Lámpara negra" });

    const copy = await duplicateProduct(ctx, source.id);
    expect(copy.id).not.toBe(source.id);
    const [original, dup] = await Promise.all([getProduct(ctx, source.id), getProduct(ctx, copy.id)]);
    expect(dup.name).toBe("Copia de Lámpara de escritorio");
    expect(dup.status).toBe("DRAFT");
    expect(dup.supplierCostCheckedAt).toBeNull();
    expect(original.supplierCostCheckedAt).not.toBeNull();
    for (const field of ["price", "unitCost", "shippingCost", "paymentFeePct", "adCostPerSale"] as const) {
      expect(dup[field]?.toString()).toBe(original[field]?.toString());
    }
    expect([dup.categoryId, dup.supplierId, dup.sourcing, dup.supplierSku, dup.shipsFromCountry]).toEqual([
      original.categoryId,
      original.supplierId,
      "DROPSHIPPING",
      "LMP-1",
      "CN",
    ]);
    expect([dup.leadTimeMinDays, dup.leadTimeMaxDays, dup.stockQuantity, dup.lowStockThreshold]).toEqual([5, 12, 7, 2]);
    expect(dup.features.map((f) => [f.kind, f.text])).toEqual(original.features.map((f) => [f.kind, f.text]));
    expect(dup.variants.map((v) => [v.name, v.price?.toString(), v.stock])).toEqual([["Negra", "85000", 3]]);
    expect(dup.supplierLinks.map((l) => [l.url, l.label])).toEqual([["https://proveedor.example/lampara", "Tienda"]]);
    expect(dup.assets).toHaveLength(1);
    expect(dup.assets[0]).toMatchObject({ externalUrl: "https://cdn.example/lampara.webp", altText: "Lámpara negra", storageKey: "", position: 0 });

    // El original no cambia.
    expect(original.name).toBe("Lámpara de escritorio");
    expect(original.status).toBe("ACTIVE");
    expect(original.assets).toHaveLength(2);
    expect(original.variants).toHaveLength(1);

    const log = await db.auditLog.findFirstOrThrow({ where: { organizationId: ctx.organizationId, action: "product.duplicate" } });
    expect(log.entityId).toBe(copy.id);
    expect(log.metadata).toEqual({ sourceId: source.id, skippedUploads: 1 });
  });

  it("recorta el nombre a 160 caracteres, exige escritura y no duplica productos de otra organización", async () => {
    const ctx = await createTestTenant();
    const long = await createProduct(ctx, { ...base, name: "x".repeat(160), price: "1000" });
    expect((await duplicateProduct(ctx, long.id)).name).toHaveLength(160);

    const viewer = await addMember(ctx, "VIEWER");
    await expect(duplicateProduct(viewer, long.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(duplicateProduct(await createTestTenant(), long.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("exportar CSV (CA-40)", () => {
  it("descarga BOM, `;`, columnas fijas y solo los productos de la organización que cumplen los filtros", async () => {
    const ctx = await createTestTenant();
    const viewer = await addMember(ctx, "VIEWER");
    await createProduct(ctx, {
      ...base,
      name: "=HYPERLINK(\"http://x\")",
      price: "1000",
      unitCost: "1500",
      sourcing: "DROPSHIPPING",
      categoryName: "Cocina; menaje",
    });
    await createProduct(ctx, { ...base, name: "Otro", price: "5000", sourcing: "OWN" });
    const other = await createTestTenant();
    await createProduct(other, { ...base, name: "Ajeno", price: "1000", sourcing: "DROPSHIPPING" });

    const now = new Date("2026-10-24T15:00:00Z");
    const csv = await exportProductsCsv(viewer, { sourcing: "DROPSHIPPING" }, now);
    expect(csv.filename).toMatch(/^productos-2026-10-2[34]\.csv$/);
    expect(csv.rows).toBe(1);
    expect(csv.truncated).toBe(false);
    expect(csv.body.startsWith("﻿")).toBe(true);

    const lines = csv.body.slice(1).split("\r\n").filter(Boolean);
    expect(lines).toHaveLength(2);
    const header = lines[0].split(";");
    expect(header).toHaveLength(27);
    expect(header.slice(0, 4)).toEqual(["id", "nombre", "tipo", "estado"]);
    expect(header.at(-1)).toBe("enlaces del proveedor");
    const line = lines[1];
    // Fórmula neutralizada (CA-41), separador dentro de comillas y margen negativo como número.
    expect(line).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(line).toContain(`"Cocina; menaje"`);
    expect(line).toContain(";Dropshipping;");
    expect(line).toContain(";-500;");
    expect(csv.body).not.toContain("Ajeno");
    expect(csv.body).not.toContain("Otro");

    const log = await db.auditLog.findFirstOrThrow({ where: { organizationId: ctx.organizationId, action: "product.export" } });
    expect(log.actorUserId).toBe(viewer.userId);
    expect(log.metadata).toEqual({ rows: 1, truncated: false, filters: { sourcing: "DROPSHIPPING" } });
  });

  it("ignora los filtros inválidos y expone el tope de filas", async () => {
    const ctx = await createTestTenant();
    await createProduct(ctx, { ...base, name: "Uno", price: "1000" });
    const csv = await exportProductsCsv(ctx, { sourcing: "<script>", orden: "x" });
    expect(csv.rows).toBe(1);
    expect(CSV_EXPORT_LIMIT).toBe(5000);
    expect(CSV_TRUNCATED_LINE).toBe("# Exportación truncada a 5000 filas");
  });
});
