import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { DataOrigin, OrderStatus } from "@/generated/prisma/enums";
import { dec, round2 } from "@/lib/money";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { ForbiddenError, NotFoundError, parseInput, PolicyError, ValidationError } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { currency, money, moneyOrZero, optionalDate, optionalId, optionalMoney, optionalText, requiredText } from "@/server/validation";
import { orderTotals } from "./calculations";

/**
 * Pedidos, pagos y devoluciones registrados por una persona. La única excepción es el pedido contra entrega que
 * hace el cliente en la página pública (`funnels/order-capture.ts`): nace PENDIENTE y sin pagos. Reglas:
 * - Sin conversión de monedas: producto, pedido, pagos y devoluciones comparten moneda.
 * - Las líneas y el descuento no se editan tras crear el pedido (se cancela y se crea otro).
 * - Pagos y devoluciones nunca superan lo facturado / lo cobrado.
 * - Un pedido con dinero cobrado sin devolver no se puede cancelar.
 * - Los agentes no registran ni modifican operaciones con dinero.
 */

export const MAX_ORDER_ITEMS = 20;

const itemSchema = z.object({
  productId: optionalId,
  offerId: optionalId,
  description: optionalText(300),
  quantity: z.preprocess(
    (v) => (v === undefined || v === null || v === "" ? 1 : Number(v)),
    z.number({ error: "Cantidad no válida." }).int("La cantidad debe ser un número entero.").min(1, "La cantidad mínima es 1.").max(100_000),
  ),
  unitPrice: optionalMoney(),
  unitCost: optionalMoney(),
});

export const orderInputSchema = z.object({
  contactId: optionalId,
  leadId: optionalId,
  campaignId: optionalId,
  currency: currency.optional(),
  discountTotal: moneyOrZero(),
  shippingCost: moneyOrZero(),
  paymentProcessingFee: moneyOrZero(),
  commission: moneyOrZero(),
  otherCosts: moneyOrZero(),
  notes: optionalText(2000),
  orderedAt: optionalDate,
  dataOrigin: z.enum(DataOrigin).default("REAL"),
  items: z.array(itemSchema, { error: "Añade al menos una línea." }).min(1, "Añade al menos una línea.").max(MAX_ORDER_ITEMS, `Máximo ${MAX_ORDER_ITEMS} líneas.`),
});

export const orderCostsSchema = orderInputSchema.pick({ shippingCost: true, paymentProcessingFee: true, commission: true, otherCosts: true, notes: true });

const positiveMoney = money().refine((v) => dec(v).greaterThan(0), "El importe debe ser mayor que 0.");

export const paymentInputSchema = z.object({
  amount: positiveMoney,
  method: optionalText(60),
  status: z.enum(["PENDING", "CONFIRMED"]).default("CONFIRMED"),
  providerRef: optionalText(200),
  confirmedAt: optionalDate,
});

export const refundInputSchema = z.object({
  amount: positiveMoney,
  reason: requiredText(500, "Indica el motivo de la devolución."),
  refundedAt: optionalDate,
});

const FIELD = "Revisa los campos marcados.";
const FUTURE_TOLERANCE_MS = 24 * 60 * 60 * 1000;

const ITEM_FIELDS = ["productId", "offerId", "description", "quantity", "unitPrice", "unitCost"] as const;

/**
 * Convierte los campos del formulario `items.<n>.<campo>` en una lista de líneas ordenada por n.
 * Los nombres coinciden con las rutas de error de Zod, así cada error aparece en su campo.
 * Las filas sin producto, oferta, descripción ni importes se ignoran (la cantidad tiene valor por defecto).
 */
