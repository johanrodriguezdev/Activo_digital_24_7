import type { Metadata } from "next";
import { TrendingUp } from "lucide-react";
import { Card, Notice, PageHeader } from "@/components/ui";
import { label } from "@/lib/labels";
import { latestResultsAnalysis } from "@/server/modules/finance/analysis";
import { aiUsageSummary, financeSummary } from "@/server/modules/finance/summary";
import { can } from "@/server/permissions";
import { periodFromParams } from "@/server/pages";
import { requireTenant } from "@/server/tenancy";
import { PeriodInputs } from "../pedidos/components";
import { AnalysisCard } from "./analysis-card";
import { AiUsageCard, CurrencyBreakdown, CurrencyStats, NoSalesNotice } from "./finance-view";

export const metadata: Metadata = { title: "Rentabilidad" };

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const period = await periodFromParams(tenant, params, { defaultToMonth: true });
  const [summary, ai, analysis] = await Promise.all([
    financeSummary(tenant, { from: period.from, to: period.to, origin: "REAL" }),
    aiUsageSummary(tenant, { from: period.from, to: period.to }),
    latestResultsAnalysis(tenant),
  ]);
  const originLabel = label("dataOrigin", summary.origin);

  return (
    <>
      <PageHeader icon={TrendingUp}
        title="Rentabilidad"
        description="Calculado a partir de pedidos y gastos registrados. Cada moneda se muestra por separado; los pedidos cancelados no cuentan."
      />
      <form className="filter-bar">
        <PeriodInputs fromYmd={period.fromYmd} toYmd={period.toYmd} />
        <button className="btn btn-secondary">Aplicar</button>
      </form>

      <div className="flex flex-col gap-6">
        {summary.currencies.length === 0 ? <NoSalesNotice originLabel={originLabel} /> : summary.currencies.map((s) => (
          <Card key={s.currency} title={`Resultados en ${s.currency}`}>
            <div className="flex flex-col gap-4">
              <CurrencyStats s={s} />
              <CurrencyBreakdown s={s} />
            </div>
          </Card>
        ))}
        {summary.ordersWithoutContact > 0 ? (
          <Notice tone="yellow">{summary.ordersWithoutContact} pedido(s) sin contacto: no cuentan como clientes nuevos, así que el CAC puede salir más alto de lo real.</Notice>
        ) : null}
        <AnalysisCard
          analysis={analysis}
          currencies={summary.currencies.map((c) => c.currency)}
          defaultCurrency={period.currency}
          filters={{ desde: period.fromYmd, hasta: period.toYmd, origin: summary.origin }}
          canRun={can(tenant, "ai:run")}
        />
        <AiUsageCard ai={ai} />
        <p className="text-xs text-slate-500">
          Zona horaria de las fechas: {period.timezone}. El margen depende de los costes registrados en productos y pedidos: si faltan, sale sobreestimado.
        </p>
      </div>
    </>
  );
}
