import { z } from "zod";
import type { SalesPageKind, SectionType } from "@/generated/prisma/enums";
import { label } from "@/lib/labels";
import { findUnsupportedClaims } from "@/server/modules/agents/guards";
import { allowedClaims, type OfferFacts } from "@/server/modules/agents/definitions/shared";
import { declineLabelProblems } from "@/server/modules/offers/complementary-rules";

/**
 * Contenido de una sección de página de venta. Es texto plano: se renderiza como texto en React
 * (nunca como HTML), por lo que no admite marcado ni scripts.
 */

/** Enlaces permitidos en botones: https/http absolutos o rutas relativas internas. Nunca `javascript:` ni `data:`. */
export function isSafeLink(value: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(value) || /^\/(?!\/)[^\s]*$/.test(value) || /^#[\w-]*$/.test(value);
}

export const storedContentSchema = z.object({
  title: z.string().max(200).nullable().default(null),
  body: z.string().max(5000).nullable().default(null),
  items: z.array(z.string().max(500)).max(20).default([]),
  ctaLabel: z.string().max(80).nullable().default(null),
  ctaUrl: z.string().max(2000).nullable().default(null),
  /** Imagen (https) o video (YouTube/Vimeo) de las secciones IMAGE y VIDEO. */
  mediaUrl: z.string().max(2000).nullable().default(null),
  /** Formulario de captación: pedir también el teléfono (opcional para quien lo rellena). */
  askPhone: z.boolean().default(false),
  /** Formulario de captación: ofrecer la casilla (sin marcar) de recibir marketing por email. */
  marketingOptIn: z.boolean().default(false),
  /** Formulario de pedido contra entrega en una página de venta (nombre, celular y dirección). */
  orderForm: z.boolean().default(false),
  /** Texto producido por el proveedor simulado: no publicable hasta que una persona lo reescriba. */
  simulated: z.boolean().default(false),
  /** Texto copiado de un embudo de otro producto: no publicable hasta que una persona lo revise. */
  needsReview: z.boolean().default(false),
  /** Ejecución del agente que redactó el texto (trazabilidad). Se borra al editar una persona. */
  agentRunId: z.string().max(64).nullable().default(null),
  /** Afirmaciones que el revisor señaló para comprobar (texto plano). Se borran al editar una persona. */
  reviewWarnings: z.array(z.string().max(300)).max(10).default([]),
  /** Qué imagen usar y por qué (en español). Material interno: nunca se muestra en la página pública. */
  imageBrief: z.string().max(500).nullable().default(null),
  /** Prompt en inglés para el generador de imágenes. Material interno: nunca se muestra en la página pública. */
  imagePrompt: z.string().max(1500).nullable().default(null),
});

export type SectionContent = z.infer<typeof storedContentSchema>;

export const EMPTY_CONTENT: SectionContent = {
  title: null, body: null, items: [], ctaLabel: null, ctaUrl: null, mediaUrl: null, askPhone: false, marketingOptIn: false, orderForm: false, simulated: false, needsReview: false, agentRunId: null, reviewWarnings: [], imageBrief: null, imagePrompt: null,
};

/**
 * Prefijo de los avisos de valores estimados por el copywriter (p. ej. un plazo de entrega no registrado).
 * Se guardan como avisos de revisión: el revisor de afirmaciones los conserva y desaparecen cuando una
 * persona guarda la sección (la confirma o la corrige).
 */
export const ESTIMATE_WARNING_PREFIX = "Valor estimado por la IA";

export function estimateWarning(value: string, reason: string): string {
  return `${ESTIMATE_WARNING_PREFIX}: «${value.trim().slice(0, 120)}». ${reason.trim().slice(0, 120)} Confírmalo o corrígelo antes de publicar.`.slice(0, 300);
}

export function isEstimateWarning(warning: string): boolean {
  return warning.startsWith(ESTIMATE_WARNING_PREFIX);
}

/** Enlace especial de los botones: lleva al siguiente paso publicado del embudo. */
export const NEXT_STEP_LINK = "#siguiente";

