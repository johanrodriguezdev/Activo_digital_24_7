import Link from "next/link";
import { BadgeCheck, Info, Layers, Pencil, TriangleAlert } from "lucide-react";
import type { ComplementaryOfferKind, ComplementaryOfferStatus } from "@/generated/prisma/enums";
import { CopyButton } from "@/components/copy-button";
import { ActionForm, Disclosure, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { Badge, Card, DescriptionList, EmptyState, ExternalLink, ICON_STROKE, LinkButton, SimulatedBadge } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { label } from "@/lib/labels";
import type { ComplementaryOffersState, ComplementaryOfferView } from "@/server/modules/offers/complementary";
import { SuggestedImage } from "../../paginas/[id]/suggested-image";
import { archiveComplementAction, submitComplementAction, updateComplementAction } from "../actions";

/**
 * Tarjeta «Ofertas complementarias» de la ficha de la oferta: order bump, upsell y downsell con su estado, el
 * origen de su precio (propuesto por la IA, fijado por una persona o aprobado), el texto del checkout para copiar
 * (solo aprobado) y las páginas de upsell y downsell. La interfaz no decide nada: aprobar llama al mismo servicio,
 * que aplica la regla del dueño único o deja la solicitud a una persona. Componente de servidor.
 */

const KIND_ORDER: ComplementaryOfferKind[] = ["ORDER_BUMP", "UPSELL", "DOWNSELL"];

const KIND_HELP: Record<ComplementaryOfferKind, string> = {
  ORDER_BUMP: "Casilla en tu checkout, junto al producto principal. Se usa con el producto.",
  UPSELL: "Página después de la compra: el siguiente paso lógico, de mayor valor.",
  DOWNSELL: "Solo se muestra si rechazan el upsell: más simple y más barato.",
};

const CHECKOUT_HINT: Record<ComplementaryOfferKind, string> = {
  ORDER_BUMP: "Opcional. Ningún botón lo usa: el order bump se configura dentro de tu checkout.",
  UPSELL: "Lo usa el botón «Sí, lo quiero» de su página. Solo enlaces https://.",
  DOWNSELL: "Lo usa el botón «Sí, lo quiero» de su página. Solo enlaces https://.",
};

const STATUS_TONE: Record<ComplementaryOfferStatus, "gray" | "yellow" | "blue"> = { DRAFT: "gray", PENDING_APPROVAL: "yellow", APPROVED: "blue", ARCHIVED: "gray" };

const kindName = (kind: ComplementaryOfferKind) => label("complementaryOfferKind", kind);
const lowerKind = (kind: ComplementaryOfferKind) => kindName(kind).toLowerCase();
const amount = (value: string, currency: string) => `${formatMoney(value, currency)} ${currency}`;

function ComplementaryStatusBadge({ status }: { status: ComplementaryOfferStatus }) {
  return <Badge dot tone={STATUS_TONE[status]}>{label("complementaryOfferStatus", status)}</Badge>;
}

/** Aviso en línea de una regla (icono y «Aviso:» para lectores de pantalla: no depende del color). */
function WarningLine({ text }: { text: string }) {
  return (
    <li className="flex items-start gap-2 text-[13px]/5 text-amber-900">
      <TriangleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={ICON_STROKE} />
      <span className="min-w-0 break-words"><span className="sr-only">Aviso: </span>{text}</span>
    </li>
  );
}

/** Precio con su origen en texto: propuesto por la IA, sin aprobar (lo fijó una persona) o aprobado. */
function PriceBlock({ c, bumpRange }: { c: ComplementaryOfferView; bumpRange: ComplementaryOffersState["bumpRange"] | null }) {
  const approved = c.status === "APPROVED" && c.approvedPrice !== null;
  const range = c.kind !== "ORDER_BUMP" ? null : bumpRange
    ? `Rango recomendado: ${amount(bumpRange.min, bumpRange.currency)} – ${amount(bumpRange.max, bumpRange.currency)} (10–30 % del precio principal).`
    : "Rango recomendado: desconocido (falta un precio principal aprobado).";
  if (c.status === "ARCHIVED") {
    return <p className="text-sm/6 text-slate-600"><span className="font-medium">Precio:</span> {amount(c.approvedPrice ?? c.price, c.currency)}</p>;
  }
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4">
      {approved ? (
        <p className="flex flex-col rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2.5 sm:min-w-56">
          <span className="flex items-center gap-1.5 text-xs/5 font-medium text-blue-800">
            <BadgeCheck aria-hidden className="h-4 w-4 text-blue-600" strokeWidth={ICON_STROKE} />
            Precio aprobado<span className="sr-only">:</span>
          </span>
          <span className="text-lg/7 font-semibold tabular-nums text-slate-900">{amount(c.approvedPrice!, c.currency)}</span>
        </p>
      ) : (
        <p className="flex flex-col rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2.5 sm:min-w-56">
          <span className={`text-xs/5 font-medium ${c.priceProposed ? "text-violet-700" : "text-slate-600"}`}>
            {c.priceProposed ? "Precio propuesto (IA)" : "Precio sin aprobar"}<span className="sr-only">:</span>
          </span>
          <span className="text-base/6 font-medium tabular-nums text-slate-700">{amount(c.price, c.currency)}</span>
        </p>
      )}
      <div className="flex min-w-0 flex-col gap-1 text-[13px]/5 text-slate-600">
        {approved ? (
          <p>Aprobado el {formatDate(c.approvedAt)}.</p>
        ) : (
          <>
            <p>{c.priceProposed ? "No se usa en ninguna página hasta que se apruebe." : "Lo fijó una persona. No se usa en ninguna página hasta que se apruebe."}</p>
            {c.priceProposed && c.priceNote ? <p className="break-words">{c.priceNote}</p> : null}
          </>
        )}
        {c.status === "PENDING_APPROVAL" ? (
          <p>
            Esperando aprobación.{" "}
            <Link href="/aprobaciones" className="inline-flex min-h-10 items-center font-medium text-brand-700 hover:underline sm:min-h-0">Ver en Aprobaciones</Link>
          </p>
        ) : null}
        {range ? <p>{range}</p> : null}
      </div>
    </div>
  );
}

