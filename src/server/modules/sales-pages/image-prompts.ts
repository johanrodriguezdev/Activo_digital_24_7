import type { ProductType, SectionType } from "@/generated/prisma/enums";
import { URL_LIKE, URL_SCHEME } from "@/server/modules/agents/honesty";

/**
 * Prompts de imagen por sección (método de `.claude/skills/embudo-de-ventas/references/prompts-imagen.md`).
 * Funciones puras: las usan el copywriter, las plantillas y las pruebas. El prompt va en inglés y nunca pide
 * texto dentro de la imagen (los generadores deforman las letras; el titular se pone encima en el diseño).
 * `imageBrief` e `imagePrompt` son material de trabajo: nunca se muestran en la página pública.
 */

export const IMAGE_PROMPT_CLOSING = "no text, no letters, no logos, no watermark";
export const IMAGE_PROMPT_MAX = 1500;
export const IMAGE_BRIEF_MAX = 500;

export type ImageRatio = "16:9" | "4:5" | "1:1" | "9:16";

/** Proporción por ubicación: portada apaisada, mecanismo cuadrado (diagrama) y el resto vertical. */
export function imageRatio(type: SectionType): ImageRatio {
  if (type === "HERO") return "16:9";
  if (type === "MECHANISM") return "1:1";
  return "4:5";
}

/** Secciones donde basta un fondo liso: el prompt puede ir vacío. */
export const NO_IMAGE_SECTION_TYPES: readonly SectionType[] = ["URGENCY", "FAQ", "CTA", "PRICING", "TERMS", "LEAD_FORM"];

/** Final obligatorio: el cierre sin texto y la proporción (opcionalmente, el `--no` de Midjourney). */
export const IMAGE_PROMPT_END = /no text, no letters, no logos, no watermark,?\s+--ar \d{1,2}:\d{1,2}(\s+--no text, letters, logo)?\s*$/i;

