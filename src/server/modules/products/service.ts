import "server-only";
import { z } from "zod";
import type { Prisma, Product } from "@/generated/prisma/client";
import { Availability, ProductSourcing, ProductStatus, ProductType } from "@/generated/prisma/enums";
import { db, type Tx } from "@/server/db";
import { audit } from "@/server/audit";
import { ForbiddenError, NotFoundError, parseInput, ValidationError } from "@/server/errors";
import { dec } from "@/lib/money";
import { assertCan, type TenantContext } from "@/server/permissions";
import { resolveSupplierForProduct } from "@/server/modules/suppliers/service";
import { isExternalAsset } from "@/lib/product-images";
import { compareByMargin, productStockAlert, profitability, stockAlert, supplierCostStatus, unitEconomics, variantEconomics } from "./calculations";
import {
  boolFromForm,
  currency,
  id,
  lines,
  money,
  moneyOrZero,
  optionalCountry,
  optionalDays,
  optionalId,
  optionalInt,
  optionalMoney,
  optionalPercent,
  optionalText,
  requiredText,
  safeUrl,
} from "@/server/validation";

export const productInputSchema = z
  .object({
  name: requiredText(160, "Escribe el nombre del producto."),
  type: z.enum(ProductType, { error: "Elige el tipo de producto." }),
  status: z.enum(ProductStatus).default("DRAFT"),
  description: optionalText(5000),
  targetAudience: optionalText(1000),
  categoryName: optionalText(80),
  sourcing: z.preprocess((v) => (v === "" ? null : v), z.enum(ProductSourcing, { error: "Elige un origen de la lista." }).nullable().optional()).transform((v) => v ?? null),
  supplierId: optionalId,
  newSupplierName: optionalText(120),
  supplierSku: optionalText(64),
  leadTimeMinDays: optionalDays,
  leadTimeMaxDays: optionalDays,
  shipsFromCountry: optionalCountry,
  // Casilla «Pago contra entrega»: solo se guarda en productos físicos (productData).
  cashOnDelivery: boolFromForm.default(false),
  paymentFeePct: optionalPercent(),
  adCostPerSale: optionalMoney(),
  lowStockThreshold: optionalInt(0),
  currency,
  price: money("Escribe el precio de venta."),
  unitCost: moneyOrZero("Escribe el coste unitario."),
  shippingCost: moneyOrZero(),
  otherUnitCosts: moneyOrZero(),
  availability: z.enum(Availability).default("AVAILABLE"),
  sku: optionalText(64),
  stockQuantity: optionalInt(0),
  version: optionalText(40),
  licenseTerms: optionalText(3000),
  features: lines(30),
  benefits: lines(30),
  })
  .superRefine((data, ctx) => {
    if (data.leadTimeMinDays !== null && data.leadTimeMaxDays !== null && data.leadTimeMinDays > data.leadTimeMaxDays) {
      ctx.addIssue({ code: "custom", path: ["leadTimeMaxDays"], message: "El plazo máximo no puede ser menor que el mínimo." });
    }
  });
export type ProductInput = z.input<typeof productInputSchema>;

export const variantInputSchema = z.object({
  productId: id,
  name: requiredText(120, "Escribe el nombre de la variante."),
  sku: optionalText(64),
  price: optionalMoney(),
  unitCost: optionalMoney(),
  stock: optionalInt(0),
});

export const variantUpdateSchema = z.object({
  variantId: id,
  name: requiredText(120, "Escribe el nombre de la variante."),
  sku: optionalText(64),
  price: optionalMoney(),
  unitCost: optionalMoney(),
  stock: optionalInt(0),
});

export const MAX_SUPPLIER_LINKS = 10;

export const supplierLinkInputSchema = z.object({
  productId: id,
  url: safeUrl(),
  label: optionalText(80),
});

