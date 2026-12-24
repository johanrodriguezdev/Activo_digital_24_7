import type { CSSProperties, ReactNode } from "react";
import { ArrowDown, ArrowRight, CalendarClock, Check, CheckCircle2, ChevronDown, CircleAlert, Gift, PackageCheck, Quote, ShieldCheck, X } from "lucide-react";
import type { SalesPageKind, SectionType } from "@/generated/prisma/enums";
import { formatMoney } from "@/lib/format";
import { isSafeImageUrl, isSafeLink, NEXT_STEP_LINK, parseFaq, productImageId, videoEmbedUrl, type SectionContent } from "@/server/modules/sales-pages/content";
import { leadCheckboxClass, leadInputClass } from "@/lib/lead-form-style";
import { accentForeground, FONTS, readDesign, THEMES, WIDTHS, type PageDesign } from "@/server/modules/sales-pages/design";

/**
 * Render de una página de venta (vista previa y página pública). Todo el contenido es texto plano
 * renderizado por React: nunca se interpreta como HTML. Los enlaces solo se muestran si son seguros,
 * las imágenes solo por https (o imágenes subidas del producto, por la ruta que indique cada vista) y los
 * videos solo de YouTube (sin cookies) o Vimeo.
 *
 * La página se recorre como un embudo: cabecera con la marca, el paso del embudo y el botón principal;
 * portada que vende (o que capta, con el formulario a la vista); problema → solución → beneficios → cómo
 * funciona → qué recibes → precio → dudas → cierre; y botones intermedios que llevan al precio o al
 * formulario. Solo con datos reales: el precio, la garantía y los bonos salen de la oferta aprobada. No hay
 * reseñas, contadores, precios tachados ni cuentas atrás.
 *
 * Método PAS: agitación y mecanismo único tras el problema; la prueba social y la urgencia solo muestran el
 * texto que escribió una persona (sin estrellas, contadores ni relojes). La imagen sugerida de cada sección
 * (`imageBrief`, `imagePrompt`) es material de trabajo: este archivo nunca la lee.
 *
 * Upsell y downsell: páginas cortas con la decisión en un solo bloque («Sí, lo quiero» y, debajo, el rechazo
 * neutro «No, gracias» como enlace de texto). Sin barra fija de compra ni botones intermedios, para no presionar
 * más el «sí» que el «no». La antesala no afirma que hubo una compra: la app no lo sabe.
 */

export interface ViewSection {
  id: string;
  type: SectionType;
  content: SectionContent;
}

export interface FunnelStepView {
  label: string;
  current: boolean;
}

export interface SalesPageViewProps {
  title: string;
  offer: { price: string; currency: string; terms?: string | null; guarantee?: string | null; bonuses?: string[] } | null;
  sections: ViewSection[];
  design?: PageDesign;
  /** Tipo de página. Sin él se deduce: con formulario y sin precio, captación. */
  kind?: SalesPageKind;
  /** Nombre del negocio para la cabecera. Sin él no hay cabecera (p. ej. en el editor). */
  brand?: string | null;
  /** Pasos del embudo al que pertenece la página, para orientar al visitante. */
  funnelSteps?: FunnelStepView[] | null;
  /** Destino de un botón. Por defecto, el enlace escrito (y «#siguiente» sin destino en la vista previa). */
  resolveLink?: (section: ViewSection) => string | null;
  /** Formulario real de captación (página pública). Sin él se muestra una maqueta desactivada. */
  renderLeadForm?: (section: ViewSection) => ReactNode;
  /** Enlace a la política de privacidad para la maqueta del formulario. */
  privacyPolicyUrl?: string | null;
  /** Ruta de una imagen subida del producto («producto:<id>»). Sin ella, esas imágenes no se muestran. */
  productImageSrc?: (assetId: string) => string;
  /** Barra fija de compra en pantallas pequeñas (página pública y vista completa; no en el editor). */
  stickyCta?: boolean;
}

type Theme = (typeof THEMES)[keyof typeof THEMES];
type Link = (section: ViewSection) => string | null;
type Offer = SalesPageViewProps["offer"];

/** Fondo suave del color de acento (para iconos y portadas). */
const ACCENT_SOFT = "bg-[color-mix(in_oklab,var(--accent)_14%,transparent)]";
const HERO_GLOW = "bg-[radial-gradient(ellipse_at_top,color-mix(in_oklab,var(--accent)_16%,transparent),transparent_70%)]";
/** Sombra de tarjeta: casi plana, con un halo leve del color de acento. */
const CARD_SHADOW = "shadow-[0_1px_2px_rgb(0_0_0/0.04),0_8px_24px_-14px_color-mix(in_oklab,var(--accent)_45%,transparent)]";
const EYEBROW = "text-xs font-bold tracking-[0.14em] uppercase text-[var(--accent)]";

function Paragraphs({ text, className }: { text: string | null; className?: string }) {
  if (!text) return null;
  return (
    <>
      {text.split(/\n{2,}/).map((p, i) => (
        <p key={i} className={`whitespace-pre-line ${className ?? ""}`}>{p}</p>
      ))}
    </>
  );
}

const defaultLink = (section: ViewSection) => (section.content.ctaUrl === NEXT_STEP_LINK ? "#" : section.content.ctaUrl);

/** Dirección de la imagen de una sección: URL https tal cual o imagen del producto por su ruta. */
function imageSrc(value: string | null, productImageSrc?: (assetId: string) => string): string | null {
  if (!value) return null;
  const assetId = productImageId(value);
  if (assetId) return productImageSrc ? productImageSrc(assetId) : null;
  return isSafeImageUrl(value) ? value : null;
}

function SectionImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return (
    <>
      {/* Imagen elegida por el equipo (https o archivo del producto). No se usa next/image para no abrir el optimizador a dominios arbitrarios. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" className={className} />
    </>
  );
}

/** Destino seguro del botón de una sección, o null si no debe mostrarse. */
function ctaHref(section: ViewSection, resolveLink: Link): string | null {
  const { ctaLabel, ctaUrl } = section.content;
  if (!ctaLabel || !ctaUrl || !isSafeLink(ctaUrl)) return null;
  return resolveLink(section);
}

const externalProps = (href: string) => (/^https?:/i.test(href) ? { rel: "noopener noreferrer nofollow", target: "_blank" } : {});

function CtaButton({ section, resolveLink, inverse = false, wide = false }: { section: ViewSection; resolveLink: Link; inverse?: boolean; wide?: boolean }) {
  const href = ctaHref(section, resolveLink);
  if (!href) return null;
  const colors = inverse
    ? "bg-[var(--accent-fg)] text-[var(--accent)] focus-visible:outline-[var(--accent-fg)]"
    : "bg-[var(--accent)] text-[var(--accent-fg)] shadow-[0_10px_30px_-10px_var(--accent)] focus-visible:outline-[var(--accent)]";
  return (
    <a
      href={href}
      {...externalProps(href)}
      className={`group inline-flex items-center justify-center gap-2 rounded-lg px-8 py-4 text-center text-lg font-bold transition hover:-translate-y-0.5 hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 ${colors} ${wide ? "w-full" : "w-full @xl:w-auto"}`}
    >
      {section.content.ctaLabel}
      <ArrowRight aria-hidden className="size-5 transition group-hover:translate-x-0.5" />
    </a>
  );
}

/** Destino interno principal de la página: la tarjeta de precio o el formulario. */
interface Jump {
  href: string;
  label: string;
}

/** Botón secundario que lleva al precio o al formulario sin salir de la página. */
function JumpButton({ jump }: { jump: Jump }) {
  return (
    <a
      href={jump.href}
      className="group inline-flex w-full items-center justify-center gap-2 rounded-lg border-2 border-[var(--accent)] px-6 py-3 text-center font-bold text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] @xl:w-auto"
    >
      {jump.label}
      <ArrowDown aria-hidden className="size-4 transition group-hover:translate-y-0.5" />
    </a>
  );
}

/** «Título: descripción» → título en negrita. Solo si el título es corto, para no partir frases. */
function LeadText({ text }: { text: string }) {
  const match = /^([^:.!?\n]{2,40}):\s+([\s\S]+)$/.exec(text);
  if (!match) return <>{text}</>;
  return (
    <>
      <strong className="font-semibold">{match[1]}:</strong> {match[2]}
    </>
  );
}

function CheckIcon({ className = "" }: { className?: string }) {
  return (
    <span aria-hidden className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] ${className}`}>
      <Check className="size-3.5" strokeWidth={3} />
    </span>
  );
}

function Items({ items, theme }: { items: string[]; theme: Theme }) {
  if (!items.length) return null;
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3">
          <CheckIcon className="mt-0.5" />
          <span className={theme.muted}><LeadText text={item} /></span>
        </li>
      ))}
    </ul>
  );
}

/** Columnas de una cuadrícula según el número de elementos (sin filas cojas con 2 o 4 elementos). */
function columns(count: number): string {
  if (count === 2 || count === 4) return "@xl:grid-cols-2";
  return count >= 3 ? "@xl:grid-cols-2 @4xl:grid-cols-3" : "";
}

function Heading({ title, theme, center = true, eyebrow }: { title: string | null; theme: Theme; center?: boolean; eyebrow?: string }) {
  if (!title) return null;
  return (
    <div className={`flex flex-col gap-3 ${center ? "items-center text-center" : ""}`}>
      {eyebrow ? <span className={EYEBROW}>{eyebrow}</span> : <span aria-hidden className="h-1 w-12 rounded-full bg-[var(--accent)]" />}
      <h2 className={`text-balance text-3xl font-extrabold tracking-tight @xl:text-4xl ${theme.heading}`}>{title}</h2>
    </div>
  );
}

/** Datos de la oferta que acompañan al precio: solo los que existen en la oferta aprobada. */
function OfferPerks({ offer, theme, className = "" }: { offer: NonNullable<Offer>; theme: Theme; className?: string }) {
  const bonuses = offer.bonuses?.length ?? 0;
  if (!offer.guarantee && !bonuses) return null;
  return (
    <ul className={`flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium ${theme.muted} ${className}`}>
      {offer.guarantee ? <li className="flex items-center gap-1.5"><ShieldCheck aria-hidden className="size-4 text-[var(--accent)]" /> Con garantía</li> : null}
      {bonuses ? <li className="flex items-center gap-1.5"><Gift aria-hidden className="size-4 text-[var(--accent)]" /> {bonuses === 1 ? "Incluye 1 bono" : `Incluye ${bonuses} bonos`}</li> : null}
    </ul>
  );
}

export function LeadFormMock({ section, theme, privacyPolicyUrl }: { section: ViewSection; theme: Theme; privacyPolicyUrl?: string | null }) {
  const input = `${leadInputClass} ${theme.input}`;
  return (
    <div className="flex flex-col gap-4 text-left" aria-label="Vista previa del formulario">
      <div className="flex flex-col gap-1.5"><span className="text-sm font-medium">Nombre</span><input disabled placeholder="Tu nombre" className={input} /></div>
      <div className="flex flex-col gap-1.5"><span className="text-sm font-medium">Email</span><input disabled placeholder="tu@email.com" className={input} /></div>
      {section.content.askPhone ? <div className="flex flex-col gap-1.5"><span className="text-sm font-medium">Teléfono</span><input disabled className={input} /></div> : null}
      <label className={`flex items-start gap-3 text-sm leading-relaxed ${theme.muted}`}>
        <input type="checkbox" disabled className={leadCheckboxClass} /> Acepto el tratamiento de mis datos y que me contacten sobre esta propuesta
        {privacyPolicyUrl ? " (política de privacidad)" : ""}.
      </label>
      {section.content.marketingOptIn ? (
        <label className={`flex items-start gap-3 text-sm leading-relaxed ${theme.muted}`}><input type="checkbox" disabled className={leadCheckboxClass} /> Quiero recibir novedades por email (opcional).</label>
      ) : null}
      <span className="mt-1 inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-6 py-3.5 text-center text-base font-semibold text-[var(--accent-fg)] opacity-80">{section.content.ctaLabel ?? "Enviar"} <span aria-hidden>→</span></span>
      <p className={`text-xs ${theme.muted}`}>Vista previa: el formulario funciona en la página publicada.</p>
    </div>
  );
}

/** Antesala fija de la portada de upsell y downsell (no afirma que hubo compra). */
const COMPLEMENT_EYEBROW: Partial<Record<SalesPageKind, string>> = { UPSELL: "Antes de terminar", DOWNSELL: "Una opción más sencilla" };

const isComplementKind = (kind: SalesPageKind) => kind === "UPSELL" || kind === "DOWNSELL";

/** Datos de toda la página que necesitan varias secciones (la portada resume, el precio enumera…). */
interface PageContext {
  kind: SalesPageKind;
  offer: Offer;
  theme: Theme;
  resolveLink: Link;
  renderLeadForm?: SalesPageViewProps["renderLeadForm"];
  privacyPolicyUrl?: string | null;
  productImageSrc?: SalesPageViewProps["productImageSrc"];
  /** La página tiene sección de precio: la portada muestra el precio de la oferta. */
  showPrice: boolean;
  benefits: string[];
  features: string[];
  /** Formulario que la portada de captación muestra a la vista (y que no se repite más abajo). */
  heroForm: ViewSection | null;
  jump: Jump | null;
}

interface SectionProps {
  section: ViewSection;
  page: PageContext;
  /** Imagen a la derecha (las secciones de imagen con texto alternan el lado). */
  flip: boolean;
}

function LeadFormCard({ section, page, compact = false }: { section: ViewSection; page: PageContext; compact?: boolean }) {
  const { content } = section;
  const { theme } = page;
  return (
    <div id={`form-${section.id}`} className={`mx-auto flex w-full max-w-lg scroll-mt-24 flex-col gap-4 rounded-2xl border p-6 text-left shadow-xl ring-1 ring-[color-mix(in_oklab,var(--accent)_25%,transparent)] @xl:p-8 ${theme.card}`}>
      {content.title ? <h2 className={`font-extrabold tracking-tight ${compact ? "text-xl" : "text-2xl"} ${theme.heading}`}>{content.title}</h2> : null}
      <Paragraphs text={content.body} className={theme.muted} />
      {page.renderLeadForm ? page.renderLeadForm(section) : <LeadFormMock section={section} theme={theme} privacyPolicyUrl={page.privacyPolicyUrl} />}
    </div>
  );
}

function PriceTag({ offer, theme, size = "md" }: { offer: NonNullable<Offer>; theme: Theme; size?: "md" | "lg" }) {
  return <p className={`font-extrabold tracking-tight tabular-nums ${size === "lg" ? "text-5xl" : "text-3xl"} ${theme.heading}`}>{formatMoney(offer.price, offer.currency)}</p>;
}

function Hero({ section, page }: SectionProps) {
  const { content } = section;
  const { kind, offer, theme, resolveLink, productImageSrc, showPrice, benefits, features, heroForm, jump } = page;
  const image = imageSrc(content.mediaUrl, productImageSrc);
  const eyebrow = COMPLEMENT_EYEBROW[kind];
  const heading = content.title ? <h1 className={`text-balance text-4xl font-extrabold leading-[1.06] tracking-[-0.02em] @xl:text-5xl @4xl:text-6xl ${theme.heading}`}>{content.title}</h1> : null;
  const title = eyebrow && heading ? <div className="flex flex-col gap-3"><span className={EYEBROW}>{eyebrow}</span>{heading}</div> : heading;
  // En upsell y downsell el precio va solo junto a la decisión (sección de precio), no en la portada.
  const price = showPrice && offer && !isComplementKind(kind) ? <PriceTag offer={offer} theme={theme} /> : null;
  const perks = showPrice && offer ? <OfferPerks offer={offer} theme={theme} /> : null;
  const ownCta = ctaHref(section, resolveLink) ? <CtaButton section={section} resolveLink={resolveLink} /> : null;
  // Sin botón propio, la portada lleva al precio o al formulario: nunca se queda sin siguiente paso.
  const cta = ownCta ?? (jump && !heroForm ? <JumpButton jump={jump} /> : null);
  const quick = benefits.slice(0, 3);
  const bullets = quick.length ? (
    <ul className="flex flex-col gap-2.5">
      {quick.map((b, i) => (
        <li key={i} className={`flex gap-2.5 text-left ${theme.muted}`}><CheckIcon className="mt-0.5 size-5" /><span><LeadText text={b} /></span></li>
      ))}
    </ul>
  ) : null;

  if (kind === "THANK_YOU") {
    return (
      <div className="flex flex-col items-center gap-6 text-center">
        <span aria-hidden className="inline-flex size-20 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-[0_16px_40px_-16px_var(--accent)]">
          <CheckCircle2 className="size-10" strokeWidth={2.25} />
        </span>
        {title}
        <Paragraphs text={content.body} className={`max-w-2xl text-lg @xl:text-xl ${theme.muted}`} />
        {ownCta}
      </div>
    );
  }

  const text = (
    <div className="flex flex-col items-start gap-6 text-left">
      {title}
      <Paragraphs text={content.body} className={`text-lg @xl:text-xl ${theme.muted}`} />
      {bullets}
      {price || cta ? (
        <div className="flex w-full flex-col gap-4 @xl:flex-row @xl:items-center">
          {cta}
          {price}
        </div>
      ) : null}
      {perks}
    </div>
  );

  // Captación: el formulario va en la portada, a la vista sin desplazarse.
  if (heroForm) {
    return (
      <div className="grid items-center gap-10 @3xl:grid-cols-[1.1fr_1fr] @3xl:gap-14">
        <div className="flex flex-col gap-6">
          {image ? <SectionImage src={image} alt={content.title ?? ""} className="aspect-video w-full rounded-2xl object-cover shadow-lg" /> : null}
          {text}
        </div>
        <LeadFormCard section={heroForm} page={page} compact />
      </div>
    );
  }

  if (image) {
    return (
      <div className="grid items-center gap-10 @3xl:grid-cols-2 @3xl:gap-14">
        {text}
        <SectionImage src={image} alt={content.title ?? ""} className="aspect-square w-full rounded-3xl object-cover shadow-xl" />
      </div>
    );
  }

  // Sin imagen: resumen de la oferta («Lo que recibes») junto al titular, si hay qué enumerar.
  if (features.length && kind === "SALES") {
    return (
      <div className="grid items-center gap-10 @3xl:grid-cols-[1.2fr_1fr] @3xl:gap-14">
        {text}
        <aside className={`hidden flex-col gap-5 rounded-2xl @3xl:flex border p-6 @xl:p-8 ${CARD_SHADOW} ${theme.card}`} aria-label="Resumen de lo que recibes">
          <p className={`flex items-center gap-2 ${EYEBROW}`}><PackageCheck aria-hidden className="size-4" /> Lo que recibes</p>
          <Items items={features.slice(0, 5)} theme={theme} />
          {showPrice && offer ? (
            <div className="flex items-end justify-between gap-3 border-t border-current/10 pt-4">
              <span className={`text-sm ${theme.muted}`}>Precio</span>
              <PriceTag offer={offer} theme={theme} />
            </div>
          ) : null}
        </aside>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-6 text-center">
      {title}
      <Paragraphs text={content.body} className={`max-w-2xl text-lg @xl:text-xl ${theme.muted}`} />
      {bullets ? <div className="max-w-md">{bullets}</div> : null}
      {price}
      {cta}
      {perks}
    </div>
  );
}

function Problem({ section, page }: SectionProps) {
  const { content } = section;
  const { theme } = page;
  const cta = <CtaButton section={section} resolveLink={page.resolveLink} />;
  if (!content.items.length) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center gap-6 text-center">
        <Heading title={content.title} theme={theme} />
        <Paragraphs text={content.body} className={`text-lg leading-relaxed ${theme.muted}`} />
        {cta}
      </div>
    );
  }
  // Problema que el lector reconoce (izquierda) y la salida que propone el producto (debajo del titular).
  return (
    <div className="grid items-center gap-10 @3xl:grid-cols-2 @3xl:gap-14">
      <ul className={`flex flex-col gap-3 rounded-2xl border p-6 @xl:p-8 ${CARD_SHADOW} ${theme.card}`}>
        {content.items.map((item, i) => (
          <li key={i} className="flex gap-3">
            <span aria-hidden className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-rose-500/12 text-rose-500"><X className="size-3.5" strokeWidth={3} /></span>
            <span className={theme.muted}><LeadText text={item} /></span>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-5">
        <Heading title={content.title} theme={theme} center={false} />
        <Paragraphs text={content.body} className={`text-lg leading-relaxed ${theme.muted}`} />
        {cta}
      </div>
    </div>
  );
}

/** Agitación: el titular a la izquierda (al revés que el problema) y la lista en tarjeta, con el acento suave. */
function Agitation({ section, page }: SectionProps) {
  const { content } = section;
  const { theme } = page;
  const cta = ctaHref(section, page.resolveLink) ? <CtaButton section={section} resolveLink={page.resolveLink} /> : null;
  if (!content.items.length) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center gap-6 text-center">
        <Heading title={content.title} theme={theme} />
        <Paragraphs text={content.body} className={`text-lg leading-relaxed ${theme.muted}`} />
        {cta}
      </div>
    );
  }
  return (
    <div className="grid items-center gap-10 @3xl:grid-cols-2 @3xl:gap-14">
      <div className="flex flex-col gap-5">
        <Heading title={content.title} theme={theme} center={false} />
        <Paragraphs text={content.body} className={`text-lg leading-relaxed ${theme.muted}`} />
        {cta ? <div className="hidden @3xl:block">{cta}</div> : null}
      </div>
      <ul className={`flex flex-col gap-3 rounded-2xl border p-6 @xl:p-8 ${CARD_SHADOW} ${theme.card}`}>
        {content.items.map((item, i) => (
          <li key={i} className="flex gap-3">
            <span aria-hidden className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[var(--accent)] ${ACCENT_SOFT}`}>
              <CircleAlert className="size-3.5" strokeWidth={2.5} />
            </span>
            <span className={theme.muted}><LeadText text={item} /></span>
          </li>
        ))}
      </ul>
      {cta ? <div className="@3xl:hidden">{cta}</div> : null}
    </div>
  );
}

