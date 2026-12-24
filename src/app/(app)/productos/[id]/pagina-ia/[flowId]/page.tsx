import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { Hourglass, Pencil, Sparkles } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { ActionForm, SubmitButton } from "@/components/form";
import { Badge, Card, DescriptionList, ICON_STROKE, LinkButton, Notice, PageHeader, SimulatedBadge, StepList, type Tone } from "@/components/ui";
import { formatDateTime, formatMoney } from "@/lib/format";
import { label } from "@/lib/labels";
import { orNotFound, param } from "@/server/pages";
import { EXTRAS_MESSAGES } from "@/server/modules/sales-page-flow/messages";
import { getSalesPageFlow, stepOf, type FlowPageView, type FlowStep, type FlowStepKey, type SalesPageFlowView } from "@/server/modules/sales-page-flow/service";
import { requireTenant } from "@/server/tenancy";
import { approveFlowOfferAction, cancelSalesPageFlowAction, resumeSalesPageFlowAction } from "../actions";

export const metadata: Metadata = { title: "Embudo con IA" };

const FLOW_TONE: Record<SalesPageFlowView["status"], Tone> = {
  QUEUED: "blue", RUNNING: "blue", WAITING_APPROVAL: "yellow", SUCCEEDED: "green", FAILED: "red", CANCELLED: "gray",
};

function FlowFields({ flow }: { flow: SalesPageFlowView }) {
  return (
    <>
      <input type="hidden" name="flowId" value={flow.id} />
      <input type="hidden" name="productId" value={flow.productId} />
    </>
  );
}

function ResumeButton({ flow, variant = "primary" }: { flow: SalesPageFlowView; variant?: "primary" | "secondary" }) {
  return (
    <ActionForm action={resumeSalesPageFlowAction} className="mt-3">
      <FlowFields flow={flow} />
      <SubmitButton variant={variant} pendingText="Reanudando…">Reanudar</SubmitButton>
    </ActionForm>
  );
}

/** Qué repite «Reanudar» según el paso que falló (el resto de pasos no necesita nota). */
const FAILED_RESUME_NOTE: Partial<Record<FlowStepKey, string>> = {
  design: "Al reanudar se repite el diseño de todas las páginas. No se creó ninguna página.",
  copy: "Al reanudar se continúa con las páginas que faltan por redactar.",
  campaign: "Las páginas ya están creadas. Al reanudar solo se prepara la campaña; no se creó ninguna.",
  sequence: "Las páginas y la campaña ya están creadas. Al reanudar solo se redacta la secuencia; no se guardó ninguna.",
  extras: EXTRAS_MESSAGES.resume,
};

/**
 * Qué más dejó listo el flujo además de las páginas: la campaña y la secuencia (borradores que no se envían) y
 * las ofertas complementarias (con precio propuesto o aprobado: nada se usa sin aprobación).
 */
function ExtrasNote({ flow }: { flow: SalesPageFlowView }) {
  const { campaign, sequence, complements } = flow;
  if (!campaign && !sequence && !complements) return null;
  const variants = campaign ? `${campaign.variants} ${campaign.variants === 1 ? "variante" : "variantes"}` : "";
  const allApproved = complements && complements.approved === complements.count;
  return (
    <>
      {campaign || sequence ? (
        <p className="mt-1">
          {campaign && sequence
            ? `También están listas la campaña en borrador «${campaign.name}» con ${variants} de anuncio, publicación y email, y una secuencia de seguimiento de ${sequence.messages} mensajes. No tienen presupuesto, no se activan y no se envían solas.`
            : campaign
              ? `También está lista la campaña en borrador «${campaign.name}» con ${variants} de anuncio, publicación y email. No tiene presupuesto ni se activa sola.`
              : `También está lista una secuencia de seguimiento de ${sequence!.messages} mensajes en borrador. No se envía sola.`}
        </p>
      ) : null}
      {complements ? (
        <p className="mt-1">
          {allApproved
            ? `También hay ${complements.count} ofertas complementarias (order bump, upsell y downsell) con sus precios aprobados.`
            : `También hay ${complements.count} ofertas complementarias (order bump, upsell y downsell) con sus precios propuestos: ninguno se usa sin aprobación.`}
        </p>
      ) : null}
    </>
  );
}

