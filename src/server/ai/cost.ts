import type { CostStatus } from "@/generated/prisma/enums";
import { dec, type DecimalInput } from "@/lib/money";

export interface PricingRate {
  inputPerMillionUsd: DecimalInput;
  outputPerMillionUsd: DecimalInput;
}

export interface CostInput {
  pricing: PricingRate | null;
  inputTokens: number;
  outputTokens: number;
  tokensEstimated: boolean;
  free: boolean;
}

export interface CostResult {
  /** Coste en USD con 6 decimales, o null si no hay tarifa configurada. */
  costUsd: string | null;
  costStatus: CostStatus;
}

/**
 * Calcula el coste de una llamada con la tarifa registrada por un administrador.
 * Nunca usa tarifas por defecto: sin tarifa el coste queda como UNKNOWN.
 */
export function computeCost(input: CostInput): CostResult {
  if (input.free) return { costUsd: "0.000000", costStatus: "FREE" };
  if (!input.pricing) return { costUsd: null, costStatus: "UNKNOWN" };
  const cost = dec(input.inputTokens).mul(dec(input.pricing.inputPerMillionUsd))
    .plus(dec(input.outputTokens).mul(dec(input.pricing.outputPerMillionUsd)))
    .div(1_000_000);
  return { costUsd: cost.toFixed(6), costStatus: input.tokensEstimated ? "ESTIMATED" : "CALCULATED" };
}

/** Coste máximo posible de una llamada (entrada estimada + todos los tokens de salida permitidos). */
export function worstCaseCost(pricing: PricingRate, inputTokens: number, maxOutputTokens: number): string {
  return computeCost({ pricing, inputTokens, outputTokens: maxOutputTokens, tokensEstimated: false, free: false }).costUsd!;
}

/**
 * Máximo de tokens de salida que caben en el presupuesto por ejecución restante.
 * Devuelve 0 si la entrada sola ya lo agota.
 */
export function maxOutputTokensWithin(pricing: PricingRate, inputTokens: number, budgetUsd: DecimalInput): number {
  const outRate = dec(pricing.outputPerMillionUsd);
  const remaining = dec(budgetUsd).minus(dec(inputTokens).mul(dec(pricing.inputPerMillionUsd)).div(1_000_000));
  if (remaining.lte(0)) return 0;
  if (outRate.isZero()) return Number.MAX_SAFE_INTEGER;
  return remaining.mul(1_000_000).div(outRate).floor().toNumber();
}

/**
 * Coste total de una ejecución con varios intentos. Si algún intento no tiene coste
 * conocido, el total también es desconocido (no se presenta una suma parcial como total).
 */
export function aggregateCosts(parts: CostResult[], free: boolean): CostResult {
  if (parts.length === 0) return free ? { costUsd: "0.000000", costStatus: "FREE" } : { costUsd: null, costStatus: "UNKNOWN" };
  if (parts.some((p) => p.costStatus === "UNKNOWN")) return { costUsd: null, costStatus: "UNKNOWN" };
  const total = parts.reduce((acc, p) => acc.plus(dec(p.costUsd)), dec(0)).toFixed(6);
  if (parts.every((p) => p.costStatus === "FREE")) return { costUsd: total, costStatus: "FREE" };
  return { costUsd: total, costStatus: parts.some((p) => p.costStatus === "ESTIMATED") ? "ESTIMATED" : "CALCULATED" };
}
