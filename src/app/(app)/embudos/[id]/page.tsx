import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight, CircleCheck, Sparkles } from "lucide-react";
import { ActionForm, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { Badge, Card, EmptyState, ICON_STROKE, JobResultSummary, LinkButton, Notice, PageHeader, RouteSteps, Stat, Table, Td, Th, type Tone } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { label } from "@/lib/labels";
import { funnelReadiness, funnelStats, getFunnel, listFunnelCampaigns, listPagesWithoutFunnel, pendingEstimates } from "@/server/modules/funnels/service";
import { describeJobResult } from "@/server/modules/jobs/results";
import { latestJobFor } from "@/server/modules/jobs/service";
import { findActiveSalesPageFlow } from "@/server/modules/sales-page-flow/service";
import { readContent } from "@/server/modules/sales-pages/content";
import { publicPagePath } from "@/server/modules/sales-pages/service";
import { orNotFound, param, periodFromParams } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { PeriodInputs } from "../../pedidos/components";
import { SalesPageStatusBadge } from "../../paginas/status-badge";
import { SalesPageFlowButton } from "../../productos/[id]/pagina-ia/start-button";
import {
  addFunnelStepAction,
  copywriteFunnelAction,
  requestFunnelPublishAction,
  moveFunnelStepAction,
  removeFunnelStepAction,
  setFunnelArchivedAction,
  deleteFunnelAction,
  setFunnelCheckoutUrlAction,
  updateFunnelAction,
} from "../actions";

export const metadata: Metadata = { title: "Embudo" };

function pct(value: number | null) {
  return value === null ? "sin datos" : `${value.toLocaleString("es")} %`;
}

const JOB_TONE: Record<string, Tone> = { PENDING: "gray", RUNNING: "blue", SUCCEEDED: "green", FAILED: "red", CANCELLED: "gray" };

export default async function FunnelDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const funnel = await orNotFound(getFunnel(tenant, id));
  const origin = param(query, "origen") === "TEST" ? "TEST" : "REAL";
  const period = await periodFromParams(tenant, query);
  const canWrite = can(tenant, "data:write");
  const publishesDirectly = can(tenant, "approvals:decide");
  const canRunAi = canWrite && can(tenant, "ai:run");
  const [stats, freePages, readiness, campaigns, copyJob, activeFlow] = await Promise.all([
    funnelStats(tenant, funnel, { from: period.from, to: period.to, origin }),
    listPagesWithoutFunnel(tenant),
    funnelReadiness(tenant, funnel.id),
    listFunnelCampaigns(tenant, funnel.pages.map((p) => p.id)),
    latestJobFor(tenant, "funnel.copywrite", { funnelId: funnel.id }),
    funnel.product && canRunAi ? findActiveSalesPageFlow(tenant, funnel.product.id) : null,
  ]);
  const copyResult = copyJob?.status === "SUCCEEDED" ? describeJobResult(copyJob.type, copyJob.result) : null;
  const productId = funnel.product?.id ?? null;
  // Acciones de la nota «sin oferta aprobada»: crear la página con el flujo de IA o crear la oferta a mano.
  const missingOfferActions: ReactNode = productId ? (
    <>
      {canRunAi ? <SalesPageFlowButton productId={productId} active={activeFlow} variant="primary" size="sm" /> : null}
      {canWrite ? <LinkButton size="sm" variant="secondary" href={`/ofertas/nueva?producto=${productId}`}>Crear oferta</LinkButton> : null}
    </>
  ) : null;
  const drafts = funnel.pages.filter((p) => p.status === "DRAFT");
  const orgSlug = tenant.organization.slug;
  const first = funnel.pages[0];
  const unpublished = funnel.pages.filter((p) => p.status !== "PUBLISHED");
  const estimates = pendingEstimates(funnel);
  const salesDrafts = drafts.filter((p) => p.kind === "SALES");
  // Enlace de pago actual (el primero que se encuentre en los botones de compra de las páginas de venta).
  const checkoutUrl = salesDrafts.flatMap((p) => p.sections.map((s) => readContent(s.content).ctaUrl)).find((url) => url?.startsWith("https://")) ?? "";
  const problemsById = new Map(readiness.pages.map((p) => [p.id, p.problems.length]));
  const firstPending = funnel.pages.findIndex((p) => p.status !== "PUBLISHED");
  const nextLinksAtEnd = funnel.pages.length > 0 && funnel.pages.at(-1)!.sections.some((s) => s.enabled && readContent(s.content).ctaUrl === "#siguiente");

  return (
    <>
      <PageHeader back={{ href: "/embudos", label: "Embudos" }}
        title={funnel.name}
        description={<>{funnel.product ? <>Producto: <Link href={`/productos/${funnel.product.id}`} className="text-brand-700 hover:underline">{funnel.product.name}</Link></> : "Sin producto"}{funnel.description ? ` · ${funnel.description}` : ""}</>}
        actions={
          <span className="flex flex-wrap items-center gap-2">
            {funnel.archivedAt ? <Badge>Archivado</Badge> : null}
            {first && first.status === "PUBLISHED" && !funnel.archivedAt ? (
              <Link href={`${publicPagePath(orgSlug, first.slug)}?prueba=1`} target="_blank" className="btn btn-secondary">Probar embudo ↗</Link>
            ) : null}
            {canWrite ? <LinkButton href={`/embudos/${funnel.id}/duplicar`} variant="secondary">Duplicar</LinkButton> : null}
            {canWrite ? (
              <ActionForm action={setFunnelArchivedAction.bind(null, funnel.id, !funnel.archivedAt)} confirmMessage={funnel.archivedAt ? undefined : "¿Archivar? Las páginas siguen publicadas, pero dejarán de enlazar al siguiente paso."}>
                <SubmitButton variant="secondary">{funnel.archivedAt ? "Restaurar" : "Archivar"}</SubmitButton>
              </ActionForm>
            ) : null}
            {canWrite ? (
              <ActionForm action={deleteFunnelAction.bind(null, funnel.id)} confirmMessage={`¿Eliminar el embudo y sus ${funnel.pages.length} páginas para siempre? No se puede deshacer. Las páginas publicadas o con visitas reales lo impiden: archívalas en su lugar.`}>
                <SubmitButton variant="secondary" destructive pendingText="Eliminando…">Eliminar</SubmitButton>
              </ActionForm>
            ) : null}
          </span>
        }
      />

      <div className="mb-4 flex flex-col gap-3">
        {param(query, "creado") ? (
          <Notice tone="green" title="Embudo creado">
            Sus páginas están en borrador, ordenadas como pasos del embudo; revisa el enlace de cada botón antes de publicar.{param(query, "campana") ? " Se creó también una campaña en borrador con sus enlaces UTM." : ""}
            {param(query, "redaccion") ? <> La redacción con IA está en cola: sigue su estado en <Link href="/tareas" className="underline">Tareas</Link> (necesita el proceso de trabajo en marcha).</> : " Completa los textos de cada página o usa «Redactar todo el embudo con IA»."}
            {" "}Abajo verás qué le falta a cada página para publicarse.
          </Notice>
        ) : null}
        {param(query, "duplicado") ? (
          <Notice tone="green" title="Embudo duplicado">
            Las páginas se copiaron en borrador, con su diseño y su orden.
            {param(query, "otro") ? " Como es para otro producto, se quitaron los enlaces externos (salvo el de pago que indicaste), las imágenes y los videos, y cada texto queda marcado para revisar: edítalo y guárdalo, o redáctalo con IA." : ""}
            {param(query, "redaccion") ? <> La redacción con IA está en cola en <Link href="/tareas" className="underline">Tareas</Link>.</> : null}
          </Notice>
        ) : null}
        {unpublished.length ? (
          <Notice tone="yellow" title={`${unpublished.length} de ${funnel.pages.length} páginas sin publicar`}>
            El embudo solo funciona de principio a fin cuando sus páginas están publicadas. Los botones «siguiente» de un paso se ocultan si el paso siguiente no está publicado.
          </Notice>
        ) : null}
        {estimates ? (
          <Notice tone="yellow" title={estimates === 1 ? "1 valor estimado por la IA sin confirmar" : `${estimates} valores estimados por la IA sin confirmar`}>
            La IA completó algunos datos operativos que el producto no registra (plazos, envío, formato o contacto) con un valor habitual. Aparecen como avisos en la sección de cada página:
            confírmalos o corrígelos y guarda la sección. La IA nunca estima precios, descuentos, garantías, testimonios ni resultados.
          </Notice>
        ) : null}
        {nextLinksAtEnd ? (
          <Notice tone="yellow" title="El último paso enlaza a «siguiente»">
            Ese botón no se mostrará porque no hay un paso posterior. Añade una página al final o cambia el enlace.
          </Notice>
        ) : null}
      </div>

      {funnel.pages.length ? (
        <div className="mb-6">
          <Card title="Ruta del embudo" description={`${funnel.pages.length - unpublished.length} de ${funnel.pages.length} pasos publicados`}>
            <RouteSteps
              label="Pasos del embudo"
              steps={funnel.pages.map((p, i) => {
                const problems = problemsById.get(p.id) ?? 0;
                return {
                  key: p.id,
                  done: p.status === "PUBLISHED",
                  current: i === firstPending,
                  title: <Link href={`/paginas/${p.id}`} className="rounded-sm hover:text-brand-700 hover:underline">{p.title}</Link>,
                  meta: <>{label("salesPageKind", p.kind)} · <span className="font-mono">/{p.slug}</span></>,
                  badges: (
                    <>
                      <SalesPageStatusBadge status={p.status} />
                      {p.status === "DRAFT" ? problems ? <Badge tone="yellow">{problems === 1 ? "1 pendiente" : `${problems} pendientes`}</Badge> : <Badge tone="green">Lista para publicar</Badge> : null}
                    </>
                  ),
                };
              })}
            />
          </Card>
        </div>
      ) : null}

      {copyJob ? (
        <div className="mb-6">
          <Card
            icon={Sparkles}
            title="Redacción con IA"
            description={`Última tarea · ${formatDateTime(copyJob.createdAt)}`}
            actions={
              <>
                <Badge dot tone={JOB_TONE[copyJob.status] ?? "gray"}>{label("jobStatus", copyJob.status)}</Badge>
                <Link href="/tareas" className="rounded-sm text-xs/5 font-medium text-brand-700 hover:underline max-sm:hidden">Ver en Tareas</Link>
              </>
            }
          >
            {copyJob.status === "PENDING" || copyJob.status === "RUNNING" ? (
              <p className="text-[13px]/5 text-slate-600">Redactando las páginas del embudo. Necesita el proceso de trabajo en marcha.</p>
            ) : copyJob.status === "FAILED" ? (
              <Notice tone="red" title="La redacción falló">{copyJob.lastError ?? "desconocido"}</Notice>
            ) : copyJob.status === "CANCELLED" ? (
              <p className="text-[13px]/5 text-slate-500">La tarea se canceló.</p>
            ) : copyResult ? (
              <div className="flex flex-col gap-3">
                <JobResultSummary
                  counts={copyResult.counts}
                  // Las acciones resuelven el problema para todo el producto: se muestran solo en la primera nota.
                  lines={copyResult.lines.map((line, i) => ({
                    text: line.text,
                    tone: line.tone,
                    action: line.code === "missing_approved_offer" && copyResult.lines.findIndex((l) => l.code === "missing_approved_offer") === i ? missingOfferActions : undefined,
                  }))}
                  empty="Sin notas: no se omitió ninguna página."
                />
                {copyResult.simulated ? (
                  <Notice tone="yellow" title="Textos de prueba">
                    {copyResult.simulated === 1
                      ? "1 página se redactó con el proveedor simulado: reescríbela o redáctala con un proveedor real."
                      : `${copyResult.simulated} páginas se redactaron con el proveedor simulado: reescríbelas o redáctalas con un proveedor real.`}
                  </Notice>
                ) : null}
              </div>
            ) : (
              <p className="text-[13px]/5 text-slate-500">Resultado desconocido: la tarea terminó sin un resumen legible.</p>
            )}
          </Card>
        </div>
      ) : null}

      {canWrite && salesDrafts.length && !funnel.archivedAt ? (
        <div className="mb-6">
          <Card title="Enlace de pago" description="A dónde lleva el botón de compra de las páginas de venta en borrador">
            <ActionForm action={setFunnelCheckoutUrlAction.bind(null, funnel.id)} className="flex flex-wrap items-end gap-2">
              <TextField name="checkoutUrl" label="Enlace de pago o de pedido (https)" type="url" placeholder="https://…" defaultValue={checkoutUrl} required />
              <SubmitButton variant="secondary">Poner en los botones de compra</SubmitButton>
            </ActionForm>
            <p className="mt-2 text-xs/5 text-slate-500">
              Lo indica siempre una persona: la IA no decide enlaces de pago. Se aplica al botón final y a los botones del encabezado y del precio. Puedes cambiarlo después en cada página.
            </p>
          </Card>
        </div>
      ) : null}

      {readiness.pages.some((p) => p.status === "DRAFT") ? (
        <div className="mb-6">
          <Card title="Lista de publicación" description="Qué le falta a cada página en borrador. Despliega una para ver el detalle.">
            <ul className="-mx-5 divide-y divide-slate-200/80 border-y border-slate-200/80">
              {readiness.pages.filter((p) => p.status === "DRAFT").map((p, i) => (
                <li key={p.id} className="text-sm">
                  {p.problems.length ? (
                    <details className="group" open={i === 0 && p.problems.length <= 4}>
                      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3 hover:bg-slate-50/70 [&::-webkit-details-marker]:hidden">
                        <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-90" strokeWidth={ICON_STROKE} />
                        <span className="min-w-0 flex-1 font-medium text-slate-900">{p.title}</span>
                        <Badge tone="yellow">{p.problems.length === 1 ? "1 pendiente" : `${p.problems.length} pendientes`}</Badge>
                      </summary>
                      <div className="px-5 pb-4 pl-12">
                        <ul className="flex flex-col gap-1.5 text-[13px]/5 text-slate-600">
                          {p.problems.map((problem) => (
                            <li key={problem} className="flex gap-2"><span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-amber-500" />{problem}</li>
                          ))}
                        </ul>
                        <Link href={`/paginas/${p.id}`} className="mt-3 inline-block rounded-sm text-[13px]/5 font-medium text-brand-700 hover:underline">Abrir en el editor →</Link>
                      </div>
                    </details>
                  ) : (
                    <p className="flex items-center gap-3 px-5 py-3">
                      <CircleCheck aria-hidden className="h-4 w-4 shrink-0 text-emerald-600" strokeWidth={ICON_STROKE} />
                      <Link href={`/paginas/${p.id}`} className="min-w-0 flex-1 font-medium text-slate-900 hover:text-brand-700 hover:underline">{p.title}</Link>
                      <Badge tone="green">Lista para publicar</Badge>
                    </p>
                  )}
                </li>
              ))}
            </ul>
            {canWrite && readiness.ready > 0 ? (
              <ActionForm
                action={requestFunnelPublishAction.bind(null, funnel.id)}
                className="mt-5"
                confirmMessage={publishesDirectly
                  ? `¿Publicar ${readiness.ready === 1 ? "la página lista" : `las ${readiness.ready} páginas listas`}? Sus URL quedarán visibles para cualquiera.`
                  : `¿Solicitar la publicación de ${readiness.ready} página(s)? Si tu organización exige aprobación, quedarán pendientes de una persona.`}
              >
                <SubmitButton>
                  {publishesDirectly
                    ? `Publicar ${readiness.ready === 1 ? "la página lista" : `las ${readiness.ready} páginas listas`}`
                    : `Solicitar publicación de las ${readiness.ready} página(s) listas`}
                </SubmitButton>
              </ActionForm>
            ) : null}
          </Card>
        </div>
      ) : null}

      <Card title="Resultados por paso">
        <form className="filter-bar">
          <PeriodInputs fromYmd={period.fromYmd} toYmd={period.toYmd} />
          <label className="filter-label">
            Datos
            <select name="origen" defaultValue={origin} className="field-control">
              <option value="REAL">Reales</option>
              <option value="TEST">De prueba</option>
            </select>
          </label>
          <button className="btn btn-secondary">Aplicar</button>
        </form>
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Visitas al primer paso" value={stats.totals.firstViews} />
          <Stat label="Visitas al último paso" value={stats.totals.lastViews} />
          <Stat label="Registros" value={stats.totals.leads} />
          <Stat label="Llegan al final" value={pct(stats.totals.overall)} hint="visitas último / primer paso" />
        </div>
        {funnel.pages.length === 0 ? (
          <EmptyState title="Este embudo no tiene pasos" description="Añade una página existente abajo." />
        ) : (
          <Table>
            <thead>
              <tr><Th>Paso</Th><Th>Estado</Th><Th>Visitas</Th><Th>Desde el paso anterior</Th><Th>Clics</Th><Th>Registros</Th>{canWrite ? <Th><span className="sr-only">Acciones</span></Th> : null}</tr>
            </thead>
            <tbody>
              {funnel.pages.map((p, i) => {
                const s = stats.steps[i]!;
                return (
                  <tr key={p.id}>
                    <Td>
                      <span className="text-slate-400">{i + 1}.</span>{" "}
                      <Link href={`/paginas/${p.id}`} className="font-medium text-brand-700 hover:underline">{p.title}</Link>
                      <p className="text-xs text-slate-500">
                        {label("salesPageKind", p.kind)} ·{" "}
                        {p.status === "PUBLISHED" ? <Link href={publicPagePath(orgSlug, p.slug)} target="_blank" className="font-mono hover:underline">/{p.slug} ↗</Link> : <span className="font-mono">/{p.slug}</span>}
                        {" · "}<Link href={`/vista-previa/paginas/${p.id}`} target="_blank" className="text-brand-700 hover:underline">Vista completa ↗</Link>
                      </p>
                    </Td>
                    <Td><SalesPageStatusBadge status={p.status} /></Td>
                    <Td>{s.views}</Td>
                    <Td>{i === 0 ? "—" : pct(s.fromPrevious)}</Td>
                    <Td>{s.clicks} <span className="text-xs text-slate-500">({pct(s.clickRate)})</span></Td>
                    <Td>{s.leads} <span className="text-xs text-slate-500">({pct(s.leadRate)})</span></Td>
                    {canWrite ? (
                      <Td>
                        <span className="flex gap-1">
                          {i > 0 ? (
                            <ActionForm action={moveFunnelStepAction.bind(null, funnel.id, p.id, "up")}>
                              <SubmitButton variant="secondary" pendingText="…">↑<span className="sr-only"> Subir</span></SubmitButton>
                            </ActionForm>
                          ) : null}
                          {i < funnel.pages.length - 1 ? (
                            <ActionForm action={moveFunnelStepAction.bind(null, funnel.id, p.id, "down")}>
                              <SubmitButton variant="secondary" pendingText="…">↓<span className="sr-only"> Bajar</span></SubmitButton>
                            </ActionForm>
                          ) : null}
                          <ActionForm action={removeFunnelStepAction.bind(null, funnel.id, p.id)} confirmMessage="¿Quitar esta página del embudo? La página no se borra ni se despublica.">
                            <SubmitButton variant="secondary" pendingText="…">Quitar</SubmitButton>
                          </ActionForm>
                        </span>
                      </Td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        <p className="mt-2 text-xs text-slate-500">
          Se cuentan eventos, no personas (sin cookies de seguimiento). Las visitas del equipo con sesión no cuentan; usa «Probar embudo» para recorrerlo en modo prueba.
          «Desde el paso anterior» compara visitas entre pasos consecutivos: es una aproximación, no un seguimiento individual.
        </p>
      </Card>

      {campaigns.length ? (
        <div className="mt-6">
          <Card title="Campañas hacia este embudo">
            <ul className="flex flex-col gap-1 text-sm">
              {campaigns.map((c) => (
                <li key={c.id}>
                  <Link href={`/campanas/${c.id}`} className="text-brand-700 hover:underline">{c.name}</Link>{" "}
                  <span className="text-slate-500">· {label("campaignChannel", c.channel)} · {label("campaignStatus", c.status)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : null}

      {canRunAi && drafts.length && !funnel.archivedAt ? (
        <div className="mt-6">
          <Card title="Redactar todo el embudo con IA">
            <p className="mb-3 text-sm text-slate-600">
              Redacta en segundo plano las {drafts.length} páginas en borrador, en orden, con el producto y la oferta de cada una. Reescribe títulos, textos, listas y botones; nunca cambia enlaces ni publica.
              Las páginas de venta sin oferta aprobada se omiten. Consume presupuesto de IA por cada página. Revisa el resultado antes de solicitar la publicación.
            </p>
            <ActionForm action={copywriteFunnelAction.bind(null, funnel.id)} className="flex flex-wrap items-end gap-2" confirmMessage={`¿Redactar ${drafts.length} páginas con IA? Se reemplazarán sus textos actuales y se consumirá presupuesto de IA.`}>
              <TextField name="tone" label="Tono (opcional)" placeholder="cercano, directo…" />
              <SubmitButton>Redactar embudo</SubmitButton>
            </ActionForm>
            <p className="mt-2 text-xs text-slate-500">Sigue el progreso en <Link href="/tareas" className="text-brand-700 hover:underline">Tareas</Link>.</p>
          </Card>
        </div>
      ) : null}

      {canWrite ? (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card title="Añadir paso">
            {freePages.length ? (
              <ActionForm action={addFunnelStepAction.bind(null, funnel.id)} className="flex flex-wrap items-end gap-2">
                <SelectField name="pageId" label="Página" options={freePages.map((p) => ({ value: p.id, label: `${p.title} (${label("salesPageKind", p.kind)})` }))} placeholder="Elige una página" required />
                <SubmitButton variant="secondary">Añadir al final</SubmitButton>
              </ActionForm>
            ) : (
              <p className="text-sm text-slate-600">No hay páginas libres. <Link href="/paginas/nueva" className="text-brand-700 hover:underline">Crea una página</Link> y añádela aquí.</p>
            )}
          </Card>
          <Card title="Datos del embudo">
            <ActionForm action={updateFunnelAction.bind(null, funnel.id)} className="flex flex-col gap-3">
              <TextField name="name" label="Nombre" defaultValue={funnel.name} required />
              <TextAreaField name="description" label="Descripción" defaultValue={funnel.description} rows={2} />
              <div className="flex justify-end"><SubmitButton variant="secondary">Guardar</SubmitButton></div>
            </ActionForm>
          </Card>
        </div>
      ) : null}
    </>
  );
}
