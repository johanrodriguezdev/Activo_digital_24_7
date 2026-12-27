import type { ProductType } from "@/generated/prisma/enums";

/**
 * Datos del producto aptos para vender. Las fichas importadas de un proveedor mezclan la descripción con
 * material interno (horarios de despacho, políticas de cambio del mayorista, notas de garantía entre él y el
 * vendedor). Nada de eso debe llegar a los agentes: acabaría en la página como si fuera una condición del
 * negocio. Es código determinista: solo quita, nunca añade ni reescribe. La ficha guardada no cambia.
 */

/** Encabezados que abren un bloque interno: desde ahí se descarta el resto del texto o de la lista. */
const INTERNAL_BLOCK = /(pol[ií]tica\s+de\s+(garant|cambio|devoluc)|proceso\s+de\s+(garant|cambio|devoluc)|informaci[oó]n\s+(sobre|de|importante\s+sobre)\s+(el\s+)?(proceso|garant|despacho)|notas?\s+(a|de|sobre)\s+la\s+garant|horarios?\s+de\s+(atenci|despacho|servicio)|t[eé]rminos\s+y\s+condiciones|condiciones\s+para\s+cambios)/i;
/** Líneas sueltas que solo interesan al vendedor o al proveedor. */
const INTERNAL_LINE = /(dropshipp|proveedor|mayorista|despach|gu[ií]as?\s+(cada|de\s+env)|generaci[oó]n\s+de\s+gu|\d\s*(am|pm|a\.\s?m\.|p\.\s?m\.)(?![a-záéíóú])|lunes\s+a\s+(viernes|s[aá]bado)|reclamo|garant[ií]a|exclusiones:|reparaci[oó]n\s+gratuita|encuentras\s+un\s+defecto|flete)/i;
/** «¿Pregunta? Respuesta»: lo contestó la persona en el Centro de mando, así que siempre se conserva. */
const SELLER_ANSWER = /^¿[^?]+\?\s+\S/;
/** Adornos al principio de una línea (emojis, viñetas). */
const LEADING_DECORATION = /^[^\p{L}\p{N}¿¡«"(]+/u;

const tidy = (line: string) => line.replace(LEADING_DECORATION, "").replace(/\s+/g, " ").trim();
/** «DESPACHOS» o «MEDIDAS:»: un encabezado suelto no es una característica ni un beneficio. */
const isHeading = (line: string) => line.length <= 60 && (/:$/.test(line) || (/\p{Lu}{4,}/u.test(line) && line === line.toUpperCase() && !/\d/.test(line)));

export function sellingDescription(description: string | null | undefined): string | null {
  if (!description) return null;
  const kept: string[] = [];
  for (const line of description.split(/\r?\n/)) {
    if (INTERNAL_BLOCK.test(line)) break;
    // Por frases: una mención interna no se lleva el párrafo entero.
    const sentences = line.split(/(?<=[.!?])\s+/);
    const clean = sentences.filter((s) => !INTERNAL_LINE.test(s));
    if (clean.length || !line.trim()) kept.push(clean.join(" ").trimEnd());
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim() || null;
}

export function sellingPoints(items: string[]): string[] {
  const kept: string[] = [];
  for (const item of items) {
    if (SELLER_ANSWER.test(item)) {
      kept.push(item.trim());
      continue;
    }
    if (INTERNAL_BLOCK.test(item)) break;
    const text = tidy(item);
    if (text && !INTERNAL_LINE.test(text) && !isHeading(text)) kept.push(text);
  }
  return kept;
}

/** Descripción, características y beneficios que se pasan a los agentes. */
export function sellingFacts(product: { type: ProductType; description: string | null; features: { kind: "FEATURE" | "BENEFIT"; text: string }[] }) {
  if (product.type !== "PHYSICAL") {
    // Las fichas digitales y de servicios las escribe la persona: pueden hablar de garantías o de horarios.
    const raw = (kind: "FEATURE" | "BENEFIT") => product.features.filter((f) => f.kind === kind).map((f) => f.text).slice(0, 30);
    return { description: product.description?.slice(0, 4000) ?? null, features: raw("FEATURE"), benefits: raw("BENEFIT") };
  }
  const texts = (kind: "FEATURE" | "BENEFIT") => sellingPoints(product.features.filter((f) => f.kind === kind).map((f) => f.text)).slice(0, 30);
  return { description: sellingDescription(product.description)?.slice(0, 4000) ?? null, features: texts("FEATURE"), benefits: texts("BENEFIT") };
}
