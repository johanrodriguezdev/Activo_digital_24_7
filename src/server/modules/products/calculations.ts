import type { ProductSourcing } from "@/generated/prisma/enums";
import { Decimal, dec, ratio, round2, type DecimalInput } from "@/lib/money";

export interface UnitEconomicsInput {
  price: DecimalInput;
  unitCost: DecimalInput;
  shippingCost?: DecimalInput;
  otherUnitCosts?: DecimalInput;
}

export interface UnitEconomics {
  variableCost: string;
  unitMargin: string;
  /** Margen sobre precio (0–1). null si el precio es 0. */
  marginRatio: number | null;
  /** Multiplicador precio / coste. null si no hay coste registrado. */
  markup: number | null;
  sellsAtLoss: boolean;
}

/** Margen por unidad antes de costes fijos, publicidad y comisión de la pasarela de pago. */
export function unitEconomics(input: UnitEconomicsInput): UnitEconomics {
  const price = dec(input.price);
  const variable = dec(input.unitCost).plus(dec(input.shippingCost)).plus(dec(input.otherUnitCosts));
  const margin = price.minus(variable);
  return {
    variableCost: round2(variable).toFixed(2),
    unitMargin: round2(margin).toFixed(2),
    marginRatio: ratio(margin, price),
    markup: ratio(price, variable),
    sellsAtLoss: margin.isNegative(),
  };
}

// ---------------------------------------------------------------------------
// Rentabilidad tras comisión de pasarela y publicidad (estimación de planificación con datos del usuario)

export interface ProfitabilityInput extends UnitEconomicsInput {
  /** null = no indicado (desconocido); 0 explícito = válido. */
  paymentFeePct: DecimalInput;
  adCostPerSale: DecimalInput;
}

export type ProfitabilityField = "paymentFeePct" | "adCostPerSale";

export interface Profitability {
  /** round2(precio × % / 100). */
  paymentFee: string | null;
  /** precio − coste variable − comisión − publicidad. */
  marginAfterAds: string | null;
  marginAfterAdsRatio: number | null;
  /** round2((coste variable + publicidad) / (1 − %/100)). */
  breakEvenPrice: string | null;
  missing: ProfitabilityField[];
}

const isMissing = (v: DecimalInput) => v === null || v === undefined || v === "";

/**
 * Margen tras comisión y publicidad, y precio de equilibrio. Solo se calcula si el usuario indicó
 * ambos datos: se comprueba la ausencia antes de `dec`, que convertiría null en 0.
 */
export function profitability(input: ProfitabilityInput): Profitability {
  const missing: ProfitabilityField[] = [];
  if (isMissing(input.paymentFeePct)) missing.push("paymentFeePct");
  if (isMissing(input.adCostPerSale)) missing.push("adCostPerSale");
  const price = dec(input.price);
  const paymentFee = isMissing(input.paymentFeePct) ? null : round2(price.times(dec(input.paymentFeePct)).div(100));
  if (missing.length > 0) {
    return { paymentFee: paymentFee?.toFixed(2) ?? null, marginAfterAds: null, marginAfterAdsRatio: null, breakEvenPrice: null, missing };
  }
  const pct = dec(input.paymentFeePct);
  const ads = dec(input.adCostPerSale);
  const variable = dec(input.unitCost).plus(dec(input.shippingCost)).plus(dec(input.otherUnitCosts));
  const margin = price.minus(variable).minus(paymentFee!).minus(ads);
  // La validación limita el porcentaje a 99,99: el divisor nunca es 0.
  const divisor = new Decimal(1).minus(pct.div(100));
  return {
    paymentFee: paymentFee!.toFixed(2),
    marginAfterAds: round2(margin).toFixed(2),
    marginAfterAdsRatio: ratio(margin, price),
    breakEvenPrice: divisor.lte(0) ? null : round2(variable.plus(ads).div(divisor)).toFixed(2),
    missing,
  };
}

/** Rentabilidad de una variante: su precio y coste si los tiene; el resto, del producto. */
export function variantEconomics(
  product: ProfitabilityInput,
  variant: { price: DecimalInput; unitCost: DecimalInput },
): { economics: UnitEconomics; profit: Profitability } {
  const input: ProfitabilityInput = {
    ...product,
    price: isMissing(variant.price) ? product.price : variant.price,
    unitCost: isMissing(variant.unitCost) ? product.unitCost : variant.unitCost,
  };
  return { economics: unitEconomics(input), profit: profitability(input) };
}

// ---------------------------------------------------------------------------
// Stock

export type StockAlert = "LOW" | "OUT" | null;

/** «Sin stock» con 0 unidades; «Stock bajo» si hay umbral y el stock es ≤ umbral. Sin stock registrado, sin aviso. */
export function stockAlert(stock: number | null | undefined, threshold: number | null | undefined): StockAlert {
  if (stock === null || stock === undefined) return null;
  if (stock <= 0) return "OUT";
  if (threshold !== null && threshold !== undefined && stock <= threshold) return "LOW";
  return null;
}

/** La peor alerta entre el producto y sus variantes (el umbral es el del producto). */
export function productStockAlert(
  product: { stockQuantity: number | null; lowStockThreshold: number | null },
  variants: { stock: number | null }[] = [],
): StockAlert {
  const alerts = [stockAlert(product.stockQuantity, product.lowStockThreshold), ...variants.map((v) => stockAlert(v.stock, product.lowStockThreshold))];
  if (alerts.includes("OUT")) return "OUT";
  if (alerts.includes("LOW")) return "LOW";
  return null;
}

// ---------------------------------------------------------------------------
// Coste del proveedor

export const SUPPLIER_COST_STALE_DAYS = 30;
const DAY_MS = 86_400_000;

export type SupplierCostStatus = { kind: "UNCHECKED" | "STALE" | "OK" | "NOT_APPLICABLE"; days: number | null };

/** STALE si se comprobó hace más de 30 días; UNCHECKED si es dropshipping y nunca se comprobó. `now` lo pone el servicio. */
export function supplierCostStatus(sourcing: ProductSourcing | null, checkedAt: Date | null, now: Date): SupplierCostStatus {
  if (checkedAt) {
    const days = Math.max(0, Math.floor((now.getTime() - checkedAt.getTime()) / DAY_MS));
    return { kind: days > SUPPLIER_COST_STALE_DAYS ? "STALE" : "OK", days };
  }
  return { kind: sourcing === "DROPSHIPPING" ? "UNCHECKED" : "NOT_APPLICABLE", days: null };
}

/** Comparador por margen unitario con Decimal (sin flotantes). Los márgenes desconocidos van al final. */
export function compareByMargin(a: { unitMargin: string | null }, b: { unitMargin: string | null }, dir: "asc" | "desc"): number {
  if (a.unitMargin === null || b.unitMargin === null) return a.unitMargin === b.unitMargin ? 0 : a.unitMargin === null ? 1 : -1;
  const cmp = dec(a.unitMargin).comparedTo(dec(b.unitMargin));
  return dir === "asc" ? cmp : -cmp;
}