const productDetailInclude = {
  category: true,
  supplier: true,
  features: { orderBy: { position: "asc" } },
  variants: { orderBy: { createdAt: "asc" } },
  supplierLinks: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
  assets: { where: { kind: "IMAGE" }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
} satisfies Prisma.ProductInclude;

export type ProductDetail = Prisma.ProductGetPayload<{ include: typeof productDetailInclude }>;

// ---------------------------------------------------------------------------
// Listado: filtros, orden y alertas

export const PRODUCT_SORTS = ["reciente", "precio_asc", "precio_desc", "margen_asc", "margen_desc"] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];
export const LOW_STOCK_FILTER = "stock_bajo";
export const PRODUCT_LIST_LIMIT = 200;

export interface ProductFilters {
  q?: string;
  status?: string;
  type?: string;
  categoryId?: string;
  supplierId?: string;
  sourcing?: string;
  /** Valor de `Availability` o "stock_bajo". */
  availability?: string;
  orden?: string;
}

/** Filtros ya validados: solo contienen valores admitidos. */
export interface ParsedProductFilters {
  q?: string;
  status?: ProductStatus;
  type?: ProductType;
  categoryId?: string;
  supplierId?: string;
  sourcing?: ProductSourcing;
  availability?: Availability | typeof LOW_STOCK_FILTER;
  orden: ProductSort;
}

const filterId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const filterAvailability = z.union([z.enum(Availability), z.literal(LOW_STOCK_FILTER)]);

/**
 * Lee los filtros del listado (y del CSV) desde los parámetros de la URL. Los nombres admiten tanto
 * los de la interfaz (`categoria`, `proveedor`, `origen`, `disponibilidad`, `tipo`, `estado`) como
 * los internos. Los valores inválidos se ignoran sin error.
 */
export function parseProductFilters(params: Record<string, string | undefined>): ProductFilters {
  const pick = (...keys: string[]) => keys.map((k) => params[k]).find((v) => v !== undefined && v !== "");
  const parsed = parseFilters({
    q: pick("q"),
    status: pick("estado", "status"),
    type: pick("tipo", "type"),
    categoryId: pick("categoria", "categoryId"),
    supplierId: pick("proveedor", "supplierId"),
    sourcing: pick("origen", "sourcing"),
    availability: pick("disponibilidad", "availability"),
    orden: pick("orden"),
  });
  const result: ProductFilters = {};
  for (const [key, value] of Object.entries(parsed) as [keyof ProductFilters, string | undefined][]) {
    if (value !== undefined && !(key === "orden" && value === "reciente")) result[key] = value;
  }
  return result;
}

/** Valida campo a campo: un valor inválido no invalida los demás. */
function parseFilters(filters: ProductFilters): ParsedProductFilters {
  const ok = <T>(schema: z.ZodType<T>, value: unknown): T | undefined => {
    const r = schema.safeParse(value);
    return r.success ? r.data : undefined;
  };
  const q = filters.q?.trim().slice(0, 100);
  return {
    q: q ? q : undefined,
    status: ok(z.enum(ProductStatus), filters.status),
    type: ok(z.enum(ProductType), filters.type),
    categoryId: ok(filterId, filters.categoryId),
    supplierId: ok(filterId, filters.supplierId),
    sourcing: ok(z.enum(ProductSourcing), filters.sourcing),
    availability: ok(filterAvailability, filters.availability),
    orden: ok(z.enum(PRODUCT_SORTS), filters.orden) ?? "reciente",
  };
}

/** Número de filtros activos (sin contar el orden). */
export function countActiveFilters(filters: ProductFilters): number {
  return (Object.keys(filters) as (keyof ProductFilters)[]).filter((k) => k !== "orden" && filters[k] !== undefined).length;
}

/**
 * Superconjunto en la base de datos de los productos que pueden tener alerta de stock (S-5): con stock
 * 0 en el producto o en una variante, o con umbral y algún stock registrado. La comparación exacta con
 * el umbral la hace `productStockAlert` en memoria, porque el umbral es del producto y el stock puede
 * ser de una variante.
 */
