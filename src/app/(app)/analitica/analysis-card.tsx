import Link from "next/link";
import { ActionForm, SelectField, SubmitButton } from "@/components/form";
import { RunStatusBadge } from "@/components/agent-run";
import { Card, Notice, SimulatedBadge } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import type { latestResultsAnalysis } from "@/server/modules/finance/analysis";
import { analyzeResultsAction } from "./actions";

type Analysis = Awaited<ReturnType<typeof latestResultsAnalysis>>;

/** Interpretación de los resultados por el analista de IA. Solo lee las métricas ya calculadas. */
export function AnalysisCard({ analysis, currencies, defaultCurrency, filters, canRun }: {
  analysis: Analysis;
  currencies: string[];
  defaultCurrency: string;
  filters: { desde?: string; hasta?: string; origin?: string };
  canRun: boolean;
}) {
  const options = (currencies.length > 0 ? currencies : [defaultCurrency]).map((c) => ({ value: c, label: c }));
  return (
    <Card title="Interpretación con IA" actions={analysis ? <Link href={`/agentes/ejecuciones/${analysis.id}`} className="text-xs text-blue-700 hover:underline">Ver ejecución</Link> : null}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-slate-600">
          El analista de resultados lee las métricas de arriba (ya calculadas) y señala conclusiones y datos que faltan. No calcula ni inventa cifras.
        </p>
        {canRun ? (
          <ActionForm action={analyzeResultsAction.bind(null, filters)} className="flex flex-wrap items-end gap-2" confirmMessage="El agente analizará el periodo seleccionado. Puede consumir presupuesto de IA. ¿Continuar?">
            <SelectField name="currency" label="Moneda" options={options} defaultValue={options[0]!.value} />
            <SubmitButton pendingText="Analizando…">Analizar el periodo</SubmitButton>
          </ActionForm>
        ) : null}
        {analysis ? <AnalysisResult analysis={analysis} /> : <p className="text-sm text-slate-500">Todavía no hay análisis.</p>}
      </div>
    </Card>
  );
}

function AnalysisResult({ analysis }: { analysis: NonNullable<Analysis> }) {
  return (
    <div className="flex flex-col gap-3 border-t border-slate-200 pt-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <RunStatusBadge status={analysis.status} />
        <SimulatedBadge simulated={analysis.simulated} />
        <span>{formatDateTime(analysis.startedAt)}</span>
        {analysis.period ? <span>· Periodo: {analysis.period}{analysis.currency ? ` (${analysis.currency})` : ""}</span> : null}
      </div>
      {analysis.simulated ? <Notice tone="yellow">Análisis simulado: es un ejemplo para probar la aplicación, no una interpretación real.</Notice> : null}
      {!analysis.output ? (
        <p className="text-sm text-slate-600">{analysis.error ?? "La última ejecución no produjo un análisis."}</p>
      ) : (
        <>
          <Section title="Conclusiones" items={analysis.output.insights.map((i) => `${i.statement} (basado en: ${i.basedOn.join(", ")})`)} />
          <Section title="Recomendaciones" items={analysis.output.recommendations} />
          <Section title="Datos que faltan" items={analysis.output.dataGaps} />
        </>
      )}
    </div>
  );
}

function Section({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h3 className="mb-1 text-sm font-medium text-slate-800">{title}</h3>
      <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
        {items.map((item, i) => <li key={i}>{item}</li>)}
      </ul>
    </div>
  );
}
