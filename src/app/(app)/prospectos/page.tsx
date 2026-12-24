import type { Metadata } from "next";
import Link from "next/link";
import { ChevronDown, SlidersHorizontal, Target } from "lucide-react";
import { EmptyState, ICON_STROKE, LinkButton, Notice, PageHeader, ResultCount, Table, TableLink, Td, Th } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { leadFunnel, listLeads } from "@/server/modules/crm/leads";
import { leadInsights } from "@/server/modules/crm/qualification";
import { listMembers } from "@/server/modules/organizations/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { isOverdue, LeadStageBadge } from "../contactos/crm-components";
import { TemperatureBadge } from "./[id]/agent-panel";

export const metadata: Metadata = { title: "Prospectos" };

/** Color de cada etapa del embudo: de frío (nuevo) a cerrado (ganado o perdido). */
const STAGE_COLOR: Record<string, string> = {
  NEW: "bg-brand-200",
  CONTACTED: "bg-brand-300",
  QUALIFIED: "bg-brand-400",
  PROPOSAL: "bg-brand-500",
  NEGOTIATION: "bg-brand-600",
  WON: "bg-emerald-500",
  LOST: "bg-slate-300",
};

export default async function LeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const filters = {
    q: param(params, "q"),
    stage: param(params, "stage"),
    ownerId: param(params, "owner"),
    origin: param(params, "origin"),
    overdue: param(params, "overdue") === "1",
  };
  const temperature = param(params, "temp");
  const sortHot = param(params, "sort") === "hot";
  const [allLeads, funnel, members] = await Promise.all([
    listLeads(tenant, filters),
    leadFunnel(tenant, { origin: filters.origin, ownerId: filters.ownerId }),
    listMembers(tenant),
  ]);
  // Clasificación del agente comercial: filtra por temperatura y, si se pide, ordena de más a menos caliente.
  const insights = await leadInsights(tenant, allLeads.map((l) => l.id));
  const scoreOf = (id: string) => insights.get(id)?.qualification.score ?? -1;
  let leads = temperature === "NONE"
    ? allLeads.filter((l) => !insights.has(l.id))
    : temperature
      ? allLeads.filter((l) => insights.get(l.id)?.qualification.temperature === temperature)
      : allLeads;
  if (sortHot) leads = [...leads].sort((a, b) => scoreOf(b.id) - scoreOf(a.id));
  const memberName = new Map(members.map((m) => [m.user.id, m.user.name || m.user.email]));
  const canWrite = can(tenant, "data:write");
  const showingNonReal = filters.origin && filters.origin !== "REAL";
  const filtered = Boolean(filters.q || filters.stage || filters.ownerId || filters.overdue || temperature);
  const secondary = [filters.ownerId, temperature, filters.overdue].filter(Boolean).length;

  return (
    <>
      <PageHeader icon={Target}
        title="Prospectos"
        description="Oportunidades de venta por etapa. El agente comercial clasifica a cada comprador y te deja el mensaje redactado; enviar, ganar o perder lo decides tú."
        actions={
          <span className="flex gap-2">
            <LinkButton href="/prospectos/tareas" variant="secondary">Tareas de seguimiento</LinkButton>
            {canWrite ? <LinkButton href="/prospectos/nuevo">Nuevo prospecto</LinkButton> : null}
          </span>
        }
      />

      {showingNonReal ? (
        <div className="mb-4"><Notice tone="yellow">Mostrando datos de tipo «{label("dataOrigin", filters.origin!)}»: no son actividad comercial real.</Notice></div>
      ) : null}

      <section aria-label="Embudo" className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {funnel.map((f) => (
          <Link
            key={f.stage}
            href={`/prospectos?stage=${f.stage}${filters.origin ? `&origin=${filters.origin}` : ""}`}
            aria-current={filters.stage === f.stage ? "true" : undefined}
            className={`surface group relative p-3 transition-shadow hover:shadow-card-hover ${filters.stage === f.stage ? "ring-2 ring-brand-500" : ""}`}
          >
            <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500"><span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STAGE_COLOR[f.stage] ?? "bg-slate-300"}`} aria-hidden />{label("leadStage", f.stage)}</p>
            <p className={`mt-1 text-2xl/8 font-semibold tracking-[-0.02em] tabular-nums ${f.count === 0 ? "text-slate-300" : "text-slate-900"}`}>{f.count}</p>
            {f.values.map((v) => <p key={v.currency} className="truncate text-xs text-slate-600">{formatMoney(v.total, v.currency)}</p>)}
          </Link>
        ))}
      </section>
      <p className="-mt-4 mb-4 px-1 text-xs/5 text-slate-500">Valor estimado introducido manualmente; no es facturación. Sin conversión entre monedas.</p>

      {/* Fila primaria (buscar, etapa, orden) y filtros secundarios plegados, como en productos. */}
      <form className="filter-panel sm:grid-cols-[minmax(0,1fr)_12rem_14rem_auto]" role="search">
        <input type="search" name="q" defaultValue={filters.q} placeholder="Título o contacto" aria-label="Buscar prospectos" className="field-control" />
        <select name="stage" defaultValue={filters.stage ?? ""} aria-label="Etapa" className="field-control">
          <option value="">Todas las etapas</option>
          {optionsOf("leadStage").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select name="sort" defaultValue={sortHot ? "hot" : ""} aria-label="Orden" className="field-control">
          <option value="">Más recientes primero</option>
          <option value="hot">Más calientes primero</option>
        </select>
        <button className="btn btn-secondary col-span-2 sm:col-span-1">Filtrar</button>
        <details open={secondary > 0} className="group/more">
          <summary>
            <SlidersHorizontal aria-hidden strokeWidth={ICON_STROKE} />
            Más filtros
            {secondary > 0 ? (
              <span className="rounded-full bg-brand-50 px-1.5 text-xs/5 font-semibold text-brand-700 tabular-nums ring-1 ring-brand-200 ring-inset">
                {secondary}
                <span className="sr-only"> activos</span>
              </span>
            ) : null}
            <ChevronDown aria-hidden strokeWidth={ICON_STROKE} className="transition-transform group-open/more:rotate-180" />
          </summary>
          <div className="2xl:grid-cols-3!">
            <select name="owner" defaultValue={filters.ownerId ?? ""} aria-label="Responsable" className="field-control">
              <option value="">Todos los responsables</option>
              {members.map((m) => <option key={m.user.id} value={m.user.id}>{m.user.name || m.user.email}</option>)}
            </select>
            <select name="temp" defaultValue={temperature ?? ""} aria-label="Temperatura" className="field-control">
              <option value="">Cualquier temperatura</option>
              {optionsOf("leadTemperature").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              <option value="NONE">Sin clasificar</option>
            </select>
            <label className="col-span-2 flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-700 shadow-xs hover:border-slate-400 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-800 sm:col-span-1"><input type="checkbox" name="overdue" value="1" defaultChecked={filters.overdue} className="h-4 w-4" /> Próxima acción vencida</label>
          </div>
        </details>
      </form>

      <ResultCount count={leads.length} noun={["prospecto", "prospectos"]} filtered={filtered} clearHref="/prospectos" limit={300} />
      {leads.length === 0 && filtered ? (
        <EmptyState icon={Target} title="Sin resultados" description="Ningún prospecto coincide con la búsqueda o los filtros." action={<LinkButton href="/prospectos" variant="secondary">Limpiar filtros</LinkButton>} />
      ) : leads.length === 0 ? (
        <EmptyState icon={Target}
          title="Aún no hay prospectos"
          description="Crea un prospecto desde la ficha de un contacto."
          action={canWrite ? <LinkButton href="/prospectos/nuevo">Crear prospecto</LinkButton> : null}
        />
      ) : (
        <Table>
          <thead>
            <tr><Th>Prospecto</Th><Th hideBelow="sm">Etapa</Th><Th hideBelow="sm">Comprador</Th><Th hideBelow="md" className="text-right">Valor estimado</Th><Th>Próxima acción</Th><Th hideBelow="lg">Responsable</Th></tr>
          </thead>
          <tbody>
            {leads.map((l) => {
              const q = insights.get(l.id)?.qualification;
              const overdue = isOverdue(l.nextActionAt) && l.stage !== "WON" && l.stage !== "LOST";
              return (
                <tr key={l.id}>
                  <Td>
                    <TableLink href={`/prospectos/${l.id}`}>{l.title}</TableLink>
                    <span className="mt-0.5 block text-xs/5 text-slate-500">{[l.contact.firstName, l.contact.lastName].filter(Boolean).join(" ")}{l.offer ? ` · ${l.offer.name}` : ""}</span>
                    <span className="mt-1 flex flex-wrap gap-1.5 sm:hidden"><LeadStageBadge stage={l.stage} />{q ? <TemperatureBadge temperature={q.temperature} score={q.score} /> : null}</span>
                  </Td>
                  <Td hideBelow="sm"><LeadStageBadge stage={l.stage} /></Td>
                  <Td hideBelow="sm">{q ? <TemperatureBadge temperature={q.temperature} score={q.score} /> : <span className="text-xs text-slate-400">Sin clasificar</span>}</Td>
                  <Td hideBelow="md" className="text-right tabular-nums">{l.estimatedValue ? formatMoney(l.estimatedValue, l.currency) : <span className="text-slate-400">—</span>}</Td>
                  <Td>
                    {l.nextAction ? <p className="text-pretty">{l.nextAction}</p> : null}
                    {l.nextActionAt ? <p className={`text-xs/5 tabular-nums ${overdue ? "font-medium text-red-700" : "text-slate-500"}`}>{formatDate(l.nextActionAt)}{overdue ? " (vencida)" : ""}</p> : null}
                    {!l.nextAction && !l.nextActionAt ? <span className="text-slate-400">—</span> : null}
                  </Td>
                  <Td hideBelow="lg">{l.ownerId ? memberName.get(l.ownerId) ?? "—" : <span className="text-slate-400">Sin asignar</span>}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </>
  );
}