const STOCK_ALERT_CANDIDATES: Prisma.ProductWhereInput = {
  OR: [
    { stockQuantity: { lte: 0 } },
    { variants: { some: { stock: { lte: 0 } } } },
    { lowStockThreshold: { not: null }, stockQuantity: { not: null } },
    { lowStockThreshold: { not: null }, variants: { some: { stock: { not: null } } } },
  ],
};

/** Tope de candidatos al filtrar por stock bajo (se filtran en memoria). */
const STOCK_CANDIDATE_LIMIT = 5000;

function productListWhere(ctx: TenantContext, f: ParsedProductFilters): Prisma.ProductWhereInput {
  const where: Prisma.ProductWhereInput = { organizationId: ctx.organizationId };
  if (f.q) {
    where.OR = [{ name: { contains: f.q, mode: "insensitive" } }, { sku: { contains: f.q, mode: "insensitive" } }];
  }
  where.status = f.status ?? { not: "ARCHIVED" };
  if (f.type) where.type = f.type;
  if (f.categoryId) where.categoryId = f.categoryId;
  if (f.supplierId) where.supplierId = f.supplierId;
  if (f.sourcing) where.sourcing = f.sourcing;
  if (f.availability === LOW_STOCK_FILTER) where.AND = [STOCK_ALERT_CANDIDATES];
  else if (f.availability) where.availability = f.availability;
  return where;
}

function productListOrderBy(sort: ProductSort): Prisma.ProductOrderByWithRelationInput[] {
  if (sort === "precio_asc") return [{ price: "asc" }, { updatedAt: "desc" }, { id: "asc" }];
  if (sort === "precio_desc") return [{ price: "desc" }, { updatedAt: "desc" }, { id: "asc" }];
  // «reciente» y los órdenes por margen (que se ordenan después en memoria) parten de lo más reciente.
  return [{ updatedAt: "desc" }, { id: "asc" }];
}

