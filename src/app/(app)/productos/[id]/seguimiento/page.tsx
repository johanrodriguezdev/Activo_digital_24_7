import type { Metadata } from "next";
import Link from "next/link";
import { Mail, MessageCircle, MessagesSquare, ShieldAlert, Sparkles } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { Badge, Card, EmptyState, ICON_STROKE, LinkButton, PageHeader, SimulatedBadge } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { label } from "@/lib/labels";
import { messageCopyText, timingLabel } from "@/server/modules/followup-sequences/schema";
import { getLatestSequence } from "@/server/modules/followup-sequences/service";
import { orNotFound } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";

export const metadata: Metadata = { title: "Secuencia de seguimiento" };

const DESCRIPTION = {
  PHYSICAL: "5 mensajes para después de la compra: confirmación, envío, entrega, reseña y recompra o referidos.",
  DIGITAL: "5 mensajes para después de la compra: entrega del acceso, activación, recompra y referidos.",
} as const;

/** Misma forma que MARKER (agents/honesty.ts), con grupo de captura y sin `g` (no comparte `lastIndex`). */
const MARKER_SPLIT = /(\[[^[\]\d]{2,80}\])/;

/** Resalta los marcadores `[…]` (conservan los corchetes: se distinguen sin color). */
function Marked({ text }: { text: string }) {
  return text.split(MARKER_SPLIT).map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="rounded-sm bg-amber-100 px-0.5 font-medium text-amber-900 ring-1 ring-amber-300/70 ring-inset [box-decoration-break:clone]">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

/**
 * Secuencia de seguimiento más reciente del producto (o la de un flujo, con `?secuencia=<id>`): 5 mensajes en
 * borrador para copiar. La aplicación no envía estos mensajes ni programa envíos; solo se envían a contactos
 * con consentimiento.
 */
export default async function FollowUpSequencePage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ secuencia?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const tenant = await requireTenant();
  // Solo un valor de texto: una lista (?secuencia=a&secuencia=b) se ignora y se muestra la más reciente.
  const sequenceId = typeof query.secuencia === "string" ? query.secuencia : null;
  // Con ?secuencia, la de ese flujo (de esta organización y este producto, si no 404); sin él, la más reciente.
  const { product, sequence, preferredChannel } = await (sequenceId
    ? orNotFound(getLatestSequence(tenant, id, { sequenceId }))
    : orNotFound(getLatestSequence(tenant, id)));
  const back = { href: `/productos/${product.id}`, label: product.name };

  if (!sequence) {
    const canStartFlow = can(tenant, "data:write") && can(tenant, "ai:run") && product.status !== "ARCHIVED";
    return (
      <>
        <PageHeader back={back} title="Secuencia de seguimiento" />
        <EmptyState
          icon={MessagesSquare}
          title="Aún no hay secuencia de seguimiento"
          description="Se genera al final de «Crear embudo con IA», en el paso «Seguimiento»: 5 mensajes en borrador para copiar. La aplicación no los envía."
          action={
            <>
              <LinkButton variant="secondary" href={`/productos/${product.id}`}>Volver al producto</LinkButton>
              {canStartFlow ? (
                <LinkButton href={`/embudos/nuevo?producto=${product.id}`}>
                  <Sparkles aria-hidden className="h-4 w-4" strokeWidth={ICON_STROKE} />
                  Crear embudo con IA
                </LinkButton>
              ) : null}
            </>
          }
        />
      </>
    );
  }

  const { messages } = sequence;
  const variant = sequence.productType === "PHYSICAL" ? "PHYSICAL" : "DIGITAL";
  const hasMarkers = (messages ?? []).some((m) => MARKER_SPLIT.test(m.subject) || MARKER_SPLIT.test(m.body));

  return (
    <>
      <PageHeader
        back={back}
        title="Secuencia de seguimiento"
        meta={
          <>
            <Badge dot tone="gray">{label("contentStatus", sequence.status)}</Badge>
            <SimulatedBadge simulated={sequence.simulated} />
            <span>{label("productType", sequence.productType)}{sequence.cashOnDelivery ? " · Pago contra entrega" : ""}</span>
            <span aria-hidden className="text-slate-300 max-sm:hidden">·</span>
            <span>Creada {formatDateTime(sequence.createdAt)}</span>
            {sequence.agentRunId ? (
              <Link href={`/agentes/ejecuciones/${sequence.agentRunId}`} className="inline-flex min-h-10 items-center rounded-sm text-xs/5 font-medium text-brand-700 hover:underline sm:min-h-0">
                Ver ejecución
              </Link>
            ) : null}
          </>
        }
        description={DESCRIPTION[variant]}
      />

      {/* Aviso fijo: sin role (no es un cambio de estado); el título lo hace legible sin depender del color. */}
      <div className="mb-6 flex gap-3 rounded-card border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm/5 text-amber-900">
        <ShieldAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={ICON_STROKE} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Borrador: la aplicación no envía estos mensajes.</p>
          <p className="mt-0.5 text-amber-800">Envíalos solo a contactos que hayan dado su consentimiento.</p>
          {hasMarkers ? <p className="mt-1.5 text-amber-800">Completa los textos entre [corchetes] antes de enviarlos: son datos que la aplicación no tiene.</p> : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        {messages ? (
          <Card title="Mensajes" description="En orden de envío. El momento es orientativo: decides tú cuándo enviar cada uno.">
            <ol aria-label="Mensajes de la secuencia" className="flex flex-col">
              {messages.map((m, i) => {
                const ChannelIcon = m.channel === "WHATSAPP" ? MessageCircle : Mail;
                return (
                  <li key={m.position} aria-labelledby={`msg-${m.position}`} className="relative grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 pb-6 last:pb-0">
                    {i < messages.length - 1 ? <span aria-hidden className="absolute top-9 bottom-1 left-4 w-px -translate-x-1/2 bg-slate-200" /> : null}
                    <span aria-hidden className="relative z-10 flex size-8 items-center justify-center rounded-full bg-white text-sm font-semibold text-slate-700 tabular-nums ring-1 ring-slate-300 ring-inset">
                      {m.position}
                    </span>
                    <div className="min-w-0 pt-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h3 id={`msg-${m.position}`} className="text-sm/5 font-semibold text-slate-900">
                          <span className="sr-only">Mensaje {m.position} de {messages.length}: </span>
                          {label("followupPurpose", m.purpose)}
                        </h3>
                        <Badge tone={m.channel === "WHATSAPP" ? "green" : "blue"}>
                          <ChannelIcon aria-hidden className="mr-1 h-3 w-3" strokeWidth={ICON_STROKE} />
                          {label("followupChannel", m.channel)}
                        </Badge>
                        <span className="text-[13px]/5 text-slate-600">{timingLabel(m.timing, m.dayOffset)}</span>
                      </div>
                      <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white">
                        {m.channel === "EMAIL" ? (
                          <p className="border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 text-sm/5">
                            <span className="mr-2 text-xs/5 font-medium text-slate-500">Asunto</span>
                            <span className="font-semibold text-slate-900"><Marked text={m.subject} /></span>
                          </p>
                        ) : null}
                        <p className="max-w-prose px-4 py-3 text-sm/6 break-words whitespace-pre-wrap text-slate-800"><Marked text={m.body} /></p>
                        <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-4 py-2 max-sm:flex-col-reverse max-sm:items-stretch">
                          <span className="text-xs/5 text-slate-600 tabular-nums">{m.body.length} caracteres</span>
                          <CopyButton text={messageCopyText(m)} label="Copiar" copiedMessage={`Mensaje ${m.position} copiado al portapapeles`} className="max-sm:w-full" />
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>
        ) : (
          <Card title="Mensajes">
            <EmptyState bare title="Secuencia no disponible" description="La secuencia guardada no tiene el formato esperado y no se puede mostrar." />
          </Card>
        )}

        <div className="flex flex-col gap-4">
          {sequence.estimates.length ? (
            <Card title="Datos por confirmar" description="Valores que la IA estimó. Compruébalos antes de enviar.">
              <ul className="flex flex-col gap-3 text-sm/5">
                {sequence.estimates.map((e, i) => (
                  <li key={i}>
                    <p className="font-medium text-slate-900">Mensaje {e.position}: {e.value}</p>
                    <p className="text-[13px]/5 text-slate-600">{e.reason}</p>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          <Card title="Cómo usarla">
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[13px]/5 text-slate-700">
              {preferredChannel ? <li>Canal preferido: {label("followupChannel", preferredChannel)}.</li> : null}
              {sequence.cashOnDelivery ? <li>Pago contra entrega: el primer mensaje pide confirmar el pedido y la dirección por WhatsApp.</li> : null}
              <li>La aplicación no envía mensajes ni programa envíos.</li>
              <li>Cambia los textos a tu voz antes de usarlos.</li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