export function itemRowsFromForm(values: Record<string, unknown>) {
  const rows = new Map<number, Record<string, unknown>>();
  for (const [key, value] of Object.entries(values)) {
    const match = /^items\.(\d{1,2})\.(\w+)$/.exec(key);
    if (!match || !(ITEM_FIELDS as readonly string[]).includes(match[2]!)) continue;
    const index = Number(match[1]);
    if (!rows.has(index)) rows.set(index, {});
    rows.get(index)![match[2]!] = value;
  }
  return [...rows.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, row]) => row)
    .filter((row) => ["productId", "offerId", "description", "unitPrice", "unitCost"].some((k) => row[k] !== undefined && row[k] !== ""));
}

function assertHuman(ctx: TenantContext) {
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede registrar pedidos, pagos o devoluciones.");
}

function isUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

/** Bloquea la fila del pedido durante la transacción para que dos registros simultáneos no superen los límites. */
async function lockOrder(ctx: TenantContext, orderId: string, tx: Tx) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Order" WHERE id = ${orderId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  if (rows.length === 0) throw new NotFoundError("El pedido");
  return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, payments: true, refunds: true } });
}

function assertNotFuture(date: Date | null, field: string) {
  if (date && date.getTime() > Date.now() + FUTURE_TOLERANCE_MS) throw new ValidationError(FIELD, { [field]: ["La fecha no puede estar en el futuro."] });
}

async function resolveItems(ctx: TenantContext, items: z.infer<typeof itemSchema>[], orderCurrency: string) {
  const productIds = [...new Set(items.map((i) => i.productId).filter((v): v is string => Boolean(v)))];
  const offerIds = [...new Set(items.map((i) => i.offerId).filter((v): v is string => Boolean(v)))];
  const [products, offers] = await Promise.all([
    db.product.findMany({ where: { id: { in: productIds }, organizationId: ctx.organizationId } }),
    db.offer.findMany({ where: { id: { in: offerIds }, organizationId: ctx.organizationId }, include: { currentVersion: true, product: true } }),
  ]);
  const productById = new Map(products.map((p) => [p.id, p]));
  const offerById = new Map(offers.map((o) => [o.id, o]));

  return items.map((item, index) => {
    const err = (message: string): never => {
      throw new ValidationError(`Línea ${index + 1}: ${message}`, { items: [`Línea ${index + 1}: ${message}`] });
    };
    const offer = item.offerId ? offerById.get(item.offerId) ?? err("oferta no encontrada.") : null;
    if (offer && item.productId && item.productId !== offer.productId) err("la oferta pertenece a otro producto.");
    const productId = offer?.productId ?? item.productId;
    const product = productId ? offer?.product ?? productById.get(productId) ?? err("producto no encontrado.") : null;
    if (product && product.currency !== orderCurrency) err(`el producto está en ${product.currency} y el pedido en ${orderCurrency}; no se convierten monedas.`);

    let unitPrice = item.unitPrice;
    if (!unitPrice && offer) {
      if (!offer.currentVersion) err("la oferta no tiene versión aprobada; indica el precio unitario.");
      if (offer.currentVersion!.currency !== orderCurrency) err(`la oferta está en ${offer.currentVersion!.currency}; no se convierten monedas.`);
      unitPrice = offer.currentVersion!.price.toString();
    }
    if (!unitPrice && product) unitPrice = product.price.toString();
    if (!unitPrice) err("indica el precio unitario.");

    const description = item.description ?? (offer ? `${product!.name} · ${offer.name}` : product?.name) ?? err("describe la línea o elige un producto.");
    // Coste variable unitario conocido del producto (coste + otros costes por unidad). El envío se registra en el pedido.
    const unitCost = item.unitCost ?? (product ? round2(dec(product.unitCost).plus(dec(product.otherUnitCosts))).toFixed(2) : "0");
    return { productId: product?.id ?? null, offerId: offer?.id ?? null, description, quantity: item.quantity, unitPrice: unitPrice!, unitCost };
  });
}

export async function nextOrderNumber(ctx: TenantContext, tx: Tx) {
  const count = await tx.order.count({ where: { organizationId: ctx.organizationId } });
  return `P-${String(count + 1).padStart(5, "0")}`;
}