/** Enlace especial de los botones de compra: baja al formulario de pedido contra entrega de la misma página. */
export const ORDER_FORM_LINK = "#pedido";

/** Botones que llevan a pagar o a pedir en una página de venta. */
export function isCheckoutButton(type: string, content: SectionContent): boolean {
  return type === "CTA" || ((type === "HERO" || type === "PRICING") && Boolean(content.ctaLabel));
}

/** Imágenes: solo https absolutas, sin espacios ni comillas. */
export function isSafeImageUrl(value: string): boolean {
  return value.length <= 2000 && /^https:\/\/[^\s"'<>]+$/i.test(value);
}

/**
 * Imagen subida del producto de la página: se guarda como «producto:<id>» y no como URL, porque el archivo
 * solo se sirve a miembros de la organización. Cada vista la traduce a su ruta (editor: /api/archivos;
 * página pública: /p/<org>/<página>/imagen/<id>, que comprueba que la página esté publicada y la use).
 */
export const PRODUCT_IMAGE_PREFIX = "producto:";

export function productImageRef(assetId: string): string {
  return `${PRODUCT_IMAGE_PREFIX}${assetId}`;
}

/** Id de la imagen de producto referenciada, o null si el valor no es una referencia válida. */
export function productImageId(value: string | null | undefined): string | null {
  const match = value ? /^producto:([a-z0-9]{10,40})$/i.exec(value) : null;
  return match ? match[1]! : null;
}

/** Imagen admitida en una sección: URL https o referencia a una imagen subida del producto. */
export function isPageImage(value: string): boolean {
  return isSafeImageUrl(value) || productImageId(value) !== null;
}

/** Ids de las imágenes de producto que usan las secciones activas. */
export function referencedProductImageIds(sections: { enabled: boolean; content: SectionContent }[]): string[] {
  return [...new Set(sections.filter((s) => s.enabled).map((s) => productImageId(s.content.mediaUrl)).filter((id): id is string => id !== null))];
}

/**
 * Convierte un enlace de YouTube o Vimeo en su URL de inserción. Cualquier otro dominio devuelve null:
 * no se insertan iframes arbitrarios. YouTube usa el dominio sin cookies.
 */
export function videoEmbedUrl(value: string | null): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.replace(/^(www|m)\./, "");
  let youtubeId: string | null = null;
  if (host === "youtu.be") youtubeId = url.pathname.slice(1);
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    youtubeId = url.pathname === "/watch" ? url.searchParams.get("v") : (/^\/(?:embed|shorts|live)\/([^/]+)/.exec(url.pathname)?.[1] ?? null);
  }
  if (youtubeId !== null) return /^[\w-]{6,20}$/.test(youtubeId) ? `https://www.youtube-nocookie.com/embed/${youtubeId}` : null;
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const vimeoId = /^\/(?:video\/)?(\d{3,15})(?:\/|$)/.exec(url.pathname)?.[1];
    return vimeoId ? `https://player.vimeo.com/video/${vimeoId}` : null;
  }
  return null;
}

/** Texto de plantilla sin completar: «[Escribe aquí…]». */
const PLACEHOLDER_RE = /\[[^\]\n]{2,160}\]/;

export function hasPlaceholder(text: string | null): boolean {
  return Boolean(text && PLACEHOLDER_RE.test(text));
}

/** El texto completo son uno o más marcadores «[…]» (y espacios). */
export function isPlaceholderOnly(text: string): boolean {
  return /^(\s*\[[^\]\n]{2,160}\]\s*)+$/.test(text);
}

/** Secciones con texto redactable por el copywriter (las de imagen y video solo llevan un pie). */
export const COPY_SECTION_TYPES: readonly SectionType[] = [
  "HERO", "VALUE_PROPOSITION", "BENEFITS", "FEATURES", "DEMO", "FAQ", "PRICING", "TERMS", "CTA", "STEPS", "LEAD_FORM", "GUARANTEE", "BONUSES",
  "AGITATION", "MECHANISM", "SOCIAL_PROOF", "URGENCY",
];

