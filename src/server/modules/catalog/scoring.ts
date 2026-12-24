import type { CandidateVerdict, CatalogCandidateStatus, DataOrigin } from "@/generated/prisma/enums";
import { dec, Decimal, round2 } from "@/lib/money";

// Puntuación de candidatos de Descubrir. Funciones puras con `Decimal`: el código calcula el margen, el
// stock, la demanda, el total y la clasificación; el agente `product-scout` solo aporta el encaje PAS,
// la demostración visual y los riesgos (RN-2). Sin acceso a datos: la usan el servicio, el agente y la UI.

export const RISK_KINDS = ["SALUD_INVIMA", "FRAGIL", "TALLAS", "MARCA_REPLICA", "PROHIBIDO_ANUNCIOS", "OTRO"] as const;
export const RISK_SEVERITIES = ["BAJA", "MEDIA", "ALTA"] as const;
export type RiskKind = (typeof RISK_KINDS)[number];
export type RiskSeverity = (typeof RISK_SEVERITIES)[number];
export interface Risk {
  kind: RiskKind;
  severity: RiskSeverity;
  evidence: string;
}

export const RISK_PENALTY = { BAJA: 3, MEDIA: 6, ALTA: 10 } as const satisfies Record<RiskSeverity, number>;
/** Riesgos que excluyen la importación automática con cualquier severidad (S-11). */
export const HIGH_RISK_KINDS = ["SALUD_INVIMA", "MARCA_REPLICA", "PROHIBIDO_ANUNCIOS"] as const satisfies readonly RiskKind[];
/** Riesgos que, con severidad ALTA, obligan a DESCARTAR. */
const DISCARD_RISK_KINDS: readonly RiskKind[] = ["PROHIBIDO_ANUNCIOS", "MARCA_REPLICA"];

export const SCORE_MAX = { margen: 30, stock: 10, demanda: 10, pas: 20, demo: 15, riesgos: 15 } as const;
export type CriterionKey = keyof typeof SCORE_MAX;
export const CRITERION_ORDER: readonly CriterionKey[] = ["margen", "stock", "demanda", "pas", "demo", "riesgos"];

/** Datos que pueden faltar según el código. Son también el texto que ve el agente y la clave de la UI. */
export const MISSING_KEYS = ["precio sugerido", "costo del proveedor", "envío", "tasa de devolución", "costo por devolución", "stock", "demanda"] as const;
export type MissingKey = (typeof MISSING_KEYS)[number];

export const GANADOR_MIN_TOTAL = 70;
export const DESCARTAR_BELOW_TOTAL = 45;

/** Supuestos de la organización (no datos de Dropi). null = desconocido; no hay valores por defecto (S-3). */
export interface ScoutAssumptions {
  shippingCost: Decimal | null;
  returnRatePct: Decimal | null;
  returnCost: Decimal | null;
}

export interface CandidateMargin {
  unitMargin: Decimal | null;
  /** unitMargin / precio; null si se desconoce el margen o el precio es 0. */
  marginRatio: Decimal | null;
  expectedReturnCost: Decimal | null;
  missing: MissingKey[];
}

/**
 * Margen unitario estimado (S-4): precio sugerido − costo − envío − tasa/100 × costo por devolución.
 * Si falta cualquier término, el margen es desconocido (null) y el término queda en `missing`.
 */
export function candidateMargin(c: { suggestedPrice: Decimal | null; supplierCost: Decimal | null }, s: ScoutAssumptions): CandidateMargin {
  const missing: MissingKey[] = [];
  if (c.suggestedPrice === null) missing.push("precio sugerido");
  if (c.supplierCost === null) missing.push("costo del proveedor");
  if (s.shippingCost === null) missing.push("envío");
  if (s.returnRatePct === null) missing.push("tasa de devolución");
  if (s.returnCost === null) missing.push("costo por devolución");
  const expectedReturnCost = s.returnRatePct !== null && s.returnCost !== null ? round2(dec(s.returnRatePct).div(100).times(dec(s.returnCost))) : null;
  if (c.suggestedPrice === null || c.supplierCost === null || s.shippingCost === null || expectedReturnCost === null) {
    return { unitMargin: null, marginRatio: null, expectedReturnCost, missing };
  }
  const price = dec(c.suggestedPrice);
  const unitMargin = round2(price.minus(dec(c.supplierCost)).minus(dec(s.shippingCost)).minus(expectedReturnCost));
  const marginRatio = price.greaterThan(0) ? unitMargin.div(price) : null;
  return { unitMargin, marginRatio, expectedReturnCost, missing };
}

/** ≥ 40 % → 30; ≥ 30 % → 22; ≥ 20 % → 14; ≥ 10 % → 6; menos, desconocido o negativo → 0. */
export function marginPoints(ratio: Decimal | null): 0 | 6 | 14 | 22 | 30 {
  if (ratio === null) return 0;
  if (ratio.greaterThanOrEqualTo("0.4")) return 30;
  if (ratio.greaterThanOrEqualTo("0.3")) return 22;
  if (ratio.greaterThanOrEqualTo("0.2")) return 14;
  if (ratio.greaterThanOrEqualTo("0.1")) return 6;
  return 0;
}