const productListInclude = {
  category: { select: { name: true } },
  supplier: { select: { id: true, name: true } },
  variants: { select: { stock: true } },
  assets: { where: { kind: "IMAGE" }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], take: 1 },
  supplierLinks: { select: { url: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
} satisfies Prisma.ProductInclude;

/**
 * Consulta común del listado y del CSV. Devuelve como mucho `limit` filas y si había más.
 * Precio se ordena en la base de datos; margen, en memoria con `Decimal` sobre las filas leídas.
 */
export async function queryProductRows(ctx: TenantContext, filters: ProductFilters, limit: number, now: Date) {
  assertCan(ctx, "data:read");
  const f = parseFilters(filters);
  const lowStock = f.availability === LOW_STOCK_FILTER;
  const rows = await db.product.findMany({
    where: productListWhere(ctx, f),
    include: productListInclude,
    orderBy: productListOrderBy(f.orden),
    take: lowStock ? STOCK_CANDIDATE_LIMIT : limit + 1,
  });
  let items = rows.map(({ assets, variants, ...product }) => {
    const base = {
      price: product.price,
      unitCost: product.unitCost,
      shippingCost: product.shippingCost,
      otherUnitCosts: product.otherUnitCosts,
      paymentFeePct: product.paymentFeePct,
      adCostPerSale: product.adCostPerSale,
    };
    return {
      ...product,
      primaryImage: assets[0] ?? null,
      variantCount: variants.length,
      /** Variantes con stock bajo o agotado (umbral del producto). */
      lowStockVariantCount: variants.filter((v) => stockAlert(v.stock, product.lowStockThreshold) !== null).length,
      economics: unitEconomics(base),
      profit: profitability(base),
      stockAlert: productStockAlert(product, variants),
      supplierCost: supplierCostStatus(product.sourcing, product.supplierCostCheckedAt, now),
    };
  });
  if (lowStock) items = items.filter((item) => item.stockAlert !== null);
  const truncated = items.length > limit;
  items = items.slice(0, limit);
  if (f.orden === "margen_asc" || f.orden === "margen_desc") {
    const dir = f.orden === "margen_asc" ? "asc" : "desc";
    // `sort` es estable: a igualdad de margen se mantiene el orden por fecha.
    items.sort((a, b) => compareByMargin(a.economics, b.economics, dir));
  }
  return { items, truncated };
}

export type ProductListItem = Awaited<ReturnType<typeof queryProductRows>>["items"][number];

/** Listado de productos (tope de 200) con imagen principal, proveedor, rentabilidad y alerta de stock. */
export async function listProducts(ctx: TenantContext, filters: ProductFilters = {}, now: Date = new Date()): Promise<ProductListItem[]> {
  return (await queryProductRows(ctx, filters, PRODUCT_LIST_LIMIT, now)).items;
}

/** Productos no archivados con stock bajo o agotado (S-5). Usa el mismo cálculo que la insignia y el filtro. */
export async function countStockAlerts(ctx: TenantContext): Promise<number> {
  assertCan(ctx, "data:read");
  const candidates = await db.product.findMany({
    where: { organizationId: ctx.organizationId, status: { not: "ARCHIVED" }, AND: [STOCK_ALERT_CANDIDATES] },
    select: { stockQuantity: true, lowStockThreshold: true, variants: { select: { stock: true } } },
  });
  return candidates.filter((p) => productStockAlert(p, p.variants) !== null).length;
}

/** Lista breve para selectores en otros módulos. */
export async function listProductOptions(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  return db.product.findMany({
    where: { organizationId: ctx.organizationId, status: { not: "ARCHIVED" } },
    select: { id: true, name: true, type: true, currency: true, price: true },
    orderBy: { name: "asc" },
  });
}

export async function getProduct(ctx: TenantContext, productId: string): Promise<ProductDetail> {
  assertCan(ctx, "data:read");
  const product = await db.product.findFirst({
    where: { id: productId, organizationId: ctx.organizationId },
    include: productDetailInclude,
  });
  if (!product) throw new NotFoundError("El producto");
  return product;
}

async function resolveCategory(tx: Tx, organizationId: string, name: string | null) {
  if (!name) return null;
  const category = await tx.productCategory.upsert({
    where: { organizationId_name: { organizationId, name } },
    update: {},
    create: { organizationId, name },
  });
  return category.id;
}

function featureRows(features: string[], benefits: string[]) {
  return [
    ...features.map((text, position) => ({ kind: "FEATURE" as const, text, position })),
    ...benefits.map((text, position) => ({ kind: "BENEFIT" as const, text, position })),
  ];
}

function productData(data: z.output<typeof productInputSchema>) {
  return {
    name: data.name,
    type: data.type,
    status: data.status,
    description: data.description,
    targetAudience: data.targetAudience,
    currency: data.currency,
    price: data.price,
    unitCost: data.unitCost,
    shippingCost: data.type === "PHYSICAL" ? data.shippingCost : "0",
    otherUnitCosts: data.otherUnitCosts,
    availability: data.availability,
    sku: data.sku,
    stockQuantity: data.type === "PHYSICAL" ? data.stockQuantity : null,
    version: data.type === "DIGITAL" ? data.version : null,
    licenseTerms: data.type === "DIGITAL" ? data.licenseTerms : null,
    sourcing: data.sourcing,
    supplierSku: data.supplierSku,
    leadTimeMinDays: data.leadTimeMinDays,
    leadTimeMaxDays: data.leadTimeMaxDays,
    shipsFromCountry: data.shipsFromCountry,
    // Una casilla oculta o un tipo cambiado nunca deja la marca en un producto que no es físico.
    cashOnDelivery: data.type === "PHYSICAL" && data.cashOnDelivery,
    paymentFeePct: data.paymentFeePct,
    adCostPerSale: data.adCostPerSale,
    lowStockThreshold: data.type === "PHYSICAL" ? data.lowStockThreshold : null,
  };
}

type AuditedProduct = Pick<
  Product,
  "price" | "unitCost" | "shippingCost" | "otherUnitCosts" | "paymentFeePct" | "adCostPerSale" | "supplierId" | "status" | "cashOnDelivery"
>;

/** Campos de `product.update` (C5). Los registros antiguos solo tienen price, unitCost y status. */
function auditedFields(p: AuditedProduct) {
  return {
    price: p.price.toString(),
    unitCost: p.unitCost.toString(),
    shippingCost: p.shippingCost.toString(),
    otherUnitCosts: p.otherUnitCosts.toString(),
    paymentFeePct: p.paymentFeePct?.toString() ?? null,
    adCostPerSale: p.adCostPerSale?.toString() ?? null,
    supplierId: p.supplierId,
    status: p.status,
    cashOnDelivery: p.cashOnDelivery,
  };
}

/**
 * Crea el producto (categoría, proveedor y características) y audita `product.create` dentro de una
 * transacción ya abierta. No comprueba permisos: lo hace el servicio que la llama (p. ej. importar un
 * candidato de Descubrir). `supplierDefaults` solo se aplica si se crea el proveedor.
 */
export async function createProductInTx(
  ctx: TenantContext,
  tx: Tx,
  data: z.output<typeof productInputSchema>,
  supplierDefaults?: { country?: string },
  extra?: { supplierCostCheckedAt?: Date | null },
): Promise<Product> {
  const product = await tx.product.create({
    data: {
      ...productData(data),
      organizationId: ctx.organizationId,
      createdById: ctx.userId,
      categoryId: await resolveCategory(tx, ctx.organizationId, data.categoryName),
      supplierId: await resolveSupplierForProduct(ctx, tx, data, supplierDefaults),
      supplierCostCheckedAt: extra?.supplierCostCheckedAt ?? null,
      features: { create: featureRows(data.features, data.benefits) },
    },
  });
  await audit(ctx, { action: "product.create", entityType: "Product", entityId: product.id, metadata: { name: product.name, cashOnDelivery: product.cashOnDelivery } }, tx);
  return product;
}

/**
 * Condiciones de venta que la persona confirma al lanzar: precio y pago contra entrega. No toca el resto de
 * la ficha. Solo una persona cambia un precio.
 */
export async function setSellingTerms(ctx: TenantContext, productId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  if (ctx.actorType !== "USER") throw new ForbiddenError("El precio lo decide una persona.");
  const input = parseInput(z.object({ price: money("Escribe el precio de venta."), cashOnDelivery: z.boolean() }), raw);
  return db.$transaction(async (tx) => {
    const before = await tx.product.findFirst({ where: { id: productId, organizationId: ctx.organizationId } });
    if (!before) throw new NotFoundError("El producto");
    const cashOnDelivery = before.type === "PHYSICAL" && input.cashOnDelivery;
    if (dec(before.price).equals(dec(input.price)) && before.cashOnDelivery === cashOnDelivery) return before;
    const after = await tx.product.update({ where: { id: productId }, data: { price: input.price, cashOnDelivery } });
    await audit(ctx, { action: "product.update", entityType: "Product", entityId: productId, riskLevel: 2, metadata: { before: auditedFields(before), after: auditedFields(after) } }, tx);
    return after;
  });
}

export async function createProduct(ctx: TenantContext, input: unknown) {
  assertCan(ctx, "data:write");
  const data = parseInput(productInputSchema, input);
  return db.$transaction((tx) => createProductInTx(ctx, tx, data));
}

export async function updateProduct(ctx: TenantContext, productId: string, input: unknown) {
  assertCan(ctx, "data:write");
  const data = parseInput(productInputSchema, input);
  return db.$transaction(async (tx) => {
    const existing = await tx.product.findFirst({ where: { id: productId, organizationId: ctx.organizationId } });
    if (!existing) throw new NotFoundError("El producto");
    if (existing.currency !== data.currency) {
      const linked = await tx.orderItem.count({ where: { productId } });
      if (linked > 0) {
        throw new ValidationError("Revisa los campos marcados.", {
          currency: ["No se puede cambiar la moneda de un producto que ya tiene pedidos registrados."],
        });
      }
    }
    const product = await tx.product.update({
      where: { id: productId },
      data: {
        ...productData(data),
        categoryId: await resolveCategory(tx, ctx.organizationId, data.categoryName),
        supplierId: await resolveSupplierForProduct(ctx, tx, data),
      },
    });
    await tx.productFeature.deleteMany({ where: { productId } });
    await tx.productFeature.createMany({ data: featureRows(data.features, data.benefits).map((row) => ({ ...row, productId })) });
    await audit(
      ctx,
      {
        action: "product.update",
        entityType: "Product",
        entityId: productId,
        riskLevel: 2,
        metadata: { before: auditedFields(existing), after: auditedFields(product) },
      },
      tx,
    );
    return product;
  });
}

export async function setProductStatus(ctx: TenantContext, productId: string, status: unknown) {
  assertCan(ctx, "data:write");
  const next = parseInput(z.enum(ProductStatus), status);
  const existing = await db.product.findFirst({ where: { id: productId, organizationId: ctx.organizationId } });
  if (!existing) throw new NotFoundError("El producto");
  await db.$transaction(async (tx) => {
    await tx.product.update({ where: { id: productId }, data: { status: next } });
    await audit(ctx, { action: "product.status", entityType: "Product", entityId: productId, metadata: { from: existing.status, to: next } }, tx);
  });
}

export async function addVariant(ctx: TenantContext, input: unknown) {
  assertCan(ctx, "data:write");
  const data = parseInput(variantInputSchema, input);
  const product = await db.product.findFirst({ where: { id: data.productId, organizationId: ctx.organizationId } });
  if (!product) throw new NotFoundError("El producto");
  return db.$transaction(async (tx) => {
    const variant = await tx.productVariant.create({
      data: { productId: product.id, name: data.name, sku: data.sku, price: data.price, unitCost: data.unitCost, stock: data.stock },
    });
    await audit(ctx, { action: "product.variant.create", entityType: "Product", entityId: product.id, metadata: { variant: data.name } }, tx);
    return variant;
  });
}

export async function deleteVariant(ctx: TenantContext, variantId: string) {
  assertCan(ctx, "data:write");
  const variant = await db.productVariant.findFirst({
    where: { id: variantId, product: { organizationId: ctx.organizationId } },
  });
  if (!variant) throw new NotFoundError("La variante");
  await db.$transaction(async (tx) => {
    await tx.productVariant.delete({ where: { id: variant.id } });
    await audit(ctx, { action: "product.variant.delete", entityType: "Product", entityId: variant.productId, metadata: { variant: variant.name } }, tx);
  });
}

export async function listCategories(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  return db.productCategory.findMany({ where: { organizationId: ctx.organizationId }, orderBy: { name: "asc" } });
}

/** Edita una variante, incluido su stock (C6). Audita solo los campos que cambian. */
export async function updateVariant(ctx: TenantContext, input: unknown) {
  assertCan(ctx, "data:write");
  const data = parseInput(variantUpdateSchema, input);
  const variant = await db.productVariant.findFirst({
    where: { id: data.variantId, product: { organizationId: ctx.organizationId } },
  });
  if (!variant) throw new NotFoundError("La variante");
  const before = { name: variant.name, sku: variant.sku, price: variant.price?.toString() ?? null, unitCost: variant.unitCost?.toString() ?? null, stock: variant.stock };
  return db.$transaction(async (tx) => {
    const updated = await tx.productVariant.update({
      where: { id: variant.id },
      data: { name: data.name, sku: data.sku, price: data.price, unitCost: data.unitCost, stock: data.stock },
    });
    const after = { name: updated.name, sku: updated.sku, price: updated.price?.toString() ?? null, unitCost: updated.unitCost?.toString() ?? null, stock: updated.stock };
    const changed = (Object.keys(before) as (keyof typeof before)[]).filter((key) => before[key] !== after[key]);
    await audit(
      ctx,
      {
        action: "product.variant.update",
        entityType: "Product",
        entityId: variant.productId,
        metadata: {
          variant: updated.name,
          variantId: variant.id,
          changes: Object.fromEntries(changed.map((key) => [key, { before: before[key], after: after[key] }])),
        },
      },
      tx,
    );
    return updated;
  });
}

/** «Coste del proveedor comprobado hoy» (C4): la hora se calcula aquí, no en el render. */
export async function markSupplierCostChecked(ctx: TenantContext, productId: string, now: Date = new Date()) {
  assertCan(ctx, "data:write");
  const product = await db.product.findFirst({ where: { id: productId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!product) throw new NotFoundError("El producto");
  await db.$transaction(async (tx) => {
    await tx.product.update({ where: { id: product.id }, data: { supplierCostCheckedAt: now } });
    await audit(ctx, { action: "product.supplierCost.checked", entityType: "Product", entityId: product.id, metadata: { at: now.toISOString() } }, tx);
  });
}

/** Dominio de una URL ya validada; en la auditoría no se guarda la ruta completa. */
function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/** Enlace al producto en la tienda del proveedor (C3). La app no visita la URL. */
export async function addSupplierLink(ctx: TenantContext, input: unknown) {
  assertCan(ctx, "data:write");
  const data = parseInput(supplierLinkInputSchema, input);
  return db.$transaction(async (tx) => {
    // Bloquea la fila del producto: dos altas a la vez no pueden superar el máximo.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Product" WHERE id = ${data.productId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
    if (locked.length === 0) throw new NotFoundError("El producto");
    const existing = await tx.productSupplierLink.aggregate({ where: { productId: data.productId }, _count: true, _max: { position: true } });
    if (existing._count >= MAX_SUPPLIER_LINKS) {
      throw new ValidationError("Revisa los campos marcados.", { url: [`Máximo ${MAX_SUPPLIER_LINKS} enlaces por producto. Elimina uno para añadir otro.`] });
    }
    const link = await tx.productSupplierLink.create({
      data: { productId: data.productId, url: data.url, label: data.label, position: (existing._max.position ?? -1) + 1 },
    });
    await audit(ctx, { action: "product.link.create", entityType: "Product", entityId: data.productId, metadata: { host: hostOf(link.url) } }, tx);
    return link;
  });
}

export async function deleteSupplierLink(ctx: TenantContext, linkId: string) {
  assertCan(ctx, "data:write");
  const link = await db.productSupplierLink.findFirst({ where: { id: linkId, product: { organizationId: ctx.organizationId } } });
  if (!link) throw new NotFoundError("El enlace");
  await db.$transaction(async (tx) => {
    await tx.productSupplierLink.delete({ where: { id: link.id } });
    await audit(ctx, { action: "product.link.delete", entityType: "Product", entityId: link.productId, metadata: { host: hostOf(link.url) } }, tx);
  });
  return link;
}

/** Datos de la ficha ya calculados (E1–E2). `now` se calcula aquí y no en el render (react-hooks/purity). */
export async function getProductOverview(ctx: TenantContext, productId: string, now: Date = new Date()) {
  const product = await getProduct(ctx, productId);
  const base = {
    price: product.price,
    unitCost: product.unitCost,
    shippingCost: product.shippingCost,
    otherUnitCosts: product.otherUnitCosts,
    paymentFeePct: product.paymentFeePct,
    adCostPerSale: product.adCostPerSale,
  };
  const variants = product.variants.map((variant) => ({
    ...variant,
    ...variantEconomics(base, variant),
    stockAlert: stockAlert(variant.stock, product.lowStockThreshold),
  }));
  const supplier = product.supplier;
  return {
    product,
    economics: unitEconomics(base),
    profit: profitability(base),
    variants,
    stockAlert: productStockAlert(product, product.variants),
    /** Alerta solo del stock del producto (las variantes se cuentan aparte). */
    ownStockAlert: stockAlert(product.stockQuantity, product.lowStockThreshold),
    supplierCost: supplierCostStatus(product.sourcing, product.supplierCostCheckedAt, now),
    primaryImage: product.assets[0] ?? null,
    supplierDefaultLeadTime:
      supplier && (supplier.defaultLeadTimeMinDays !== null || supplier.defaultLeadTimeMaxDays !== null)
        ? { min: supplier.defaultLeadTimeMinDays, max: supplier.defaultLeadTimeMaxDays }
        : null,
  };
}

export type ProductOverview = Awaited<ReturnType<typeof getProductOverview>>;

/** Nombre de la copia recortado a 160 caracteres (por puntos de código, sin partir emojis). */
function copyName(name: string): string {
  return Array.from(`Copia de ${name}`).slice(0, 160).join("").trim();
}

/**
 * Duplica un producto en borrador (S-7): datos, características, variantes, enlaces del proveedor e
 * imágenes por URL. Las imágenes subidas no se copian para no compartir archivos entre productos.
 * El coste del proveedor queda sin comprobar.
 */
export async function duplicateProduct(ctx: TenantContext, productId: string) {
  assertCan(ctx, "data:write");
  return db.$transaction(async (tx) => {
    const source = await tx.product.findFirst({
      where: { id: productId, organizationId: ctx.organizationId },
      include: {
        features: { orderBy: { position: "asc" } },
        variants: { orderBy: { createdAt: "asc" } },
        supplierLinks: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
        assets: { where: { kind: "IMAGE" }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
      },
    });
    if (!source) throw new NotFoundError("El producto");
    const externalImages = source.assets.filter(isExternalAsset);
    const skippedUploads = source.assets.length - externalImages.length;
    const copy = await tx.product.create({
      data: {
        organizationId: ctx.organizationId,
        createdById: ctx.userId,
        name: copyName(source.name),
        status: "DRAFT",
        categoryId: source.categoryId,
        supplierId: source.supplierId,
        type: source.type,
        description: source.description,
        targetAudience: source.targetAudience,
        currency: source.currency,
        price: source.price,
        unitCost: source.unitCost,
        shippingCost: source.shippingCost,
        otherUnitCosts: source.otherUnitCosts,
        paymentFeePct: source.paymentFeePct,
        adCostPerSale: source.adCostPerSale,
        availability: source.availability,
        sku: source.sku,
        stockQuantity: source.stockQuantity,
        lowStockThreshold: source.lowStockThreshold,
        version: source.version,
        licenseTerms: source.licenseTerms,
        sourcing: source.sourcing,
        supplierSku: source.supplierSku,
        leadTimeMinDays: source.leadTimeMinDays,
        leadTimeMaxDays: source.leadTimeMaxDays,
        shipsFromCountry: source.shipsFromCountry,
        cashOnDelivery: source.cashOnDelivery,
        supplierCostCheckedAt: null,
        features: { create: source.features.map((f) => ({ kind: f.kind, text: f.text, position: f.position })) },
        variants: {
          create: source.variants.map((v) => ({ name: v.name, sku: v.sku, price: v.price, unitCost: v.unitCost, stock: v.stock })),
        },
        supplierLinks: { create: source.supplierLinks.map((l, i) => ({ url: l.url, label: l.label, position: i })) },
        assets: {
          create: externalImages.map((a, i) => ({
            kind: "IMAGE",
            storageKey: "",
            fileName: a.fileName,
            mimeType: "",
            sizeBytes: 0,
            externalUrl: a.externalUrl,
            altText: a.altText,
            position: i,
          })),
        },
      },
    });
    await audit(
      ctx,
      { action: "product.duplicate", entityType: "Product", entityId: copy.id, metadata: { sourceId: source.id, skippedUploads } },
      tx,
    );
    return copy;
  });
}