export async function createOrder(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  assertHuman(ctx);
  const input = parseInput(orderInputSchema, raw);
  assertNotFuture(input.orderedAt, "orderedAt");
  const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { currency: true } });
  const orderCurrency = input.currency ?? org.currency;

  let contactId = input.contactId;
  if (input.leadId) {
    const lead = await db.lead.findFirst({ where: { id: input.leadId, organizationId: ctx.organizationId }, select: { contactId: true } });
    if (!lead) throw new ValidationError(FIELD, { leadId: ["Prospecto no encontrado."] });
    if (contactId && contactId !== lead.contactId) throw new ValidationError(FIELD, { leadId: ["El prospecto pertenece a otro contacto."] });
    contactId = lead.contactId;
  } else if (contactId && !(await db.contact.findFirst({ where: { id: contactId, organizationId: ctx.organizationId }, select: { id: true } }))) {
    throw new ValidationError(FIELD, { contactId: ["Contacto no encontrado."] });
  }

  if (input.campaignId && !(await db.campaign.findFirst({ where: { id: input.campaignId, organizationId: ctx.organizationId }, select: { id: true } }))) {
    throw new ValidationError(FIELD, { campaignId: ["Campaña no encontrada."] });
  }

  const items = await resolveItems(ctx, input.items, orderCurrency);
  const subtotal = items.reduce((acc, i) => acc.plus(dec(i.unitPrice).times(i.quantity)), dec(0));
  if (dec(input.discountTotal).greaterThan(subtotal)) throw new ValidationError(FIELD, { discountTotal: ["El descuento no puede superar el subtotal."] });

  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        const order = await tx.order.create({
          data: {
            organizationId: ctx.organizationId,
            number: await nextOrderNumber(ctx, tx),
            contactId,
            leadId: input.leadId,
            campaignId: input.campaignId,
            currency: orderCurrency,
            discountTotal: input.discountTotal,
            shippingCost: input.shippingCost,
            paymentProcessingFee: input.paymentProcessingFee,
            commission: input.commission,
            otherCosts: input.otherCosts,
            notes: input.notes,
            orderedAt: input.orderedAt ?? undefined,
            dataOrigin: input.dataOrigin,
            createdById: ctx.userId,
            items: { create: items },
          },
        });
        await audit(ctx, { action: "order.create", entityType: "Order", entityId: order.id, riskLevel: 2, metadata: { number: order.number, currency: orderCurrency, subtotal: subtotal.toFixed(2), dataOrigin: input.dataOrigin } }, tx);
        return order;
      });
    } catch (error) {
      // Dos pedidos simultáneos pueden calcular el mismo número: se reintenta.
      if (isUniqueViolation(error) && attempt < 3) continue;
      throw error;
    }
  }
}

export async function updateOrderCosts(ctx: TenantContext, orderId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  assertHuman(ctx);
  const input = parseInput(orderCostsSchema, raw);
  await db.$transaction(async (tx) => {
    const order = await lockOrder(ctx, orderId, tx);
    if (order.status === "CANCELLED") throw new PolicyError("El pedido está cancelado.");
    await tx.order.update({ where: { id: orderId }, data: input });
    await audit(ctx, {
      action: "order.update_costs", entityType: "Order", entityId: orderId, riskLevel: 1,
      metadata: { before: { shippingCost: order.shippingCost.toFixed(2), paymentProcessingFee: order.paymentProcessingFee.toFixed(2), commission: order.commission.toFixed(2), otherCosts: order.otherCosts.toFixed(2) } },
    }, tx);
  });
}

const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["CONFIRMED", "FULFILLED", "CANCELLED"],
  CONFIRMED: ["FULFILLED", "CANCELLED"],
  FULFILLED: ["CANCELLED"],
  CANCELLED: [],
};