/**
 * Secciones que solo una persona puede completar (prueba social y urgencia): el diseñador no las activa,
 * la IA no escribe su texto y no se publican si llevan `agentRunId`.
 */
export const HUMAN_ONLY_SECTION_TYPES: readonly SectionType[] = ["SOCIAL_PROOF", "URGENCY"];

/** Texto escrito por una persona: sin ejecución de agente, no simulado y no copiado de otro producto. */
export function isHumanAuthored(c: SectionContent): boolean {
  return c.agentRunId === null && !c.simulated && !c.needsReview;
}

/**
 * Marcadores de la prueba social: nunca testimonios inventados. Ninguna cadena coincide con las
 * afirmaciones prohibidas de `guards.ts` (lo comprueba una prueba).
 */
export const SOCIAL_PROOF_PLACEHOLDER = {
  title: "[Titular, p. ej. «Lo que dicen quienes ya lo usan»]",
  body: "[Consigue opiniones reales: prueba gratuita a cambio de una opinión, mensaje tras la entrega o encuesta posventa. Pide permiso para publicarlas]",
  items: ["[Cita real de un cliente, con su permiso | Nombre y resultado concreto]", "[Otra cita real | Nombre]"],
  imageBrief: "Usa fotos o videos reales de clientes, con su permiso. No generes personas que se hagan pasar por clientes.",
} as const satisfies Pick<SectionContent, "title" | "body" | "items" | "imageBrief">;

/** Nota de la urgencia: no hay ninguna condición de urgencia registrable, así que la IA nunca la redacta. */
export const URGENCY_NOTE = "[Activa esta sección solo si tienes una urgencia real: fecha de cierre, cupos, stock o bono limitado]";

/** Contenido apto para la página pública: sin `imageBrief` ni `imagePrompt` (material de trabajo interno). */
export function publicContent(c: SectionContent): SectionContent {
  return { ...c, imageBrief: null, imagePrompt: null };
}

/** Nota del paso «copy» del flujo si la prueba social o la urgencia quedan pendientes de una persona; "" si no. */
export function trustPendingNote(sections: { type: SectionType; enabled: boolean; content: SectionContent }[]): string {
  const pending = HUMAN_ONLY_SECTION_TYPES.filter((type) => sections.some((s) => s.type === type && (!s.enabled || [s.content.title, s.content.body, ...s.content.items].some(hasPlaceholder))));
  if (!pending.length) return "";
  const names = pending.map((type) => (type === "SOCIAL_PROOF" ? "la prueba social" : "la urgencia")).join(" y ");
  return ` ${names.charAt(0).toUpperCase()}${names.slice(1)} ${pending.length === 1 ? "queda pendiente" : "quedan pendientes"}: actívala${pending.length === 1 ? "" : "s"} solo con datos reales.`;
}

/** Secciones que dependen de una oferta aprobada (precio, condiciones, garantía y bonos). */
export const OFFER_SECTION_TYPES: readonly SectionType[] = ["PRICING", "TERMS", "GUARANTEE", "BONUSES"];

/** Lee el JSON almacenado; si está dañado devuelve contenido vacío en lugar de romper la página. */
export function readContent(value: unknown): SectionContent {
  const parsed = storedContentSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : EMPTY_CONTENT;
}

/** Orden por defecto y secciones activas al crear una página. */
export const DEFAULT_SECTIONS: { type: SectionType; enabled: boolean }[] = [
  { type: "HERO", enabled: true },
  { type: "VALUE_PROPOSITION", enabled: true },
  { type: "BENEFITS", enabled: true },
  { type: "FEATURES", enabled: false },
  { type: "DEMO", enabled: false },
  { type: "FAQ", enabled: false },
  { type: "PRICING", enabled: true },
  { type: "TERMS", enabled: false },
  { type: "CTA", enabled: true },
];

