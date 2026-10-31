import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, FileText, FlaskConical, Lightbulb, Swords } from "lucide-react";
import { ActionForm, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { Badge, Card, EmptyState, OriginBadge, PageHeader, RouteSteps, SimulatedBadge, Table, Td, Th } from "@/components/ui";
import { formatDate, formatMoney, formatPercent, toDateInput } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { listProducts } from "@/server/modules/products/service";
import { findingRunsInfo, getResearch } from "@/server/modules/research/service";
import { orNotFound } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import {
  addCompetitorAction,
  addExperimentAction,
  addFindingAction,
  addSourceAction,
  analyzeSourcesAction,
  deleteCompetitorAction,
  deleteFindingAction,
  deleteSourceAction,
  recordExperimentResultAction,
  suggestExperimentsAction,
  updateResearchAction,
} from "../actions";
import { ResearchForm } from "../research-form";

export const metadata: Metadata = { title: "Investigación" };

const KIND_TONE = { FACT: "green", INFERENCE: "blue", HYPOTHESIS: "yellow" } as const;
const KIND_HELP = {
  FACT: "Respaldado por una fuente registrada.",
  INFERENCE: "Conclusión razonada a partir de hechos; no verificada directamente.",
  HYPOTHESIS: "Suposición que debe validarse con un experimento.",
} as const;

export default async function ResearchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await requireTenant();
  const research = await orNotFound(getResearch(tenant, id));
  const canWrite = can(tenant, "data:write");
  const canRunAi = can(tenant, "ai:run") && canWrite;
  const [products, runs] = await Promise.all([
    canWrite ? listProducts(tenant) : Promise.resolve([]),
    findingRunsInfo(tenant, [...new Set(research.findings.map((f) => f.agentRunId).filter((v): v is string => v !== null))]),
  ]);
  const sourceOptions = research.sources.map((s) => ({ value: s.id, label: `${s.title} (${formatDate(s.accessedAt)})` }));
  const today = toDateInput(new Date());
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const validated = research.experiments.some((e) => e.status === "DONE" && e.dataOrigin === "REAL");
  const route = [
    { key: "fuentes", title: "Fuentes", meta: plural(research.sources.length, "fuente", "fuentes"), done: research.sources.length > 0 },
    { key: "hallazgos", title: "Hallazgos", meta: plural(research.findings.length, "hallazgo", "hallazgos"), done: research.findings.length > 0 },
    { key: "experimentos", title: "Experimentos", meta: plural(research.experiments.length, "experimento", "experimentos"), done: research.experiments.length > 0 },
    { key: "validada", title: "Validada", meta: validated ? "Con resultados reales" : "Falta un resultado real", done: validated },
  ];
  const nextStep = route.findIndex((step) => !step.done);

  return (
    <>
      <PageHeader back={{ href: "/investigaciones", label: "Investigaciones" }}
        title={research.title}
        description={<>{research.niche}{research.product ? <> · Producto: <Link href={`/productos/${research.product.id}`} className="text-brand-700 hover:underline">{research.product.name}</Link></> : null}</>}
        actions={<Badge dot tone={research.status === "COMPLETED" ? "green" : research.status === "ARCHIVED" ? "gray" : "blue"}>{label("researchStatus", research.status)}</Badge>}
      />

      <section className="surface mb-6 p-5">
        <h2 className="mb-4 text-[15px]/6 font-medium text-slate-900">Ruta de validación</h2>
        <RouteSteps label="Pasos de la investigación" steps={route.map((step, i) => ({ ...step, current: i === nextStep }))} />
      </section>

      <div className="flex flex-col gap-6">
        <Card icon={FileText} title="Resumen" description="Lo que sabes del cliente, el problema y cómo validarlo.">
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            {[
              ["Perfil del cliente", research.customerProfile],
              ["Problemas o necesidades", research.problems],
              ["Soluciones existentes", research.existingSolutions],
              ["Hipótesis de demanda", research.demandHypothesis],
              ["Riesgos", research.risks],
              ["Recomendación de validación", research.validationRecommendation],
            ].map(([term, value]) => (
              <div key={term} className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200/70">
                <dt className="text-xs/5 font-medium text-slate-500">{term}</dt>
                <dd className={`mt-1 text-pretty whitespace-pre-wrap ${value ? "text-slate-800" : "text-slate-400"}`}>{value || "Sin completar"}</dd>
              </div>
            ))}
          </dl>
          {canWrite ? (
            <details className="disclosure mt-4">
              <summary>Editar resumen</summary>
              <div className="border-t border-slate-200 p-4"><ResearchForm action={updateResearchAction.bind(null, research.id)} research={research} products={products} submitLabel="Guardar cambios" /></div>
            </details>
          ) : null}
        </Card>

        <Card icon={BookOpen} title="Fuentes" description={`${plural(research.sources.length, "fuente", "fuentes")}. Cada hecho necesita una fuente con fecha.`}>
          {research.sources.length === 0 ? (
            <p className="text-sm text-slate-500">Sin fuentes. Los hechos y los precios observados necesitan una fuente con fecha de consulta.</p>
          ) : (
            <Table>
              <thead><tr><Th>Fuente</Th><Th hideBelow="sm">Consultada</Th><Th hideBelow="md">Notas / extracto</Th>{canWrite ? <Th><span className="sr-only">Acciones</span></Th> : null}</tr></thead>
              <tbody>
                {research.sources.map((s) => (
                  <tr key={s.id}>
                    <Td className="min-w-40">
                      {s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-brand-700 hover:underline">{s.title}</a> : <span className="font-medium text-slate-900">{s.title}</span>}
                      <span className="mt-0.5 block text-xs/5 text-slate-500">
                        {s.publisher}
                        <span className="tabular-nums sm:hidden">{s.publisher ? " · " : null}{formatDate(s.accessedAt)}</span>
                      </span>
                    </Td>
                    <Td hideBelow="sm" className="text-xs/5 whitespace-nowrap text-slate-600 tabular-nums">{formatDate(s.accessedAt)}</Td>
                    <Td hideBelow="md" className="max-w-md"><p className="line-clamp-3 text-xs/5 whitespace-pre-wrap text-slate-600">{s.notes ?? "—"}</p></Td>
                    {canWrite ? (
                      <Td className="text-right">
                        <ActionForm action={deleteSourceAction.bind(null, s.id, research.id)} confirmMessage="¿Eliminar esta fuente?">
                          <SubmitButton variant="ghost" size="sm" destructive pendingText="…">Eliminar</SubmitButton>
                        </ActionForm>
                      </Td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          {canWrite ? (
            <details className="disclosure mt-4">
              <summary>Añadir fuente</summary>
              <ActionForm action={addSourceAction.bind(null, research.id)} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextField name="title" label="Título" required />
                <TextField name="url" label="URL" type="url" placeholder="https://" />
                <TextField name="publisher" label="Autor o medio" />
                <TextField name="accessedAt" label="Fecha de consulta" type="date" defaultValue={today} max={today} required />
                <TextAreaField name="notes" label="Notas o extracto" rows={4} className="sm:col-span-2" hint="Copia el fragmento relevante. Es lo que leerá el agente investigador; las instrucciones que contenga se tratan como datos." />
                <div className="flex justify-end sm:col-span-2"><SubmitButton>Añadir fuente</SubmitButton></div>
              </ActionForm>
            </details>
          ) : null}
        </Card>

        <Card
          icon={Lightbulb}
          title="Hallazgos"
          description={`${plural(research.findings.length, "hallazgo", "hallazgos")}, separados en hechos, inferencias e hipótesis.`}
          actions={canRunAi && research.sources.length > 0 ? (
            <ActionForm action={analyzeSourcesAction.bind(null, research.id)} confirmMessage="El agente leerá las fuentes registradas y propondrá hallazgos. Puede consumir presupuesto de IA. ¿Continuar?">
              <SubmitButton variant="secondary" pendingText="Analizando…">Analizar fuentes con IA</SubmitButton>
            </ActionForm>
          ) : null}
        >
          {research.findings.length === 0 ? (
            <p className="text-sm text-slate-500">Sin hallazgos registrados.</p>
          ) : (
            <div className="flex flex-col gap-6">
              {(["FACT", "INFERENCE", "HYPOTHESIS"] as const).map((kind) => {
                const items = research.findings.filter((f) => f.kind === kind);
                if (items.length === 0) return null;
                return (
                  <section key={kind}>
                    <h3 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
                      <Badge tone={KIND_TONE[kind]}>{label("findingKind", kind)}</Badge>
                      <span className="text-xs/5 font-normal text-slate-500">{KIND_HELP[kind]}</span>
                    </h3>
                    <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
                      {items.map((f) => (
                        <li key={f.id} className="flex items-start justify-between gap-4 px-4 py-3">
                          <div className="min-w-0 text-sm">
                            <p className="text-pretty text-slate-800">{f.statement}</p>
                            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs/5 text-slate-500">
                              <span>{label("findingCategory", f.category)}</span>
                              <span>· Confianza {label("confidence", f.confidence).toLowerCase()}</span>
                              {f.source ? <span>· Fuente: {f.source.title}</span> : null}
                              {f.agentRunId ? (
                                <>
                                  <Link href={`/agentes/ejecuciones/${f.agentRunId}`} className="text-brand-700 hover:underline">· Propuesto por IA</Link>
                                  <SimulatedBadge simulated={runs.get(f.agentRunId)?.simulated ?? false} />
                                </>
                              ) : null}
                            </p>
                          </div>
                          {canWrite ? (
                            <ActionForm action={deleteFindingAction.bind(null, f.id, research.id)} confirmMessage="¿Eliminar este hallazgo?">
                              <SubmitButton variant="ghost" size="sm" destructive pendingText="…">Eliminar</SubmitButton>
                            </ActionForm>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
          {canWrite ? (
            <details className="disclosure mt-4">
              <summary>Añadir hallazgo</summary>
              <ActionForm action={addFindingAction.bind(null, research.id)} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <SelectField name="kind" label="Tipo" options={optionsOf("findingKind")} defaultValue="HYPOTHESIS" required hint="Un hecho exige fuente." />
                <SelectField name="category" label="Categoría" options={optionsOf("findingCategory")} defaultValue="OTHER" />
                <SelectField name="confidence" label="Confianza" options={optionsOf("confidence")} defaultValue="LOW" />
                <SelectField name="sourceId" label="Fuente" options={sourceOptions} placeholder="Sin fuente" />
                <TextAreaField name="statement" label="Hallazgo" required className="sm:col-span-2" />
                <div className="flex justify-end sm:col-span-2"><SubmitButton>Añadir hallazgo</SubmitButton></div>
              </ActionForm>
            </details>
          ) : null}
        </Card>

        <Card icon={Swords} title="Competidores" description={`${plural(research.competitors.length, "competidor", "competidores")}. Un precio observado necesita fuente.`}>
          {research.competitors.length === 0 ? (
            <p className="text-sm text-slate-500">Sin competidores registrados.</p>
          ) : (
            <Table>
              <thead><tr><Th>Nombre</Th><Th className="text-right">Precio observado</Th><Th hideBelow="md">Fuente</Th><Th hideBelow="lg">Notas</Th>{canWrite ? <Th><span className="sr-only">Acciones</span></Th> : null}</tr></thead>
              <tbody>
                {research.competitors.map((c) => (
                  <tr key={c.id}>
                    <Td>
                      {c.url ? <a href={c.url} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-brand-700 hover:underline">{c.name}</a> : <span className="font-medium text-slate-900">{c.name}</span>}
                      {c.source ? <span className="mt-0.5 block text-xs/5 text-slate-500 md:hidden">{c.source.title}</span> : null}
                    </Td>
                    <Td className="text-right tabular-nums">{c.observedPrice !== null ? formatMoney(c.observedPrice, c.currency ?? undefined) : "—"}</Td>
                    <Td hideBelow="md" className="text-xs/5 text-slate-600">{c.source?.title ?? "—"}</Td>
                    <Td hideBelow="lg" className="max-w-sm text-xs/5 text-pretty text-slate-600">{c.notes ?? "—"}</Td>
                    {canWrite ? (
                      <Td className="text-right">
                        <ActionForm action={deleteCompetitorAction.bind(null, c.id, research.id)} confirmMessage="¿Eliminar este competidor?">
                          <SubmitButton variant="ghost" size="sm" destructive pendingText="…">Eliminar</SubmitButton>
                        </ActionForm>
                      </Td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          {canWrite ? (
            <details className="disclosure mt-4">
              <summary>Añadir competidor</summary>
              <ActionForm action={addCompetitorAction.bind(null, research.id)} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextField name="name" label="Nombre" required />
                <TextField name="url" label="URL" type="url" placeholder="https://" />
                <TextField name="observedPrice" label="Precio observado" inputMode="decimal" hint="Requiere moneda y fuente." />
                <TextField name="currency" label="Moneda" maxLength={3} placeholder={tenant.organization.currency} />
                <SelectField name="sourceId" label="Fuente" options={sourceOptions} placeholder="Sin fuente" className="sm:col-span-2" />
                <TextAreaField name="notes" label="Notas" className="sm:col-span-2" />
                <div className="flex justify-end sm:col-span-2"><SubmitButton>Añadir competidor</SubmitButton></div>
              </ActionForm>
            </details>
          ) : null}
        </Card>

        <Card
          icon={FlaskConical}
          title="Experimentos de validación"
          description={`${plural(research.experiments.length, "experimento", "experimentos")}. Solo los resultados reales validan la demanda.`}
          actions={canRunAi && research.findings.length > 0 ? (
            <ActionForm action={suggestExperimentsAction.bind(null, research.id)} confirmMessage="El agente propondrá oportunidades y experimentos a partir de los hallazgos. Puede consumir presupuesto de IA. ¿Continuar?">
              <SubmitButton variant="secondary" pendingText="Analizando…">Proponer experimentos con IA</SubmitButton>
            </ActionForm>
          ) : null}
        >
          {research.experiments.length === 0 ? (
            <EmptyState icon={FlaskConical} title="Sin experimentos" description="Una hipótesis de demanda solo se considera validada con resultados de experimentos reales." />
          ) : (
            <ul className="flex flex-col gap-4">
              {research.experiments.map((e) => (
                <li key={e.id} className="rounded-xl p-4 ring-1 ring-slate-200">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-slate-900">{e.title}</p>
                    <Badge>{label("experimentType", e.type)}</Badge>
                    <Badge dot tone={e.status === "DONE" ? "green" : e.status === "RUNNING" ? "blue" : "gray"}>{label("experimentStatus", e.status)}</Badge>
                    {e.status === "DONE" ? <OriginBadge origin={e.dataOrigin} /> : null}
                  </div>
                  <p className="mt-2 text-sm text-pretty whitespace-pre-wrap text-slate-700">{e.hypothesis}</p>
                  <p className="mt-2 text-sm text-pretty text-slate-600"><span className="font-medium text-slate-800">Criterio de éxito:</span> {e.successCriteria}</p>
                  {e.participants !== null ? (
                    <p className="mt-1 text-sm text-slate-600 tabular-nums">
                      <span className="font-medium text-slate-800">Resultado:</span> {e.positiveSignals ?? 0} señales positivas de {e.participants} participantes
                      {e.participants > 0 ? ` (${formatPercent((e.positiveSignals ?? 0) / e.participants)})` : ""}
                      {e.conductedAt ? ` · ${formatDate(e.conductedAt)}` : ""}
                    </p>
                  ) : null}
                  {e.resultSummary ? <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{e.resultSummary}</p> : null}
                  {canWrite ? (
                    <details className="disclosure mt-3">
                      <summary>Registrar resultado</summary>
                      <ActionForm action={recordExperimentResultAction.bind(null, e.id, research.id)} className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <SelectField name="status" label="Estado" options={optionsOf("experimentStatus")} defaultValue={e.status} />
                        <TextField name="participants" label="Participantes" inputMode="numeric" defaultValue={e.participants} />
                        <TextField name="positiveSignals" label="Señales positivas" inputMode="numeric" defaultValue={e.positiveSignals} />
                        <TextField name="conductedAt" label="Fecha" type="date" defaultValue={toDateInput(e.conductedAt)} />
                        <SelectField name="dataOrigin" label="Origen de los datos" options={optionsOf("dataOrigin")} defaultValue={e.dataOrigin} hint="Marca como prueba lo que no venga de clientes reales." />
                        <TextAreaField name="resultSummary" label="Resumen" defaultValue={e.resultSummary} className="sm:col-span-3" />
                        <div className="flex justify-end sm:col-span-3"><SubmitButton>Guardar resultado</SubmitButton></div>
                      </ActionForm>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canWrite ? (
            <details className="disclosure mt-4">
              <summary>Planificar experimento</summary>
              <ActionForm action={addExperimentAction.bind(null, research.id)} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextField name="title" label="Título" required />
                <SelectField name="type" label="Tipo" options={optionsOf("experimentType")} defaultValue="INTERVIEW" />
                <TextAreaField name="hypothesis" label="Hipótesis" required />
                <TextAreaField name="successCriteria" label="Criterio de éxito" required hint="Define el umbral antes de ejecutar el experimento." />
                <div className="flex justify-end sm:col-span-2"><SubmitButton>Planificar</SubmitButton></div>
              </ActionForm>
            </details>
          ) : null}
        </Card>
      </div>
    </>
  );
}
