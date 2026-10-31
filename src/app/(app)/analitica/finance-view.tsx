import { Card, Notice, Stat, Table, Td, Th } from "@/components/ui";
import { formatMoney, formatNumber, formatPercent, formatUsd } from "@/lib/format";
import { dec } from "@/lib/money";
import type { AiUsageSummary, FinanceSummary } from "@/server/modules/finance/summary";

/** Indicadores principales de una moneda. Lo que no se puede calcular se explica en vez de inventarse. */
export function CurrencyStats({ s }: { s: FinanceSummary }) {
  const m = (v: string) => formatMoney(v, s.currency);
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Stat label={`Ingreso neto (${s.currency})`} value={m(s.netRevenue)} hint={`${s.orders} pedido(s) no cancelados`} />
      <Stat label="Margen de contribución" value={m(s.contribution)} hint={s.contributionRatio === null ? "Sin ingresos en el periodo" : `${formatPercent(s.contributionRatio)} del ingreso neto`} tone={dec(s.contribution).isNegative() ? "danger" : "default"} />
      <Stat label="Beneficio" value={m(s.profit)} hint="Contribución − gastos reales" tone={dec(s.profit).isNegative() ? "danger" : "default"} />
      <Stat label="Gastos reales" value={m(s.expenses)} hint={dec(s.estimatedExpenses).isZero() ? undefined : `+ ${m(s.estimatedExpenses)} estimados (no restados)`} />
      <Stat label="Coste de adquisición (CAC)" value={s.cac.value === null ? "Sin datos" : m(s.cac.value)} hint={s.cac.missing ?? `${s.newCustomers} cliente(s) nuevo(s)`} />
      <Stat label="Retorno de publicidad (ROAS)" value={s.roas === null ? "Sin datos" : `${formatNumber(s.roas, 2)}×`} hint={s.roas === null ? "No hay gasto en publicidad registrado." : `Publicidad: ${m(s.advertising)}`} />
    </div>
  );
}

export function CurrencyBreakdown({ s }: { s: FinanceSummary }) {
  const m = (v: string) => formatMoney(v, s.currency);
  const rows: [string, string, string?][] = [
    ["Facturación bruta", m(s.grossRevenue)],
    ["Descuentos", `− ${m(s.discounts)}`],
    ["Devoluciones", `− ${m(s.refunds)}`],
    ["Ingreso neto", m(s.netRevenue), "font-semibold"],
    ["Costes variables (producto, envío, comisiones…)", `− ${m(s.variableCosts)}`],
    ["Margen de contribución", m(s.contribution), "font-semibold"],
    ["Gastos reales (incluye publicidad)", `− ${m(s.expenses)}`],
    ["Beneficio", m(s.profit), "font-semibold"],
    ["Gastos estimados (aparte)", m(s.estimatedExpenses), "text-slate-500"],
    ["Beneficio si se confirman los estimados", m(s.profitWithEstimates), "text-slate-500"],
    ["Pagos confirmados (caja)", m(s.confirmedPayments), "text-slate-500"],
  ];
  return (
    <Table>
      <thead><tr><Th>Concepto</Th><Th className="text-right">{s.currency}</Th></tr></thead>
      <tbody>
        {rows.map(([k, v, cls]) => (
          <tr key={k} className={cls}><Td>{k}</Td><Td className="text-right">{v}</Td></tr>
        ))}
      </tbody>
    </Table>
  );
}

export function AiUsageCard({ ai }: { ai: AiUsageSummary }) {
  return (
    <Card title="Uso de IA (USD, aparte de las ventas)">
      {ai.calls === 0 ? <p className="text-sm text-slate-500">Sin llamadas a modelos en el periodo.</p> : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label="Coste conocido" value={formatUsd(ai.knownCostUsd)} hint={ai.unknownCostCalls ? `${ai.unknownCostCalls} llamada(s) sin tarifa configurada: coste desconocido` : "Según las tarifas configuradas"} tone={ai.unknownCostCalls ? "warning" : "default"} inset />
          <Stat label="Llamadas" value={formatNumber(ai.calls)} hint={ai.simulatedCalls ? `${ai.simulatedCalls} simulada(s), sin coste` : undefined} inset />
          <Stat label="Tokens" value={formatNumber(ai.inputTokens + ai.outputTokens)} hint={`${formatNumber(ai.inputTokens)} entrada · ${formatNumber(ai.outputTokens)} salida`} inset />
        </div>
      )}
      <p className="mt-2 text-xs text-slate-500">El coste de IA no se convierte a la moneda de las ventas. Para restarlo del beneficio, regístralo como gasto (categoría «Inteligencia artificial»).</p>
    </Card>
  );
}

export function NoSalesNotice({ originLabel }: { originLabel: string }) {
  return <Notice>No hay pedidos ni gastos de tipo «{originLabel}» en el periodo. Las cifras aparecerán cuando se registren; no se muestran datos inventados.</Notice>;
}
