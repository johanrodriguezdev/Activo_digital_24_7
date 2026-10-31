import { dec, type DecimalInput } from "@/lib/money";

export interface BudgetSnapshot {
  monthSpentUsd: DecimalInput;
  monthlyBudgetUsd: DecimalInput;
  userRunsLastHour: number;
  runsPerUserPerHour: number;
  alertThresholdPct: number;
  /** Proveedor sin coste (simulado o local): no lo bloquea el presupuesto mensual. */
  freeProvider: boolean;
}

export interface BudgetEvaluation {
  allowed: boolean;
  reason?: string;
  /** Porcentaje del presupuesto mensual consumido (0–100+), o null si el presupuesto es 0. */
  usedPct: number | null;
  alert: boolean;
}

/** Evalúa los límites mensuales y por usuario antes de lanzar una ejecución de IA. */
export function evaluateBudget(s: BudgetSnapshot): BudgetEvaluation {
  const budget = dec(s.monthlyBudgetUsd);
  const spent = dec(s.monthSpentUsd);
  const usedPct = budget.isZero() ? null : spent.div(budget).mul(100).toNumber();
  const alert = usedPct === null ? false : usedPct >= s.alertThresholdPct;

  if (s.userRunsLastHour >= s.runsPerUserPerHour) {
    return { allowed: false, reason: `Has alcanzado el límite de ${s.runsPerUserPerHour} ejecuciones de IA por hora.`, usedPct, alert };
  }
  if (!s.freeProvider && spent.gte(budget)) {
    return { allowed: false, reason: "Se alcanzó el presupuesto mensual de IA de la organización.", usedPct, alert };
  }
  return { allowed: true, usedPct, alert };
}