/** Mecanismo único: su nombre como titular, el porqué y los pilares numerados en tarjetas. */
function Mechanism({ section, page }: SectionProps) {
  const { content } = section;
  const { theme } = page;
  return (
    <div className="flex flex-col items-center gap-8">
      <Heading title={content.title} theme={theme} eyebrow="Cómo funciona" />
      <Paragraphs text={content.body} className={`max-w-2xl text-center text-lg leading-relaxed ${theme.muted}`} />
      {content.items.length ? (
        <ol className={`grid w-full gap-4 ${columns(content.items.length)}`}>
          {content.items.map((item, i) => (
            <li key={i} className={`flex flex-col gap-3 rounded-2xl border p-5 @xl:p-6 ${CARD_SHADOW} ${theme.card}`}>
              <span aria-hidden className={`inline-flex size-11 items-center justify-center rounded-xl text-lg font-extrabold tabular-nums text-[var(--accent)] ${ACCENT_SOFT}`}>{i + 1}</span>
              <span className={theme.muted}><LeadText text={item} /></span>
            </li>
          ))}
        </ol>
      ) : null}
      <CtaButton section={section} resolveLink={page.resolveLink} />
    </div>
  );
}

/** Prueba social: citas reales «Cita | Autor» escritas por una persona. Sin estrellas, contadores ni fotos generadas. */
function SocialProof({ section, page }: SectionProps) {
  const { content } = section;
  const { theme } = page;
  const quotes = parseFaq(content.items);
  return (
    <div className="flex flex-col items-center gap-8">
      <Heading title={content.title} theme={theme} />
      <Paragraphs text={content.body} className={`max-w-2xl text-center ${theme.muted}`} />
      {quotes.length ? (
        <ul className={`grid w-full gap-4 ${columns(quotes.length)}`}>
          {quotes.map((q, i) => (
            <li key={i}>
              <figure className={`flex h-full flex-col gap-4 rounded-2xl border p-6 ${CARD_SHADOW} ${theme.card}`}>
                <Quote aria-hidden className="size-6 text-[var(--accent)]" />
                <blockquote className={`flex-1 whitespace-pre-line text-lg leading-relaxed ${theme.heading}`}>{q.question}</blockquote>
                {q.answer ? <figcaption className={`text-sm font-semibold ${theme.muted}`}>— {q.answer}</figcaption> : null}
              </figure>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Urgencia real (fecha de cierre, cupos, stock o bono limitado) escrita por una persona. Sin cuenta atrás ni JavaScript. */
function Urgency({ section, page }: SectionProps) {
  const { content } = section;
  const { theme, resolveLink } = page;
  return (
    <div className={`mx-auto flex max-w-3xl flex-col items-center gap-5 rounded-2xl border-2 p-6 text-center @xl:flex-row @xl:items-start @xl:gap-6 @xl:p-8 @xl:text-left ${theme.card} border-[var(--accent)]!`}>
      <span aria-hidden className={`inline-flex size-14 shrink-0 items-center justify-center rounded-full text-[var(--accent)] ${ACCENT_SOFT}`}>
        <CalendarClock className="size-7" />
      </span>
      <div className="flex w-full flex-col gap-3">
        {content.title ? <h2 className={`text-balance text-2xl font-extrabold tracking-tight @xl:text-3xl ${theme.heading}`}>{content.title}</h2> : null}
        <Paragraphs text={content.body} className={`text-lg leading-relaxed ${theme.muted}`} />
        {ctaHref(section, resolveLink) ? <div className="mt-2"><CtaButton section={section} resolveLink={resolveLink} /></div> : null}
      </div>
    </div>
  );
}

function Pricing({ section, page }: SectionProps) {
  const { content } = section;
  const { offer, theme, resolveLink, features, kind } = page;
  const complement = isComplementKind(kind);
  // Upsell y downsell: caja compacta (lo que incluye ya va justo encima, en «Qué incluye»).
  const included = complement ? [] : content.items.length ? content.items : features;
  const bonuses = complement ? [] : (offer?.bonuses ?? []);
  const missingPrice = complement
    ? <p className="text-sm font-medium text-amber-700">Precio pendiente de aprobación</p>
    : <p className="text-sm text-amber-600">Sin oferta aprobada: el precio se mostrará cuando se vincule una.</p>;
  const priceBox = (
    <div className="flex flex-col items-center gap-4 text-center">
      {offer ? <PriceTag offer={offer} theme={theme} size="lg" /> : missingPrice}
      <CtaButton section={section} resolveLink={resolveLink} wide />
      {offer?.guarantee ? <p className={`flex items-start gap-2 text-left text-sm ${theme.muted}`}><ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" /> {offer.guarantee}</p> : null}
    </div>
  );
  const head = (
    <>
      {content.title ? <h2 className={`text-2xl font-extrabold tracking-tight @xl:text-3xl ${theme.heading}`}>{content.title}</h2> : null}
      <Paragraphs text={content.body} className={theme.muted} />
    </>
  );

  if (!included.length && !bonuses.length) {
    return (
      <div id="comprar" className={`mx-auto flex w-full max-w-lg scroll-mt-24 flex-col items-center gap-5 rounded-2xl border p-8 text-center shadow-xl ring-2 ring-[var(--accent)] @xl:p-10 ${theme.card}`}>
        {head}
        {priceBox}
      </div>
    );
  }

  // Oferta completa: todo lo que se recibe a un lado y el precio con el botón al otro.
  return (
    <div id="comprar" className={`mx-auto grid w-full max-w-4xl scroll-mt-24 overflow-hidden rounded-2xl border shadow-xl ring-2 ring-[var(--accent)] @3xl:grid-cols-[1.3fr_1fr] ${theme.card}`}>
      <div className="flex flex-col gap-5 p-6 @xl:p-10">
        <span className={EYEBROW}>Todo lo que recibes</span>
        <div className="flex flex-col gap-2">{head}</div>
        <Items items={included} theme={theme} />
        {bonuses.length ? (
          <ul className="flex flex-col gap-2.5 border-t border-current/10 pt-4">
            {bonuses.map((bonus, i) => (
              <li key={i} className={`flex items-start gap-3 ${theme.muted}`}>
                <span aria-hidden className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[var(--accent)] ${ACCENT_SOFT}`}><Gift className="size-3.5" /></span>
                <span><strong className={`font-semibold ${theme.heading}`}>Bono:</strong> {bonus}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className={`flex flex-col justify-center gap-4 border-t p-6 @3xl:border-t-0 @3xl:border-l @xl:p-10 border-current/10 ${ACCENT_SOFT}`}>
        {priceBox}
      </div>
    </div>
  );
}

function Section(props: SectionProps) {
  const { section, page, flip } = props;
  const { theme, resolveLink, offer, productImageSrc, kind } = page;
  const { type, content } = section;
  const heading = <Heading title={content.title} theme={theme} />;
  const cta = <CtaButton section={section} resolveLink={resolveLink} />;
  switch (type) {
    case "HERO":
      return <Hero {...props} />;
    case "VALUE_PROPOSITION":
      return <Problem {...props} />;
    case "AGITATION":
      return <Agitation {...props} />;
    case "MECHANISM":
      return <Mechanism {...props} />;
    case "SOCIAL_PROOF":
      return <SocialProof {...props} />;
    case "URGENCY":
      return <Urgency {...props} />;
    case "BENEFITS":
      return (
        <div className="flex flex-col items-center gap-8">
          {heading}
          <Paragraphs text={content.body} className={`max-w-2xl text-center text-lg ${theme.muted}`} />
          <ul className={`grid w-full gap-4 ${columns(content.items.length)}`}>
            {content.items.map((item, i) => (
              <li key={i} className={`flex gap-4 rounded-2xl border p-5 ${CARD_SHADOW} ${theme.card}`}>
                <span aria-hidden className={`inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-[var(--accent)] ${ACCENT_SOFT}`}>
                  <Check className="size-5" strokeWidth={3} />
                </span>
                <span className={`self-center ${theme.muted}`}><LeadText text={item} /></span>
              </li>
            ))}
          </ul>
          {cta}
        </div>
      );
    case "FEATURES":
      return (
        <div className="flex flex-col items-center gap-8">
          {heading}
          <Paragraphs text={content.body} className={`max-w-2xl text-center ${theme.muted}`} />
          {content.items.length ? (
            <ul className={`grid w-full gap-x-8 gap-y-4 rounded-2xl border p-6 ${CARD_SHADOW} @xl:grid-cols-2 @xl:p-8 ${theme.card}`}>
              {content.items.map((item, i) => (
                <li key={i} className="flex gap-3">
                  <CheckIcon className="mt-0.5" />
                  <span className={theme.muted}><LeadText text={item} /></span>
                </li>
              ))}
            </ul>
          ) : null}
          {cta}
        </div>
      );
    case "STEPS":
      if (kind === "THANK_YOU") {
        // Próximos pasos tras registrarse o comprar: línea de tiempo vertical, fácil de seguir.
        return (
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-8">
            {heading}
            <Paragraphs text={content.body} className={`text-center ${theme.muted}`} />
            <ol className="flex flex-col">
              {content.items.map((item, i) => (
                <li key={i} className="relative flex gap-4 pb-8 last:pb-0">
                  {i < content.items.length - 1 ? <span aria-hidden className="absolute top-11 bottom-1 left-[1.375rem] w-0.5 bg-[color-mix(in_oklab,var(--accent)_25%,transparent)]" /> : null}
                  <span className="relative z-10 inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-lg font-extrabold text-[var(--accent-fg)]">{i + 1}</span>
                  <span className={`self-center text-lg font-medium ${theme.heading}`}><LeadText text={item} /></span>
                </li>
              ))}
            </ol>
            {cta}
          </div>
        );
      }
      return (
        <div className="flex flex-col items-center gap-8">
          {heading}
          <Paragraphs text={content.body} className={`max-w-2xl text-center ${theme.muted}`} />
          <ol className={`grid w-full gap-6 ${columns(content.items.length)}`}>
            {content.items.map((item, i) => (
              <li key={i} className="relative flex flex-col items-center gap-3 text-center">
                {i > 0 && content.items.length === 3 ? <span aria-hidden className="absolute top-7 right-1/2 hidden h-0.5 w-full -translate-y-1/2 bg-[color-mix(in_oklab,var(--accent)_25%,transparent)] @4xl:block" /> : null}
                <span className="relative z-10 inline-flex size-14 items-center justify-center rounded-full bg-[var(--accent)] text-2xl font-extrabold text-[var(--accent-fg)] shadow-[0_10px_30px_-12px_var(--accent)]">{i + 1}</span>
                <span className={`font-medium ${theme.heading}`}><LeadText text={item} /></span>
              </li>
            ))}
          </ol>
          {cta}
        </div>
      );
    case "FAQ":
      return (
        <div className="grid w-full gap-8 @3xl:grid-cols-[1fr_1.6fr] @3xl:gap-12">
          <div className="flex flex-col gap-4">
            <Heading title={content.title} theme={theme} center={false} eyebrow="Antes de decidir" />
            <Paragraphs text={content.body} className={theme.muted} />
          </div>
          <div className="flex flex-col gap-3">
            {parseFaq(content.items).map((f, i) => (
              <details key={i} className={`group rounded-xl border px-5 py-4 ${CARD_SHADOW} ${theme.card}`}>
                <summary className={`flex cursor-pointer list-none items-center justify-between gap-4 font-semibold [&::-webkit-details-marker]:hidden ${theme.heading}`}>
                  {f.question}
                  <ChevronDown aria-hidden className="size-5 shrink-0 text-[var(--accent)] transition group-open:rotate-180" />
                </summary>
                <p className={`mt-3 whitespace-pre-line ${theme.muted}`}>{f.answer}</p>
              </details>
            ))}
          </div>
        </div>
      );
    case "PRICING":
      return <Pricing {...props} />;
    case "GUARANTEE":
      return (
        <div id="garantia" className={`mx-auto flex max-w-3xl flex-col items-center gap-6 rounded-2xl border p-8 text-center @xl:flex-row @xl:text-left ${CARD_SHADOW} ${theme.card}`}>
          <span aria-hidden className={`inline-flex size-20 shrink-0 items-center justify-center rounded-full text-[var(--accent)] ${ACCENT_SOFT}`}>
            <ShieldCheck className="size-10" />
          </span>
          <div className="flex flex-col gap-2">
            {content.title ? <h2 className={`text-2xl font-extrabold tracking-tight ${theme.heading}`}>{content.title}</h2> : null}
            {offer?.guarantee ? <p className={`whitespace-pre-line text-lg font-medium ${theme.heading}`}>{offer.guarantee}</p> : null}
            <Paragraphs text={content.body} className={theme.muted} />
          </div>
        </div>
      );
    case "BONUSES":
      return (
        <div className="flex flex-col items-center gap-8">
          <Heading title={content.title} theme={theme} eyebrow="Incluido en la oferta" />
          <Paragraphs text={content.body} className={`max-w-2xl text-center ${theme.muted}`} />
          {offer?.bonuses?.length ? (
            <ul className="grid w-full gap-4 @xl:grid-cols-2">
              {offer.bonuses.map((bonus, i) => (
                <li key={i} className={`flex items-center gap-4 rounded-2xl border p-5 ${CARD_SHADOW} ${theme.card}`}>
                  <span aria-hidden className={`inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-[var(--accent)] ${ACCENT_SOFT}`}><Gift className="size-5" /></span>
                  <span className={`font-medium ${theme.heading}`}>{bonus}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      );
    case "TERMS":
      return (
        <div className="mx-auto flex max-w-3xl flex-col gap-2 text-sm">
          {content.title ? <h2 className={`text-lg font-bold ${theme.heading}`}>{content.title}</h2> : null}
          <Paragraphs text={content.body} className={theme.muted} />
          {offer?.terms ? <Paragraphs text={offer.terms} className={theme.muted} /> : null}
        </div>
      );
    case "IMAGE": {
      const image = imageSrc(content.mediaUrl, productImageSrc);
      if (!image) return null;
      // Con texto: imagen y texto en dos columnas, alternando el lado. Sin texto: imagen a todo el ancho.
      if (content.body) {
        return (
          <div className="grid items-center gap-8 @3xl:grid-cols-2 @3xl:gap-12">
            <SectionImage src={image} alt={content.title ?? ""} className={`aspect-[4/3] w-full rounded-3xl object-cover shadow-lg ${flip ? "@3xl:order-2" : ""}`} />
            <div className="flex flex-col gap-4">
              <Heading title={content.title} theme={theme} center={false} />
              <Paragraphs text={content.body} className={`text-lg leading-relaxed ${theme.muted}`} />
            </div>
          </div>
        );
      }
      return (
        <figure className="flex flex-col gap-6">
          {heading}
          <SectionImage src={image} alt={content.title ?? ""} className="w-full rounded-3xl shadow-lg" />
        </figure>
      );
    }
    case "VIDEO": {
      const src = content.mediaUrl ? videoEmbedUrl(content.mediaUrl) : null;
      if (!src) return null;
      return (
        <div className="flex flex-col gap-6">
          {heading}
          <div className="aspect-video w-full overflow-hidden rounded-3xl bg-black shadow-lg">
            <iframe
              src={src}
              title={content.title ?? "Video"}
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              allow="encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              className="h-full w-full"
            />
          </div>
          <Paragraphs text={content.body} className={`text-center ${theme.muted}`} />
        </div>
      );
    }
    case "LEAD_FORM":
      return <LeadFormCard section={section} page={page} />;
    case "DECLINE": {
      // Rechazo neutro: enlace de texto (no botón), del color atenuado del tema, en la misma franja que el precio.
      // Mismo destino que los botones (en la página pública, la ruta que lleva al siguiente paso).
      const href = ctaHref(section, resolveLink);
      if (!href) return null;
      return (
        <div className="flex justify-center">
          <a
            href={href}
            className={`inline-flex min-h-11 items-center justify-center rounded-md px-4 text-base underline decoration-current/40 underline-offset-4 transition hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current ${theme.muted}`}
          >
            {content.ctaLabel || "No, gracias"}
          </a>
        </div>
      );
    }
    case "CTA":
      // Franja del color de acento: el texto usa el color legible calculado para ese acento. Recuerda el precio.
      return (
        <div className="flex flex-col items-center gap-5 text-center text-[var(--accent-fg)]">
          {content.title ? <h2 className="text-balance text-3xl font-extrabold tracking-tight @xl:text-4xl">{content.title}</h2> : null}
          <Paragraphs text={content.body} className="max-w-2xl text-lg opacity-90" />
          <CtaButton section={section} resolveLink={resolveLink} inverse />
          {page.showPrice && offer ? (
            <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm font-medium opacity-90">
              <span className="tabular-nums">{formatMoney(offer.price, offer.currency)}</span>
              {offer.guarantee ? <span className="flex items-center gap-1.5"><ShieldCheck aria-hidden className="size-4" /> Con garantía</span> : null}
              {offer.bonuses?.length ? <span className="flex items-center gap-1.5"><Gift aria-hidden className="size-4" /> {offer.bonuses.length === 1 ? "Incluye 1 bono" : `Incluye ${offer.bonuses.length} bonos`}</span> : null}
            </p>
          ) : null}
        </div>
      );
    default:
      return (
        <div className="flex flex-col gap-6">
          {heading}
          <Paragraphs text={content.body} className={theme.muted} />
          <Items items={content.items} theme={theme} />
          {cta}
        </div>
      );
  }
}

type Tone = "hero" | "plain" | "band" | "accent";

/** ¿La sección muestra algo? Una imagen o un video sin dirección válida no deja una franja vacía. */
function isVisible(section: ViewSection, productImageSrc?: SalesPageViewProps["productImageSrc"]): boolean {
  if (section.type === "IMAGE") return Boolean(imageSrc(section.content.mediaUrl, productImageSrc));
  if (section.type === "VIDEO") return Boolean(section.content.mediaUrl && videoEmbedUrl(section.content.mediaUrl));
  return true;
}

/** Secciones tras las que puede ir un botón intermedio al precio o al formulario. */
const JUMP_AFTER: readonly SectionType[] = ["VALUE_PROPOSITION", "AGITATION", "MECHANISM", "BENEFITS", "FEATURES", "STEPS", "IMAGE", "VIDEO", "SOCIAL_PROOF", "BONUSES", "FAQ"];
/** Secciones que ya llevan a la acción: no necesitan un botón intermedio justo antes ni justo después. */
const ACTION_TYPES: readonly SectionType[] = ["HERO", "PRICING", "LEAD_FORM", "CTA", "URGENCY", "DECLINE"];

/**
 * Fondo de cada franja (alternando, salvo portada y llamada final), lado de cada imagen con texto y dónde
 * va un botón intermedio: tras dos secciones sin acción, o al final si la página no cierra con una acción,
 * para que siempre haya un siguiente paso a mano.
 */
function layout(sections: ViewSection[], hasJump: boolean, resolveLink: Link): { section: ViewSection; tone: Tone; flip: boolean; jump: boolean }[] {
  let bands = 0;
  let images = 0;
  let sinceAction = 0;
  let previous: Tone = "plain";
  return sections.map((section, i) => {
    const flip = section.type === "IMAGE" && Boolean(section.content.body) && images++ % 2 === 1;
    // El rechazo comparte la franja de la sección anterior (el precio): las dos opciones son una sola decisión.
    const tone: Tone = section.type === "DECLINE" ? previous : section.type === "HERO" ? "hero" : section.type === "CTA" ? "accent" : bands++ % 2 === 0 ? "band" : "plain";
    previous = tone;
    const acts = ACTION_TYPES.includes(section.type) || ctaHref(section, resolveLink) !== null;
    sinceAction = acts ? 0 : sinceAction + 1;
    const next = sections[i + 1];
    const jump = hasJump && !acts && JUMP_AFTER.includes(section.type) && (sinceAction >= 2 || !next) && !(next && ACTION_TYPES.includes(next.type));
    if (jump) sinceAction = 0;
    return { section, tone, flip, jump };
  });
}

/** Relleno vertical de cada franja. El precio y el rechazo que lo sigue quedan juntos (12–16 px entre ellos). */
function sectionPadding(type: SectionType, tone: Tone, beforeDecline: boolean): string {
  if (type === "DECLINE") return "pt-3 pb-12 @3xl/pagina:pt-4 @3xl/pagina:pb-20";
  if (beforeDecline) return "pt-12 pb-0 @3xl/pagina:pt-20";
  return tone === "hero" ? "py-12 @3xl/pagina:py-24" : "py-12 @3xl/pagina:py-20";
}

const TONE_CLASS: Record<Tone, (theme: Theme) => string> = {
  hero: () => HERO_GLOW,
  plain: () => "",
  band: (theme) => theme.band,
  accent: () => "bg-[var(--accent)]",
};

/** Cabecera fija: marca, paso del embudo y acceso directo al precio o al formulario. */
function TopBar({ brand, steps, jump, theme, width, offer, showPrice }: { brand: string; steps: FunnelStepView[] | null; jump: Jump | null; theme: Theme; width: string; offer: Offer; showPrice: boolean }) {
  const current = steps ? steps.findIndex((s) => s.current) : -1;
  return (
    <header className={`sticky top-0 z-30 border-b backdrop-blur ${theme.bar}`}>
      <div className={`mx-auto flex ${width} items-center justify-between gap-4 px-4 py-3`}>
        <p className={`truncate font-extrabold tracking-tight ${theme.heading}`}>{brand}</p>
        {steps && steps.length > 1 ? (
          <ol className="hidden items-center gap-2 text-xs font-semibold @3xl/pagina:flex" aria-label="Pasos">
            {steps.map((step, i) => (
              <li key={i} aria-current={step.current ? "step" : undefined} className="flex items-center gap-2">
                {i > 0 ? <span aria-hidden className="h-px w-6 bg-current opacity-20" /> : null}
                <span className={`inline-flex size-5 items-center justify-center rounded-full text-[0.65rem] ${i < current ? "bg-[var(--accent)] text-[var(--accent-fg)]" : step.current ? "bg-[var(--accent)] text-[var(--accent-fg)] ring-4 ring-[color-mix(in_oklab,var(--accent)_20%,transparent)]" : `ring-1 ring-current/25 ${theme.muted}`}`}>
                  {i < current ? <Check className="size-3" strokeWidth={3} aria-hidden /> : i + 1}
                </span>
                <span className={step.current ? theme.heading : theme.muted}>{step.label}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {steps && steps.length > 1 && current >= 0 ? <span className={`text-xs font-semibold @3xl/pagina:hidden ${theme.muted}`}>Paso {current + 1} de {steps.length}</span> : null}
        {jump ? (
          <a href={jump.href} className="hidden shrink-0 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--accent-fg)] transition hover:opacity-90 @3xl/pagina:inline-flex">
            {jump.label}
            {showPrice && offer ? <span className="tabular-nums opacity-80">· {formatMoney(offer.price, offer.currency)}</span> : null}
          </a>
        ) : null}
      </div>
    </header>
  );
}

function StickyBar({ theme, offer, children }: { theme: Theme; offer: Offer; children: ReactNode }) {
  return (
    <div className={`sticky bottom-0 z-20 border-t px-4 py-3 shadow-[0_-8px_24px_-12px_rgb(0_0_0/0.25)] backdrop-blur @3xl/pagina:hidden ${theme.bar}`}>
      <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
        {offer ? <p className={`text-lg font-extrabold tabular-nums ${theme.heading}`}>{formatMoney(offer.price, offer.currency)}</p> : null}
        {children}
      </div>
    </div>
  );
}

const BAR_BUTTON = "inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-3 text-center font-bold text-[var(--accent-fg)]";

function StickyBuyBar({ pricing, offer, theme, resolveLink }: { pricing: ViewSection; offer: Offer; theme: Theme; resolveLink: Link }) {
  const href = ctaHref(pricing, resolveLink);
  if (!href) return null;
  return (
    <StickyBar theme={theme} offer={offer}>
      <a href={href} {...externalProps(href)} className={BAR_BUTTON}>
        {pricing.content.ctaLabel}
        <ArrowRight aria-hidden className="size-4" />
      </a>
    </StickyBar>
  );
}

/** Tipo de página deducido cuando la vista no lo recibe. */
function inferKind(sections: ViewSection[]): SalesPageKind {
  if (sections.some((s) => s.type === "PRICING")) return "SALES";
  return sections.some((s) => s.type === "LEAD_FORM") ? "OPTIN" : "SALES";
}

export function SalesPageView({ offer, sections, design, kind, brand, funnelSteps, resolveLink = defaultLink, renderLeadForm, privacyPolicyUrl, productImageSrc, stickyCta = false }: SalesPageViewProps) {
  const d = design ?? readDesign({});
  const theme = THEMES[d.theme];
  const style = { "--accent": d.accent, "--accent-fg": accentForeground(d.accent) } as CSSProperties;
  const visible = sections.filter((s) => isVisible(s, productImageSrc));
  const pageKind = kind ?? inferKind(visible);
  const pricing = visible.find((s) => s.type === "PRICING");
  const form = visible.find((s) => s.type === "LEAD_FORM") ?? null;
  const hero = visible.find((s) => s.type === "HERO");
  // En captación, el primer formulario sube a la portada para estar a la vista sin desplazarse.
  const heroForm = pageKind === "OPTIN" && hero && form ? form : null;
  const complement = isComplementKind(pageKind);
  // Upsell y downsell: sin accesos directos al precio (la página es corta y la decisión va en un solo bloque).
  const jump: Jump | null = complement ? null : pricing && ctaHref(pricing, resolveLink)
    ? { href: "#comprar", label: pricing.content.ctaLabel ?? "Ver precio" }
    : form ? { href: `#form-${form.id}`, label: form.content.ctaLabel ?? "Quiero recibirlo" } : null;
  const page: PageContext = {
    kind: pageKind,
    offer,
    theme,
    resolveLink,
    renderLeadForm,
    privacyPolicyUrl,
    productImageSrc,
    showPrice: Boolean(pricing),
    benefits: visible.find((s) => s.type === "BENEFITS")?.content.items ?? [],
    features: visible.find((s) => s.type === "FEATURES")?.content.items ?? [],
    heroForm,
    jump,
  };
  const rendered = heroForm ? visible.filter((s) => s.id !== heroForm.id) : visible;
  const width = WIDTHS[d.width].className;
  return (
    <div style={style} className={`@container/pagina ${theme.page} ${FONTS[d.font].className}`}>
      {brand ? <TopBar brand={brand} steps={funnelSteps ?? null} jump={pageKind === "THANK_YOU" ? null : jump} theme={theme} width={width} offer={offer} showPrice={Boolean(pricing)} /> : null}
      {layout(rendered, Boolean(jump) && pageKind !== "THANK_YOU", resolveLink).map(({ section, tone, flip, jump: withJump }, i, all) => (
        <div key={section.id} className={TONE_CLASS[tone](theme)}>
          <section className={`@container mx-auto ${width} px-4 ${sectionPadding(section.type, tone, all[i + 1]?.section.type === "DECLINE")}`}>
            <Section section={section} page={page} flip={flip} />
            {withJump && jump ? <div className="mt-10 flex justify-center"><JumpButton jump={jump} /></div> : null}
          </section>
        </div>
      ))}
      {stickyCta && pricing && !complement ? <StickyBuyBar pricing={pricing} offer={offer} theme={theme} resolveLink={resolveLink} /> : null}
      {stickyCta && !pricing && form && pageKind === "OPTIN" ? (
        <StickyBar theme={theme} offer={null}>
          <a href={`#form-${form.id}`} className={BAR_BUTTON}>{form.content.ctaLabel ?? "Quiero recibirlo"} <ArrowDown aria-hidden className="size-4" /></a>
        </StickyBar>
      ) : null}
    </div>
  );
}
