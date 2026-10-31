import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { parseInput } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { resultsAnalyst } from "../agents/definitions/analytics";
import { runAgent, type RunnerDeps } from "../agents/runner";
import { financeSummary, type FinanceSummary } from "./summary";

type Metric = z.output<typeof resultsAnalyst.inputSchema>["metrics"][number];

const analyzeSchema = z.object({
  currency: z.string().trim().toUpperCase().length(3, { error: "Elige una moneda." }),
});

/**
 * Convierte el resumen ya calculado en métricas para el analista. El agente solo interpreta:
 * nunca recibe datos en bruto ni calcula cifras nuevas. Las métricas sin datos van como null.
 */
export function metricsFor(s: FinanceSummary, origin: "REAL" | "TEST" | "DEMO"): Metric[] {
  const m = (key: string, label: string, value: string | null, o: Metric["origin"] = origin): Metric => ({ key, label, value, origin: o });
  return [
    m("orders", "Pedidos no cancelados", String(s.orders)),
    m("grossRevenue", `Ingresos brutos (${s.currency})`, s.grossRevenue),
    m("discounts", `Descuentos (${s.currency})`, s.discounts),
    m("refunds", `Devoluciones (${s.currency})`, s.refunds),
    m("netRevenue", `Ingresos netos (${s.currency})`, s.netRevenue),
    m("variableCosts", `Costes variables (${s.currency})`, s.variableCosts),
    m("contribution", `Margen de contribución (${s.currency})`, s.contribution),
    m("contributionRatio", "Margen de contribución sobre ingreso neto (%)", s.contributionRatio === null ? null : (s.contributionRatio * 100).toFixed(1)),
    m("confirmedPayments", `Pagos confirmados (${s.currency})`, s.confirmedPayments),
    m("expenses", `Gastos reales (${s.currency})`, s.expenses),
    m("advertising", `Gasto en publicidad (${s.currency})`, s.advertising),
    m("profit", `Beneficio (${s.currency})`, s.profit),
    m("estimatedExpenses", `Gastos estimados, sin confirmar (${s.currency})`, s.estimatedExpenses, "ESTIMATED"),
    m("profitWithEstimates", `Beneficio si se confirman los estimados (${s.currency})`, s.profitWithEstimates, "ESTIMATED"),
    m("newCustomers", "Clientes nuevos", String(s.newCustomers)),
    m("cac", `CAC (${s.currency})`, s.cac.value),
    m("roas", "ROAS (ingreso neto / publicidad)", s.roas === null ? null : s.roas.toFixed(2)),
  ];
}

/** Pide al analista de resultados que interprete el resumen del periodo para una moneda. */
export async function analyzeResults(
  ctx: TenantContext,
  period: { from: Date | null; to: Date | null; label: string; origin?: string },
  raw: unknown,
  deps?: RunnerDeps,
) {
  assertCan(ctx, "ai:run");
  const input = parseInput(analyzeSchema, raw);
  const summary = await financeSummary(ctx, { from: period.from, to: period.to, origin: period.origin });
  const currency = summary.currencies.find((c) => c.currency === input.currency);
  const metrics = currency
    ? metricsFor(currency, summary.origin)
    : [{ key: "orders", label: "Pedidos no cancelados", value: null, origin: summary.origin } satisfies Metric];
  return runAgent(ctx, "results-analyst", { period: period.label.slice(0, 100), currency: input.currency, metrics }, { deps });
}

const storedOutput = resultsAnalyst.outputSchema;
const storedInput = resultsAnalyst.inputSchema;

/** Último análisis del analista de resultados, para mostrarlo en Analítica. */
export async function latestResultsAnalysis(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  const run = await db.agentRun.findFirst({
    where: { organizationId: ctx.organizationId, agentKey: "results-analyst" },
    orderBy: { startedAt: "desc" },
    select: { id: true, status: true, simulated: true, startedAt: true, input: true, output: true, error: true },
  });
  if (!run) return null;
  const input = storedInput.safeParse(run.input);
  const output = storedOutput.safeParse(run.output);
  return {
    id: run.id,
    status: run.status,
    simulated: run.simulated,
    startedAt: run.startedAt,
    error: run.error,
    period: input.success ? input.data.period : null,
    currency: input.success ? input.data.currency : null,
    output: output.success ? output.data : null,
  };
}
