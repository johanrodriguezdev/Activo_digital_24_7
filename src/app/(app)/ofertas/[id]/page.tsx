import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Disclosure, FormSection, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { Badge, Card, DescriptionList, Notice, PageHeader, SimulatedBadge, Stat, Table, Td, Th } from "@/components/ui";
import { formatDate, formatDateTime, formatMoney, formatPercent } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { unitEconomics } from "@/server/modules/products/calculations";
import { getOffer, versionApprovalState, type OfferDetail } from "@/server/modules/offers/service";
import { listComplementaryOffers } from "@/server/modules/offers/complementary";
import { getSoleOwnerSettings } from "@/server/modules/organizations/service";
import { orNotFound } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import {
  addOfferExperimentAction,
  changeOfferStatusAction,
  createOfferVersionAction,
  draftWithAgentAction,
  recordOfferExperimentAction,
  renameOfferAction,
  submitOfferAction,
} from "../actions";
import { OfferStatusBadge } from "../status-badge";
import { OfferVersionFields } from "../version-fields";
import { ComplementaryOffersCard } from "./complementary-offers";

export const metadata: Metadata = { title: "Oferta" };

type Version = OfferDetail["versions"][number];

function VersionDetail({ version, product }: { version: Version; product: OfferDetail["product"] }) {
  const economics = version.currency === product.currency ? unitEconomics({ ...product, price: version.price }) : null;
  return (
    <DescriptionList
      items={[
        { term: "Propuesta de valor", value: <span className="whitespace-pre-wrap">{version.valueProposition}</span> },
        { term: "Segmento", value: <span className="whitespace-pre-wrap">{version.customerSegment}</span> },
        { term: "Precio", value: formatMoney(version.price, version.currency) },
        {
          term: "Margen unitario",
          value: economics
            ? <span className={economics.sellsAtLoss ? "font-medium text-red-700" : undefined}>{formatMoney(economics.unitMargin, version.currency)} ({formatPercent(economics.marginRatio)}){economics.sellsAtLoss ? " · vende a pérdida" : ""}</span>
            : "No calculable: la moneda de la oferta difiere de la del producto.",
        },
        { term: "Qué incluye", value: <span className="whitespace-pre-wrap">{version.bundleDescription ?? "—"}</span> },
        { term: "Complementos", value: <span className="whitespace-pre-wrap">{version.addOns ?? "—"}</span> },
        { term: "Condiciones", value: <span className="whitespace-pre-wrap">{version.purchaseConditions ?? "—"}</span> },
        { term: "Garantía", value: <span className="whitespace-pre-wrap">{version.guarantee ?? "Sin garantía"}</span> },
      ]}
    />
  );
}