/** Preguntas frecuentes: una por línea con el formato «Pregunta | Respuesta». */
export function parseFaq(items: string[]): { question: string; answer: string }[] {
  return items
    .map((line) => {
      const [question, ...rest] = line.split("|");
      return { question: (question ?? "").trim(), answer: rest.join("|").trim() };
    })
    .filter((f) => f.question.length > 0);
}

/** Normaliza un importe escrito (49.900, 49,900.00, 49900) a dígitos para compararlo con el precio registrado. */
function amountInCents(raw: string): string {
  const decimals = /[.,](\d{2})$/.exec(raw);
  const integer = (decimals ? raw.slice(0, decimals.index) : raw).replace(/[.,\s]/g, "").replace(/^0+(?=\d)/, "");
  return `${integer}${decimals ? decimals[1] : "00"}`;
}

/** Importes (≥ 3 cifras) mencionados en un texto que no coinciden con el precio aprobado. */
export function mismatchedAmounts(text: string, price: string): string[] {
  const expected = amountInCents(price);
  const amounts = (text.match(/\d[\d.,\s]*\d/g) ?? []).map((a) => a.trim());
  return amounts.filter((a) => a.replace(/\D/g, "").length >= 3 && amountInCents(a) !== expected);
}

/** Páginas de una oferta complementaria: el precio sale de ella, no de la oferta principal. */
export const COMPLEMENT_PAGE_KINDS: readonly SalesPageKind[] = ["UPSELL", "DOWNSELL"];

export function isComplementPage(kind: SalesPageKind): boolean {
  return COMPLEMENT_PAGE_KINDS.includes(kind);
}

/** Oferta complementaria de una página UPSELL o DOWNSELL, ya resumida para las reglas de publicación. */
export interface PublishComplement {
  /** Aprobada con precio aprobado (`complementPriceFacts` no es null). */
  approved: boolean;
  checkoutUrl: string | null;
  /** Reglas duras incumplidas con los precios vigentes (complementHardProblems). */
  hardProblems: string[];
}

export interface PublishCheckInput {
  kind?: SalesPageKind;
  /** Solo en UPSELL y DOWNSELL; `offer` es entonces la de `complementPriceFacts`. */
  complement?: PublishComplement | null;
  sections: { type: SectionType; enabled: boolean; content: SectionContent }[];
  offer: (OfferFacts & { archived: boolean }) | null;
  /** Hay un paso posterior en el embudo (para los botones «#siguiente»). */
  hasNextStep?: boolean;
  privacyPolicyUrl?: string | null;
  ogImageUrl?: string | null;
  /** Imágenes subidas del producto de la página (las referencias «producto:<id>» deben estar aquí). */
  productImageIds?: string[];
}

/**
 * Reglas para publicar (también se reevalúan al aprobar y al servir la página pública):
 * - Página de venta: oferta con versión aprobada (precio y condiciones decididos por una persona) y CTA con botón.
 * - Captación: formulario activo y política de privacidad configurada; la oferta es opcional.
 * - Agradecimiento: basta la portada; la oferta es opcional.
 * - HERO con titular siempre. Sin texto simulado ni texto de plantilla sin completar.
 * - El precio es el de la oferta aprobada; ningún otro importe en la sección de precio.
 * - Sin garantías, descuentos, testimonios ni certificaciones que no estén registrados en la oferta.
 */
