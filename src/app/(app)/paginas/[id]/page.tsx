import type { Metadata } from "next";
import Link from "next/link";
import { ChartColumn, ChevronRight, CircleCheck, ExternalLink, Palette, Plus, Send, Settings2, ShieldAlert, Sparkles } from "lucide-react";
import { notFound } from "next/navigation";
import type { SectionType } from "@/generated/prisma/enums";
import { ActionForm, CheckboxField, FormActions, FormSection, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { SalesPageView } from "@/components/sales-page-view";
import { Badge, Card, ICON_STROKE, Notice, PageHeader, SimulatedBadge, Stat } from "@/components/ui";
import { formatDateTime, formatMoney } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { productImageSrc } from "@/lib/product-images";
import { NotFoundError } from "@/server/errors";
import { pageEventStats, rate } from "@/server/modules/funnels/analytics";
import { listOfferOptions } from "@/server/modules/offers/service";
import { DEFAULT_DECLINE_LABEL } from "@/server/modules/offers/complementary-rules";
import { hasPlaceholder, HUMAN_ONLY_SECTION_TYPES, productImageRef } from "@/server/modules/sales-pages/content";
import { FONTS, THEMES, WIDTHS } from "@/server/modules/sales-pages/design";
import { getSalesPage, NEXT_STEP_LINK, nextFunnelStep, pageApprovalState, pagePublishProblems, pageViewOffer, type SalesPageDetail } from "@/server/modules/sales-pages/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import {
  addSectionAction,
  changeSalesPageStatusAction,
  deleteSalesPageAction,
  duplicatePageAction,
  duplicateSectionAction,
  generateCopyAction,
  moveSectionAction,
  removeSectionAction,
  requestPublishAction,
  updatePageDesignAction,
  updateSalesPageAction,
  updateSectionAction,
} from "../actions";
import { SalesPageStatusBadge } from "../status-badge";
import { SuggestedImage } from "./suggested-image";

export const metadata: Metadata = { title: "Página de venta" };

const SECTION_HINTS: Partial<Record<SectionType, string>> = {
  HERO: "Titular obligatorio. El botón y la imagen son opcionales: con imagen, la portada se muestra en dos columnas.",
  FAQ: "Una pregunta por línea con el formato «Pregunta | Respuesta».",
  PRICING: "El precio se muestra automáticamente desde la oferta aprobada. No escribas otros importes.",
  TERMS: "Las condiciones registradas en la oferta se muestran automáticamente; añade aquí lo que falte.",
  CTA: "Texto y enlace del botón obligatorios.",
  DEMO: "Describe la demostración o enlaza un video con el botón.",
  STEPS: "Un paso por línea. Se muestran numerados.",
  LEAD_FORM: "Pide nombre y email (y teléfono si lo activas) con consentimiento explícito. Crea contacto, prospecto y tarea en el CRM. Requiere la URL de la política de privacidad en Administración.",
  IMAGE: "Elige una imagen del producto o escribe una URL https://. El título se usa como texto alternativo y el texto como pie.",
  VIDEO: "Enlace de YouTube o Vimeo. Se inserta sin cookies de seguimiento (YouTube) o con el reproductor de Vimeo.",
  GUARANTEE: "La garantía registrada en la oferta aprobada se muestra automáticamente. No escribas otra.",
  BONUSES: "Los complementos registrados en la oferta aprobada se muestran automáticamente.",
  AGITATION: "Empática, sin humillar: qué cuesta no resolverlo y qué ya probó tu cliente. Sin cifras que no puedas demostrar.",
  MECHANISM: "El nombre de tu método, por qué funciona cuando otras cosas fallan y de 2 a 4 pilares. Sin estudios ni avales que no tengas.",
  SOCIAL_PROOF: "Solo testimonios reales, con permiso de cada cliente. La IA nunca los escribe. Usa un titular como «Lo que dicen quienes ya lo usan».",
  URGENCY: "Actívala solo con una urgencia real: fecha de cierre, cupos, stock o bono limitado. Sin cuentas atrás.",
  DECLINE: "Lleva al siguiente paso del embudo. Usa un texto neutro, como «No, gracias».",
};