export default async function OfferPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await requireTenant();
  const offer = await orNotFound(getOffer(tenant, id));
  const canWrite = can(tenant, "data:write");
  const canRunAi = canWrite && can(tenant, "ai:run");
  const latest = offer.versions[0];
  const pendingChanges = latest && latest.id !== offer.currentVersionId;
  const [{ pendingApproval, lastRejection }, complements, soleOwner] = await Promise.all([
    versionApprovalState(tenant, latest?.id),
    listComplementaryOffers(tenant, offer.id),
    getSoleOwnerSettings(tenant),
  ]);
  const archived = offer.status === "ARCHIVED";
  const shown = offer.currentVersion ?? latest;
  const shownEconomics = shown && shown.currency === offer.product.currency ? unitEconomics({ ...offer.product, price: shown.price }) : null;

  return (
    <>
      <PageHeader back={{ href: "/ofertas", label: "Ofertas" }}
        title={offer.name}
        meta={<><OfferStatusBadge status={offer.status} /><span>Producto: <Link href={`/productos/${offer.product.id}`} className="text-brand-700 hover:underline">{offer.product.name}</Link></span>{offer.research ? <span>· Investigación: <Link href={`/investigaciones/${offer.research.id}`} className="text-brand-700 hover:underline">{offer.research.title}</Link></span> : null}</>}
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={offer.currentVersion ? "Precio vigente" : "Precio propuesto"} value={shown ? formatMoney(shown.price, shown.currency) : "—"} hint={offer.currentVersion ? `Versión ${offer.currentVersion.versionNumber}` : "Sin versión aprobada"} />
        <Stat
          label="Margen unitario"
          tone={shownEconomics?.sellsAtLoss ? "danger" : "default"}
          value={shownEconomics ? formatMoney(shownEconomics.unitMargin, shown!.currency) : "desconocido"}
          hint={shownEconomics ? `${formatPercent(shownEconomics.marginRatio)} del precio` : "La moneda de la oferta difiere de la del producto."}
        />
        <Stat label="Versiones" value={offer.versions.length} hint={pendingChanges ? `v${latest.versionNumber} pendiente` : "Sin cambios pendientes"} />
        <Stat label="Experimentos" value={offer.experiments.length} hint={offer.experiments.length ? `${offer.experiments.filter((e) => e.outcome === "WIN").length} con resultado ganador` : "Ninguno registrado"} />
      </div>

      <div className="mb-6 flex flex-col gap-3 empty:hidden">
        {pendingApproval ? <Notice tone="yellow">La versión {latest.versionNumber} espera aprobación. <Link href="/aprobaciones" className="underline">Ver aprobaciones</Link>.</Notice> : null}
        {lastRejection && !pendingApproval ? <Notice tone="red">La versión {latest.versionNumber} fue rechazada{lastRejection.decisionNote ? `: ${lastRejection.decisionNote}` : "."} Crea una versión nueva con los cambios.</Notice> : null}
        {latest?.simulated && pendingChanges ? <Notice tone="yellow">La última versión contiene texto de la IA simulada: es contenido de ejemplo y no debe aprobarse sin reescribirlo.</Notice> : null}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card title={offer.currentVersion ? `Versión vigente (v${offer.currentVersion.versionNumber})` : "Versión vigente"}>
            {offer.currentVersion ? <VersionDetail version={offer.currentVersion} product={offer.product} /> : <p className="text-sm text-slate-600">Ninguna versión aprobada todavía. Las páginas y campañas solo pueden usar ofertas aprobadas.</p>}
          </Card>

          <ComplementaryOffersCard
            offerId={offer.id}
            productId={offer.product.id}
            state={complements}
            canWrite={canWrite}
            canDecide={can(tenant, "approvals:decide")}
            autoApprove={soleOwner.effective && soleOwner.switches.autoApproveOffers}
            offerArchived={archived}
          />

          {pendingChanges ? (
            <Card title={<>Cambios pendientes (v{latest.versionNumber}) {latest.createdByType === "AGENT" || latest.agentRunId ? <Badge tone="purple">Propuesta IA</Badge> : null} <SimulatedBadge simulated={latest.simulated} /></>}>
              <VersionDetail version={latest} product={offer.product} />
              {latest.changeNote ? <p className="mt-3 whitespace-pre-wrap text-xs text-slate-600"><span className="font-medium">Nota:</span> {latest.changeNote}</p> : null}
            </Card>
          ) : null}

          <Card title="Historial de versiones">
            <Table>
              <thead><tr><Th>Versión</Th><Th className="text-right">Precio</Th><Th>Origen</Th><Th>Nota</Th><Th>Creada</Th></tr></thead>
              <tbody>
                {offer.versions.map((v) => (
                  <tr key={v.id} id={`v${v.versionNumber}`}>
                    <Td>v{v.versionNumber} {v.id === offer.currentVersionId ? <Badge tone="green">Vigente</Badge> : null}</Td>
                    <Td className="text-right">{formatMoney(v.price, v.currency)}</Td>
                    <Td>
                      {label("actorType", v.createdByType)}
                      {v.agentRunId ? <> · <Link href={`/agentes/ejecuciones/${v.agentRunId}`} className="text-brand-700 hover:underline">IA</Link></> : null}{" "}
                      <SimulatedBadge simulated={v.simulated} />
                    </Td>
                    <Td className="max-w-xs"><p className="line-clamp-2 text-xs text-slate-600">{v.changeNote ?? "—"}</p></Td>
                    <Td>{formatDateTime(v.createdAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>

          {canWrite && !archived ? (
            <Card title="Crear versión nueva" description="Parte de la última versión. Las versiones no se editan: cada cambio queda registrado.">
              <Disclosure summary="Editar en una versión nueva" defaultOpen={!offer.versions.length}>
                <ActionForm action={createOfferVersionAction.bind(null, offer.id)} className="flex flex-col gap-6">
                  <OfferVersionFields defaults={latest} defaultCurrency={tenant.organization.currency} />
                  <FormSection title="Motivo" description="Queda en el historial de versiones." columns={1}>
                    <TextField name="changeNote" label="Motivo del cambio" />
                  </FormSection>
                  <div className="flex justify-end"><SubmitButton>Crear versión</SubmitButton></div>
                </ActionForm>
              </Disclosure>
            </Card>
          ) : null}

          <Card title={`Experimentos de oferta (${offer.experiments.length})`}>
            {offer.experiments.length === 0 ? <p className="text-sm text-slate-600">Sin experimentos. Registra pruebas de precio, mensaje o formato con la métrica que decidirá el resultado.</p> : (
              <ul className="flex flex-col gap-3">
                {offer.experiments.map((e) => (
                  <li key={e.id} className="rounded-md border border-slate-200 p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{e.name}</p>
                      <Badge tone={e.outcome === "WIN" ? "green" : e.outcome === "LOSS" ? "red" : "gray"}>{label("experimentOutcome", e.outcome)}</Badge>
                      {e.startAt ? <span className="text-xs text-slate-500">{formatDate(e.startAt)} – {formatDate(e.endAt)}</span> : null}
                    </div>
                    <p className="mt-1 text-slate-700">{e.hypothesis}</p>
                    <p className="text-xs text-slate-500">Métrica: {e.metric}</p>
                    {e.resultSummary ? <p className="mt-1 whitespace-pre-wrap text-slate-600">{e.resultSummary}</p> : null}
                    {canWrite ? (
                      <details className="disclosure mt-2">
                        <summary>Registrar resultado</summary>
                        <ActionForm action={recordOfferExperimentAction.bind(null, e.id, offer.id)} className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <SelectField name="outcome" label="Resultado" options={optionsOf("experimentOutcome")} defaultValue={e.outcome} />
                          <TextAreaField name="resultSummary" label="Datos que lo justifican" defaultValue={e.resultSummary} className="sm:col-span-2" />
                          <div className="flex justify-end sm:col-span-3"><SubmitButton>Guardar</SubmitButton></div>
                        </ActionForm>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {canWrite && !archived ? (
              <details className="disclosure mt-4">
                <summary>Registrar experimento</summary>
                <ActionForm action={addOfferExperimentAction.bind(null, offer.id)} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <TextField name="name" label="Nombre" required />
                  <TextField name="metric" label="Métrica" required hint="Ej. tasa de conversión de la página." />
                  <TextAreaField name="hypothesis" label="Hipótesis" required className="sm:col-span-2" />
                  <TextField name="startAt" label="Inicio" type="date" />
                  <TextField name="endAt" label="Fin" type="date" />
                  <div className="flex justify-end sm:col-span-2"><SubmitButton>Registrar</SubmitButton></div>
                </ActionForm>
              </details>
            ) : null}
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          {canWrite ? (
            <Card title="Acciones">
              <div className="flex flex-col gap-3">
                {pendingChanges && !pendingApproval && !archived ? (
                  <ActionForm action={submitOfferAction.bind(null, offer.id)}>
                    <SubmitButton pendingText="Enviando…">Solicitar aprobación de v{latest.versionNumber}</SubmitButton>
                  </ActionForm>
                ) : null}
                {offer.status === "APPROVED" ? (
                  <ActionForm action={changeOfferStatusAction.bind(null, offer.id, "publish")} confirmMessage="¿Publicar la oferta? Podrá usarse en páginas y campañas publicadas.">
                    <SubmitButton pendingText="…">Publicar oferta</SubmitButton>
                  </ActionForm>
                ) : null}
                {offer.status === "PUBLISHED" ? (
                  <ActionForm action={changeOfferStatusAction.bind(null, offer.id, "unpublish")} confirmMessage="¿Retirar la publicación?">
                    <SubmitButton variant="secondary" pendingText="…">Retirar publicación</SubmitButton>
                  </ActionForm>
                ) : null}
                {canRunAi && !archived ? (
                  <ActionForm action={draftWithAgentAction.bind(null, offer.id)} confirmMessage="El estratega IA propondrá una versión nueva (sin cambiar precio, condiciones ni garantía). Puede consumir presupuesto de IA. ¿Continuar?">
                    <SubmitButton variant="secondary" pendingText="Generando…">Proponer versión con IA</SubmitButton>
                  </ActionForm>
                ) : null}
                {archived ? (
                  <ActionForm action={changeOfferStatusAction.bind(null, offer.id, "restore")}>
                    <SubmitButton variant="secondary" pendingText="…">Restaurar</SubmitButton>
                  </ActionForm>
                ) : (
                  <ActionForm action={changeOfferStatusAction.bind(null, offer.id, "archive")} confirmMessage="¿Archivar la oferta? Se cancelarán las aprobaciones pendientes.">
                    <SubmitButton variant="secondary" pendingText="…">Archivar</SubmitButton>
                  </ActionForm>
                )}
              </div>
            </Card>
          ) : null}
          {canWrite ? (
            <Card title="Nombre interno">
              <ActionForm action={renameOfferAction.bind(null, offer.id)} className="flex flex-col gap-3">
                <TextField name="name" label="Nombre" defaultValue={offer.name} required />
                <div className="flex justify-end"><SubmitButton variant="secondary">Guardar</SubmitButton></div>
              </ActionForm>
            </Card>
          ) : null}
          <Card title="Coste del producto">
            <DescriptionList
              items={[
                { term: "Precio de lista del producto", value: formatMoney(offer.product.price, offer.product.currency) },
                { term: "Coste variable unitario", value: formatMoney(unitEconomics({ ...offer.product }).variableCost, offer.product.currency) },
              ]}
            />
          </Card>
        </div>
      </div>
    </>
  );
}
