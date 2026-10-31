import { describe, expect, it } from "vitest";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { analyzeResults, latestResultsAnalysis, metricsFor } from "@/server/modules/finance/analysis";
import { createOrder } from "@/server/modules/finance/orders";
import { financeSummary } from "@/server/modules/finance/summary";
import { addMember, createTestTenant } from "./helpers";

const allTime = { from: null, to: null, label: "Todo el historial" };

describe("analista de resultados en Analítica", () => {
  it("convierte el resumen en métricas sin inventar valores", async () => {
    const owner = await createTestTenant();
    await createOrder(owner, { items: [{ description: "Servicio", unitPrice: "100000", unitCost: "40000" }] });
    const summary = await financeSummary(owner, {});
    const metrics = metricsFor(summary.currencies[0]!, summary.origin);
    const byKey = new Map(metrics.map((m) => [m.key, m]));
    expect(byKey.get("netRevenue")?.value).toBe("100000.00");
    // Sin gasto en publicidad no hay CAC ni ROAS: van como null, no como 0.
    expect(byKey.get("cac")?.value).toBeNull();
    expect(byKey.get("roas")?.value).toBeNull();
    expect(byKey.get("estimatedExpenses")?.origin).toBe("ESTIMATED");
  });

  it("ejecuta el analista con el proveedor simulado y guarda el último análisis", async () => {
    const owner = await createTestTenant();
    expect(await latestResultsAnalysis(owner)).toBeNull();
    await createOrder(owner, { items: [{ description: "Servicio", unitPrice: "50000", unitCost: "10000" }] });

    const result = await analyzeResults(owner, allTime, { currency: "cop" });
    expect(result.status).toBe("SUCCEEDED");
    expect(result.simulated).toBe(true);

    const latest = await latestResultsAnalysis(owner);
    expect(latest).toMatchObject({ simulated: true, currency: "COP", period: "Todo el historial" });
    expect(latest?.output?.dataGaps.some((g) => g.includes("CAC"))).toBe(true);
    expect(latest?.output?.insights.every((i) => i.basedOn.length > 0)).toBe(true);

    // Aislamiento: otra organización no ve el análisis.
    const other = await createTestTenant();
    expect(await latestResultsAnalysis(other)).toBeNull();
  });

  it("sin ventas en la moneda, todo se informa como dato que falta", async () => {
    const owner = await createTestTenant();
    await analyzeResults(owner, allTime, { currency: "USD" });
    const latest = await latestResultsAnalysis(owner);
    expect(latest?.output?.insights).toHaveLength(0);
    expect(latest?.output?.dataGaps.length).toBeGreaterThan(0);
  });

  it("valida la moneda y exige permiso para ejecutar IA", async () => {
    const owner = await createTestTenant();
    await expect(analyzeResults(owner, allTime, { currency: "X" })).rejects.toBeInstanceOf(ValidationError);
    const viewer = await addMember(owner, "VIEWER");
    await expect(analyzeResults(viewer, allTime, { currency: "COP" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
