import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError, ValidationError } from "@/server/errors";
import { createProduct, setProductStatus } from "@/server/modules/products/service";
import {
  createSupplier,
  deleteSupplier,
  getSupplier,
  listSupplierOptions,
  listSuppliers,
  updateSupplier,
} from "@/server/modules/suppliers/service";
import { addMember, createTestTenant } from "./helpers";

const supplierInput = {
  name: "Proveedor Shenzhen",
  website: "https://proveedor.example.com/tienda",
  contactInfo: "ventas@proveedor.example.com",
  country: "cn",
  defaultLeadTimeMinDays: "7",
  defaultLeadTimeMaxDays: "15",
  notes: "Paga por adelantado.",
};

const productInput = {
  name: "Lámpara LED",
  type: "PHYSICAL",
  currency: "COP",
  price: "89000",
  unitCost: "30000",
};

describe("proveedores", () => {
  it("crea, edita y lista solo los de la organización con su número de productos (CA-7, CA-8)", async () => {
    const orgA = await createTestTenant();
    const orgB = await createTestTenant();
    const supplier = await createSupplier(orgA, supplierInput);
    expect(supplier.country).toBe("CN");
    expect(supplier.defaultLeadTimeMinDays).toBe(7);
    await createSupplier(orgB, { name: "Otro" });

    await createProduct(orgA, { ...productInput, supplierId: supplier.id });
    const archived = await createProduct(orgA, { ...productInput, name: "Archivado", supplierId: supplier.id });
    await setProductStatus(orgA, archived.id, "ARCHIVED");

    const list = await listSuppliers(orgA);
    expect(list.map((s) => s.name)).toEqual(["Proveedor Shenzhen"]);
    expect(list[0].productCount).toBe(1); // los archivados no se cuentan en el listado
    expect(await listSuppliers(orgA, { q: "shenz" })).toHaveLength(1);
    expect(await listSuppliers(orgA, { q: "nada" })).toHaveLength(0);
    expect((await listSupplierOptions(orgA)).map((s) => s.id)).toEqual([supplier.id]);

    const detail = await getSupplier(orgA, supplier.id);
    expect(detail.products.map((p) => p.name)).toEqual(["Lámpara LED"]);
    expect(detail.totalProductCount).toBe(2);

    await updateSupplier(orgA, supplier.id, { ...supplierInput, name: "Proveedor SZ", website: "" });
    const updated = await getSupplier(orgA, supplier.id);
    expect(updated.name).toBe("Proveedor SZ");
    expect(updated.website).toBeNull();
    const actions = (await db.auditLog.findMany({ where: { organizationId: orgA.organizationId, entityType: "Supplier" }, orderBy: { createdAt: "asc" } })).map((l) => l.action);
    expect(actions).toEqual(["supplier.create", "supplier.update"]);
  });

  it("valida web, país y plazos", async () => {
    const ctx = await createTestTenant();
    const error = await createSupplier(ctx, {
      ...supplierInput,
      website: "javascript:alert(1)",
      country: "CHN",
      defaultLeadTimeMinDays: "20",
      defaultLeadTimeMaxDays: "10",
    }).catch((e) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(Object.keys((error as ValidationError).fieldErrors ?? {})).toEqual(expect.arrayContaining(["website", "country"]));
    const order = await createSupplier(ctx, { ...supplierInput, defaultLeadTimeMinDays: "20", defaultLeadTimeMaxDays: "10" }).catch((e) => e);
    expect((order as ValidationError).fieldErrors?.defaultLeadTimeMaxDays).toEqual(["El plazo máximo no puede ser menor que el mínimo."]);
  });

  it("rechaza un nombre repetido (sin distinguir mayúsculas) con error de campo", async () => {
    const ctx = await createTestTenant();
    const first = await createSupplier(ctx, supplierInput);
    const other = await createSupplier(ctx, { name: "Otro proveedor" });
    const duplicate = await createSupplier(ctx, { name: "proveedor SHENZHEN" }).catch((e) => e);
    expect(duplicate).toBeInstanceOf(ValidationError);
    expect((duplicate as ValidationError).fieldErrors?.name).toEqual(["Ya existe un proveedor con ese nombre."]);
    const rename = await updateSupplier(ctx, other.id, { name: "Proveedor Shenzhen" }).catch((e) => e);
    expect((rename as ValidationError).fieldErrors?.name).toEqual(["Ya existe un proveedor con ese nombre."]);
    // Guardar el mismo proveedor con su propio nombre no es un duplicado.
    await expect(updateSupplier(ctx, first.id, supplierInput)).resolves.toMatchObject({ id: first.id });
    // Otra organización puede usar el mismo nombre.
    const otherOrg = await createTestTenant();
    await expect(createSupplier(otherOrg, supplierInput)).resolves.toMatchObject({ name: "Proveedor Shenzhen" });
  });

  it("un lector ve los proveedores pero no puede escribir (CA-9)", async () => {
    const owner = await createTestTenant();
    const viewer = await addMember(owner, "VIEWER");
    const supplier = await createSupplier(owner, supplierInput);
    expect(await listSuppliers(viewer)).toHaveLength(1);
    await expect(getSupplier(viewer, supplier.id)).resolves.toMatchObject({ id: supplier.id });
    await expect(createSupplier(viewer, { name: "Nuevo" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateSupplier(viewer, supplier.id, supplierInput)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteSupplier(viewer, supplier.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("aísla los proveedores entre organizaciones (CA-10)", async () => {
    const orgA = await createTestTenant();
    const orgB = await createTestTenant();
    const supplier = await createSupplier(orgA, supplierInput);
    expect(await listSuppliers(orgB)).toHaveLength(0);
    await expect(getSupplier(orgB, supplier.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateSupplier(orgB, supplier.id, { name: "Robado" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteSupplier(orgB, supplier.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await getSupplier(orgA, supplier.id)).name).toBe("Proveedor Shenzhen");
  });

  it("no elimina un proveedor con productos, ni siquiera archivados; sin productos, lo elimina y lo audita (CA-11)", async () => {
    const ctx = await createTestTenant();
    const supplier = await createSupplier(ctx, supplierInput);
    const product = await createProduct(ctx, { ...productInput, supplierId: supplier.id });
    await setProductStatus(ctx, product.id, "ARCHIVED");

    const blocked = await deleteSupplier(ctx, supplier.id).catch((e) => e);
    expect(blocked).toBeInstanceOf(PolicyError);
    expect((blocked as PolicyError).message).toContain("Reasigna o quita el proveedor de su producto");
    expect(await db.supplier.count({ where: { id: supplier.id } })).toBe(1);

    await db.product.update({ where: { id: product.id }, data: { supplierId: null } });
    await deleteSupplier(ctx, supplier.id);
    expect(await db.supplier.count({ where: { id: supplier.id } })).toBe(0);
    const log = await db.auditLog.findFirst({ where: { organizationId: ctx.organizationId, action: "supplier.delete" } });
    expect(log).toMatchObject({ entityId: supplier.id, riskLevel: 2, metadata: { name: "Proveedor Shenzhen" } });
  });
});