/** Etiqueta y ayuda del campo de lista según el tipo de sección. */
const ITEMS_FIELD: Partial<Record<SectionType, { label: string; hint?: string }>> = {
  FAQ: { label: "Preguntas (una por línea)" },
  STEPS: { label: "Pasos (uno por línea)" },
  AGITATION: { label: "Situaciones (una por línea)", hint: "Lo que ya probó tu cliente o lo que le cuesta seguir así." },
  MECHANISM: { label: "Pilares (uno por línea)", hint: "De 2 a 4. Formato opcional: «Pilar: explicación»." },
  SOCIAL_PROOF: { label: "Testimonios (uno por línea: Cita | Nombre)", hint: "Copia la cita tal como la dio el cliente. Sin estrellas ni cifras que no puedas demostrar." },
};

/** Aviso fijo de las secciones que solo se completan con datos reales (prueba social y urgencia). */
const REAL_DATA_NOTICE: Partial<Record<SectionType, string>> = {
  SOCIAL_PROOF: "Actívala solo cuando tengas testimonios reales de clientes, con su permiso para publicarlos. La IA nunca los escribe: escribe tú cada cita y el nombre de quien la dio.",
  URGENCY: "Actívala solo si tienes una urgencia real: fecha de cierre, cupos, stock o un bono limitado. La IA no redacta esta sección y la página no muestra cuentas atrás.",
};

type Fields = { items?: boolean; cta?: boolean; media?: boolean; image?: boolean; form?: boolean; /** Solo el texto del enlace (el destino es fijo). */ ctaLabelOnly?: boolean };
const FIELDS: Record<SectionType, Fields> = {
  HERO: { cta: true, image: true },
  VALUE_PROPOSITION: { items: true, cta: true },
  BENEFITS: { items: true, cta: true },
  FEATURES: { items: true, cta: true },
  DEMO: { items: true, cta: true },
  FAQ: { items: true },
  PRICING: { items: true, cta: true },
  TERMS: {},
  CTA: { cta: true },
  STEPS: { items: true, cta: true },
  LEAD_FORM: { form: true },
  IMAGE: { image: true },
  VIDEO: { media: true },
  GUARANTEE: {},
  BONUSES: {},
  AGITATION: { items: true },
  MECHANISM: { items: true },
  SOCIAL_PROOF: { items: true },
  URGENCY: { cta: true },
  DECLINE: { ctaLabelOnly: true },
};

/** Valor que guarda la sección para una imagen del producto: la URL si es externa o la referencia si es subida. */
function imageValue(asset: SalesPageDetail["product"]["assets"][number]): string {
  return asset.externalUrl ?? productImageRef(asset.id);
}

/** Selector de imagen: imágenes del producto como miniaturas, «Sin imagen» u otra URL https. */
function ImagePicker({ page, current, optional }: { page: SalesPageDetail; current: string | null; optional: boolean }) {
  const assets = page.product.assets;
  const fromProduct = assets.some((a) => imageValue(a) === current);
  const choice = !current ? "" : fromProduct ? current : "otra";
  const option = "relative flex cursor-pointer flex-col overflow-hidden rounded-lg border border-slate-200 bg-white text-xs text-slate-600 has-[:checked]:border-brand-500 has-[:checked]:ring-2 has-[:checked]:ring-brand-200 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-500";
  return (
    <fieldset className="flex flex-col gap-2 sm:col-span-2">
      <legend className="mb-1 text-sm font-medium text-slate-700">Imagen</legend>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {assets.map((asset, i) => (
          <label key={asset.id} className={option}>
            <input type="radio" name="mediaChoice" value={imageValue(asset)} defaultChecked={choice === imageValue(asset)} className="sr-only" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={productImageSrc(asset) ?? ""} alt={asset.altText ?? asset.fileName} loading="lazy" referrerPolicy="no-referrer" className="aspect-square w-full bg-slate-100 object-cover" />
            <span className="truncate px-2 py-1">{i === 0 ? "Principal" : asset.altText ?? asset.fileName}</span>
          </label>
        ))}
        <label className={`${option} items-center justify-center p-3 text-center`}>
          <input type="radio" name="mediaChoice" value="" defaultChecked={choice === ""} className="sr-only" />
          {optional ? "Sin imagen" : "Ninguna"}
        </label>
        <label className={`${option} items-center justify-center p-3 text-center`}>
          <input type="radio" name="mediaChoice" value="otra" defaultChecked={choice === "otra"} className="sr-only" />
          Otra URL
        </label>
      </div>
      <TextField name="mediaUrlCustom" label="URL de otra imagen (https)" defaultValue={choice === "otra" ? current : null} placeholder="https://…/imagen.jpg" hint="Se usa si eliges «Otra URL»." />
      {assets.length === 0 ? (
        <p className="text-xs/5 text-slate-500">
          El producto no tiene imágenes. <Link href={`/productos/${page.product.id}`} className="font-medium text-brand-700 hover:underline">Súbelas en la ficha del producto</Link> para elegirlas aquí.
        </p>
      ) : null}
    </fieldset>
  );
}

