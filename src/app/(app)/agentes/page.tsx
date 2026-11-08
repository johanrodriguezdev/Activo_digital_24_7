import type { Metadata } from "next";
import Link from "next/link";
import {
  Bot,
  ChartColumn,
  ChevronRight,
  FlaskConical,
  Flame,
  Funnel,
  History,
  Lightbulb,
  ListChecks,
  type LucideIcon,
  Megaphone,
  MessagesSquare,
  Palette,
  PenLine,
  ShieldCheck,
  Tag,
  Workflow,
} from "lucide-react";
import { CostValue, RunStatusBadge } from "@/components/agent-run";
import { Badge, Card, EmptyState, ICON_STROKE, PageHeader, SimulatedBadge, Table, TableLink, Td, Th } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { listAgentSummaries } from "@/server/modules/agents/registry";
import { getAiStatus, listRuns } from "@/server/modules/agents/service";
import { param } from "@/server/pages";
import { requireTenant } from "@/server/tenancy";
import { AiStatusCard } from "./ai-status";

export const metadata: Metadata = { title: "Agentes" };

/** Icono de cada agente (los que no estén aquí usan el robot genérico). */
const AGENT_ICON: Record<string, LucideIcon> = {
  "market-researcher": FlaskConical,
  "opportunity-analyst": Lightbulb,
  "offer-strategist": Tag,
  "funnel-planner": Funnel,
  "page-designer": Palette,
  copywriter: PenLine,
  "claims-reviewer": ShieldCheck,
  "campaign-assistant": Megaphone,
  "lead-qualifier": Flame,
  "sales-assistant": MessagesSquare,
  "followup-assistant": ListChecks,
  "results-analyst": ChartColumn,
  "task-coordinator": Workflow,
};

/** Agentes agrupados por el tramo de la ruta a la venta en el que ayudan. */
const STAGES: { title: string; description: string; keys: string[] }[] = [
  { title: "Investigar el mercado", description: "Antes de decidir qué vender.", keys: ["market-researcher", "opportunity-analyst"] },
  { title: "Preparar la oferta y la página", description: "Del producto a una página de venta revisada.", keys: ["offer-strategist", "funnel-planner", "page-designer", "copywriter", "claims-reviewer"] },
  { title: "Atraer y vender", description: "Campañas, clasificación de compradores, conversaciones y seguimientos.", keys: ["campaign-assistant", "lead-qualifier", "sales-assistant", "followup-assistant"] },
  { title: "Medir y coordinar", description: "Lectura de resultados y flujos de varios agentes.", keys: ["results-analyst", "task-coordinator"] },
];