function firstLine(text: string): string {
  return text.split("\n")[0] ?? "";
}

/** Texto de la casilla del checkout (solo order bump). «Copiar» solo con la oferta aprobada: lleva su precio. */
function BumpCheckoutText({ c }: { c: ComplementaryOfferView }) {
  const copy = (className?: string) => c.copyText ? <CopyButton text={c.copyText} label="Copiar texto del checkout" copiedMessage="Texto del order bump copiado al portapapeles" className={className} /> : null;
  return (
    <section aria-labelledby={`bump-${c.id}`} className="flex flex-col gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id={`bump-${c.id}`} className="text-sm font-semibold text-slate-900">Texto de la casilla del checkout</h4>
        {c.copyText ? <span className="hidden sm:block">{copy()}</span> : null}
      </div>
      <div className="flex gap-3 rounded-md border border-slate-200 bg-white px-3 py-2.5">
        <span aria-hidden className="mt-1 size-4 shrink-0 rounded-[4px] ring-1 ring-slate-400 ring-inset" />
        <div className="min-w-0 text-sm/6">
          <p className="font-semibold break-words text-slate-900">{c.bumpHeadline || "—"}</p>
          <p className="break-words text-slate-700">{c.bumpValueLine || "—"}</p>
          {c.copyText ? <p className="mt-1 font-medium break-words text-slate-900">{firstLine(c.copyText)}</p> : null}
        </div>
      </div>
      {c.copyText ? <div className="sm:hidden">{copy("w-full")}</div> : (
        <p className="text-xs/5 text-slate-600">«Copiar texto del checkout» estará disponible al aprobar: el texto lleva el precio aprobado.</p>
      )}
    </section>
  );
}

