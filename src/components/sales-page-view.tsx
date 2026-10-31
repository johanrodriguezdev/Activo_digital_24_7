import type { CSSProperties, ReactNode } from "react";
import { ArrowRight, Check, ChevronDown, Gift, ShieldCheck } from "lucide-react";
import type { SectionType } from "@/generated/prisma/enums";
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
 * El diseño sigue el patrón de las páginas de producto de respuesta directa (franjas alternas, portada
 * con imagen y precio, tarjetas de beneficios, pasos numerados, precio destacado, garantía, preguntas en
 * acordeón y barra fija de compra en el móvil), pero solo con datos reales: el precio, la garantía y los
 * bonos salen de la oferta aprobada. No hay reseñas, contadores, precios tachados ni cuentas atrás.
 */

export interface ViewSection {
  id: string;
  type: SectionType;
  content: SectionContent;
}

export interface SalesPageViewProps {
  title: string;
  offer: { price: string; currency: string; terms?: string | null; guarantee?: string | null; bonuses?: string[] } | null;
  sections: ViewSection[];
  design?: PageDesign;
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

/** Fondo suave del color de acento (para iconos y portadas). */
const ACCENT_SOFT = "bg-[color-mix(in_oklab,var(--accent)_14%,transparent)]";
const HERO_GLOW = "bg-[radial-gradient(ellipse_at_top,color-mix(in_oklab,var(--accent)_16%,transparent),transparent_70%)]";
/** Sombra de tarjeta: casi plana, con un halo leve del color de acento. */
const CARD_SHADOW = "shadow-[0_1px_2px_rgb(0_0_0/0.04),0_8px_24px_-14px_color-mix(in_oklab,var(--accent)_45%,transparent)]";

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

function CtaButton({ section, resolveLink, inverse = false, wide = false }: { section: ViewSection; resolveLink: Link; inverse?: boolean; wide?: boolean }) {
  const href = ctaHref(section, resolveLink);
  if (!href) return null;
  const external = /^https?:/i.test(href);
  const colors = inverse
    ? "bg-[var(--accent-fg)] text-[var(--accent)] focus-visible:outline-[var(--accent-fg)]"
    : "bg-[var(--accent)] text-[var(--accent-fg)] shadow-[0_10px_30px_-10px_var(--accent)] focus-visible:outline-[var(--accent)]";
  return (
    <a
      href={href}
      {...(external ? { rel: "noopener noreferrer nofollow", target: "_blank" } : {})}
      className={`group inline-flex items-center justify-center gap-2 rounded-xl px-8 py-4 text-center text-lg font-bold transition hover:-translate-y-0.5 hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 ${colors} ${wide ? "w-full" : "w-full @xl:w-auto"}`}
    >
      {section.content.ctaLabel}
      <ArrowRight aria-hidden className="size-5 transition group-hover:translate-x-0.5" />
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

function Heading({ title, theme, center = true }: { title: string | null; theme: Theme; center?: boolean }) {
  if (!title) return null;
  return (
    <div className={`flex flex-col gap-3 ${center ? "items-center text-center" : ""}`}>
      <span aria-hidden className="h-1 w-12 rounded-full bg-[var(--accent)]" />
      <h2 className={`text-balance text-3xl font-extrabold tracking-tight @xl:text-4xl ${theme.heading}`}>{title}</h2>
    </div>
  );
}

/** Datos de la oferta que acompañan al precio: solo los que existen en la oferta aprobada. */
function OfferPerks({ offer, theme }: { offer: NonNullable<SalesPageViewProps["offer"]>; theme: Theme }) {
  const bonuses = offer.bonuses?.length ?? 0;
  if (!offer.guarantee && !bonuses) return null;
  return (
    <ul className={`flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium ${theme.muted}`}>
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

interface SectionProps {
  section: ViewSection;
  offer: SalesPageViewProps["offer"];
  theme: Theme;
  resolveLink: Link;
  renderLeadForm?: SalesPageViewProps["renderLeadForm"];
  privacyPolicyUrl?: string | null;
  productImageSrc?: SalesPageViewProps["productImageSrc"];
  /** La página tiene sección de precio: la portada muestra el precio de la oferta. */
  showPrice: boolean;
  /** Imagen a la derecha (las secciones de imagen con texto alternan el lado). */
  flip: boolean;
}

function Hero({ section, offer, theme, resolveLink, productImageSrc, showPrice }: SectionProps) {
  const { content } = section;
  const image = imageSrc(content.mediaUrl, productImageSrc);
  const title = content.title ? <h1 className={`text-balance text-4xl font-extrabold leading-[1.08] tracking-[-0.02em] @xl:text-5xl @4xl:text-6xl ${theme.heading}`}>{content.title}</h1> : null;
  const price = showPrice && offer ? <p className={`text-3xl font-extrabold ${theme.heading}`}>{formatMoney(offer.price, offer.currency)}</p> : null;
  const perks = showPrice && offer ? <OfferPerks offer={offer} theme={theme} /> : null;
  if (image) {
    return (
      <div className="grid items-center gap-8 @3xl:grid-cols-2 @3xl:gap-12">
        <SectionImage src={image} alt={content.title ?? ""} className="aspect-square w-full rounded-3xl object-cover shadow-xl" />
        <div className="flex flex-col items-start gap-5 text-left">
          {title}
          {price}
          <Paragraphs text={content.body} className={`text-lg ${theme.muted}`} />
          <CtaButton section={section} resolveLink={resolveLink} />
          {perks}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-6 text-center">
      {title}
      <Paragraphs text={content.body} className={`max-w-2xl text-lg @xl:text-xl ${theme.muted}`} />
      {price}
      <CtaButton section={section} resolveLink={resolveLink} />
      {perks}
    </div>
  );
}

function Section(props: SectionProps) {
  const { section, offer, theme, resolveLink, renderLeadForm, privacyPolicyUrl, productImageSrc, flip } = props;
  const { type, content } = section;
  const heading = <Heading title={content.title} theme={theme} />;
  const cta = <CtaButton section={section} resolveLink={resolveLink} />;
  switch (type) {
    case "HERO":
      return <Hero {...props} />;
    case "VALUE_PROPOSITION":
      return (
        <div className="mx-auto flex max-w-2xl flex-col items-center gap-6 text-center">
          {heading}
          <Paragraphs text={content.body} className={`text-lg leading-relaxed ${theme.muted}`} />
          {content.items.length ? <div className={`w-full rounded-2xl border p-6 text-left ${CARD_SHADOW} ${theme.card}`}><Items items={content.items} theme={theme} /></div> : null}
          {cta}
        </div>
      );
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
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          {heading}
          <Paragraphs text={content.body} className={`text-center ${theme.muted}`} />
          <div className="flex flex-col gap-3">
            {parseFaq(content.items).map((f, i) => (
              <details key={i} className={`group rounded-2xl border px-5 py-4 ${CARD_SHADOW} ${theme.card}`}>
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
      return (
        <div id="comprar" className={`mx-auto flex w-full max-w-lg scroll-mt-6 flex-col items-center gap-5 rounded-3xl border p-8 text-center shadow-xl ring-2 ring-[var(--accent)] @xl:p-10 ${theme.card}`}>
          {content.title ? <h2 className={`text-2xl font-extrabold tracking-tight @xl:text-3xl ${theme.heading}`}>{content.title}</h2> : null}
          {offer ? (
            <p className={`text-5xl font-extrabold tracking-tight ${theme.heading}`}>{formatMoney(offer.price, offer.currency)}</p>
          ) : (
            <p className="text-sm text-amber-600">Sin oferta aprobada: el precio se mostrará cuando se vincule una.</p>
          )}
          <Paragraphs text={content.body} className={theme.muted} />
          {content.items.length ? <div className="w-full text-left"><Items items={content.items} theme={theme} /></div> : null}
          {offer?.bonuses?.length ? (
            <ul className="flex w-full flex-col gap-2 text-left">
              {offer.bonuses.map((bonus, i) => (
                <li key={i} className={`flex items-start gap-2 text-sm ${theme.muted}`}><Gift aria-hidden className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" /> {bonus}</li>
              ))}
            </ul>
          ) : null}
          <CtaButton section={section} resolveLink={resolveLink} wide />
          {offer?.guarantee ? <p className={`flex items-start gap-2 text-left text-sm ${theme.muted}`}><ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" /> {offer.guarantee}</p> : null}
        </div>
      );
    case "GUARANTEE":
      return (
        <div id="garantia" className={`mx-auto flex max-w-2xl flex-col items-center gap-4 rounded-3xl p-8 text-center outline-2 outline-dashed outline-[var(--accent)] ${theme.card}`}>
          <span aria-hidden className={`inline-flex size-16 items-center justify-center rounded-full text-[var(--accent)] ${ACCENT_SOFT}`}>
            <ShieldCheck className="size-8" />
          </span>
          {content.title ? <h2 className={`text-2xl font-extrabold tracking-tight ${theme.heading}`}>{content.title}</h2> : null}
          {offer?.guarantee ? <p className={`whitespace-pre-line text-lg font-medium ${theme.heading}`}>{offer.guarantee}</p> : null}
          <Paragraphs text={content.body} className={theme.muted} />
        </div>
      );
    case "BONUSES":
      return (
        <div className="flex flex-col items-center gap-8">
          {heading}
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
      return (
        <div id={`form-${section.id}`} className={`mx-auto flex w-full max-w-lg flex-col gap-4 rounded-3xl border p-6 shadow-xl @xl:p-8 ${theme.card}`}>
          {content.title ? <h2 className={`text-2xl font-extrabold tracking-tight ${theme.heading}`}>{content.title}</h2> : null}
          <Paragraphs text={content.body} className={theme.muted} />
          {renderLeadForm ? renderLeadForm(section) : <LeadFormMock section={section} theme={theme} privacyPolicyUrl={privacyPolicyUrl} />}
        </div>
      );
    case "CTA":
      // Franja del color de acento: el texto usa el color legible calculado para ese acento.
      return (
        <div className="flex flex-col items-center gap-5 text-center text-[var(--accent-fg)]">
          {content.title ? <h2 className="text-balance text-3xl font-extrabold tracking-tight @xl:text-4xl">{content.title}</h2> : null}
          <Paragraphs text={content.body} className="max-w-2xl text-lg opacity-90" />
          <CtaButton section={section} resolveLink={resolveLink} inverse />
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

/** Fondo de cada franja (alternando, salvo portada y llamada final) y lado de cada imagen con texto. */
function layout(sections: ViewSection[]): { section: ViewSection; tone: Tone; flip: boolean }[] {
  let bands = 0;
  let images = 0;
  return sections.map((section) => {
    const flip = section.type === "IMAGE" && Boolean(section.content.body) && images++ % 2 === 1;
    const tone: Tone = section.type === "HERO" ? "hero" : section.type === "CTA" ? "accent" : bands++ % 2 === 0 ? "band" : "plain";
    return { section, tone, flip };
  });
}

const TONE_CLASS: Record<Tone, (theme: Theme) => string> = {
  hero: () => HERO_GLOW,
  plain: () => "",
  band: (theme) => theme.band,
  accent: () => "bg-[var(--accent)]",
};

function StickyBuyBar({ pricing, offer, theme, resolveLink }: { pricing: ViewSection; offer: SalesPageViewProps["offer"]; theme: Theme; resolveLink: Link }) {
  const href = ctaHref(pricing, resolveLink);
  if (!href) return null;
  const external = /^https?:/i.test(href);
  return (
    <div className={`sticky bottom-0 z-20 border-t px-4 py-3 shadow-[0_-8px_24px_-12px_rgb(0_0_0/0.25)] backdrop-blur @3xl/pagina:hidden ${theme.bar}`}>
      <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
        {offer ? <p className={`text-lg font-extrabold ${theme.heading}`}>{formatMoney(offer.price, offer.currency)}</p> : null}
        <a
          href={href}
          {...(external ? { rel: "noopener noreferrer nofollow", target: "_blank" } : {})}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-3 text-center font-bold text-[var(--accent-fg)]"
        >
          {pricing.content.ctaLabel}
          <ArrowRight aria-hidden className="size-4" />
        </a>
      </div>
    </div>
  );
}

export function SalesPageView({ offer, sections, design, resolveLink = defaultLink, renderLeadForm, privacyPolicyUrl, productImageSrc, stickyCta = false }: SalesPageViewProps) {
  const d = design ?? readDesign({});
  const theme = THEMES[d.theme];
  const style = { "--accent": d.accent, "--accent-fg": accentForeground(d.accent) } as CSSProperties;
  const pricing = sections.find((s) => s.type === "PRICING");
  return (
    <div style={style} className={`@container/pagina ${theme.page} ${FONTS[d.font].className}`}>
      {layout(sections.filter((s) => isVisible(s, productImageSrc))).map(({ section, tone, flip }) => (
        <div key={section.id} className={TONE_CLASS[tone](theme)}>
          <section className={`@container mx-auto ${WIDTHS[d.width].className} px-4 ${tone === "hero" ? "py-12 @3xl/pagina:py-24" : "py-12 @3xl/pagina:py-20"}`}>
            <Section
              section={section}
              offer={offer}
              theme={theme}
              resolveLink={resolveLink}
              renderLeadForm={renderLeadForm}
              privacyPolicyUrl={privacyPolicyUrl}
              productImageSrc={productImageSrc}
              showPrice={Boolean(pricing)}
              flip={flip}
            />
          </section>
        </div>
      ))}
      {stickyCta && pricing ? <StickyBuyBar pricing={pricing} offer={offer} theme={theme} resolveLink={resolveLink} /> : null}
    </div>
  );
}
