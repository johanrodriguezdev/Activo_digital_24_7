import { describe, expect, it } from "vitest";
import { Decimal } from "@/lib/money";
import {
  autoImportEligibility,
  candidateMargin,
  composeScore,
  computeScoutData,
  marginPoints,
  riskPoints,
  stockPoints,
  verdictFor,
  type AutoImportCandidate,
  type ScoutAssumptions,
} from "@/server/modules/catalog/scoring";

const d = (v: string) => new Decimal(v);
const ASSUMPTIONS: ScoutAssumptions = { shippingCost: d("12000"), returnRatePct: d("20"), returnCost: d("15000") };
const NO_RISKS: { kind: "OTRO"; severity: "BAJA" }[] = [];

describe("margen de un candidato (S-4)", () => {
  it("CA-15: precio − costo − envío − tasa/100 × costo por devolución, con Decimal", () => {
    const m = candidateMargin({ suggestedPrice: d("100000"), supplierCost: d("40000") }, ASSUMPTIONS);
    expect(m.unitMargin?.toFixed(2)).toBe("45000.00");
    expect(m.expectedReturnCost?.toFixed(2)).toBe("3000.00");
    expect(m.marginRatio?.toFixed(2)).toBe("0.45");
    expect(m.missing).toEqual([]);
  });

  it("CA-16: si falta un supuesto, el precio o el costo, el margen es desconocido, suma 0 y aparece en missing", () => {
    const cases: [Parameters<typeof candidateMargin>[0], ScoutAssumptions, string][] = [
      [{ suggestedPrice: null, supplierCost: d("1") }, ASSUMPTIONS, "precio sugerido"],
      [{ suggestedPrice: d("100"), supplierCost: null }, ASSUMPTIONS, "costo del proveedor"],
      [{ suggestedPrice: d("100"), supplierCost: d("1") }, { ...ASSUMPTIONS, shippingCost: null }, "envío"],
      [{ suggestedPrice: d("100"), supplierCost: d("1") }, { ...ASSUMPTIONS, returnRatePct: null }, "tasa de devolución"],
      [{ suggestedPrice: d("100"), supplierCost: d("1") }, { ...ASSUMPTIONS, returnCost: null }, "costo por devolución"],
    ];
    for (const [candidate, assumptions, missing] of cases) {
      const m = candidateMargin(candidate, assumptions);
      expect(m.unitMargin).toBeNull();
      expect(marginPoints(m.marginRatio)).toBe(0);
      expect(m.missing).toContain(missing);
    }
  });

  it("umbrales de margen y de stock", () => {
    expect([d("0.4"), d("0.39"), d("0.3"), d("0.2"), d("0.1"), d("0.09"), d("-0.5")].map(marginPoints)).toEqual([30, 22, 22, 14, 6, 0, 0]);
    expect(marginPoints(null)).toBe(0);
    expect([100, 99, 20, 19, 1, 0, null].map(stockPoints)).toEqual([10, 6, 6, 2, 2, 0, 0]);
  });

  it("los puntos de riesgo nunca bajan de 0", () => {
    expect(riskPoints([])).toBe(15);
    expect(riskPoints([{ severity: "BAJA" }, { severity: "MEDIA" }])).toBe(6);
    expect(riskPoints([{ severity: "ALTA" }, { severity: "ALTA" }])).toBe(0);
  });
});

describe("clasificación determinista (CA-17)", () => {
  it("margen negativo, stock 0 o riesgo de anuncios alto → DESCARTAR; ≥ 70 con margen positivo → GANADOR; desconocido → PROMETEDOR", () => {
    expect(verdictFor(95, d("-1"), 100, NO_RISKS)).toBe("DESCARTAR");
    expect(verdictFor(80, d("1000"), 100, NO_RISKS)).toBe("GANADOR");
    expect(verdictFor(80, null, 100, NO_RISKS)).toBe("PROMETEDOR");
    expect(verdictFor(80, d("1000"), 100, [{ kind: "PROHIBIDO_ANUNCIOS", severity: "ALTA" }])).toBe("DESCARTAR");
    expect(verdictFor(80, d("1000"), 100, [{ kind: "MARCA_REPLICA", severity: "ALTA" }])).toBe("DESCARTAR");
    expect(verdictFor(80, d("1000"), 0, NO_RISKS)).toBe("DESCARTAR");
    expect(verdictFor(44, d("1000"), 100, NO_RISKS)).toBe("DESCARTAR");
    expect(verdictFor(60, d("1000"), 100, NO_RISKS)).toBe("PROMETEDOR");
  });

  it("CA-21: la demanda es desconocida y suma 0 de 10; el total sale del código", () => {
    const computed = computeScoutData({ suggestedPrice: d("100000"), supplierCost: d("40000"), stock: 150 }, ASSUMPTIONS);
    const score = composeScore({ ...computed, stock: 150 }, { pas: { points: 35, problem: "x", justification: "y" }, demo: { points: -3, justification: "z" }, risks: [] });
    const demand = score.breakdown.find((c) => c.key === "demanda")!;
    expect(demand).toMatchObject({ points: 0, max: 10, unknown: true });
    expect(demand.justification).toContain("desconocido");
    // margen 45 % → 30; stock 150 → 10; PAS recortado a 20; demo recortado a 0; riesgos 15.
    expect(score.total).toBe(75);
    expect(score.verdict).toBe("GANADOR");
    expect(score.breakdown.map((c) => c.key)).toEqual(["margen", "stock", "demanda", "pas", "demo", "riesgos"]);
  });
});

describe("elegibilidad para la importación automática (§10)", () => {
  const base: AutoImportCandidate = {
    status: "ANALYZED",
    verdict: "GANADOR",
    score: 75,
    dataOrigin: "TEST",
    suggestedPrice: d("100000"),
    supplierCost: d("40000"),
    risks: [],
    simulatedAnalysis: true,
  };
  const reason = (c: Partial<AutoImportCandidate>, a: ScoutAssumptions = ASSUMPTIONS, min = 70) => {
    const r = autoImportEligibility({ ...base, ...c }, a, min);
    return r.ok ? "ok" : r.reason;
  };

  it("acepta un ganador sobre el umbral, con margen positivo y sin riesgos (TEST con análisis simulado)", () => {
    expect(reason({})).toBe("ok");
  });

  it("aplica cada exclusión", () => {
    expect(reason({ score: 69 })).toBe("BAJO_UMBRAL");
    expect(reason({ verdict: "PROMETEDOR" })).toBe("NO_GANADOR");
    expect(reason({ status: "IMPORTED" })).toBe("ESTADO");
    expect(reason({}, { ...ASSUMPTIONS, shippingCost: null })).toBe("MARGEN_DESCONOCIDO");
    expect(reason({ supplierCost: d("99000") })).toBe("MARGEN_NO_POSITIVO");
    expect(reason({ risks: [{ kind: "FRAGIL", severity: "ALTA" }] })).toBe("RIESGO_ALTO");
    expect(reason({ risks: [{ kind: "SALUD_INVIMA", severity: "BAJA" }] })).toBe("RIESGO_ALTO");
    expect(reason({ risks: [{ kind: "FRAGIL", severity: "MEDIA" }] })).toBe("ok");
    expect(reason({ risks: null })).toBe("RIESGOS_ILEGIBLES");
    expect(reason({ dataOrigin: "REAL" })).toBe("ANALISIS_SIMULADO");
    expect(reason({ dataOrigin: "REAL", simulatedAnalysis: false })).toBe("ok");
  });
});