/** Página de upsell o downsell: título, estado y accesos al editor y a la vista completa. */
function ComplementPageRow({ c }: { c: ComplementaryOfferView }) {
  const kind = kindName(c.kind);
  return (
    <div className="flex flex-col gap-2">
      {c.page ? (
        <div className="flex flex-col gap-2 rounded-lg border border-slate-200 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex min-w-0 flex-wrap items-center gap-2 text-sm/5">
            <span className="text-xs/5 font-medium text-slate-500">Página</span>
            <span className="truncate font-medium text-slate-900 max-sm:whitespace-normal">{c.page.title}</span>
            <Badge dot tone="gray">{label("salesPageStatus", c.page.status)}</Badge>
          </p>
          <div className="flex shrink-0 gap-2 max-sm:[&>.btn]:flex-1">
            <LinkButton size="sm" variant="secondary" href={`/paginas/${c.page.id}`}>
              <Pencil aria-hidden className="h-3.5 w-3.5" strokeWidth={ICON_STROKE} />
              Editar página<span className="sr-only"> de {kind}</span>
            </LinkButton>
            <LinkButton size="sm" variant="ghost" href={`/vista-previa/paginas/${c.page.id}`} target="_blank">
              Vista completa ↗<span className="sr-only"> de la página de {kind} (se abre en otra pestaña)</span>
            </LinkButton>
          </div>
        </div>
      ) : (
        <p className="text-[13px]/5 text-slate-600">Página: no disponible (se eliminó).</p>
      )}
      {c.page && !c.checkoutUrl ? <ul><WarningLine text="El botón «Sí, lo quiero» no tiene enlace todavía." /></ul> : null}
      {c.kind === "DOWNSELL" ? <p className="text-xs/5 text-slate-600">Solo se llega desde «No, gracias» del upsell.</p> : null}
    </div>
  );
}

