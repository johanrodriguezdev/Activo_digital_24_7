import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "@/server/db";
import { audit } from "@/server/audit";
import { NotFoundError, parseInput, PolicyError, ValidationError } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { optionalCountry, optionalDays, optionalSafeUrl, optionalText, requiredText } from "@/server/validation";

export const supplierInputSchema = z
  .object({
    name: requiredText(120, "Escribe el nombre del proveedor."),
    website: optionalSafeUrl(),
    contactInfo: optionalText(500),
    country: optionalCountry,
    defaultLeadTimeMinDays: optionalDays,
    defaultLeadTimeMaxDays: optionalDays,
    notes: optionalText(2000),
  })
  .superRefine((data, ctx) => {
    if (data.defaultLeadTimeMinDays !== null && data.defaultLeadTimeMaxDays !== null && data.defaultLeadTimeMinDays > data.defaultLeadTimeMaxDays) {
      ctx.addIssue({ code: "custom", path: ["defaultLeadTimeMaxDays"], message: "El plazo máximo no puede ser menor que el mínimo." });
    }
  });
export type SupplierInput = z.input<typeof supplierInputSchema>;

const DUPLICATE_NAME = "Ya existe un proveedor con ese nombre.";

function isUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

function duplicateNameError() {
  return new ValidationError("Revisa los campos marcados.", { name: [DUPLICATE_NAME] });
}

/** Proveedor con el mismo nombre (sin distinguir mayúsculas) en la organización, salvo `exceptId`. */
async function findByName(client: Tx | typeof db, organizationId: string, name: string, exceptId?: string) {
  return client.supplier.findFirst({
    where: { organizationId, name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true, name: true },
  });
}

export async function listSuppliers(ctx: TenantContext, filters: { q?: string } = {}) {
  assertCan(ctx, "data:read");
  const where: Prisma.SupplierWhereInput = { organizationId: ctx.organizationId };
  const q = filters.q?.trim().slice(0, 100);
  if (q) where.name = { contains: q, mode: "insensitive" };
  const suppliers = await db.supplier.findMany({
    where,
    include: { _count: { select: { products: { where: { status: { not: "ARCHIVED" } } } } } },
    orderBy: { name: "asc" },
    take: 200,
  });
  return suppliers.map(({ _count, ...supplier }) => ({ ...supplier, productCount: _count.products }));
}

/** Lista breve para el selector del formulario de producto. */
export async function listSupplierOptions(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  return db.supplier.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } });
}

export async function getSupplier(ctx: TenantContext, supplierId: string) {
  assertCan(ctx, "data:read");
  const supplier = await db.supplier.findFirst({
    where: { id: supplierId, organizationId: ctx.organizationId },
    include: {
      products: {
        where: { status: { not: "ARCHIVED" } },
        select: {
          id: true,
          name: true,
          status: true,
          price: true,
          currency: true,
          assets: { where: { kind: "IMAGE" }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], take: 1 },
        },
        orderBy: { name: "asc" },
        take: 200,
      },
      // Para el borrado cuentan también los archivados.
      _count: { select: { products: true } },
    },
  });
  if (!supplier) throw new NotFoundError("El proveedor");
  const { _count, products, ...rest } = supplier;
  return {
    ...rest,
    products: products.map(({ assets, ...product }) => ({ ...product, primaryImage: assets[0] ?? null })),
    totalProductCount: _count.products,
  };
}

function supplierData(data: z.output<typeof supplierInputSchema>) {
  return {
    name: data.name,
    website: data.website,
    contactInfo: data.contactInfo,
    country: data.country,
    defaultLeadTimeMinDays: data.defaultLeadTimeMinDays,
    defaultLeadTimeMaxDays: data.defaultLeadTimeMaxDays,
    notes: data.notes,
  };
}

export async function createSupplier(ctx: TenantContext, input: unknown) {
  assertCan(ctx, "data:write");
  const data = parseInput(supplierInputSchema, input);
  if (await findByName(db, ctx.organizationId, data.name)) throw duplicateNameError();
  try {
    return await db.$transaction(async (tx) => {
      const supplier = await tx.supplier.create({ data: { ...supplierData(data), organizationId: ctx.organizationId } });
      await audit(ctx, { action: "supplier.create", entityType: "Supplier", entityId: supplier.id, riskLevel: 1, metadata: { name: supplier.name } }, tx);
      return supplier;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateNameError();
    throw error;
  }
}

export async function updateSupplier(ctx: TenantContext, supplierId: string, input: unknown) {
  assertCan(ctx, "data:write");
  const data = parseInput(supplierInputSchema, input);
  const existing = await db.supplier.findFirst({ where: { id: supplierId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!existing) throw new NotFoundError("El proveedor");
  if (await findByName(db, ctx.organizationId, data.name, supplierId)) throw duplicateNameError();
  try {
    return await db.$transaction(async (tx) => {
      const supplier = await tx.supplier.update({ where: { id: supplierId }, data: supplierData(data) });
      await audit(ctx, { action: "supplier.update", entityType: "Supplier", entityId: supplier.id, riskLevel: 1, metadata: { name: supplier.name } }, tx);
      return supplier;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateNameError();
    throw error;
  }
}

/** Solo se elimina un proveedor sin productos (incluidos los archivados): no hay borrado en cascada. */
export async function deleteSupplier(ctx: TenantContext, supplierId: string) {
  assertCan(ctx, "data:write");
  await db.$transaction(async (tx) => {
    const supplier = await tx.supplier.findFirst({ where: { id: supplierId, organizationId: ctx.organizationId }, select: { id: true, name: true } });
    if (!supplier) throw new NotFoundError("El proveedor");
    const products = await tx.product.count({ where: { supplierId, organizationId: ctx.organizationId } });
    if (products > 0) {
      throw new PolicyError(
        `Reasigna o quita el proveedor de ${products === 1 ? "su producto" : `sus ${products} productos`} antes de eliminarlo (los archivados también cuentan).`,
      );
    }
    await tx.supplier.delete({ where: { id: supplier.id } });
    await audit(ctx, { action: "supplier.delete", entityType: "Supplier", entityId: supplier.id, riskLevel: 2, metadata: { name: supplier.name } }, tx);
  });
}

/**
 * Proveedor de un producto: el elegido (debe ser de la organización) o uno nuevo por nombre, que se
 * reutiliza si ya existe. Se ejecuta dentro de la transacción del producto.
 */
export async function resolveSupplierForProduct(
  ctx: TenantContext,
  tx: Tx,
  input: { supplierId: string | null; newSupplierName: string | null },
  /** Solo al crear un proveedor nuevo (p. ej. «Dropi» con país CO). */
  createDefaults?: { country?: string },
): Promise<string | null> {
  if (input.newSupplierName) {
    const existing = await findByName(tx, ctx.organizationId, input.newSupplierName);
    if (existing) return existing.id;
    const supplier = await tx.supplier.create({ data: { organizationId: ctx.organizationId, name: input.newSupplierName, country: createDefaults?.country ?? null } });
    await audit(ctx, { action: "supplier.create", entityType: "Supplier", entityId: supplier.id, riskLevel: 1, metadata: { name: supplier.name } }, tx);
    return supplier.id;
  }
  if (!input.supplierId) return null;
  const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!supplier) throw new ValidationError("Revisa los campos marcados.", { supplierId: ["Elige un proveedor de la lista."] });
  return supplier.id;
}
