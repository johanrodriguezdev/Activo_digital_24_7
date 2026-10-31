import "server-only";
import { z } from "zod";
import { DataOrigin } from "@/generated/prisma/enums";
import { round2 } from "@/lib/money";
import { db } from "@/server/db";
import { NotFoundError } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";

export const PRODUCT_SALES_LIMIT = 50;

export interface ProductSalesTotal {
  currency: string;
  units: number;
  revenue: string;
}

/** Origen pedido por la URL; cualquier valor no válido vuelve a REAL (no se mezclan orígenes). */
export function parseSalesOrigin(value: unknown): DataOrigin {
  const parsed = z.enum(DataOrigin).safeParse(value);
  return parsed.success ? parsed.data : "REAL";
}

/**
 * Líneas de pedido del producto de un único origen (E5), con totales por moneda sin pedidos cancelados.
 * Siempre se filtra por la organización del pedido.
 */
export async function listProductSales(ctx: TenantContext, productId: string, origin?: unknown) {
  assertCan(ctx, "data:read");
  const dataOrigin = parseSalesOrigin(origin ?? "REAL");
  const product = await db.product.findFirst({ where: { id: productId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!product) throw new NotFoundError("El producto");

  const rows = await db.orderItem.findMany({
    where: { productId, order: { organizationId: ctx.organizationId, dataOrigin } },
    include: { order: { select: { id: true, number: true, status: true, orderedAt: true, currency: true, dataOrigin: true } } },
    orderBy: [{ order: { orderedAt: "desc" } }, { id: "asc" }],
    take: PRODUCT_SALES_LIMIT + 1,
  });

  // Totales en la base de datos con consulta parametrizada (ADR-002): por moneda, sin mezclar orígenes.
  const totals = await db.$queryRaw<{ currency: string; units: bigint | number | null; revenue: { toString(): string } | null }[]>`
    SELECT o.currency AS currency,
           SUM(i.quantity) AS units,
           SUM(i.quantity * i."unitPrice") AS revenue
    FROM "OrderItem" i
    JOIN "Order" o ON o.id = i."orderId"
    WHERE i."productId" = ${productId}
      AND o."organizationId" = ${ctx.organizationId}
      AND o."dataOrigin" = ${dataOrigin}::"DataOrigin"
      AND o.status <> 'CANCELLED'::"OrderStatus"
    GROUP BY o.currency
    ORDER BY o.currency ASC`;

  const lines = rows.slice(0, PRODUCT_SALES_LIMIT).map((row) => ({
    id: row.id,
    quantity: row.quantity,
    unitPrice: row.unitPrice.toFixed(2),
    total: row.unitPrice.times(row.quantity).toFixed(2),
    order: row.order,
  }));

  return {
    origin: dataOrigin,
    lines,
    limited: rows.length > PRODUCT_SALES_LIMIT,
    totals: totals.map((t): ProductSalesTotal => ({
      currency: t.currency,
      units: Number(t.units ?? 0),
      revenue: round2(t.revenue).toFixed(2),
    })),
  };
}