/** Formularios: enlace de pago (no reabre la aprobación), aprobar o pedir aprobación, editar precio y textos, archivar. */
function ComplementForms({ c, offerId, autoApprove, canDecide, mainPrice, upsellPrice, bumpRange }: {
  c: ComplementaryOfferView;
  offerId: string;
  autoApprove: boolean;
  canDecide: boolean;
  mainPrice: string | null;
  upsellPrice: string | null;
  bumpRange: ComplementaryOffersState["bumpRange"];
}) {
  const update = updateComplementAction.bind(null, c.id, offerId);
  const reopens = c.status === "APPROVED" || c.status === "PENDING_APPROVAL";
  const reopenMessage = reopens ? `Cambiar el precio o los textos devuelve el ${lowerKind(c.kind)} a borrador y retira su aprobación. ¿Continuar?` : undefined;
  const pageIsPublished = c.page?.status === "PUBLISHED";
  const priceHint = c.kind === "ORDER_BUMP"
    ? (bumpRange ? `Recomendado: ${amount(bumpRange.min, bumpRange.currency)} – ${amount(bumpRange.max, bumpRange.currency)}.` : "Recomendado: entre el 10 % y el 30 % del precio principal.")
    : c.kind === "UPSELL"
      ? `Debe ser mayor que el precio principal${mainPrice ? ` (${amount(mainPrice, c.currency)})` : ""}.`
      : `Debe ser menor que el upsell${upsellPrice ? ` (${amount(upsellPrice, c.currency)})` : ""}.`;
  return (
    <div className="flex flex-col gap-3">
      <ActionForm action={update} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <input type="hidden" name="intent" value="link" />
        <TextField
          name="checkoutUrl"
          type="url"
          inputMode="url"
          label="Enlace de pago o de pedido (https)"
          placeholder="https://…"
          defaultValue={c.checkoutUrl}
          className="min-w-0 flex-1"
          hint={pageIsPublished && c.kind !== "ORDER_BUMP" ? "La página está publicada: al cambiar el enlace tendrás que volver a solicitar su publicación." : CHECKOUT_HINT[c.kind]}
        />
        <SubmitButton variant="secondary" pendingText="Guardando…" className="max-sm:w-full">Guardar enlace</SubmitButton>
      </ActionForm>

      <div className="flex flex-wrap items-start gap-2 border-t border-slate-200/80 pt-3">
        {c.status === "DRAFT" ? (
          <div className="flex flex-col gap-1 max-sm:w-full">
            <ActionForm
              action={submitComplementAction.bind(null, c.id, offerId)}
              confirmMessage={autoApprove ? `Se aprobará el ${lowerKind(c.kind)} «${c.name}» por ${amount(c.price, c.currency)} con tu regla de dueño único. Queda registrado en Aprobaciones. ¿Continuar?` : undefined}
            >
              <SubmitButton pendingText={autoApprove ? "Aprobando…" : "Enviando…"} className="max-sm:w-full">{autoApprove ? "Aprobar" : "Pedir aprobación"}</SubmitButton>
            </ActionForm>
            <p className="text-xs/5 text-slate-600">{autoApprove ? "Regla de dueño único activa para ofertas." : "La decide una persona OWNER o ADMIN en Aprobaciones."}</p>
          </div>
        ) : null}
        {c.status === "PENDING_APPROVAL" ? (
          <LinkButton size="sm" variant="secondary" href="/aprobaciones" className="max-sm:w-full">{canDecide ? "Decidir en Aprobaciones" : "Ver en Aprobaciones"}</LinkButton>
        ) : null}
        <div className="min-w-0 basis-full sm:basis-auto">
          <Disclosure summary="Editar precio">
            <ActionForm action={update} confirmMessage={reopenMessage} className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
              <input type="hidden" name="intent" value="price" />
              <TextField name="price" label={`Precio (${c.currency})`} inputMode="decimal" defaultValue={c.price} required className="sm:w-48" hint={priceHint} />
              <SubmitButton variant="secondary">Guardar precio</SubmitButton>
            </ActionForm>
          </Disclosure>
        </div>
        <div className="min-w-0 basis-full sm:basis-auto">
          <Disclosure summary="Editar textos">
            <ActionForm action={update} confirmMessage={reopenMessage} className="mt-3 flex flex-col gap-3">
              <input type="hidden" name="intent" value="texts" />
              <TextField name="name" label="Nombre" defaultValue={c.name} required />
              <TextAreaField name="includes" label="Qué incluye" defaultValue={c.includes} required rows={3} />
              <TextAreaField name="rationale" label="Por qué complementa la oferta principal" defaultValue={c.rationale} rows={3} />
              <div className="flex justify-end"><SubmitButton variant="secondary">Guardar textos</SubmitButton></div>
            </ActionForm>
          </Disclosure>
        </div>
        <ActionForm
          action={archiveComplementAction.bind(null, c.id, offerId)}
          confirmMessage={`¿Archivar el ${lowerKind(c.kind)} «${c.name}»? Se cancela su solicitud pendiente. La página no se borra, pero no podrá publicarse.`}
          className="max-sm:w-full sm:ml-auto"
        >
          <SubmitButton variant="ghost" pendingText="Archivando…" className="max-sm:w-full">Archivar</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}

function ComplementItem({ c, offerId, editable, autoApprove, canDecide, state }: {
  c: ComplementaryOfferView;
  offerId: string;
  editable: boolean;
  autoApprove: boolean;
  canDecide: boolean;
  state: ComplementaryOffersState;
}) {
  const upsell = state.items.find((i) => i.kind === "UPSELL");
  return (
    <li id={`complementaria-${c.kind.toLowerCase()}`} aria-labelledby={`co-${c.id}`} className="flex min-w-0 flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`co-${c.id}`} className="text-sm/5 font-semibold text-slate-900">{kindName(c.kind)}</h3>
        <ComplementaryStatusBadge status={c.status} />
        {c.priceProposed && c.status !== "APPROVED" ? <Badge tone="purple">Propuesta IA</Badge> : null}
        <SimulatedBadge simulated={c.simulated} />
      </div>
      <p className="-mt-2 text-[13px]/5 text-slate-600">{KIND_HELP[c.kind]}</p>
      <p className="text-[15px]/6 font-medium text-balance break-words text-slate-900">{c.name || "—"}</p>
      <PriceBlock c={c} bumpRange={state.bumpRange} />
      {c.warnings.length ? <ul className="flex flex-col gap-1">{c.warnings.map((w) => <WarningLine key={w} text={w} />)}</ul> : null}
      <DescriptionList
        items={[
          { term: "Qué incluye", value: <span className="break-words whitespace-pre-wrap">{c.includes || "—"}</span> },
          {
            term: c.kind === "DOWNSELL" ? "Por qué complementa y en qué se diferencia del upsell" : "Por qué complementa la oferta principal",
            value: <span className="break-words whitespace-pre-wrap">{c.rationale || "—"}</span>,
          },
        ]}
      />
      {c.kind === "ORDER_BUMP" ? <BumpCheckoutText c={c} /> : <ComplementPageRow c={c} />}
      {c.kind === "ORDER_BUMP" ? (
        <SuggestedImage
          sectionId={`${c.id}-bump`}
          brief={c.imageBrief}
          prompt={c.imagePrompt}
          stale={false}
          title="Imagen sugerida · 1:1"
          note="Úsala en la casilla del checkout si tu plataforma admite imagen. Sin texto en la imagen."
          copiedMessage="Prompt de la imagen del order bump copiado al portapapeles"
        />
      ) : null}
      {editable ? (
        <ComplementForms
          c={c}
          offerId={offerId}
          autoApprove={autoApprove}
          canDecide={canDecide}
          mainPrice={state.main?.price ?? null}
          upsellPrice={upsell ? (upsell.approvedPrice ?? upsell.price) : null}
          bumpRange={state.bumpRange}
        />
      ) : (
        <p className="text-sm/6 text-slate-700">
          <span className="text-xs/5 font-medium text-slate-500">Enlace de pago </span>
          {c.checkoutUrl ? <ExternalLink href={c.checkoutUrl} /> : "Sin enlace de pago"}
        </p>
      )}
    </li>
  );
}

export function ComplementaryOffersCard({ offerId, productId, state, canWrite, canDecide, autoApprove, offerArchived }: {
  offerId: string;
  productId: string;
  state: ComplementaryOffersState;
  canWrite: boolean;
  canDecide: boolean;
  /** Modo dueño único efectivo con su interruptor de ofertas: el botón dice «Aprobar» (decide el servicio). */
  autoApprove: boolean;
  offerArchived: boolean;
}) {
  const { items, archived } = state;
  const empty = items.length === 0 && archived.length === 0;
  return (
    <div id="complementarias" className="scroll-mt-24">
      <Card
        icon={Layers}
        title="Ofertas complementarias"
        description="Checkout → Upsell → Downsell (solo si rechazan el upsell)"
        actions={empty ? undefined : <SimulatedBadge simulated={items.some((c) => c.simulated)} />}
      >
        {empty ? (
          <EmptyState
            bare
            icon={Layers}
            title="Sin ofertas complementarias"
            description="Esta oferta aún no tiene ofertas complementarias. Se generan con «Crear embudo con IA» en el producto."
            action={<LinkButton variant="secondary" href={`/productos/${productId}`}>Ir al producto</LinkButton>}
          />
        ) : (
          <>
            {/* Aviso fijo: sin role (no es un cambio de estado). */}
            <p className="flex gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-[13px]/5 text-slate-700">
              <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" strokeWidth={ICON_STROKE} />
              La aplicación no cobra: los botones llevan a tu enlace de pago. Configura tu checkout para que, tras la compra, lleve a la página de upsell.
            </p>
            <ul aria-label="Ofertas complementarias" className="mt-4 flex flex-col gap-4">
              {KIND_ORDER.map((kind) => {
                const c = items.find((i) => i.kind === kind);
                if (!c) return <li key={kind} className="text-[13px]/5 text-slate-600">Sin {lowerKind(kind)} activo.</li>;
                return (
                  <ComplementItem key={c.id} c={c} offerId={offerId} editable={canWrite && !offerArchived} autoApprove={autoApprove} canDecide={canDecide} state={state} />
                );
              })}
            </ul>
            {archived.length ? (
              <details className="disclosure mt-4">
                <summary>Archivadas ({archived.length})</summary>
                <ul className="mt-3 flex flex-col gap-3">
                  {archived.map((c) => (
                    <li key={c.id} className="flex min-w-0 flex-col gap-1 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                      <p className="text-sm/5 font-semibold text-slate-900">{kindName(c.kind)}</p>
                      <p className="text-[15px]/6 break-words text-slate-900">{c.name || "—"}</p>
                      <PriceBlock c={c} bumpRange={null} />
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        )}
      </Card>
    </div>
  );
}
