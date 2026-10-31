import { dec, ratio, round2, sum, type Decimal, type DecimalInput } from "@/lib/money";

// Cálculos de rentabilidad (docs/COST_MODEL.md §4). Funciones puras sobre importes decimales:
// sin conversión entre monedas, sin datos inventados. Lo que no se puede calcular devuelve null
// junto con el motivo.

export interface OrderLike {
  status: string;
  currency: string;
  discountTotal: DecimalInput;
  shippingCost: DecimalInput;
  paymentProcessingFee: DecimalInput;
  commission: DecimalInput;
  otherCosts: DecimalInput;
  items: { quantity: number; unitPrice: DecimalInput; unitCost: DecimalInput }[];
  payments: { amount: DecimalInput; status: string }[];
  refunds: { amount: DecimalInput }[];
}

export interface OrderTotals {
  subtotal: Decimal;
  discount: Decimal;
  /** Importe facturado al cliente: subtotal − descuento. */
  total: Decimal;
  productCost: Decimal;
  /** Coste de producto + envío + procesamiento de pago + comisiones + otros costes del pedido. */
  variableCosts: Decimal;
  confirmedPayments: Decimal;
  pendingPayments: Decimal;
  refunded: Decimal;
  /** Ingreso neto: total − devoluciones. */
  netRevenue: Decimal;
  /** Margen de contribución: ingreso neto − costes variables. */
  contribution: Decimal;
  /** Pendiente de cobro: total − pagos confirmados (nunca negativo). */
  balanceDue: Decimal;
  /** Cobrado y aún no devuelto: pagos confirmados − devoluciones. */
  netCollected: Decimal;
}

export function orderTotals(order: OrderLike): OrderTotals {
  const subtotal = sum(order.items.map((i) => dec(i.unitPrice).times(i.quantity)));
  const discount = dec(order.discountTotal);
  const total = subtotal.minus(discount);
  const productCost = sum(order.items.map((i) => dec(i.unitCost).times(i.quantity)));
  const variableCosts = productCost
    .plus(dec(order.shippingCost))
    .plus(dec(order.paymentProcessingFee))
    .plus(dec(order.commission))
    .plus(dec(order.otherCosts));
  const confirmedPayments = sum(order.payments.filter((p) => p.status === "CONFIRMED").map((p) => p.amount));
  const pendingPayments = sum(order.payments.filter((p) => p.status === "PENDING").map((p) => p.amount));
  const refunded = sum(order.refunds.map((r) => r.amount));
  const netRevenue = total.minus(refunded);
  const balance = total.minus(confirmedPayments);
  return {
    subtotal: round2(subtotal),
    discount: round2(discount),
    total: round2(total),
    productCost: round2(productCost),
    variableCosts: round2(variableCosts),
    confirmedPayments: round2(confirmedPayments),
    pendingPayments: round2(pendingPayments),
    refunded: round2(refunded),
    netRevenue: round2(netRevenue),
    contribution: round2(netRevenue.minus(variableCosts)),
    balanceDue: round2(balance.isNegative() ? 0 : balance),
    netCollected: round2(confirmedPayments.minus(refunded)),
  };
}

export interface ExpenseLike {
  category: string;
  amount: DecimalInput;
  currency: string;
  isEstimate: boolean;
}

export interface CurrencySummary {
  currency: string;
  orders: number;
  grossRevenue: string;
  discounts: string;
  refunds: string;
  netRevenue: string;
  variableCosts: string;
  contribution: string;
  /** Margen de contribución sobre ingreso neto (0–1); null si no hay ingreso. */
  contributionRatio: number | null;
  confirmedPayments: string;
  /** Gastos registrados como reales (no estimados). */
  expenses: string;
  /** Gastos marcados como estimación; se muestran aparte. */
  estimatedExpenses: string;
  advertising: string;
  /** Beneficio = contribución − gastos reales. No incluye los estimados. */
  profit: string;
  /** Beneficio si los gastos estimados se confirman. */
  profitWithEstimates: string;
}

/**
 * Resumen por moneda. Los pedidos cancelados se excluyen por completo (no generan ingreso ni coste).
 * Nunca se suman importes de monedas distintas.
 */
export function summarizeByCurrency(orders: OrderLike[], expenses: ExpenseLike[]): CurrencySummary[] {
  const currencies = new Set<string>([...orders.map((o) => o.currency), ...expenses.map((e) => e.currency)]);
  return [...currencies].sort().map((currency) => {
    const totals = orders.filter((o) => o.currency === currency && o.status !== "CANCELLED").map(orderTotals);
    const exp = expenses.filter((e) => e.currency === currency);
    const real = exp.filter((e) => !e.isEstimate);
    const estimated = exp.filter((e) => e.isEstimate);
    const netRevenue = sum(totals.map((t) => t.netRevenue));
    const contribution = sum(totals.map((t) => t.contribution));
    const expenseTotal = sum(real.map((e) => e.amount));
    const estimatedTotal = sum(estimated.map((e) => e.amount));
    const profit = contribution.minus(expenseTotal);
    return {
      currency,
      orders: totals.length,
      grossRevenue: round2(sum(totals.map((t) => t.subtotal))).toFixed(2),
      discounts: round2(sum(totals.map((t) => t.discount))).toFixed(2),
      refunds: round2(sum(totals.map((t) => t.refunded))).toFixed(2),
      netRevenue: round2(netRevenue).toFixed(2),
      variableCosts: round2(sum(totals.map((t) => t.variableCosts))).toFixed(2),
      contribution: round2(contribution).toFixed(2),
      contributionRatio: ratio(contribution, netRevenue),
      confirmedPayments: round2(sum(totals.map((t) => t.confirmedPayments))).toFixed(2),
      expenses: round2(expenseTotal).toFixed(2),
      estimatedExpenses: round2(estimatedTotal).toFixed(2),
      advertising: round2(sum(real.filter((e) => e.category === "ADVERTISING").map((e) => e.amount))).toFixed(2),
      profit: round2(profit).toFixed(2),
      profitWithEstimates: round2(profit.minus(estimatedTotal)).toFixed(2),
    };
  });
}

export type MetricResult = { value: string; missing: null } | { value: null; missing: string };

/**
 * CAC = gasto de adquisición / clientes nuevos. Solo se calcula cuando hay gasto real de
 * adquisición y al menos un cliente nuevo registrado; si no, se explica qué falta.
 */
export function customerAcquisitionCost(acquisitionSpend: DecimalInput, newCustomers: number): MetricResult {
  const spend = dec(acquisitionSpend);
  if (spend.isZero() && newCustomers === 0) return { value: null, missing: "No hay gasto de adquisición ni clientes nuevos registrados en el periodo." };
  if (spend.isZero()) return { value: null, missing: "No hay gasto de adquisición (publicidad) registrado como real en el periodo." };
  if (newCustomers === 0) return { value: null, missing: "No hay clientes nuevos (primer pedido no cancelado) en el periodo." };
  return { value: round2(spend.div(newCustomers)).toFixed(2), missing: null };
}

/** Retorno sobre gasto publicitario = ingreso neto / gasto en publicidad. */
export function returnOnAdSpend(netRevenue: DecimalInput, adSpend: DecimalInput): number | null {
  return ratio(netRevenue, adSpend);
}