export async function changeOrderStatus(ctx: TenantContext, orderId: string, rawStatus: unknown) {
  assertCan(ctx, "data:write");
  assertHuman(ctx);
  const status = parseInput(z.enum(OrderStatus, { error: "Estado no válido." }), rawStatus);
  await db.$transaction(async (tx) => {
    const order = await lockOrder(ctx, orderId, tx);
    if (!TRANSITIONS[order.status].includes(status)) throw new PolicyError(`No se puede pasar de «${order.status}» a «${status}».`);
    if (status === "CANCELLED") {
      const totals = orderTotals(order);
      if (totals.netCollected.greaterThan(0)) throw new PolicyError("El pedido tiene cobros sin devolver: registra la devolución antes de cancelarlo.");
      if (totals.pendingPayments.greaterThan(0)) throw new PolicyError("El pedido tiene pagos pendientes: márcalos como fallidos antes de cancelarlo.");
    }
    await tx.order.update({ where: { id: orderId }, data: { status } });
    await audit(ctx, { action: "order.status", entityType: "Order", entityId: orderId, riskLevel: status === "CANCELLED" ? 2 : 1, metadata: { from: order.status, to: status } }, tx);
  });
}

export async function addPayment(ctx: TenantContext, orderId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  assertHuman(ctx);
  const input = parseInput(paymentInputSchema, raw);
  assertNotFuture(input.confirmedAt, "confirmedAt");
  return db.$transaction(async (tx) => {
    const order = await lockOrder(ctx, orderId, tx);
    if (order.status === "CANCELLED") throw new PolicyError("El pedido está cancelado.");
    const totals = orderTotals(order);
    const room = totals.total.minus(totals.confirmedPayments).minus(totals.pendingPayments);
    if (dec(input.amount).greaterThan(room)) {
      throw new ValidationError(FIELD, { amount: [`Supera lo pendiente de cobro (${round2(room.isNegative() ? 0 : room).toFixed(2)} ${order.currency}, contando pagos pendientes).`] });
    }
    const payment = await tx.payment.create({
      data: {
        organizationId: ctx.organizationId,
        orderId,
        amount: input.amount,
        currency: order.currency,
        method: input.method,
        status: input.status,
        providerRef: input.providerRef,
        confirmedAt: input.status === "CONFIRMED" ? input.confirmedAt ?? new Date() : null,
        dataOrigin: order.dataOrigin,
        createdById: ctx.userId,
      },
    });
    await audit(ctx, { action: "payment.create", entityType: "Payment", entityId: payment.id, riskLevel: 2, metadata: { orderId, amount: input.amount, currency: order.currency, status: input.status } }, tx);
    return payment;
  });
}

export async function setPaymentStatus(ctx: TenantContext, paymentId: string, rawStatus: unknown) {
  assertCan(ctx, "data:write");
  assertHuman(ctx);
  const status = parseInput(z.enum(["CONFIRMED", "FAILED"], { error: "Estado no válido." }), rawStatus);
  await db.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({ where: { id: paymentId, organizationId: ctx.organizationId } });
    if (!payment) throw new NotFoundError("El pago");
    await lockOrder(ctx, payment.orderId, tx);
    const current = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (current.status !== "PENDING") throw new PolicyError("Solo se puede cambiar el estado de un pago pendiente.");
    await tx.payment.update({ where: { id: paymentId }, data: { status, confirmedAt: status === "CONFIRMED" ? new Date() : null } });
    await audit(ctx, { action: "payment.status", entityType: "Payment", entityId: paymentId, riskLevel: 2, metadata: { orderId: payment.orderId, to: status } }, tx);
  });
}