/** Flujo anterior a los embudos (una sola página): el paso «Embudo» se omitió y no hay embudo. */
function isSinglePage(flow: SalesPageFlowView): boolean {
  return !flow.funnelId && stepOf(flow, "funnel").status === "SKIPPED";
}

/** Progreso por página del paso en curso («Página 2 de 3: «Venta»…»), si el servicio lo informa. */
function pageProgressOf(step: FlowStep): string | null {
  return step.status === "RUNNING" && step.message?.startsWith("Página ") ? step.message : null;
}

/** Panel de estado: lo que pasa ahora y la única acción principal de la pantalla. */
function StatusPanel({ flow, current, currentTitle, pageProgress }: { flow: SalesPageFlowView; current: FlowStep; currentTitle: string; pageProgress: string | null }) {
  if (flow.status === "WAITING_APPROVAL") return <DecisionCard flow={flow} />;
  if (flow.interrupted) {
    return (
      <Notice tone="yellow" title="El flujo se interrumpió">
        No hay ninguna tarea trabajando en él. Puedes reanudarlo desde el paso pendiente.
        {flow.canResume ? <ResumeButton flow={flow} /> : null}
      </Notice>
    );
  }
  if (flow.status === "QUEUED") {
    return (
      <Notice tone="blue" title="En cola">
        {flow.relayed
          ? "El flujo continúa en otra tarea para no superar el tiempo máximo. Necesita el proceso de trabajo en marcha."
          : "El flujo empezará en cuanto el proceso de trabajo lo recoja. Necesita el proceso de trabajo en marcha."}
      </Notice>
    );
  }
  if (flow.status === "RUNNING") {
    return (
      <Notice tone="blue" title={`Trabajando: ${currentTitle}`}>
        {pageProgress ? <p className="font-medium tabular-nums">{pageProgress}</p> : null}
        <p>Puedes cerrar esta pantalla; el flujo sigue en segundo plano.</p>
      </Notice>
    );
  }
  if (flow.status === "SUCCEEDED") {
    // Embudo: una sola acción; editar y «Vista completa» van en la lista de páginas (sin duplicar acciones).
    if (flow.funnelId) {
      const count = flow.pages.length;
      return (
        <Notice tone="green" title={count ? `Embudo creado en borrador · ${count} ${count === 1 ? "página" : "páginas"}` : "Embudo creado en borrador"}>
          Sus páginas están redactadas y ordenadas como pasos del embudo, pero sus botones aún no tienen enlace. Antes de solicitar la publicación: pon el enlace de cada botón (incluido el de pago), confirma los valores estimados por la IA y revisa los avisos. Los agentes no publican.
          <ExtrasNote flow={flow} />
          <div className="mt-3 flex flex-wrap gap-2 max-sm:flex-col max-sm:[&>.btn]:w-full">
            <LinkButton href={`/embudos/${flow.funnelId}`} className="no-underline!">Abrir el embudo</LinkButton>
            {flow.campaign ? <LinkButton variant="secondary" href={`/campanas/${flow.campaign.id}`} className="no-underline!">Revisar la campaña</LinkButton> : null}
            {flow.sequence ? <LinkButton variant="secondary" href={`/productos/${flow.productId}/seguimiento?secuencia=${flow.sequence.id}`} className="no-underline!">Revisar la secuencia</LinkButton> : null}
            {flow.complements ? <LinkButton variant="secondary" href={`/ofertas/${flow.complements.offerId}#complementarias`} className="no-underline!">Revisar las ofertas complementarias</LinkButton> : null}
          </div>
        </Notice>
      );
    }
    return (
      <Notice tone="green" title="Página creada en borrador">
        Revisa los avisos y los textos marcados como IA simulada antes de solicitar su publicación. Los agentes no publican.
        <ExtrasNote flow={flow} />
        {flow.salesPageId ? (
          <div className="mt-3 flex flex-wrap gap-2 max-sm:flex-col max-sm:[&>.btn]:w-full">
            <LinkButton href={`/paginas/${flow.salesPageId}`} className="no-underline!">Abrir la página en el editor</LinkButton>
            <LinkButton variant="secondary" href={`/vista-previa/paginas/${flow.salesPageId}`} target="_blank" className="no-underline!">Vista completa ↗</LinkButton>
            {flow.campaign ? <LinkButton variant="secondary" href={`/campanas/${flow.campaign.id}`} className="no-underline!">Revisar la campaña</LinkButton> : null}
            {flow.sequence ? <LinkButton variant="secondary" href={`/productos/${flow.productId}/seguimiento?secuencia=${flow.sequence.id}`} className="no-underline!">Revisar la secuencia</LinkButton> : null}
            {flow.complements ? <LinkButton variant="secondary" href={`/ofertas/${flow.complements.offerId}#complementarias`} className="no-underline!">Revisar las ofertas complementarias</LinkButton> : null}
          </div>
        ) : null}
      </Notice>
    );
  }
  if (flow.status === "FAILED") {
    const resumeNote = FAILED_RESUME_NOTE[current.key];
    return (
      <Notice tone="red" title={`El flujo se detuvo en ${currentTitle}`}>
        {flow.error ?? "desconocido"}
        {resumeNote ? <p className="mt-1 text-[13px]/5">{resumeNote}</p> : null}
        {flow.canResume ? <ResumeButton flow={flow} /> : null}
      </Notice>
    );
  }
  return (
    <Notice tone="blue" title="Flujo cancelado">
      La oferta y su solicitud de aprobación no se han eliminado.
      <div className="mt-3">
        <LinkButton variant="secondary" href={`/productos/${flow.productId}`} className="no-underline!">Volver al producto</LinkButton>
      </div>
    </Notice>
  );
}