export function publishProblems({ kind = "SALES", complement = null, sections, offer, hasNextStep = false, privacyPolicyUrl = null, ogImageUrl = null, productImageIds = [] }: PublishCheckInput): string[] {
  const problems: string[] = [];
  if (isComplementPage(kind)) problems.push(...complementPublishProblems(sections, complement, hasNextStep));
  if (kind === "SALES" && !offer) problems.push("Vincula una oferta con una versión aprobada: el precio y las condiciones salen de ella.");
  if (offer?.archived) problems.push("La oferta vinculada está archivada.");

  const enabled = sections.filter((s) => s.enabled);
  const byType = new Map(enabled.map((s) => [s.type, s.content]));
  const hero = byType.get("HERO");
  if (!hero?.title) problems.push("La sección de portada (HERO) debe estar activa y tener titular.");
  const cta = byType.get("CTA");
  if (kind === "SALES" && (!cta?.ctaLabel || !cta.ctaUrl)) problems.push("La llamada a la acción (CTA) debe estar activa con texto y enlace del botón.");
  if (kind === "OPTIN" && !byType.has("LEAD_FORM")) problems.push("Una página de captación necesita la sección de formulario activa.");
  if (byType.has("LEAD_FORM") && !privacyPolicyUrl) problems.push("Configura la URL de la política de privacidad en Administración antes de publicar un formulario.");
  if (!offer && enabled.some((s) => s.type === "PRICING" || s.type === "GUARANTEE" || s.type === "BONUSES")) {
    problems.push("Las secciones de precio, garantía y bonos necesitan una oferta con versión aprobada.");
  }
  if (ogImageUrl && !isSafeImageUrl(ogImageUrl)) problems.push("La imagen para redes sociales debe ser una URL https.");

  for (const s of enabled) {
    const c = s.content;
    const name = `«${label("sectionType", s.type)}»`;
    if (c.simulated) problems.push(`La sección ${name} contiene texto simulado: reescríbela o genera con un proveedor real.`);
    if (c.needsReview) problems.push(`La sección ${name} se copió de otro producto: revisa su texto y guárdala, o redáctala con IA.`);
    if (c.ctaUrl && !isSafeLink(c.ctaUrl)) problems.push(`La sección ${name} tiene un enlace no permitido.`);
    if (c.ctaUrl === NEXT_STEP_LINK && !hasNextStep) problems.push(`El botón de ${name} lleva al siguiente paso, pero la página no tiene un paso posterior en un embudo.`);
    if (c.ctaUrl === ORDER_FORM_LINK && !byType.get("LEAD_FORM")?.orderForm) problems.push(`El botón de ${name} lleva al formulario de pedido, pero la página no lo tiene activo.`);
    if ([c.title, c.body, c.ctaLabel, ...c.items].some(hasPlaceholder)) problems.push(`La sección ${name} tiene texto de plantilla sin completar (entre corchetes).`);
    const hasText = Boolean(c.title || c.body || c.items.length);
    const autoFilled = s.type === "PRICING" || s.type === "LEAD_FORM" || s.type === "DECLINE" || (s.type === "TERMS" && Boolean(offer?.terms))
      || (s.type === "GUARANTEE" && Boolean(offer?.guarantee)) || (s.type === "BONUSES" && Boolean(offer?.bonuses.length));
    const imageId = productImageId(c.mediaUrl);
    if (imageId && !productImageIds.includes(imageId)) problems.push(`La sección ${name} usa una imagen que ya no está en el producto: elige otra.`);
    else if (s.type === "HERO" && c.mediaUrl && !isPageImage(c.mediaUrl)) problems.push("La imagen de la portada debe ser una URL https o una imagen del producto.");
    if (s.type === "IMAGE") {
      if (!c.mediaUrl || !isPageImage(c.mediaUrl)) problems.push("La sección de imagen necesita una imagen del producto o una URL https.");
    } else if (s.type === "VIDEO") {
      if (!videoEmbedUrl(c.mediaUrl)) problems.push("La sección de video necesita un enlace de YouTube o Vimeo.");
    } else if (!hasText && !autoFilled) problems.push(`La sección ${name} está activa pero vacía.`);
    if (s.type === "GUARANTEE" && offer && !offer.guarantee) problems.push("La sección de garantía solo se publica si la oferta aprobada registra una garantía.");
    if (s.type === "BONUSES" && offer && !offer.bonuses.length) problems.push("La sección de bonos solo se publica si la oferta aprobada registra complementos.");
    if (s.type === "FAQ" && parseFaq(c.items).some((f) => !f.answer)) problems.push("Cada pregunta frecuente necesita respuesta (formato «Pregunta | Respuesta»).");
    // Prueba social y urgencia: solo texto escrito por una persona (la IA nunca inventa testimonios ni urgencia).
    if (s.type === "SOCIAL_PROOF" && c.agentRunId) problems.push("La sección «Prueba social» la redactó la IA: solo se publica con testimonios reales escritos por una persona.");
    if (s.type === "URGENCY" && c.agentRunId) problems.push("La sección «Urgencia» la redactó la IA: solo se publica con una urgencia real escrita por una persona.");
  }

  if (offer) {
    const pricing = byType.get("PRICING");
    if (pricing) {
      const wrong = mismatchedAmounts([pricing.title, pricing.body, ...pricing.items].filter(Boolean).join("\n"), offer.price);
      if (wrong.length) problems.push(`La sección de precio menciona importes distintos del precio aprobado (${offer.price} ${offer.currency}): ${wrong.join(", ")}.`);
    }
  }

  // Exención acotada: en una prueba social activa escrita por una persona puede aparecer «testimonio»
  // (son testimonios reales). El resto de afirmaciones de esa sección y cualquier otra sección siguen igual.
  const sectionTexts = (s: (typeof enabled)[number]) => [s.content.title, s.content.body, ...s.content.items, s.content.ctaLabel].filter((t): t is string => Boolean(t));
  const exempt = (s: (typeof enabled)[number]) => s.type === "SOCIAL_PROOF" && isHumanAuthored(s.content);
  const allowed = allowedClaims(offer);
  problems.push(...findUnsupportedClaims(enabled.filter((s) => !exempt(s)).flatMap(sectionTexts), allowed));
  const humanProof = enabled.filter(exempt).flatMap(sectionTexts);
  if (humanProof.length) problems.push(...findUnsupportedClaims(humanProof, [...allowed, "testimonio"]));
  return [...new Set(problems)];
}