/** ≥ 100 → 10; 20–99 → 6; 1–19 → 2; 0 o desconocido → 0. */
export function stockPoints(stock: number | null): 0 | 2 | 6 | 10 {
  if (stock === null || stock <= 0) return 0;
  if (stock >= 100) return 10;
  if (stock >= 20) return 6;
  return 2;
}

/** 15 menos la suma de penalizaciones por severidad; nunca baja de 0. */
export function riskPoints(risks: { severity: RiskSeverity }[]): number {
  const penalty = risks.reduce((acc, r) => acc + RISK_PENALTY[r.severity], 0);
  return Math.max(0, SCORE_MAX.riesgos - penalty);
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(max, Math.round(Number.isFinite(value) ? value : 0)));

/** Motivo de la clasificación, para explicar la regla aplicada en la interfaz. */
export type VerdictRule =
  | "GANADOR"
  | "PROMETEDOR_MARGEN_DESCONOCIDO"
  | "PROMETEDOR"
  | "DESCARTAR_MARGEN"
  | "DESCARTAR_STOCK"
  | "DESCARTAR_RIESGO"
  | "DESCARTAR_TOTAL";

export function verdictRule(total: number, margin: Decimal | null, stock: number | null, risks: Pick<Risk, "kind" | "severity">[]): VerdictRule {
  if (margin !== null && margin.isNegative() && !margin.isZero()) return "DESCARTAR_MARGEN";
  if (stock === 0) return "DESCARTAR_STOCK";
  if (risks.some((r) => r.severity === "ALTA" && DISCARD_RISK_KINDS.includes(r.kind))) return "DESCARTAR_RIESGO";
  if (total < DESCARTAR_BELOW_TOTAL) return "DESCARTAR_TOTAL";
  if (total >= GANADOR_MIN_TOTAL) return margin !== null && margin.greaterThan(0) ? "GANADOR" : "PROMETEDOR_MARGEN_DESCONOCIDO";
  return "PROMETEDOR";
}

/**
 * DESCARTAR si el margen es negativo, no hay stock, hay un riesgo PROHIBIDO_ANUNCIOS o MARCA_REPLICA de
 * severidad ALTA o el total es menor que 45; GANADOR si el total es ≥ 70 con margen positivo conocido;
 * PROMETEDOR en los demás casos.
 */
export function verdictFor(total: number, margin: Decimal | null, stock: number | null, risks: Pick<Risk, "kind" | "severity">[]): CandidateVerdict {
  const rule = verdictRule(total, margin, stock, risks);
  if (rule === "GANADOR") return "GANADOR";
  return rule.startsWith("DESCARTAR") ? "DESCARTAR" : "PROMETEDOR";
}

/** Lo que el código ya calculó del candidato (se pasa al agente en `computed`, sin decimales de coma flotante). */
export interface ComputedScoutData {
  unitMargin: string | null;
  marginRatioPct: string | null;
  marginPoints: number;
  stockPoints: number;
  marginNegative: boolean;
  missing: string[];
}

export interface Criterion {
  key: CriterionKey;
  points: number;
  max: number;
  /** "codigo": lo calcula el código; "modelo": lo valora la IA; "mixto": la IA detecta y el código resta. */
  source: "codigo" | "modelo" | "mixto";
  justification: string;
  unknown: boolean;
}

export interface ScoreResult {
  total: number;
  verdict: CandidateVerdict;
  rule: VerdictRule;
  breakdown: Criterion[];
}

export interface QualitativeScore {
  pas: { points: number; problem: string; justification: string };
  demo: { points: number; justification: string };
  risks: Pick<Risk, "kind" | "severity">[];
}

/** Calcula los datos deterministas del candidato que recibe el agente. */
export function computeScoutData(
  c: { suggestedPrice: Decimal | null; supplierCost: Decimal | null; stock: number | null },
  s: ScoutAssumptions,
): ComputedScoutData {
  const margin = candidateMargin(c, s);
  const missing: string[] = [...margin.missing];
  if (c.stock === null) missing.push("stock");
  missing.push("demanda");
  return {
    unitMargin: margin.unitMargin?.toFixed(2) ?? null,
    marginRatioPct: margin.marginRatio ? margin.marginRatio.times(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1) : null,
    marginPoints: marginPoints(margin.marginRatio),
    stockPoints: stockPoints(c.stock),
    marginNegative: margin.unitMargin !== null && margin.unitMargin.isNegative() && !margin.unitMargin.isZero(),
    missing,
  };
}

/**
 * Compone el total y la clasificación. Los puntos de margen, stock y demanda salen de `computed`; los
 * de PAS y demostración se recortan a su rango; los de riesgos los resta el código. Única fuente del
 * resultado guardado (la usan `normalize`, `mock` y el servicio).
 */
