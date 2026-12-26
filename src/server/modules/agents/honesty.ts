// Reglas de honestidad del anuncio gancho y de la secuencia de seguimiento: enlaces, urgencia, recompensas,
// plazos y marcadores entre corchetes. Funciones puras, con mensajes en español redactados como requisito o
// prohibición. No forman parte de CLAIM_PATTERNS (guards.ts) para no cambiar los avisos de otras pantallas.

/** Enlaces en textos nuevos (anuncio y secuencia): esquema, «www.» o un dominio con extensión habitual. */
export const URL_LIKE = /https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|co|net|org|io|app|store|shop)\b/i;
/** Variante estrecha de siempre (esquema o «www.»): la usan los prompts de imagen de las páginas. */
export const URL_SCHEME = /https?:\/\/|www\./i;

/** Urgencia que solo puede escribir una persona cuando es real. */
export const URGENCY_PATTERNS: { label: string; pattern: RegExp }[] = [
  { label: "solo hoy", pattern: /s[oó]lo\s+(?:por\s+)?hoy/i },
  { label: "últimas unidades", pattern: /[uú]ltimas?\s+unidad(?:es)?/i },
  { label: "quedan pocas", pattern: /quedan\s+(?:muy\s+)?poc[oa]s/i },
  { label: "cupos limitados", pattern: /(?:plazas|cupos|unidades)\s+limitad[oa]s/i },
  { label: "por tiempo limitado", pattern: /por\s+tiempo\s+limitado/i },
  { label: "antes de que se acabe", pattern: /antes\s+de\s+que\s+se\s+(?:acabe|agote)n?/i },
  { label: "la oferta termina", pattern: /oferta\s+(?:termina|acaba|vence)/i },
  { label: "últimos días", pattern: /[uú]ltimos\s+d[ií]as/i },
  { label: "ahora o nunca", pattern: /(?:hoy\s+mismo|ahora)\s+o\s+nunca/i },
  { label: "cuenta atrás", pattern: /cuenta\s+(?:atr[aá]s|regresiva)/i },
];

/** Mensajes (sin duplicados) de los enlaces encontrados. */
export function findUrls(texts: string[]): string[] {
  return texts.some((t) => URL_LIKE.test(t)) ? ["No incluyas enlaces ni dominios: los pone una persona (usa un marcador entre corchetes)."] : [];
}

/** Mensajes (sin duplicados) de la urgencia encontrada. */
export function findUrgency(texts: string[]): string[] {
  const found = new Set<string>();
  for (const text of texts) {
    for (const { label, pattern } of URGENCY_PATTERNS) if (pattern.test(text)) found.add(label);
  }
  return [...found].map((label) => `La salida usa urgencia («${label}») sin que exista una registrada: no la uses.`);
}

/** Recompensas (cupones, regalos, porcentajes) que solo existen si la empresa las registra. */
export const REWARD_PATTERN = /cup[oó]n|c[oó]digo\s+(?:promocional|de\s+descuento)|recompensa|gratis|regalo|\d+\s?%/i;

/** Fragmento del primer texto que incumple un patrón, para que la persona o el modelo sepan qué corregir. */
export function offendingExcerpt(texts: string[], pattern: RegExp): string {
  for (const text of texts) {
    const at = text.search(pattern);
    if (at >= 0) return ` (en «${text.slice(Math.max(0, at - 40), at + 60).trim()}»)`;
  }
  return "";
}

/** Un valor estimado nunca puede ser un precio, una condición comercial ni una prueba social. */
export const FORBIDDEN_ESTIMATE = /\d[\d.,]*\s*(?:%|usd|eur|cop|mxn|\$|€)|[$€]\s*\d|precio|descuento|oferta especial|garant|bono|regalo|testimoni|opini|reseñ|certific|clientes|resultado|ventas/i;

/** Marcador para que una persona complete un dato: entre corchetes, sin cifras dentro y sin anidar. */
export const MARKER = /\[[^[\]\d]{2,80}\]/g;

/** El texto sin sus marcadores (para buscar datos inventados fuera de ellos). */
export function stripMarkers(text: string): string {
  return text.replace(MARKER, " ");
}

/** Corchetes que no forman un marcador válido: desparejados, anidados, vacíos o con cifras dentro. */
export function markerProblems(texts: string[], where: string): string[] {
  return texts.some((t) => /[[\]]/.test(stripMarkers(t)))
    ? [`En ${where}, los corchetes solo se admiten como marcadores para completar (sin cifras dentro), por ejemplo «[número de guía]».`]
    : [];
}

const NUMBER_WORDS: Record<string, number> = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15 };
const NUM = `(\\d{1,3}|${Object.keys(NUMBER_WORDS).join("|")})`;
const DAYS = new RegExp(`(?<!\\p{L})${NUM}(?:\\s*(?:a|-|–|y|o)\\s*${NUM})?\\s+d[ií]as?(?!\\p{L})`, "giu");
const toNumber = (raw: string) => (/^\d+$/.test(raw) ? Number(raw) : NUMBER_WORDS[raw.toLowerCase()]);

/** Plazos en días citados en un texto: «3 días» → [3]; «2 a 5 días» → [2, 5]; «5-8 días hábiles» → [5, 8]. */
export function daysMentioned(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(DAYS)) {
    out.push(toNumber(m[1]));
    if (m[2]) out.push(toNumber(m[2]));
  }
  return out;
}

/**
 * Descuentos y rebajas que solo existen si la empresa los registra (ofertas complementarias): «rebajado»,
 * «descuento», «más barato», «precio especial», «2x1» o la segunda unidad con descuento.
 */
export const DISCOUNT_PATTERN = /rebajad[oa]s?|rebaja|descuento|m[aá]s\s+barat[oa]|precio\s+especial|\b2\s?x\s?1\b|segunda\s+unidad\s+(?:con|a)\s+(?:descuento|mitad)|a\s+mitad\s+de\s+precio/i;

/**
 * El texto sin las apariciones literales de nombres conocidos (producto, oferta, embudo), de la más larga a la
 * más corta y con al menos 2 caracteres. Así un nombre real con corchetes («[DEMO] Curso…») no se confunde
 * con un marcador de plantilla escrito por el modelo (O-1 de la fase 3).
 */
export function stripKnownNames(text: string, names: readonly (string | null | undefined)[]): string {
  const known = [...new Set(names.map((n) => n?.trim() ?? "").filter((n) => n.length >= 2))].sort((a, b) => b.length - a.length);
  return known.reduce((out, name) => out.split(name).join(" "), text);
}

/** Forma comparable de un texto: sin acentos, espacios, puntuación ni mayúsculas. */
export function normalizeForCompare(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ñ]+/g, "");
}