/**
 * Reglas propias de las páginas de upsell y downsell: oferta complementaria aprobada (el precio solo se publica
 * cuando una persona lo aprueba), botón «Sí, lo quiero» con el enlace https de la oferta complementaria y un
 * rechazo neutro activo que lleve al siguiente paso del embudo.
 */
function complementPublishProblems(sections: PublishCheckInput["sections"], complement: PublishComplement | null, hasNextStep: boolean): string[] {
  const problems: string[] = [];
  if (!complement?.approved) problems.push("Aprueba la oferta complementaria: el precio solo se publica cuando una persona lo aprueba.");
  const pricing = sections.find((s) => s.enabled && s.type === "PRICING");
  const url = pricing?.content.ctaUrl ?? null;
  if (!pricing || !pricing.content.ctaLabel || !url || !/^https:\/\/[^\s]+$/i.test(url) || url !== complement?.checkoutUrl) {
    problems.push("El botón «Sí, lo quiero» de la sección de precio necesita el enlace de pago o de pedido (https) de la oferta complementaria.");
  }
  const decline = sections.find((s) => s.enabled && s.type === "DECLINE");
  if (!decline || decline.content.ctaUrl !== NEXT_STEP_LINK || !hasNextStep) {
    problems.push("La página necesita el rechazo «No, gracias» activo, que lleve al siguiente paso del embudo.");
  }
  if (decline) problems.push(...declineLabelProblems(decline.content.ctaLabel));
  if (complement) problems.push(...complement.hardProblems);
  return problems;
}

/**
 * Motivo por el que el copywriter no puede redactar una página, sin interpretar mensajes de error:
 * una página de venta necesita una oferta con versión aprobada, y las de upsell y downsell las redacta el
 * estratega de ofertas complementarias. Devuelve null si puede redactarse.
 */
export function salesPageCopyBlocker(page: { kind: SalesPageKind; offer: { currentVersionId: string | null } | null }): "missing_approved_offer" | "complement_page" | null {
  if (isComplementPage(page.kind)) return "complement_page";
  return page.kind === "SALES" && !page.offer?.currentVersionId ? "missing_approved_offer" : null;
}