function SectionEditor({ page, section, index, total, open }: { page: SalesPageDetail; section: SalesPageDetail["sections"][number]; index: number; total: number; open: boolean }) {
  const c = section.content;
  const warnings = c.reviewWarnings;
  const fields = FIELDS[section.type];
  const inFunnel = Boolean(page.funnel);
  const humanOnly = HUMAN_ONLY_SECTION_TYPES.includes(section.type);
  const realDataNotice = REAL_DATA_NOTICE[section.type];
  // Upsell y downsell: el precio sale de la oferta complementaria aprobada, no de la oferta principal.
  const complementPricing = section.type === "PRICING" && (page.kind === "UPSELL" || page.kind === "DOWNSELL");
  const hint = complementPricing ? (
    <>
      El precio sale de la oferta complementaria aprobada.{" "}
      {page.complementaryOffer ? (
        <Link href={`/ofertas/${page.complementaryOffer.offerId}#complementarias`} className="font-medium text-brand-700 hover:underline">Ver ofertas complementarias</Link>
      ) : null}
    </>
  ) : SECTION_HINTS[section.type];
  const itemsField = ITEMS_FIELD[section.type] ?? { label: "Lista (una entrada por línea)" };
  return (
    <details className="group rounded-xl border border-slate-200 bg-white shadow-xs transition-shadow open:shadow-md open:ring-1 open:ring-brand-100" open={open}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
        <span className="flex h-6 min-w-6 items-center justify-center rounded-md bg-slate-100 px-1.5 text-xs font-semibold text-slate-500">{index + 1}</span>
        {label("sectionType", section.type)}
        {c.title ? <span className="max-w-[16rem] truncate font-normal text-slate-500">· {c.title}</span> : null}
        {humanOnly ? <Badge title="Solo se activa con datos reales escritos por una persona">Solo datos reales</Badge> : null}
        {!section.enabled ? <Badge>Oculta</Badge> : null}
        {c.simulated ? <SimulatedBadge simulated /> : null}
        {warnings.length ? (
          <Badge dot tone="yellow" title="El revisor marcó afirmaciones que no están en los datos">
            {warnings.length === 1 ? "1 aviso" : `${warnings.length} avisos`}
          </Badge>
        ) : null}
      </summary>
      <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-4">
        {realDataNotice ? (
          // Texto fijo: sin role de estado (no es un aviso que cambie).
          <div className="flex gap-3 rounded-card border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm/5 text-amber-900">
            <ShieldAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={ICON_STROKE} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Solo con datos reales</p>
              <p className="mt-0.5 text-amber-800">{realDataNotice}</p>
              {[c.title, c.body, ...c.items].some(hasPlaceholder) ? (
                <p className="mt-1.5 text-amber-800">Quedan textos entre [corchetes]: sustitúyelos antes de mostrar la sección o la página no se podrá publicar.</p>
              ) : null}
            </div>
          </div>
        ) : null}
        {warnings.length ? (
          <Notice tone="yellow" title="Revisa estas afirmaciones">
            <ul className="mt-1 flex list-disc flex-col gap-1 pl-4 marker:text-amber-500">
              {warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
            <p className="mt-2 text-xs/5 text-amber-800">No bloquean la publicación. Desaparecen al guardar la sección.</p>
          </Notice>
        ) : null}
        <div className="flex flex-wrap gap-1">
          {index > 0 ? (
            <ActionForm action={moveSectionAction.bind(null, page.id, section.id, "up")}>
              <SubmitButton variant="secondary" pendingText="…">↑ Subir</SubmitButton>
            </ActionForm>
          ) : null}
          {index < total - 1 ? (
            <ActionForm action={moveSectionAction.bind(null, page.id, section.id, "down")}>
              <SubmitButton variant="secondary" pendingText="…">↓ Bajar</SubmitButton>
            </ActionForm>
          ) : null}
          <ActionForm action={duplicateSectionAction.bind(null, page.id, section.id)}>
            <SubmitButton variant="secondary" pendingText="…">Duplicar</SubmitButton>
          </ActionForm>
          <ActionForm action={removeSectionAction.bind(null, page.id, section.id)} confirmMessage="¿Eliminar esta sección? Su contenido queda en la auditoría.">
            <SubmitButton variant="secondary" pendingText="…">Eliminar</SubmitButton>
          </ActionForm>
          {c.agentRunId ? (
            <Link href={`/agentes/ejecuciones/${c.agentRunId}`} className="inline-flex min-h-10 items-center self-center rounded-sm text-xs text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-brand-500 sm:min-h-0">
              Redactado por IA (brief y detalles)
            </Link>
          ) : null}
        </div>
        <ActionForm action={updateSectionAction.bind(null, page.id, section.id)} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><CheckboxField name="enabled" label="Mostrar esta sección" defaultChecked={section.enabled} hint={hint} /></div>
          <TextField name="title" label={section.type === "IMAGE" ? "Título (texto alternativo)" : "Título"} defaultValue={c.title} className="sm:col-span-2" />
          <TextAreaField name="body" label={section.type === "IMAGE" ? "Pie de imagen" : "Texto"} defaultValue={c.body} rows={4} className="sm:col-span-2" />
          {fields.items ? (
            <TextAreaField name="items" label={itemsField.label} hint={itemsField.hint} defaultValue={c.items.join("\n")} rows={3} className="sm:col-span-2" />
          ) : null}
          {fields.media ? (
            <TextField name="mediaUrl" label="Enlace del video" defaultValue={c.mediaUrl} placeholder="https://www.youtube.com/watch?v=…" className="sm:col-span-2" />
          ) : null}
          {fields.image ? <ImagePicker page={page} current={c.mediaUrl} optional={section.type === "HERO"} /> : null}
          {fields.cta ? (
            <>
              <TextField name="ctaLabel" label="Texto del botón" defaultValue={c.ctaLabel} />
              <TextField
                name="ctaUrl"
                label="Enlace del botón"
                defaultValue={c.ctaUrl}
                placeholder="https://…"
                hint={inFunnel ? `Escribe ${NEXT_STEP_LINK} para llevar al siguiente paso del embudo.` : "https://…, una ruta interna (/…) o un ancla (#…)."}
              />
            </>
          ) : null}
          {fields.ctaLabelOnly ? (
            <TextField name="ctaLabel" label="Texto del enlace" defaultValue={c.ctaLabel ?? DEFAULT_DECLINE_LABEL} className="sm:col-span-2" hint="Siempre lleva al siguiente paso del embudo." />
          ) : null}
          {fields.form ? (
            <>
              <TextField name="ctaLabel" label="Texto del botón de envío" defaultValue={c.ctaLabel} className="sm:col-span-2" />
              {c.orderForm ? <p className="text-xs/5 text-slate-500 sm:col-span-2">Pedido contra entrega: pide nombre, celular, ciudad, dirección y cantidad, y registra un pedido pendiente.</p> : <>
              <CheckboxField name="askPhone" label="Pedir teléfono (obligatorio)" defaultChecked={c.askPhone} />
              <CheckboxField name="marketingOptIn" label="Ofrecer casilla opcional de novedades por email" defaultChecked={c.marketingOptIn} />
              </>}
            </>
          ) : null}
          <div className="flex justify-end sm:col-span-2"><SubmitButton variant="secondary">Guardar sección</SubmitButton></div>
        </ActionForm>
        <SuggestedImage sectionId={section.id} brief={c.imageBrief} prompt={c.imagePrompt} stale={c.agentRunId === null && Boolean(c.imagePrompt)} />
      </div>
    </details>
  );
}

/** En el editor y la vista previa, las imágenes subidas se sirven por la ruta protegida para miembros. */
function memberImageSrc(assetId: string) {
  return `/api/archivos/${encodeURIComponent(assetId)}`;
}

function pct(value: number | null) {
  return value === null ? "sin datos" : `${value.toLocaleString("es")} %`;
}

export default async function SalesPageDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const page = await getSalesPage(tenant, id).catch((error) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const [{ pendingApproval, lastRejection }, offers, realStats, testStats] = await Promise.all([
    pageApprovalState(tenant, page.id),
    listOfferOptions(tenant),
    pageEventStats(tenant, [page.id], { from: null, to: null, origin: "REAL" }),
    pageEventStats(tenant, [page.id], { from: null, to: null, origin: "TEST" }),
  ]);
  const stats = realStats.get(page.id)!;
  const tests = testStats.get(page.id)!;
  const problems = pagePublishProblems(page);
  const canWrite = can(tenant, "data:write");
  // Quien puede aprobar publica en un clic; el resto envía la solicitud a Aprobaciones.
  const publishesDirectly = can(tenant, "approvals:decide");
  const editable = canWrite && (page.status === "DRAFT" || page.status === "PENDING_APPROVAL");
  const publicPath = `/p/${tenant.organization.slug}/${page.slug}`;
  const fullPreview = `/vista-previa/paginas/${page.id}`;
  const productOffers = offers.filter((o) => o.productId === page.productId);
  const version = page.offer?.currentVersion ?? null;
  const previewOffer = pageViewOffer(page);
  const complementPage = page.kind === "UPSELL" || page.kind === "DOWNSELL";
  // Upsell y downsell no cambian de tipo, y ninguna otra página puede pasar a serlo (las crea el flujo de IA).
  const kindOptions = optionsOf("salesPageKind").filter((o) => (complementPage ? o.value === page.kind : o.value !== "UPSELL" && o.value !== "DOWNSELL"));
  const mobile = param(query, "vista") === "movil";
  const next = nextFunnelStep(page);
  const stepIndex = page.funnel ? page.funnel.pages.findIndex((p) => p.id === page.id) : -1;
  // Avisos del revisor de afirmaciones: se abre la primera sección con avisos (o la primera).
  const warnedSections = page.sections.filter((s) => s.content.reviewWarnings.length);
  const totalWarnings = warnedSections.reduce((n, s) => n + s.content.reviewWarnings.length, 0);
  const firstWarned = page.sections.findIndex((s) => s.content.reviewWarnings.length);
  const openIndex = firstWarned >= 0 ? firstWarned : 0;

  return (
    <>
      <PageHeader back={{ href: "/paginas", label: "Páginas de venta" }}
        title={page.title}
        description={<>{label("salesPageKind", page.kind)} · Producto: <Link href={`/productos/${page.product.id}`} className="text-brand-700 hover:underline">{page.product.name}</Link></>}
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <SalesPageStatusBadge status={page.status} />
            {page.simulated ? <SimulatedBadge simulated /> : null}
            <Link href={fullPreview} target="_blank" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50">
              <ExternalLink aria-hidden className="h-4 w-4" /> Vista completa
            </Link>
            {canWrite ? (
              <ActionForm action={duplicatePageAction.bind(null, page.id)}>
                <SubmitButton variant="secondary" pendingText="Duplicando…">Duplicar página</SubmitButton>
              </ActionForm>
            ) : null}
          </span>
        }
      />

      <div className="mb-4 flex flex-col gap-3">
        {page.status === "PUBLISHED" ? (
          <Notice tone="green" title="Publicada">
            Visible en <Link href={publicPath} className="font-mono underline" target="_blank">{publicPath}</Link> desde {formatDateTime(page.publishedAt).replace(/\.$/, "")}.{" "}
            <Link href={`${publicPath}?prueba=1`} className="underline" target="_blank">Probar (modo prueba)</Link>. Para editarla, despublícala primero.
          </Notice>
        ) : null}
        {page.funnel ? (
          <Notice tone="blue" title="Parte de un embudo">
            Paso {stepIndex + 1} de {page.funnel.pages.length} en <Link href={`/embudos/${page.funnel.id}`} className="underline">{page.funnel.name}</Link>
            {page.funnel.archivedAt ? " (archivado)" : ""}.{" "}
            {next ? <>Siguiente paso: <Link href={`/paginas/${next.id}`} className="underline">{next.title}</Link> ({label("salesPageStatus", next.status)}).</> : "Es el último paso."}
          </Notice>
        ) : null}
        {pendingApproval ? (
          <Notice tone="yellow" title="Pendiente de aprobación">
            Solicitada {formatDateTime(pendingApproval.createdAt)}. Si editas la página, la solicitud se retira. <Link href="/aprobaciones" className="underline">Ver aprobaciones</Link>
          </Notice>
        ) : null}
        {lastRejection && page.status === "DRAFT" ? (
          <Notice tone="red" title="Última solicitud rechazada">{lastRejection.decisionNote ?? "Sin nota."}</Notice>
        ) : null}
        {page.simulated ? (
          <Notice tone="yellow" title="Contiene texto simulado">El proveedor de IA simulado generó parte del texto. Reescribe esas secciones antes de publicar.</Notice>
        ) : null}
        {editable && totalWarnings ? (
          <Notice tone="yellow" title="El revisor marcó afirmaciones">
            {totalWarnings} {totalWarnings === 1 ? "aviso" : "avisos"} en {warnedSections.length} {warnedSections.length === 1 ? "sección" : "secciones"}. Ábrelas en «Secciones» y corrige o confirma el texto.
          </Notice>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-4">
          <Card icon={Send} title="Publicación"
            description={problems.length ? `${problems.length} ${problems.length === 1 ? "cosa pendiente" : "cosas pendientes"} antes de publicar` : undefined}>
            {problems.length ? (
              <ul className="mb-4 flex flex-col gap-2 text-sm/6 text-slate-700">
                {problems.map((p, i) => (
                  <li key={i} className="flex gap-2.5"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />{p}</li>
                ))}
              </ul>
            ) : (
              <p className="mb-4 flex items-center gap-2 text-sm text-emerald-700"><CircleCheck aria-hidden className="h-4 w-4" />Cumple las reglas de publicación.</p>
            )}
            <div className="flex flex-wrap items-end gap-2">
              {canWrite && page.status === "DRAFT" ? (
                <ActionForm
                  action={requestPublishAction.bind(null, page.id)}
                  confirmMessage={publishesDirectly ? "¿Publicar la página? La URL pública quedará visible para cualquiera." : "¿Solicitar la publicación? Un propietario o administrador deberá aprobarla."}
                >
                  <SubmitButton pendingText={publishesDirectly ? "Publicando…" : "Enviando…"}>{publishesDirectly ? "Publicar" : "Solicitar publicación"}</SubmitButton>
                </ActionForm>
              ) : null}
              {canWrite && page.status === "PUBLISHED" ? (
                <ActionForm action={changeSalesPageStatusAction.bind(null, page.id, "unpublish")} confirmMessage="¿Despublicar? La URL pública dejará de funcionar.">
                  <SubmitButton variant="secondary">Despublicar</SubmitButton>
                </ActionForm>
              ) : null}
              {canWrite && page.status !== "ARCHIVED" ? (
                <ActionForm action={changeSalesPageStatusAction.bind(null, page.id, "archive")} confirmMessage="¿Archivar esta página?">
                  <SubmitButton variant="secondary">Archivar</SubmitButton>
                </ActionForm>
              ) : null}
              {canWrite && page.status === "ARCHIVED" ? (
                <ActionForm action={changeSalesPageStatusAction.bind(null, page.id, "restore")}>
                  <SubmitButton variant="secondary">Restaurar</SubmitButton>
                </ActionForm>
              ) : null}
              {canWrite && (page.status === "DRAFT" || page.status === "ARCHIVED") ? (
                <ActionForm action={deleteSalesPageAction.bind(null, page.id)} confirmMessage="¿Eliminar esta página para siempre? Se borran sus secciones y sus datos de prueba. No se puede deshacer.">
                  <SubmitButton variant="secondary" destructive pendingText="Eliminando…">Eliminar</SubmitButton>
                </ActionForm>
              ) : null}
            </div>
          </Card>

          <Card icon={ChartColumn} title="Resultados" description="Datos reales desde la creación.">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Visitas" value={stats.views} />
              <Stat label="Clics en botones" value={stats.clicks} hint={pct(rate(stats.clicks, stats.views))} />
              <Stat label="Registros" value={stats.leads} hint={pct(rate(stats.leads, stats.views))} />
              <Stat label="Pruebas" value={tests.views + tests.clicks + tests.leads} hint="eventos en modo prueba" />
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Se cuentan eventos, no personas: no se usan cookies de seguimiento. No cuentan robots conocidos ni las visitas del equipo con sesión iniciada.
            </p>
          </Card>

          {editable ? (
            <Card icon={Sparkles} title="Redactar con IA" description="El copywriter reescribe títulos, textos, listas y botones de las secciones visibles.">
              <ul className="mb-4 flex flex-col gap-1.5 text-sm/6 text-slate-600">
                <li className="flex gap-2.5"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />Usa solo el producto y la versión aprobada de la oferta. Nunca cambia los enlaces.</li>
                <li className="flex gap-2.5"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />No inventa garantías, descuentos, testimonios ni urgencia. La prueba social y la urgencia las completas tú.</li>
                <li className="flex gap-2.5"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />Propone para cada sección una imagen y un prompt en inglés para copiar. Los verás en «Imagen sugerida».</li>
                <li className="flex gap-2.5"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />En captación y gracias puede redactar sin oferta (sin tocar precio, condiciones, garantía ni bonos).</li>
                <li className="flex gap-2.5"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />Revisa el resultado antes de solicitar la publicación. Consume presupuesto de IA.</li>
              </ul>
              <ActionForm action={generateCopyAction.bind(null, page.id)} className="flex flex-wrap items-end gap-2" confirmMessage="¿Redactar con IA? Se sobrescribirán los títulos, textos, listas y botones de las secciones visibles.">
                <TextField name="tone" label="Tono (opcional)" placeholder="cercano, profesional…" />
                <SubmitButton pendingText="Redactando…">Redactar secciones</SubmitButton>
              </ActionForm>
            </Card>
          ) : null}

          {editable ? (
            <>
              <div className="mt-2 flex items-baseline justify-between gap-3">
                <h2 className="text-[15px]/6 font-semibold text-slate-900">Secciones <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 tabular-nums">{page.sections.length}</span></h2>
                <p className="text-xs text-slate-500">Abre una sección para editarla.</p>
              </div>
              {page.sections.map((s, i) => <SectionEditor key={s.id} page={page} section={s} index={i} total={page.sections.length} open={i === openIndex} />)}
              <Card icon={Plus} title="Añadir sección">
                <ActionForm action={addSectionAction.bind(null, page.id)} className="flex flex-wrap items-end gap-2">
                  <SelectField name="type" label="Tipo" options={optionsOf("sectionType")} placeholder="Elige un tipo" required />
                  <SubmitButton variant="secondary">Añadir al final</SubmitButton>
                </ActionForm>
              </Card>
            </>
          ) : (
            <Notice>{page.status === "PUBLISHED" ? "Las secciones no se editan mientras la página está publicada." : "Esta página no es editable."}</Notice>
          )}

          {editable ? (
            <Card icon={Settings2} title="Datos de la página" description="Nombre interno, dirección, tipo, oferta y vista al compartir.">
              <details className="disclosure">
                <summary>Editar datos de la página</summary>
              <ActionForm action={updateSalesPageAction.bind(null, page.id)} className="flex flex-col gap-6">
                <FormSection title="Página" description="Nombre interno, dirección pública, tipo y oferta que vende.">
                  <TextField name="title" label="Título interno" defaultValue={page.title} required />
                  <TextField name="slug" label="Dirección (slug)" defaultValue={page.slug} required />
                  <SelectField name="kind" label="Tipo de página" options={kindOptions} defaultValue={page.kind} hint="Venta exige oferta y botón; captación exige formulario." />
                  {complementPage ? (
                    <p className="text-[13px]/5 text-slate-600 sm:col-span-2">
                      El precio y el enlace de pago salen de la oferta complementaria.{" "}
                      {page.complementaryOffer ? <Link href={`/ofertas/${page.complementaryOffer.offerId}#complementarias`} className="font-medium text-brand-700 hover:underline">Ver ofertas complementarias</Link> : "Esta página ya no tiene oferta complementaria."}
                    </p>
                  ) : (
                    <SelectField
                      name="offerId"
                      label="Oferta"
                      options={productOffers.map((o) => ({ value: o.id, label: `${o.name}${o.currentVersionId ? "" : " (sin versión aprobada)"}` }))}
                      defaultValue={page.offerId ?? ""}
                      placeholder="Ninguna"
                      hint={version ? `Versión aprobada v${version.versionNumber}: ${formatMoney(version.price, version.currency)}.` : "Sin versión aprobada: una página de venta no se puede publicar."}
                    />
                  )}
                </FormSection>
                <FormSection title="Buscadores y redes" description="Cómo se ve la página al buscarla o compartirla. Todo es opcional." columns={1}>
                  <TextField name="seoTitle" label="Título para buscadores y redes" defaultValue={page.seoTitle} maxLength={70} hint="Opcional. Máximo 70 caracteres; por defecto, el titular." className="sm:col-span-2" />
                  <TextAreaField name="seoDescription" label="Descripción para buscadores y redes" defaultValue={page.seoDescription} rows={2} maxLength={160} hint="Opcional. Máximo 160 caracteres." className="sm:col-span-2" />
                  <TextField name="ogImageUrl" label="Imagen al compartir (https)" defaultValue={page.ogImageUrl} placeholder="https://…/portada.jpg" className="sm:col-span-2" />
                </FormSection>
                <FormActions><SubmitButton>Guardar cambios</SubmitButton></FormActions>
              </ActionForm>
              </details>
            </Card>
          ) : null}

          {editable ? (
            <Card icon={Palette} title="Diseño" description={`${THEMES[page.design.theme].label} · ${FONTS[page.design.font].label} · ${WIDTHS[page.design.width].label}`}>
              <details className="disclosure">
                <summary>Cambiar tema, color y tipografía</summary>
              <ActionForm action={updatePageDesignAction.bind(null, page.id)} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <SelectField name="theme" label="Tema" options={Object.entries(THEMES).map(([value, t]) => ({ value, label: t.label }))} defaultValue={page.design.theme} />
                <TextField name="accent" type="color" label="Color de acento" defaultValue={page.design.accent} hint="Botones y detalles. El color del texto se ajusta para que se lea bien." />
                <SelectField name="font" label="Tipografía" options={Object.entries(FONTS).map(([value, f]) => ({ value, label: f.label }))} defaultValue={page.design.font} />
                <SelectField name="width" label="Ancho" options={Object.entries(WIDTHS).map(([value, w]) => ({ value, label: w.label }))} defaultValue={page.design.width} />
                <div className="flex justify-end sm:col-span-2"><SubmitButton variant="secondary">Guardar diseño</SubmitButton></div>
              </ActionForm>
              </details>
            </Card>
          ) : null}

        </div>

        <div>
          <div className="surface sticky top-4 overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-2.5">
              <p className="text-sm font-medium text-slate-900">Vista previa</p>
              <span className="flex items-center gap-2 text-xs">
                <Link href={fullPreview} target="_blank" className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-brand-700 hover:bg-brand-50">
                  Abrir <ExternalLink aria-hidden className="h-3 w-3" />
                </Link>
                <span className="inline-flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Tamaño de la vista previa">
                  <Link href={`/paginas/${page.id}`} aria-current={mobile ? undefined : "page"} className={`rounded-md px-3 py-1 font-medium ${mobile ? "text-slate-600 hover:text-slate-900" : "bg-white text-slate-900 shadow-xs ring-1 ring-slate-200"}`}>Escritorio</Link>
                  <Link href={`/paginas/${page.id}?vista=movil`} aria-current={mobile ? "page" : undefined} className={`rounded-md px-3 py-1 font-medium ${mobile ? "bg-white text-slate-900 shadow-xs ring-1 ring-slate-200" : "text-slate-600 hover:text-slate-900"}`}>Móvil</Link>
                </span>
              </span>
            </div>
            <div className={`theme-light max-h-[80vh] overflow-y-auto ${mobile ? "bg-slate-100 py-4" : ""}`}>
              <div className={mobile ? "mx-auto w-[375px] overflow-hidden rounded-xl border border-slate-300 shadow" : ""}>
                <SalesPageView
                  title={page.title}
                  offer={previewOffer}
                  design={page.design}
                  kind={page.kind}
                  privacyPolicyUrl={page.organization.privacyPolicyUrl}
                  sections={page.sections.filter((s) => s.enabled)}
                  productImageSrc={memberImageSrc}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
