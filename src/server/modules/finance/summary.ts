import "server-only";
import { z } from "zod";
import { DataOrigin } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { assertCan, type TenantContext } from "@/server/permissions";
import { customerAcquisitionCost, returnOnAdSpend, summarizeByCurrency, type CurrencySummary, type MetricResult } from "./calculations";
import { expenseWhere } from "./expenses";
import { orderWhere } from "./orders";

export interface PeriodFilters {
  from?: Date | null;
  to?: Date | null;
  origin?: string;
}

export interface FinanceSummary extends CurrencySummary {
  newCustomers: number;
  cac: MetricResult;
  /** null si no hay gasto en publicidad registrado. */
  roas: number | null;
}

/**
 * Resumen de rentabilidad del periodo, por moneda y por tipo de dato (por defecto solo REAL).
 * Cliente nuevo = contacto cuyo primer pedido no cancelado (en cualquier fecha) cae en el periodo.
 */
export async function financeSummary(ctx: TenantContext, filters: PeriodFilters = {}): Promise<{ origin: DataOrigin; currencies: FinanceSummary[]; ordersWithoutContact: number }> {
  assertCan(ctx, "data:read");
  const parsed = z.enum(DataOrigin).safeParse(filters.origin);
  const origin = parsed.success ? parsed.data : "REAL";
  const range = { from: filters.from, to: filters.to, origin };

  const [orders, expenses, firstOrders] = await Promise.all([
    db.order.findMany({
      where: orderWhere(ctx, range),
      include: { items: { select: { quantity: true, unitPrice: true, unitCost: true } }, payments: { select: { amount: true, status: true } }, refunds: { select: { amount: true } } },
    }),
    db.expense.findMany({ where: expenseWhere(ctx, range), select: { category: true, amount: true, currency: true, isEstimate: true } }),
    db.order.groupBy({
      by: ["contactId"],
      where: { organizationId: ctx.organizationId, dataOrigin: origin, status: { not: "CANCELLED" }, contactId: { not: null } },
      _min: { orderedAt: true },
    }),
  ]);

  const inRange = (d: Date | null) => d !== null && (!filters.from || d >= filters.from) && (!filters.to || d < filters.to);
  const newContactIds = new Set(firstOrders.filter((f) => inRange(f._min.orderedAt)).map((f) => f.contactId!));
  // La moneda del cliente nuevo es la de su primer pedido del periodo.
  const newByCurrency = new Map<string, Set<string>>();
  for (const o of [...orders].sort((a, b) => a.orderedAt.getTime() - b.orderedAt.getTime())) {
    if (o.status === "CANCELLED" || !o.contactId || !newContactIds.has(o.contactId)) continue;
    if ([...newByCurrency.values()].some((s) => s.has(o.contactId!))) continue;
    if (!newByCurrency.has(o.currency)) newByCurrency.set(o.currency, new Set());
    newByCurrency.get(o.currency)!.add(o.contactId);
  }

  const currencies = summarizeByCurrency(orders, expenses).map((s) => {
    const newCustomers = newByCurrency.get(s.currency)?.size ?? 0;
    return { ...s, newCustomers, cac: customerAcquisitionCost(s.advertising, newCustomers), roas: returnOnAdSpend(s.netRevenue, s.advertising) };
  });
  const ordersWithoutContact = orders.filter((o) => o.status !== "CANCELLED" && !o.contactId).length;
  return { origin, currencies, ordersWithoutContact };
}

export interface AiUsageSummary {
  calls: number;
  /** Suma de los costes conocidos (USD). Las llamadas con coste desconocido no suman. */
  knownCostUsd: string;
  unknownCostCalls: number;
  simulatedCalls: number;
  inputTokens: number;
  outputTokens: number;
}

/** Uso de IA del periodo (todas las llamadas, incluidas las de prueba). Se reporta en USD, aparte de las ventas. */
export async function aiUsageSummary(ctx: TenantContext, filters: Pick<PeriodFilters, "from" | "to"> = {}): Promise<AiUsageSummary> {
  assertCan(ctx, "data:read");
  const where = {
    organizationId: ctx.organizationId,
    ...(filters.from || filters.to ? { createdAt: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lt: filters.to } : {}) } } : {}),
  };
  const [agg, unknown, simulated] = await Promise.all([
    db.aiUsage.aggregate({ where, _sum: { costUsd: true, inputTokens: true, outputTokens: true }, _count: true }),
    db.aiUsage.count({ where: { ...where, costStatus: "UNKNOWN" } }),
    db.aiUsage.count({ where: { ...where, provider: "mock" } }),
  ]);
  return {
    calls: agg._count,
    knownCostUsd: (agg._sum.costUsd ?? 0).toString(),
    unknownCostCalls: unknown,
    simulatedCalls: simulated,
    inputTokens: agg._sum.inputTokens ?? 0,
    outputTokens: agg._sum.outputTokens ?? 0,
  };
}