const QUOTES = /["“”«»]/;

/**
 * Peticiones de texto dentro de la imagen sin comillas («with the words SALE NOW», «a caption», «logo of…»).
 * «reading» suelto no cuenta («woman reading a book»), solo «sign/label/banner reading».
 */
export const TEXT_REQUEST = /\bwith (?:the )?words?\b|\btext (?:saying|that says|reading)\b|\bthat says\b|\bsaying\b|\bheadline\b|\bcaption\b|\blogo of\b|\blettering\b|\btitle text\b|\btypography\b|\b(?:sign|label|banner) reading\b/i;
/**
 * Espacio libre para el titular que recomienda la skill («negative space on the right third for headline»): no
 * pide texto. Solo cuenta si la cláusula termina ahí (coma, punto o fin): «… for the headline SALE NOW 50 OFF» no se
 * descuenta y se rechaza por «headline» (D-2 de la fase 4).
 */
const FREE_SPACE = /\b(?:negative|empty|free|copy)\s+space\b[^,]*?\bfor (?:the |a )?(?:headline|title|copy|text)(?:\s+(?:text|copy|overlay|placement))?(?=\s*(?:[,.;]|$))/gi;

/** «--ar 16:9» repetido por el modelo antes del cierre: es un parámetro, no parte de la frase. */
const TRAILING_RATIO = /[,\s]*--ar\s+\d{1,2}:\d{1,2}[,\s]*$/i;

/** La petición de texto encontrada en la escena (sin el cierre obligatorio ni el espacio libre), o null. */
function textRequestIn(prompt: string): string | null {
  const scene = prompt.replace(IMAGE_PROMPT_END, " ").replace(/no text, no letters, no logos, no watermark/gi, " ").replace(TRAILING_RATIO, "").replace(FREE_SPACE, " ");
  return TEXT_REQUEST.exec(scene)?.[0] ?? null;
}

/** Problema (en español) si el prompt pide texto en la imagen sin comillas (D-3 de la fase 3). */
export function textRequestProblems(prompt: string, name: string): string[] {
  const found = textRequestIn(prompt);
  return found ? [`El prompt de imagen de «${name}» pide texto dentro de la imagen («${found}»): describe solo la escena; el texto se pone encima en el diseño.`] : [];
}

/** Problemas de forma de un prompt (mensajes en español). Un prompt vacío no tiene problemas. */
export function imagePromptProblems(type: SectionType, prompt: string, sectionName: string = type): string[] {
  const text = prompt.trim();
  if (!text) return [];
  if (type === "SOCIAL_PROOF") return ["La prueba social no lleva prompt de imagen: se usan fotos reales de clientes."];
  const problems: string[] = [];
  if (!IMAGE_PROMPT_END.test(text)) problems.push(`El prompt de imagen de «${sectionName}» debe terminar en "${IMAGE_PROMPT_CLOSING}" y la proporción --ar.`);
  if (URL_SCHEME.test(text)) problems.push(`El prompt de imagen de «${sectionName}» no puede contener enlaces.`);
  if (QUOTES.test(text)) problems.push(`El prompt de imagen de «${sectionName}» no puede pedir texto entre comillas.`);
  problems.push(...textRequestProblems(text, sectionName));
  if (text.length > IMAGE_PROMPT_MAX) problems.push(`El prompt de imagen de «${sectionName}» supera ${IMAGE_PROMPT_MAX} caracteres.`);
  return problems;
}

/**
 * Corrección de forma: recorta y, si falta, añade «, <cierre> --ar <proporción>». Nunca añade contenido a la
 * escena. Un prompt vacío sigue vacío.
 */
export function withImageClosing(type: SectionType, prompt: string): string {
  return closeWith(prompt, imageRatio(type), false);
}

/** Proporción final de un prompt («--ar N:M»), o null si no la tiene. */
function finalRatio(text: string): string | null {
  return /--ar (\d{1,2}:\d{1,2})(?:\s+--no text, letters, logo)?\s*$/i.exec(text)?.[1] ?? null;
}

function closeWith(prompt: string, ratio: ImageRatio, exactRatio: boolean): string {
  const text = prompt.trim().replace(/\s+/g, " ");
  if (!text) return "";
  if (IMAGE_PROMPT_END.test(text) && text.length <= IMAGE_PROMPT_MAX && (!exactRatio || finalRatio(text) === ratio)) return text;
  const suffix = `${IMAGE_PROMPT_CLOSING} --ar ${ratio}`;
  // Fuera un cierre incompleto o con otros parámetros: se vuelve a poner entero al final.
  // Con proporción exacta, también fuera un «--ar» suelto con otra proporción (withImageClosing no lo hace).
  const withoutClosing = text.replace(/[,\s]*no text, no letters, no logos, no watermark[\s\S]*$/i, "");
  const scene = (exactRatio ? withoutClosing.replace(/[,\s]*--ar\s+\d{1,2}:\d{1,2}[\s\S]*$/i, "") : withoutClosing).replace(/[,\s]+$/, "");
  return `${scene.slice(0, IMAGE_PROMPT_MAX - suffix.length - 2).replace(/[,\s]+$/, "")}, ${suffix}`;
}

/**
 * Cierre genérico para prompts que no son de una sección (p. ej. el anuncio gancho): como `withImageClosing`,
 * pero exige además que la proporción final sea exactamente `ratio` (si no, la reescribe).
 */
export function withRatioClosing(prompt: string, ratio: ImageRatio): string {
  return closeWith(prompt, ratio, true);
}

/** Problemas de forma de un prompt genérico con una proporción exacta (mensajes en español). */
export function ratioPromptProblems(prompt: string, ratio: ImageRatio, name: string): string[] {
  const text = prompt.trim();
  if (!text) return [`Falta el prompt de imagen de «${name}».`];
  const problems: string[] = [];
  if (!IMAGE_PROMPT_END.test(text)) problems.push(`El prompt de imagen de «${name}» debe terminar en "${IMAGE_PROMPT_CLOSING} --ar ${ratio}".`);
  else if (finalRatio(text) !== ratio) problems.push(`El prompt de imagen de «${name}» debe usar la proporción --ar ${ratio}.`);
  if (URL_LIKE.test(text)) problems.push(`El prompt de imagen de «${name}» no puede contener enlaces.`);
  if (QUOTES.test(text)) problems.push(`El prompt de imagen de «${name}» no puede pedir texto entre comillas.`);
  problems.push(...textRequestProblems(text, name));
  if (text.length > IMAGE_PROMPT_MAX) problems.push(`El prompt de imagen de «${name}» supera ${IMAGE_PROMPT_MAX} caracteres.`);
  return problems;
}

/** Paleta del prompt: el color de acento de la página en hexadecimal o una paleta neutra si no hay. */
export function paletteClause(accent: string | null | undefined): string {
  return accent && /^#[0-9a-f]{6}$/i.test(accent) ? `color accents of ${accent.toLowerCase()}` : "neutral palette";
}

type Variant = "DIGITAL" | "PHYSICAL";
const variantOf = (productType: ProductType | null | undefined): Variant => (productType === "PHYSICAL" ? "PHYSICAL" : "DIGITAL");

/** Escenas del proveedor simulado, en inglés y sin texto (deterministas). */
const MOCK_SCENES: Partial<Record<SectionType, Record<Variant, string>>> = {
  HERO: {
    DIGITAL: "Latina woman in her early 30s at a small kitchen table, calmly following a lesson on her laptop with a cup of coffee, relieved confident smile, modern small city apartment, medium shot, soft natural morning window light, editorial lifestyle photography, shot on 35mm, negative space on the right third for headline, calm and in-control mood",
    PHYSICAL: "Product in use on a tidy wooden table in a bright small apartment, hands of a Latino adult holding it naturally, medium shot, soft natural window light, editorial lifestyle photography, shot on 35mm, negative space on the right third for headline, calm and satisfied mood",
  },
  VALUE_PROPOSITION: {
    DIGITAL: "Latino man in his 30s at a home office desk looking at scattered notes with a tired expression, late evening, warm desk lamp, over-the-shoulder medium shot, realistic editorial photography, muted tones, empathetic not dramatic mood",
    PHYSICAL: "Latina woman in her 40s at home dealing with an everyday hassle, slightly frustrated expression, late afternoon, warm practical lamps, medium shot, realistic editorial photography, muted tones, empathetic not dramatic mood",
  },
  AGITATION: {
    DIGITAL: "Person sitting on a sofa at night staring at a phone with a worried look, untouched cup of tea, dim warm light, medium close-up, realistic editorial photography, muted tones, empathetic not dramatic mood",
    PHYSICAL: "Person looking at a drawer full of products that did not work, thoughtful tired expression, evening light, medium shot, realistic editorial photography, muted tones, empathetic not dramatic mood",
  },
  MECHANISM: {
    DIGITAL: "Minimal 3D render of three translucent glass blocks in a row, each glowing softly, clean light grey background, soft studio lighting, isometric view, simple concept illustration",
    PHYSICAL: "Minimal 3D render of the product exploded into three simple layers floating in a row, clean light grey background, soft studio lighting, isometric view, simple concept illustration",
  },
  FEATURES: {
    DIGITAL: "Mockup of an online course on a laptop and a cell phone on a clean desk, top-down view, soft natural light, clean product photography",
    PHYSICAL: "Flat lay of the product and everything included in the box on a light neutral surface, top-down view, clean studio softbox lighting, clean product photography",
  },
  IMAGE: {
    DIGITAL: "Mockup of the digital product on a tablet held by hands at a bright desk, close-up, soft natural window light, editorial lifestyle photography",
    PHYSICAL: "Lifestyle scene of the product on a kitchen counter in a bright home, close-up, soft natural window light, editorial lifestyle photography",
  },
  BENEFITS: {
    DIGITAL: "Latina woman closing her laptop with a relaxed smile, evening at home, warm light, medium shot, editorial lifestyle photography, calm and relieved mood",
    PHYSICAL: "Latino family enjoying a calm moment at home with the product nearby, warm afternoon light, medium shot, editorial lifestyle photography, relaxed mood",
  },
  BONUSES: {
    DIGITAL: "Mockup of several digital resources on a laptop, tablet and cell phone arranged on a desk, top-down view, soft studio lighting, clean product photography",
    PHYSICAL: "Flat lay of small accessories arranged neatly next to the product, top-down view, soft studio lighting, clean product photography",
  },
  GUARANTEE: {
    DIGITAL: "Abstract minimal shield shape made of frosted glass, clean light background, soft studio lighting, 3D render minimal",
    PHYSICAL: "Abstract minimal shield shape made of frosted glass, clean light background, soft studio lighting, 3D render minimal",
  },
  STEPS: {
    DIGITAL: "Three simple stepping stones in a calm pond, morning light, wide shot, minimal editorial photography",
    PHYSICAL: "Three simple stepping stones in a calm pond, morning light, wide shot, minimal editorial photography",
  },
  DEMO: {
    DIGITAL: "Hands using a laptop to follow a short tutorial, close-up, soft natural window light, editorial lifestyle photography",
    PHYSICAL: "Hands demonstrating the product on a table, close-up, soft natural window light, editorial lifestyle photography",
  },
};

/** Escena en inglés del proveedor simulado (sin cierre ni paleta). */
export function mockImageScene(type: SectionType, productType: ProductType | null | undefined): string {
  return MOCK_SCENES[type]?.[variantOf(productType)] ?? "Calm editorial lifestyle scene related to the product, soft natural light, medium shot";
}

const STATIC_BRIEFS: Partial<Record<SectionType, Partial<Record<Variant, string>>>> = {
  HERO: {
    DIGITAL: "El resultado deseado: tu cliente tranquilo y en control, o el producto en uso. Deja espacio libre para el titular.",
    PHYSICAL: "Usa una foto real del producto: el generador no reproduce tu producto exacto. El prompt sirve para una escena de estilo de vida o un fondo.",
  },
  IMAGE: {
    DIGITAL: "Mockup del producto en una laptop y un celular. Si tienes una captura real de la plataforma, úsala.",
    PHYSICAL: "Usa una foto real del producto (en uso, en la mano o con su caja): el generador no reproduce tu producto exacto.",
  },
  SOCIAL_PROOF: {
    DIGITAL: "Usa fotos o videos reales de clientes, con su permiso. No generes personas que se hagan pasar por clientes.",
    PHYSICAL: "Usa fotos o videos reales de clientes, con su permiso. No generes personas que se hagan pasar por clientes.",
  },
  URGENCY: {
    DIGITAL: "Sin imagen: fondo liso con el color de acento.",
    PHYSICAL: "Sin imagen: fondo liso con el color de acento.",
  },
  FAQ: {
    DIGITAL: "Sin imagen: fondo liso de la marca.",
    PHYSICAL: "Sin imagen: fondo liso de la marca.",
  },
};

/** Brief estático (en español) por tipo y variante, para plantillas y simulado; null si no hay uno fijo. */
export function staticImageBrief(type: SectionType, productType: ProductType | null | undefined): string | null {
  return STATIC_BRIEFS[type]?.[variantOf(productType)] ?? null;
}