export async function addRefund(ctx: TenantContext, orderId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  assertHuman(ctx);
  const input = parseInput(refundInputSchema, raw);
  assertNotFuture(input.refundedAt, "refundedAt");
  return db.$transaction(async (tx) => {
    const order = await lockOrder(ctx, orderId, tx);
    const totals = orderTotals(order);
    if (dec(input.amount).greaterThan(totals.netCollected)) {
      throw new ValidationError(FIELD, { amount: [`Supera lo cobrado sin devolver (${totals.netCollected.toFixed(2)} ${order.currency}).`] });
    }
    const refund = await tx.refund.create({
      data: {
        organizationId: ctx.organizationId,
        orderId,
        amount: input.amount,
        currency: order.currency,
        reason: input.reason,
        refundedAt: input.refundedAt ?? new Date(),
        dataOrigin: order.dataOrigin,
        createdById: ctx.userId,
      },
    });
    await audit(ctx, { action: "refund.create", entityType: "Refund", entityId: refund.id, riskLevel: 2, metadata: { orderId, amount: input.amount, currency: order.currency } }, tx);
    return refund;
  });
}

// ───────────────────────────── Lectura ─────────────────────────────

const listInclude = {
  items: { select: { quantity: true, unitPrice: true, unitCost: true } },
  payments: { select: { amount: true, status: true } },
  refunds: { select: { amount: true } },
  contact: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.OrderInclude;

export interface OrderFilters {
  q?: string;
  status?: string;
  origin?: string;
  from?: Date | null;
  to?: Date | null;
}

export function orderWhere(ctx: TenantContext, filters: OrderFilters = {}): Prisma.OrderWhereInput {
  const where: Prisma.OrderWhereInput = { organizationId: ctx.organizationId };
  const origin = z.enum(DataOrigin).safeParse(filters.origin);
  where.dataOrigin = origin.success ? origin.data : "REAL";
  const status = z.enum(OrderStatus).safeParse(filters.status);
  if (status.success) where.status = status.data;
  if (filters.from || filters.to) where.orderedAt = { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lt: filters.to } : {}) };
  const q = filters.q?.trim();
  if (q) {
    where.OR = [
      { number: { contains: q, mode: "insensitive" } },
      { contact: { firstName: { contains: q, mode: "insensitive" } } },
      { contact: { lastName: { contains: q, mode: "insensitive" } } },
      { contact: { email: { contains: q, mode: "insensitive" } } },
    ];
  }
  return where;
}

export async function listOrders(ctx: TenantContext, filters: OrderFilters = {}) {
  assertCan(ctx, "data:read");
  const orders = await db.order.findMany({ where: orderWhere(ctx, filters), include: listInclude, orderBy: [{ orderedAt: "desc" }, { id: "desc" }], take: 300 });
  return orders.map((o) => ({ ...o, totals: orderTotals(o) }));
}

const detailInclude = {
  items: { include: { product: { select: { id: true, name: true } }, offer: { select: { id: true, name: true } } }, orderBy: { id: "asc" } },
  payments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  refunds: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  contact: { select: { id: true, firstName: true, lastName: true, email: true } },
  lead: { select: { id: true, title: true, stage: true } },
  campaign: { select: { id: true, name: true } },
} satisfies Prisma.OrderInclude;

export type OrderDetail = Prisma.OrderGetPayload<{ include: typeof detailInclude }>;

export async function getOrder(ctx: TenantContext, orderId: string) {
  assertCan(ctx, "data:read");
  const order = await db.order.findFirst({ where: { id: orderId, organizationId: ctx.organizationId }, include: detailInclude });
  if (!order) throw new NotFoundError("El pedido");
  return { ...order, totals: orderTotals(order) };
}

/** Productos y ofertas para las líneas de pedido. */
export async function orderItemOptions(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  const [products, offers] = await Promise.all([
    db.product.findMany({ where: { organizationId: ctx.organizationId, status: { not: "ARCHIVED" } }, select: { id: true, name: true, price: true, currency: true }, orderBy: { name: "asc" } }),
    db.offer.findMany({
      where: { organizationId: ctx.organizationId, status: { not: "ARCHIVED" }, currentVersionId: { not: null } },
      select: { id: true, name: true, product: { select: { name: true } }, currentVersion: { select: { price: true, currency: true } } },
      orderBy: { name: "asc" },
    }),
  ]);
  return { products, offers };
}