export default async function AgentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const filters = { agentKey: param(params, "agent"), status: param(params, "status") };
  const agents = listAgentSummaries();
  const names = new Map(agents.map((a) => [a.key as string, a.name]));
  const byKey = new Map(agents.map((a) => [a.key as string, a]));
  const grouped = new Set(STAGES.flatMap((s) => s.keys));
  const stages = STAGES.map((s) => ({ ...s, agents: s.keys.flatMap((k) => byKey.get(k) ?? []) }));
  // Un agente nuevo que aún no tenga tramo asignado se muestra al final, para que no desaparezca.
  const ungrouped = agents.filter((a) => !grouped.has(a.key));
  if (ungrouped.length) stages.push({ title: "Otros", description: "", keys: ungrouped.map((a) => a.key), agents: ungrouped });
  const [status, runs] = await Promise.all([getAiStatus(tenant), listRuns(tenant, filters)]);

  return (
    <>
      <PageHeader icon={Bot}
        title="Agentes de IA"
        description="Agentes con instrucciones versionadas, salidas validadas y límites de coste. Producen borradores: nada se publica ni se gasta sin intervención humana."
      />
      <div className="mb-6"><AiStatusCard status={status} /></div>

      <div className="mb-8 flex flex-col gap-7">
        {stages.map((stage) => (
          <section key={stage.title} aria-labelledby={`etapa-${stage.keys[0]}`}>
            <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-1">
              <h2 id={`etapa-${stage.keys[0]}`} className="text-[15px]/6 font-medium text-slate-900">{stage.title}</h2>
              <p className="text-xs/5 text-slate-500">{stage.description}</p>
            </div>
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {stage.agents.map((agent) => {
                const Icon = AGENT_ICON[agent.key] ?? Bot;
                return (
                  <li key={agent.key}>
                    <Link
                      href={`/agentes/${agent.key}`}
                      className="surface group flex h-full gap-3.5 p-4 transition-shadow hover:shadow-card-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-100 ring-inset">
                        <Icon className="h-4.5 w-4.5" strokeWidth={ICON_STROKE} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <span className="font-medium text-slate-900 group-hover:text-brand-700">{agent.name}</span>
                          {agent.requiresApproval ? <Badge tone="purple" title="Su salida requiere revisión humana antes de usarse">Revisión</Badge> : null}
                        </span>
                        <span className="mt-1 block text-[13px]/5 text-pretty text-slate-600">{agent.purpose}</span>
                      </span>
                      <ChevronRight aria-hidden strokeWidth={ICON_STROKE} className="mt-2 h-4 w-4 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-500" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <Card icon={History} title="Historial de ejecuciones" description="Las 100 ejecuciones más recientes, con su coste.">
        <form className="filter-bar" role="search">
          <select name="agent" defaultValue={filters.agentKey ?? ""} aria-label="Agente" className="field-control">
            <option value="">Todos los agentes</option>
            {agents.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}
          </select>
          <select name="status" defaultValue={filters.status ?? ""} aria-label="Estado" className="field-control">
            <option value="">Todos los estados</option>
            {optionsOf("agentRunStatus").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <button className="btn btn-secondary">Filtrar</button>
        </form>
        {runs.length === 0 ? (
          <EmptyState icon={Bot} title="Sin ejecuciones" description="Las ejecuciones aparecerán aquí cuando uses un agente desde Investigaciones, Ofertas, Páginas, Campañas o Conversaciones." />
        ) : (
          <Table>
            <thead>
              <tr><Th>Ejecución</Th><Th hideBelow="sm">Estado</Th><Th hideBelow="lg">Origen</Th><Th hideBelow="md" className="text-right">Tokens</Th><Th className="text-right">Coste</Th></tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.id}>
                  <Td>
                    <TableLink href={`/agentes/ejecuciones/${run.id}`}>{names.get(run.agentKey) ?? run.agentKey}</TableLink>
                    <span className="mt-0.5 block text-xs/5 text-slate-500 tabular-nums">
                      {formatDateTime(run.startedAt)}{run.depth > 0 ? " · Paso de un flujo" : ""}
                    </span>
                    <span className="mt-1 flex flex-wrap gap-1 sm:hidden"><RunStatusBadge status={run.status} />{run.simulated ? <SimulatedBadge simulated /> : null}</span>
                  </Td>
                  <Td hideBelow="sm"><RunStatusBadge status={run.status} /></Td>
                  <Td hideBelow="lg">
                    <SimulatedBadge simulated={run.simulated} />
                    {!run.simulated ? <span className="text-xs text-slate-500">{run.provider === "internal" ? "Flujo" : `${run.provider} · ${run.model}`}</span> : null}
                  </Td>
                  <Td hideBelow="md" className="text-right tabular-nums">{(run.inputTokens + run.outputTokens).toLocaleString("es-CO")}</Td>
                  <Td className="text-right tabular-nums whitespace-nowrap"><CostValue costUsd={run.costUsd} costStatus={run.costStatus} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p className="mt-3 px-1 text-xs/5 text-slate-500">{label("costStatus", "ESTIMATED")}: tokens aproximados (≈).</p>
      </Card>
    </>
  );
}