/** Tarjeta de decisión: muestra exactamente lo que se aprueba. Solo una persona con permiso ve el botón. */
function DecisionCard({ flow }: { flow: SalesPageFlowView }) {
  const v = flow.pendingVersion;
  return (
    <section aria-labelledby="decision-title" className="surface ring-1 ring-amber-200">
      <header className="flex items-start gap-3 rounded-t-card border-b border-amber-200/70 bg-amber-50/60 px-5 py-3.5">
        <Hourglass aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={ICON_STROKE} />
        <div className="min-w-0">
          <h2 id="decision-title" className="text-base/6 font-semibold text-slate-900">Revisa y aprueba la oferta</h2>
          <p className="mt-0.5 text-[13px]/5 text-slate-600">
            {isSinglePage(flow)
              ? "La página solo se redacta con una oferta aprobada por una persona."
              : "Las páginas del embudo solo se diseñan y redactan con una oferta aprobada por una persona."}
          </p>
        </div>
      </header>
      <div className="flex flex-col gap-4 p-5">
        {flow.lastRejectionNote ? <Notice tone="red" title="Versión anterior rechazada">{flow.lastRejectionNote}</Notice> : null}
        {flow.offerApproved && !flow.pendingApprovalId ? (
          <Notice tone="green" title="Oferta aprobada">
            Una persona ya aprobó la oferta. Reanuda el flujo para continuar con el diseño.
            {flow.canResume ? <ResumeButton flow={flow} /> : null}
          </Notice>
        ) : null}
        {!flow.pendingApprovalId && !flow.offerApproved ? (
          <Notice tone="yellow" title="Sin solicitud de aprobación pendiente">
            Revisa la oferta y vuelve a solicitar su aprobación desde su ficha; después podrás aprobarla aquí.
          </Notice>
        ) : null}
        <div>
          <DescriptionList
            items={[
              { term: "Propuesta de valor", value: v?.valueProposition ?? "—", wide: true },
              { term: "Segmento", value: v?.customerSegment ?? "—" },
              { term: "Precio", value: v ? formatMoney(v.price, v.currency) : "—" },
            ]}
          />
          {v ? (
            <p className="mt-3 flex flex-wrap items-center gap-2 text-xs/5 text-slate-500">
              El precio, la moneda y la garantía vienen de lo registrado por una persona; el agente no los propone.
              <SimulatedBadge simulated={v.simulated} />
            </p>
          ) : (
            <p className="mt-3 text-xs/5 text-slate-500">No se encontró la versión pendiente. Abre la oferta para revisarla.</p>
          )}
        </div>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 px-5 py-3 max-sm:flex-col-reverse max-sm:items-stretch max-sm:[&_.btn]:w-full">
        {flow.offerId ? <LinkButton variant="secondary" href={`/ofertas/${flow.offerId}`}>{flow.canApprove ? "Editar la oferta" : "Ver la oferta"}</LinkButton> : null}
        {flow.canApprove ? (
          <ActionForm action={approveFlowOfferAction}>
            <FlowFields flow={flow} />
            <SubmitButton pendingText="Aprobando…">Aprobar oferta y continuar</SubmitButton>
          </ActionForm>
        ) : flow.pendingApprovalId ? (
          <p className="text-[13px]/5 text-slate-600 sm:mr-auto">Esperando la aprobación de un propietario o administrador.</p>
        ) : null}
      </footer>
    </section>
  );
}