export function composeScore(computed: ComputedScoutData & { stock: number | null }, qualitative: QualitativeScore): ScoreResult {
  const margin = computed.unitMargin === null ? null : dec(computed.unitMargin);
  const pas = clamp(qualitative.pas.points, SCORE_MAX.pas);
  const demo = clamp(qualitative.demo.points, SCORE_MAX.demo);
  const risks = riskPoints(qualitative.risks);
  const marginPts = clamp(computed.marginPoints, SCORE_MAX.margen);
  const stockPts = clamp(computed.stockPoints, SCORE_MAX.stock);
  const breakdown: Criterion[] = [
    {
      key: "margen",
      points: marginPts,
      max: SCORE_MAX.margen,
      source: "codigo",
      unknown: margin === null,
      justification:
        margin === null
          ? `desconocido: falta ${computed.missing.filter((m) => m !== "stock" && m !== "demanda").join(", ") || "el margen"}`
          : `Margen estimado de ${computed.marginRatioPct ?? "desconocido"} % del precio con supuestos.`,
    },
    {
      key: "stock",
      points: stockPts,
      max: SCORE_MAX.stock,
      source: "codigo",
      unknown: computed.stock === null,
      justification: computed.stock === null ? "desconocido: el catálogo no trae el stock" : `${computed.stock} unidades según el catálogo.`,
    },
    { key: "demanda", points: 0, max: SCORE_MAX.demanda, source: "codigo", unknown: true, justification: "desconocido: sin fuente de demanda" },
    { key: "pas", points: pas, max: SCORE_MAX.pas, source: "modelo", unknown: false, justification: qualitative.pas.justification.slice(0, 500) },
    { key: "demo", points: demo, max: SCORE_MAX.demo, source: "modelo", unknown: false, justification: qualitative.demo.justification.slice(0, 500) },
    {
      key: "riesgos",
      points: risks,
      max: SCORE_MAX.riesgos,
      source: "mixto",
      unknown: false,
      justification: qualitative.risks.length === 0 ? "La IA no detectó riesgos en los datos disponibles." : `15 menos ${SCORE_MAX.riesgos - risks} puntos por ${qualitative.risks.length} ${qualitative.risks.length === 1 ? "riesgo" : "riesgos"}.`,
    },
  ];
  const total = breakdown.reduce((acc, c) => acc + c.points, 0);
  const rule = verdictRule(total, margin, computed.stock, qualitative.risks);
  return { total, verdict: verdictFor(total, margin, computed.stock, qualitative.risks), rule, breakdown };
}

// --- Importación automática (modo dueño único, §10) ---

export type AutoImportSkip =
  | "NO_GANADOR"
  | "BAJO_UMBRAL"
  | "MARGEN_DESCONOCIDO"
  | "MARGEN_NO_POSITIVO"
  | "RIESGO_ALTO"
  | "RIESGOS_ILEGIBLES"
  | "ANALISIS_SIMULADO"
  | "ESTADO";

export interface AutoImportCandidate {
  status: CatalogCandidateStatus;
  verdict: CandidateVerdict | null;
  score: number | null;
  dataOrigin: DataOrigin;
  suggestedPrice: Decimal | null;
  supplierCost: Decimal | null;
  risks: Pick<Risk, "kind" | "severity">[] | null;
  simulatedAnalysis: boolean;
}

/** ¿Algún riesgo excluye la importación automática? (S-11) */
export function hasBlockingRisk(risks: Pick<Risk, "kind" | "severity">[]): boolean {
  return risks.some((r) => r.severity === "ALTA" || (HIGH_RISK_KINDS as readonly RiskKind[]).includes(r.kind));
}

/**
 * Elegibilidad para la importación automática (RN-12). Orden: ESTADO → NO_GANADOR → BAJO_UMBRAL →
 * MARGEN_DESCONOCIDO → MARGEN_NO_POSITIVO → RIESGOS_ILEGIBLES → RIESGO_ALTO → ANALISIS_SIMULADO.
 * El margen se recalcula con los supuestos vigentes.
 */
export function autoImportEligibility(c: AutoImportCandidate, assumptions: ScoutAssumptions, minScore: number): { ok: true } | { ok: false; reason: AutoImportSkip } {
  if (c.status !== "ANALYZED") return { ok: false, reason: "ESTADO" };
  if (c.verdict !== "GANADOR") return { ok: false, reason: "NO_GANADOR" };
  if (c.score === null || c.score < minScore) return { ok: false, reason: "BAJO_UMBRAL" };
  const margin = candidateMargin(c, assumptions).unitMargin;
  if (margin === null || c.suggestedPrice === null) return { ok: false, reason: "MARGEN_DESCONOCIDO" };
  if (!margin.greaterThan(0)) return { ok: false, reason: "MARGEN_NO_POSITIVO" };
  if (c.risks === null) return { ok: false, reason: "RIESGOS_ILEGIBLES" };
  if (hasBlockingRisk(c.risks)) return { ok: false, reason: "RIESGO_ALTO" };
  if (c.simulatedAnalysis && c.dataOrigin === "REAL") return { ok: false, reason: "ANALISIS_SIMULADO" };
  return { ok: true };
}
