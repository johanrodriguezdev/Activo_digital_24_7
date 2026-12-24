import type { Metadata } from "next";
import Link from "next/link";
import { ChartColumn, Flag, Layers, Link2, Pencil, Route, Sparkles } from "lucide-react";
import type { CampaignStatus } from "@/generated/prisma/enums";
import { ActionForm, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { Badge, Card, DescriptionList, Notice, PageHeader, RouteSteps, SimulatedBadge } from "@/components/ui";
import { formatDate, formatMoney, formatNumber, formatPercent } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { ratio } from "@/lib/money";
import { allowedCampaignTransitions, campaignDeletionState, campaignResults, getCampaign, trackingUrl } from "@/server/modules/campaigns/service";
import { returnOnAdSpend } from "@/server/modules/finance/calculations";
import { listOfferOptions } from "@/server/modules/offers/service";
import { listProductOptions } from "@/server/modules/products/service";
import { listSalesPages } from "@/server/modules/sales-pages/service";
import { appBaseUrl, orNotFound, param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import {
  changeCampaignStatusAction,
  createVariantAction,
  deleteCampaignAction,
  generateVariantsAction,
  recordVariantResultsAction,
  setVariantStatusAction,
  updateCampaignAction,
  updateVariantAction,
} from "../actions";
import { CampaignFields, CampaignStatusBadge, ContentStatusBadge } from "../campaign-fields";
import { AdKitCard } from "./ad-kit-card";

export const metadata: Metadata = { title: "Campaña" };

const STATUS_ACTION: Record<CampaignStatus, { label: string; confirm?: string }> = {
  DRAFT: { label: "Restaurar como borrador", confirm: "¿Restaurar la campaña como borrador? Para volver a activarla necesitarás una variante aprobada." },
  ACTIVE: { label: "Marcar como activa", confirm: "¿Marcarla como activa? Indica que la estás ejecutando tú fuera de la aplicación; no se gasta dinero desde aquí." },
  PAUSED: { label: "Pausar" },
  COMPLETED: { label: "Marcar como terminada" },
  ARCHIVED: { label: "Archivar", confirm: "¿Archivar la campaña? Dejará de aparecer en la lista y en los selectores de pedidos y gastos. Podrás restaurarla como borrador." },
};

export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const { id } = await params;
  const query = await searchParams;
  const campaign = await orNotFound(getCampaign(tenant, id));
  const canWrite = can(tenant, "data:write");
  const archived = campaign.status === "ARCHIVED";
  const editable = canWrite && !archived;
  const [results, deletion, products, offers, pages] = await Promise.all([
    campaignResults(tenant, campaign.id),
    canWrite ? campaignDeletionState(tenant, campaign.id) : null,
    editable ? listProductOptions(tenant) : [],
    editable ? listOfferOptions(tenant) : [],
    editable ? listSalesPages(tenant) : [],
  ]);

  const publishedPage = campaign.salesPage?.status === "PUBLISHED" ? `${appBaseUrl()}/p/${tenant.organization.slug}/${campaign.salesPage.slug}` : null;
  const destination = param(query, "destino") ?? publishedPage ?? "";
  const baseLink = destination ? trackingUrl(destination, campaign) : null;
  const approved = campaign.variants.filter((v) => v.status === "APPROVED");
  const visibleVariants = campaign.variants.filter((v) => v.status !== "ARCHIVED");
  const archivedCount = campaign.variants.length - visibleVariants.length;
  const transitions = allowedCampaignTransitions(campaign.status);
  const launched = campaign.status === "ACTIVE" || campaign.status === "PAUSED" || campaign.status === "COMPLETED" || results.length > 0;
  const route = [
    { key: "variantes", title: "Escribir variantes", meta: visibleVariants.length ? `${visibleVariants.length} ${visibleVariants.length === 1 ? "variante" : "variantes"}` : "A mano o con IA", done: visibleVariants.length > 0 },
    { key: "aprobar", title: "Aprobar una variante", meta: approved.length ? `${approved.length} ${approved.length === 1 ? "aprobada" : "aprobadas"}` : "Revisión humana", done: approved.length > 0 },
    { key: "enlace", title: "Enlace con UTM", meta: baseLink ? "Listo para copiar" : "Falta la URL de destino", done: baseLink !== null },
    { key: "activar", title: "Ejecutarla", meta: launched ? label("campaignStatus", campaign.status) : "Tú la publicas en la plataforma", done: launched },
    { key: "resultados", title: "Resultados reales", meta: results.length ? "Pedidos o gastos asignados" : "Asigna pedidos o gastos", done: results.length > 0 },
  ];
  const nextStep = archived ? -1 : route.findIndex((s) => !s.done);

  return (
    <>
      <PageHeader back={{ href: "/campanas", label: "Campañas" }}
        title={campaign.name}
        description={`${label("campaignChannel", campaign.channel)} · ${campaign.startAt || campaign.endAt ? `${formatDate(campaign.startAt)} – ${formatDate(campaign.endAt)}` : "sin fechas"}`}
        actions={<CampaignStatusBadge status={campaign.status} />}
      />
      <div className="mb-4">
        <Notice>Esta aplicación no publica anuncios ni gasta presupuesto. Los resultados de cada variante se copian a mano desde la plataforma.</Notice>
        {archived ? (
          <div className="mt-3">
            <Notice tone="yellow" title="Campaña archivada">
              No se puede editar ni cambiar sus variantes.{canWrite ? ` Puedes registrar resultados${deletion?.deletable ? ", restaurarla como borrador o eliminarla" : " o restaurarla como borrador"}.` : ""}
            </Notice>
          </div>
        ) : null}
      </div>

      <Card icon={Route} title="Ruta de la campaña" description={`${route.filter((s) => s.done).length} de ${route.length} pasos hechos`} className="mb-6">
        <RouteSteps label="Pasos de la campaña" steps={route.map((s, i) => ({ ...s, current: i === nextStep }))} />
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-4 xl:col-span-2">
          <AdKitCard read={campaign.adKitView} campaignId={campaign.id} />
          <Card icon={Link2} title="Enlace con UTM" description="Así sabrás qué pedidos llegan de esta campaña.">
            <form className="mb-3 flex flex-wrap items-end gap-2">
              <label className="filter-label min-w-64 flex-1">
                URL de destino
                <input name="destino" type="url" defaultValue={destination} placeholder="https://…" className="field-control" />
              </label>
              <button className="btn btn-secondary">Generar enlace</button>
            </form>
            {destination && !baseLink ? <p className="text-sm text-red-700">La URL de destino no es válida (debe empezar por http:// o https://).</p> : null}
            {baseLink ? (
              <dl className="flex flex-col gap-3 text-sm">
                <div>
                  <dt className="text-xs/5 font-medium text-slate-500">Enlace base</dt>
                  <dd className="mt-1 break-all rounded-lg bg-brand-50/50 px-3 py-2 font-mono text-xs/5 text-slate-800 ring-1 ring-brand-100 ring-inset select-all">{baseLink}</dd>
                </div>
                {approved.map((v) => (
                  <div key={v.id}>
                    <dt className="text-xs/5 font-medium text-slate-500">Variante «{v.label}»</dt>
                    <dd className="mt-1 break-all rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs/5 text-slate-700 select-all">{trackingUrl(destination, campaign, v.label)}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-sm text-slate-500">
                {campaign.salesPage ? "La página vinculada aún no está publicada; " : ""}Escribe la URL de destino para obtener el enlace con utm_source={campaign.utmSource}, utm_medium={campaign.utmMedium} y utm_campaign={campaign.utmCampaign}.
              </p>
            )}
          </Card>

          <Card icon={Layers} title="Variantes de contenido"
            description={visibleVariants.length ? `${visibleVariants.length} visibles · ${approved.length} ${approved.length === 1 ? "aprobada" : "aprobadas"}${archivedCount ? ` · ${archivedCount} archivadas` : ""}` : undefined}>
            {visibleVariants.length === 0 ? <p className="text-sm text-slate-500">Sin variantes. Escríbelas a mano o genera borradores con IA.</p> : (
              <ul className="flex flex-col gap-4">
                {visibleVariants.map((v) => {
                  const ctr = v.impressions && v.clicks !== null ? ratio(v.clicks, v.impressions) : null;
                  return (
                    <li key={v.id} className={`rounded-xl border p-4 ${v.status === "APPROVED" ? "border-brand-200 bg-brand-50/20" : "border-slate-200"}`}>
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <strong className="text-sm text-slate-900">{v.label}</strong>
                        <Badge tone="gray">{label("contentKind", v.kind)}</Badge>
                        <ContentStatusBadge status={v.status} />
                        <SimulatedBadge simulated={v.simulated} />
                        {v.agentRunId ? <Link href={`/agentes/ejecuciones/${v.agentRunId}`} className="text-xs text-brand-700 hover:underline">ver ejecución</Link> : null}
                      </div>
                      {v.title ? <p className="text-[15px]/6 font-medium text-balance text-slate-900">{v.title}</p> : null}
                      <p className="mt-1 max-w-prose whitespace-pre-wrap text-sm/6 text-slate-700">{v.body}</p>
                      {v.status === "APPROVED" ? (
                        <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {[
                            { term: "Impresiones", value: v.impressions === null ? "—" : formatNumber(v.impressions) },
                            { term: "Clics", value: v.clicks === null ? "—" : formatNumber(v.clicks) },
                            { term: "CTR", value: ctr === null ? "sin datos" : formatPercent(ctr, 2) },
                            { term: "Conversiones", value: v.conversions === null ? "—" : formatNumber(v.conversions) },
                          ].map((m) => (
                            <div key={m.term} className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200/80 ring-inset">
                              <dt className="text-xs/5 text-slate-500">{m.term}</dt>
                              <dd className="text-sm/6 font-semibold text-slate-900 tabular-nums">{m.value}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                      {canWrite && !(archived && v.status === "DRAFT") ? (
                        <div className="mt-3 flex flex-wrap items-start gap-2">
                          {v.status === "DRAFT" && !archived ? (
                            <ActionForm action={setVariantStatusAction.bind(null, campaign.id, v.id, "APPROVED")}><SubmitButton variant="secondary">Aprobar</SubmitButton></ActionForm>
                          ) : null}
                          {archived ? null : (
                            <ActionForm action={setVariantStatusAction.bind(null, campaign.id, v.id, "ARCHIVED")} confirmMessage="¿Archivar esta variante?"><SubmitButton variant="ghost">Archivar</SubmitButton></ActionForm>
                          )}
                          {v.status === "DRAFT" ? (
                            <details className="disclosure w-full">
                              <summary>Editar</summary>
                              <ActionForm action={updateVariantAction.bind(null, campaign.id, v.id)} className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <SelectField name="kind" label="Tipo" defaultValue={v.kind} options={optionsOf("contentKind")} />
                                <TextField name="label" label="Etiqueta" defaultValue={v.label} maxLength={100} required />
                                <TextField name="title" label="Título" defaultValue={v.title ?? undefined} maxLength={300} className="sm:col-span-2" />
                                <TextAreaField name="body" label="Texto" defaultValue={v.body} required className="sm:col-span-2" />
                                <div className="flex justify-end sm:col-span-2"><SubmitButton variant="secondary">Guardar variante</SubmitButton></div>
                              </ActionForm>
                            </details>
                          ) : (
                            <details className="disclosure w-full">
                              <summary>Registrar resultados</summary>
                              <ActionForm action={recordVariantResultsAction.bind(null, campaign.id, v.id)} className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-4">
                                <TextField name="impressions" label="Impresiones" type="number" min={0} defaultValue={v.impressions ?? undefined} />
                                <TextField name="clicks" label="Clics" type="number" min={0} defaultValue={v.clicks ?? undefined} />
                                <TextField name="conversions" label="Conversiones" type="number" min={0} defaultValue={v.conversions ?? undefined} />
                                <div className="self-end"><SubmitButton variant="secondary">Guardar</SubmitButton></div>
                              </ActionForm>
                            </details>
                          )}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {editable ? (
            <Card icon={Sparkles} title="Añadir variantes">
              <div className="flex flex-col gap-6">
                <ActionForm action={generateVariantsAction.bind(null, campaign.id)} className="flex flex-col gap-3">
                  <p className="text-sm text-slate-600">
                    Borradores con el asistente de campañas, basados en la versión aprobada de la oferta{campaign.offer ? ` «${campaign.offer.name}»` : ""}. Consume cuota de IA y queda registrado.
                  </p>
                  {!campaign.offer?.currentVersionId ? <Notice tone="yellow">Vincula una oferta con una versión aprobada para poder generar textos.</Notice> : null}
                  <fieldset className="flex flex-wrap gap-3 text-sm">
                    <legend className="mb-1 text-xs text-slate-600">Tipos de contenido</legend>
                    {optionsOf("contentKind").map((o) => (
                      <label key={o.value} className="flex items-center gap-1">
                        <input type="checkbox" name="kinds" value={o.value} defaultChecked={o.value === "AD"} className="h-4 w-4 rounded border-slate-300" /> {o.label}
                      </label>
                    ))}
                  </fieldset>
                  <SelectField name="variantsPerKind" label="Variantes por tipo" defaultValue="2" options={[{ value: "1", label: "1" }, { value: "2", label: "2" }, { value: "3", label: "3" }]} />
                  <div className="flex justify-end"><SubmitButton variant="secondary" pendingText="Generando…">Generar borradores con IA</SubmitButton></div>
                </ActionForm>
                <details className="disclosure">
                  <summary>Escribir una variante a mano</summary>
                  <ActionForm action={createVariantAction.bind(null, campaign.id)} className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <SelectField name="kind" label="Tipo" defaultValue="AD" options={optionsOf("contentKind")} />
                    <TextField name="label" label="Etiqueta" placeholder="A — beneficio" maxLength={100} required />
                    <TextField name="title" label="Título" maxLength={300} className="sm:col-span-2" />
                    <TextAreaField name="body" label="Texto" required className="sm:col-span-2" />
                    <div className="flex justify-end sm:col-span-2"><SubmitButton variant="secondary">Añadir variante</SubmitButton></div>
                  </ActionForm>
                </details>
              </div>
            </Card>
          ) : null}
        </div>

        <div className="flex flex-col gap-4">
          <Card icon={ChartColumn} title="Resultados atribuidos" description="Solo datos reales.">
            {results.length === 0 ? (
              <p className="text-sm text-slate-500">Sin pedidos ni gastos reales asignados a esta campaña.</p>
            ) : results.map((r) => {
              const roas = returnOnAdSpend(r.netRevenue, r.advertising);
              return (
                <DescriptionList
                  key={r.currency}
                  items={[
                    { term: `Pedidos (${r.currency})`, value: r.orders },
                    { term: "Ingreso neto", value: formatMoney(r.netRevenue, r.currency) },
                    { term: "Gasto en publicidad", value: formatMoney(r.advertising, r.currency) },
                    { term: "ROAS", value: roas === null ? "Sin gasto registrado" : `${formatNumber(roas, 2)}×` },
                    { term: "Contribución − gastos", value: formatMoney(r.profit, r.currency) },
                  ]}
                />
              );
            })}
            <p className="mt-2 text-xs text-slate-500">
              Asigna la campaña al <Link href={`/pedidos/nuevo?campana=${campaign.id}`} className="text-brand-700 hover:underline">registrar un pedido</Link> o un gasto.
            </p>
          </Card>

          <Card title="Detalles">
            <DescriptionList
              columns={1}
              items={[
                { term: "Objetivo", value: <span className="whitespace-pre-wrap">{campaign.objective}</span> },
                { term: "Audiencia", value: <span className="whitespace-pre-wrap">{campaign.audience}</span> },
                { term: "Oferta", value: campaign.offer ? <Link href={`/ofertas/${campaign.offer.id}`} className="text-brand-700 hover:underline">{campaign.offer.name}</Link> : "—" },
                { term: "Producto", value: campaign.product ? <Link href={`/productos/${campaign.product.id}`} className="text-brand-700 hover:underline">{campaign.product.name}</Link> : "—" },
                { term: "Página", value: campaign.salesPage ? <Link href={`/paginas/${campaign.salesPage.id}`} className="text-brand-700 hover:underline">{campaign.salesPage.title}</Link> : "—" },
                { term: "Presupuesto previsto", value: campaign.budget ? formatMoney(campaign.budget, campaign.currency) : "—" },
              ]}
            />
          </Card>

          {canWrite ? (
            <Card icon={Flag} title="Estado">
              <div className="flex flex-wrap gap-2">
                {transitions.map((s) => (
                  <ActionForm key={s} action={changeCampaignStatusAction.bind(null, campaign.id, s)} confirmMessage={STATUS_ACTION[s].confirm}>
                    <SubmitButton variant="secondary">{STATUS_ACTION[s].label}</SubmitButton>
                  </ActionForm>
                ))}
              </div>
              {campaign.status === "DRAFT" ? <p className="mt-2 text-xs text-slate-500">Para activarla necesitas al menos una variante aprobada.</p> : null}
              {campaign.status === "ACTIVE" || campaign.status === "PAUSED" ? <p className="mt-2 text-xs text-slate-500">Para archivarla, márcala antes como terminada.</p> : null}
              {archived ? <p className="mt-2 text-xs text-slate-500">Al restaurarla vuelve a Borrador; su estado anterior no se guarda.</p> : null}
              {deletion ? (
                <div className="mt-4 border-t border-slate-200 pt-4">
                  {deletion.deletable ? (
                    <>
                      <ActionForm action={deleteCampaignAction.bind(null, campaign.id)}
                        confirmMessage="¿Eliminar la campaña para siempre? Se borran sus variantes y sus eventos de prueba; los pedidos y gastos de prueba quedan sin campaña. No se puede deshacer.">
                        <SubmitButton variant="secondary" destructive pendingText="Eliminando…">Eliminar campaña</SubmitButton>
                      </ActionForm>
                      <p className="mt-2 text-xs text-slate-500">Solo se puede eliminar porque no tiene pedidos, gastos, visitas reales ni resultados registrados.</p>
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-medium text-slate-700">No se puede eliminar:</p>
                      <ul className="mt-1 list-disc pl-5 text-sm text-slate-600">
                        {deletion.reasons.map((r) => <li key={r}>{r}</li>)}
                      </ul>
                      <p className="mt-2 text-xs text-slate-500">{archived ? "Seguirá archivada para conservar el historial." : "Archívala para quitarla de la vista y conservar el historial."}</p>
                    </>
                  )}
                </div>
              ) : null}
            </Card>
          ) : null}

          {editable ? (
            <Card icon={Pencil} title="Editar campaña">
              <details className="disclosure">
                <summary>Editar datos de la campaña</summary>
                <ActionForm action={updateCampaignAction.bind(null, campaign.id)} className="flex flex-col gap-6">
                  <CampaignFields
                    products={products.map((p) => ({ value: p.id, label: p.name }))}
                    offers={offers.map((o) => ({ value: o.id, label: `${o.name} · ${o.product.name}${o.currentVersionId ? "" : " (sin aprobar)"}` }))}
                    pages={pages.map((p) => ({ value: p.id, label: `${p.title} (/${p.slug})` }))}
                    defaults={{ ...campaign, budget: campaign.budget?.toFixed(2) ?? null }}
                    orgCurrency={tenant.organization.currency}
                  />
                  <div className="flex justify-end border-t border-slate-200 pt-4"><SubmitButton>Guardar cambios</SubmitButton></div>
                </ActionForm>
              </details>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