export default async function SalesPageFlowPage({ params, searchParams }: {
  params: Promise<{ id: string; flowId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id, flowId }, query] = await Promise.all([params, searchParams]);
  const tenant = await requireTenant();
  const flow = await orNotFound(getSalesPageFlow(tenant, flowId));
  if (flow.productId !== id) notFound();

  // La aprobación solo se ve cuando espera a una persona: aprobada por adelantado u omitida, no es un paso más.
  const autoApproved = flow.steps.some((s) => s.key === "approval" && s.value === "auto");
  const steps = flow.steps.filter((s) => s.key !== "approval" || s.status === "WAITING" || s.status === "FAILED" || (s.value !== "auto" && s.status !== "SKIPPED"));
  const current = steps.find((s) => s.status !== "SUCCEEDED" && s.status !== "SKIPPED") ?? steps[steps.length - 1]!;
  const currentIndex = steps.indexOf(current);
  const currentTitle = label("salesPageFlowStep", current.key);
  const pageProgress = flow.status === "RUNNING" ? pageProgressOf(current) : null;
  const singlePage = isSinglePage(flow);
  // Se refresca solo mientras hay algo en marcha; un flujo interrumpido espera a que alguien lo reanude.
  const refreshing = (flow.status === "QUEUED" || flow.status === "RUNNING") && !flow.interrupted;
  const ranSteps = flow.steps.filter((s) => s.agentRunId);
  const provider = ranSteps.length ? (flow.simulated ? "Simulado" : "Real") : "desconocido";
  const liveSummary = flow.status === "SUCCEEDED" || flow.status === "CANCELLED"
    ? `Flujo ${label("salesPageFlowStatus", flow.status).toLowerCase()}.`
    : `Paso ${currentIndex + 1} de ${steps.length}, ${currentTitle}: ${label("salesPageFlowStepStatus", current.status).toLowerCase()}.${pageProgress ? ` ${pageProgress.replace(/…$/, ".")}` : ""}`;
  const showPages = flow.status === "SUCCEEDED" && Boolean(flow.funnelId) && flow.pages.length > 0;

  return (
    <>
      <AutoRefresh active={refreshing} />
      <PageHeader
        back={{ href: `/productos/${flow.productId}`, label: flow.productName }}
        icon={Sparkles}
        title={singlePage ? "Página de venta con IA" : flow.funnelName ? `Embudo con IA · ${flow.funnelName}` : "Embudo con IA"}
        meta={
          <>
            <Badge dot tone={FLOW_TONE[flow.status]}>{label("salesPageFlowStatus", flow.status)}</Badge>
            <SimulatedBadge simulated={flow.simulated} />
            <span>Iniciado {formatDateTime(flow.createdAt)}</span>
            {/* En móvil la línea se parte aquí: el separador solo se muestra desde sm. */}
            <span aria-hidden className="text-slate-300 max-sm:hidden">·</span>
            <span>Actualizado {formatDateTime(flow.updatedAt)}</span>
            {refreshing ? (
              <span className="inline-flex items-center gap-1.5 text-xs/5 text-slate-500">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-500 motion-safe:animate-pulse" aria-hidden />
                Se actualiza solo
              </span>
            ) : null}
          </>
        }
        actions={
          flow.canCancel ? (
            <ActionForm
              action={cancelSalesPageFlowAction}
              confirmMessage="Se detendrá el flujo. La oferta y su solicitud de aprobación no se eliminan."
              confirmLabel="Cancelar flujo"
            >
              <FlowFields flow={flow} />
              <SubmitButton variant="ghost" pendingText="Cancelando…">Cancelar</SubmitButton>
            </ActionForm>
          ) : undefined
        }
      />
      <p className="sr-only" aria-live="polite">{liveSummary}</p>

      {param(query, "existente") ? (
        <div className="mb-4">
          <Notice tone="blue">Ya había un flujo en curso para este producto: no se creó otro ni se cambió su tipo de embudo.</Notice>
        </div>
      ) : null}

      <div className="mb-4">
        <StatusPanel flow={flow} current={current} currentTitle={currentTitle} pageProgress={pageProgress} />
      </div>

      {showPages ? (
        <div className="mb-4">
          <FunnelPagesCard pages={flow.pages} />
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card
          title="Progreso"
          description={`${steps.length} pasos · ${autoApproved ? "la oferta quedó aprobada al lanzarlo: los agentes siguen sin pausas" : "el flujo se detiene para que una persona apruebe la oferta"}`}
        >
          <StepList
            label="Progreso del flujo"
            steps={steps.map((step) => ({
              key: step.key,
              title: label("salesPageFlowStep", step.key),
              state: step.status,
              stateLabel: label("salesPageFlowStepStatus", step.status),
              simulated: step.simulated,
              message: step.message ?? (step.status === "RUNNING" ? "Trabajando…" : undefined),
              error: step.error ?? null,
              href: step.agentRunId ? { href: `/agentes/ejecuciones/${step.agentRunId}`, label: "Ver ejecución" } : null,
            }))}
          />
        </Card>
        <Card title="Detalles">
          <dl className="grid grid-cols-1 gap-y-4 md:max-lg:grid-cols-2 md:max-lg:gap-x-6">
            <Detail term="Producto"><Link className="font-medium text-brand-700 hover:underline" href={`/productos/${flow.productId}`}>{flow.productName}</Link></Detail>
            <Detail term="Oferta">
              {flow.offerId ? <Link className="font-medium text-brand-700 hover:underline" href={`/ofertas/${flow.offerId}`}>{flow.offerName ?? "Oferta"}</Link> : "—"}
            </Detail>
            {singlePage ? null : (
              <Detail term="Tipo de embudo">
                {flow.funnelTemplateName ?? "—"}
                {flow.funnelTemplateSource ? (
                  <span className="text-slate-500"> · {flow.funnelTemplateSource === "user" ? "elegido por ti" : "recomendado por la IA"}</span>
                ) : null}
              </Detail>
            )}
            {flow.funnelId ? (
              <Detail term="Embudo"><Link className="font-medium text-brand-700 hover:underline" href={`/embudos/${flow.funnelId}`}>{flow.funnelName ?? "Embudo"}</Link></Detail>
            ) : null}
            <Detail term={flow.funnelId ? "Página principal" : "Página"}>
              {flow.salesPageId ? <Link className="font-medium text-brand-700 hover:underline" href={`/paginas/${flow.salesPageId}`}>Abrir en el editor</Link> : "Se creará en el paso Diseño"}
            </Detail>
            <Detail term="Campaña">
              {flow.campaign ? (
                <>
                  <Link className="font-medium text-brand-700 hover:underline" href={`/campanas/${flow.campaign.id}`}>{flow.campaign.name}</Link>
                  <span className="text-slate-500"> · {label("campaignStatus", flow.campaign.status)} · {flow.campaign.variants} {flow.campaign.variants === 1 ? "variante" : "variantes"}</span>
                </>
              ) : stepOf(flow, "campaign").status === "SKIPPED" ? "No incluida en este flujo" : "Se creará en el paso Campaña"}
            </Detail>
            <Detail term="Seguimiento">
              {flow.sequence ? (
                <>
                  <Link className="font-medium text-brand-700 hover:underline" href={`/productos/${flow.productId}/seguimiento?secuencia=${flow.sequence.id}`}>Secuencia en borrador</Link>
                  <span className="text-slate-500"> · {flow.sequence.messages} mensajes</span>
                </>
              ) : stepOf(flow, "sequence").status === "SKIPPED" ? "No incluida en este flujo" : "Se creará en el paso Seguimiento"}
            </Detail>
            <Detail term="Ofertas complementarias">
              {flow.complements ? (
                <>
                  <Link className="font-medium text-brand-700 hover:underline" href={`/ofertas/${flow.complements.offerId}#complementarias`}>{flow.complements.count} en la ficha de la oferta</Link>
                  <span className="text-slate-500"> · {flow.complements.approved} {flow.complements.approved === 1 ? "aprobada" : "aprobadas"} · {flow.complements.pending} {flow.complements.pending === 1 ? "pendiente" : "pendientes"}</span>
                </>
              ) : stepOf(flow, "extras").status === "SKIPPED" ? "No incluidas en este flujo" : "Se crearán en el paso Ofertas complementarias"}
            </Detail>
            <Detail term="Proveedor de IA">{provider}</Detail>
            <Detail term="Iniciado">{formatDateTime(flow.createdAt)}</Detail>
            <Detail term="Terminado">{flow.finishedAt ? formatDateTime(flow.finishedAt) : "—"}</Detail>
          </dl>
        </Card>
      </div>
    </>
  );
}

/** Páginas creadas por el flujo, en el orden del embudo, con acceso al editor y a la vista completa. */
function FunnelPagesCard({ pages }: { pages: FlowPageView[] }) {
  return (
    <Card title="Páginas del embudo" description="En borrador. Edítalas en el editor; nada se publica sin tu solicitud.">
      <ol aria-label="Páginas del embudo" className="-mx-5 -mb-5 divide-y divide-slate-200/80 border-t border-slate-200/80">
        {pages.map((p, i) => (
          <li key={p.id} className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span aria-hidden className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs/5 font-medium text-slate-600 tabular-nums ring-1 ring-slate-200 ring-inset">{i + 1}</span>
              <div className="min-w-0">
                <p className="truncate text-sm/5 font-semibold text-slate-900 max-sm:whitespace-normal">
                  <span className="sr-only">Paso {i + 1} de {pages.length}: </span>{p.title}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <Badge tone="gray">{label("salesPageKind", p.kind)}</Badge>
                  <Badge dot tone="gray">{label("salesPageStatus", p.status)}</Badge>
                  <SimulatedBadge simulated={p.simulated} />
                </div>
                {p.kind === "DOWNSELL" ? <p className="mt-1 text-xs/5 text-slate-600">Solo si rechazan el upsell</p> : null}
              </div>
            </div>
            <div className="flex shrink-0 gap-2 max-sm:pl-9 max-sm:[&>.btn]:flex-1">
              <LinkButton size="sm" variant="secondary" href={`/paginas/${p.id}`} className="no-underline!">
                <Pencil aria-hidden className="h-3.5 w-3.5" strokeWidth={ICON_STROKE} />
                Editar<span className="sr-only"> «{p.title}»</span>
              </LinkButton>
              <LinkButton size="sm" variant="ghost" href={`/vista-previa/paginas/${p.id}`} target="_blank" className="no-underline!">
                Vista completa ↗<span className="sr-only"> de «{p.title}» (se abre en otra pestaña)</span>
              </LinkButton>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs/5 font-medium text-slate-500">{term}</dt>
      <dd className="mt-0.5 text-sm/5 text-slate-900">{children}</dd>
    </div>
  );
}
