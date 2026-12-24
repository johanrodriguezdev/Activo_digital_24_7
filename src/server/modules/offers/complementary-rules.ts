import type { ComplementaryOfferKind, ComplementaryOfferStatus } from "@/generated/prisma/enums";
import { formatMoney } from "@/lib/format";
import { dec, Decimal, type DecimalInput } from "@/lib/money";
import type { OfferFacts } from "@/server/modules/agents/definitions/shared";
import { DISCOUNT_PATTERN, normalizeForCompare } from "@/server/modules/agents/honesty";

/**
 * Reglas de las ofertas complementarias (etapas 4 y 5 del método de `.claude/skills/embudo-de-ventas`):
 * - order bump: entre el 10 % y el 30 % del precio principal, y se usa CON el producto;
 * - upsell: de mayor valor que la oferta principal, el «siguiente paso lógico»;
 * - downsell: solo si se rechaza el upsell; más barato y más simple, nunca el mismo producto rebajado.
 * Funciones puras, sin base de datos ni `server-only`: las usan el agente, el servicio, la publicación, la
 * pantalla y las pruebas. Todo importe se calcula con `Decimal` (@/lib/money), nunca con números de coma flotante.
 */

export interface Money {
  amount: DecimalInput;
  currency: string;
}

/** Texto de rechazo por defecto de las páginas de upsell y downsell. Lo fija el código, nunca el modelo. */
export const DEFAULT_DECLINE_LABEL = "No, gracias";

const BUMP_MIN = new Decimal("0.10");
const BUMP_MAX = new Decimal("0.30");

const money = (value: DecimalInput, currency: string) => `${formatMoney(dec(value), currency)} ${currency}`;

/** Rango recomendado del order bump: 10 % y 30 % del precio principal, extremos incluidos. */
export function orderBumpRange(main: DecimalInput): { min: Decimal; max: Decimal } {
  const price = dec(main);
  return { min: price.mul(BUMP_MIN), max: price.mul(BUMP_MAX) };
}

function currencyProblems(main: Money, other: Money, name: string): string[] {
  return other.currency.toUpperCase() === main.currency.toUpperCase()
    ? []
    : [`El ${name} debe usar la moneda de la oferta principal (${main.currency}).`];
}

function positiveProblems(value: Money, name: string): string[] {
  return dec(value.amount).gt(0) ? [] : [`El ${name} debe costar más de 0.`];
}

/** Order bump: misma moneda, mayor que 0 y entre el 10 % y el 30 % del precio principal. */
export function bumpPriceProblems(main: Money, bump: Money): string[] {
  const problems = [...currencyProblems(main, bump, "order bump"), ...positiveProblems(bump, "order bump")];
  if (problems.length) return problems;
  const { min, max } = orderBumpRange(main.amount);
  const price = dec(bump.amount);
  if (price.lt(min) || price.gt(max)) {
    problems.push(`El order bump debe costar entre el 10 % y el 30 % del precio principal (${money(min, main.currency)} – ${money(max, main.currency)}).`);
  }
  return problems;
}

/** Upsell: misma moneda y precio mayor que el de la oferta principal. */
export function upsellPriceProblems(main: Money, upsell: Money): string[] {
  const problems = currencyProblems(main, upsell, "upsell");
  if (problems.length) return problems;
  return dec(upsell.amount).gt(dec(main.amount)) ? [] : [`El upsell debe costar más que la oferta principal (${money(main.amount, main.currency)}).`];
}

/** Downsell: misma moneda que el upsell y precio mayor que 0 y menor que el del upsell. */
export function downsellPriceProblems(upsell: Money, downsell: Money): string[] {
  const problems = [...currencyProblems(upsell, downsell, "downsell"), ...positiveProblems(downsell, "downsell")];
  if (problems.length) return problems;
  return dec(downsell.amount).lt(dec(upsell.amount)) ? [] : [`El downsell debe costar menos que el upsell (${money(upsell.amount, upsell.currency)}).`];
}

/**
 * El downsell es otra oferta, más simple: no repite el nombre ni el contenido del upsell, su nombre no contiene
 * el del upsell y no habla de rebajas ni descuentos (sería el mismo producto rebajado).
 */
export function downsellDistinctProblems(up: { name: string; includes: string }, down: { name: string; includes: string; rationale?: string | null }): string[] {
  const problems: string[] = [];
  const upName = normalizeForCompare(up.name);
  const downName = normalizeForCompare(down.name);
  if (downName && downName === upName) problems.push("El downsell debe tener un nombre distinto del upsell.");
  else if (upName.length >= 3 && downName.includes(upName)) problems.push("El nombre del downsell no puede contener el del upsell: ofrece algo distinto y más simple.");
  const upIncludes = normalizeForCompare(up.includes);
  if (upIncludes && upIncludes === normalizeForCompare(down.includes)) problems.push("El downsell debe incluir algo distinto del upsell, más simple.");
  if ([down.name, down.includes, down.rationale ?? ""].some((t) => DISCOUNT_PATTERN.test(t))) {
    problems.push("El downsell no puede ser el mismo producto rebajado: ofrece algo distinto y más simple, sin descuentos ni rebajas.");
  }
  return problems;
}

/** Precio propuesto redondeado: COP sin decimales; el resto, a 2 decimales (mitad hacia arriba). */
export function roundProposedPrice(value: DecimalInput, currency: string): Decimal {
  return dec(value).toDecimalPlaces(currency.toUpperCase() === "COP" ? 0 : 2, Decimal.ROUND_HALF_UP);
}

/** Rechazos que culpan o avergüenzan a quien dice que no. La publicación los bloquea. */
export const SHAMING_DECLINE: RegExp[] = [
  /prefiero\s+(?:seguir|quedarme|no\b)/i,
  /no\s+quiero\s+(?:mejorar|ahorrar|ganar|aprender|resultados|avanzar|crecer|cambiar)/i,
  /seguir\s+perdiendo/i,
  /sigo\s+(?:igual|perdiendo|sin)/i,
  /me\s+conformo/i,
  /no\s+me\s+importa/i,
  /renuncio/i,
  /soy\s+(?:feliz|fel[ií]z)\s+(?:pagando|perdiendo)/i,
  /(?:tirar|perder)\s+(?:mi\s+)?dinero/i,
];

/** Problemas del texto del rechazo («No, gracias»): vacío o que culpa o avergüenza. */
export function declineLabelProblems(label: string | null): string[] {
  const text = (label ?? "").trim();
  if (!text) return ["Escribe el texto del rechazo, p. ej. «No, gracias»."];
  return SHAMING_DECLINE.some((pattern) => pattern.test(text))
    ? ["El texto de rechazo debe ser neutro: no culpes ni avergüences a quien dice que no (p. ej., «No, gracias»)."]
    : [];
}

interface PricedComplement {
  status: ComplementaryOfferStatus;
  name: string;
  approvedPrice: DecimalInput;
  currency: string;
}

const isApproved = (c: PricedComplement) => c.status === "APPROVED" && c.approvedPrice !== null && c.approvedPrice !== undefined;

/**
 * Texto para pegar en la casilla del checkout externo. Solo existe con la oferta APROBADA (lleva el precio
 * aprobado, nunca el propuesto): «Sí, añade {nombre} por {precio} {moneda}», el titular y la línea de valor.
 */
export function orderBumpCopyText(c: PricedComplement & { bumpHeadline: string | null; bumpValueLine: string | null }): string | null {
  if (!isApproved(c)) return null;
  return [`Sí, añade ${c.name} por ${money(c.approvedPrice, c.currency)}`, c.bumpHeadline?.trim(), c.bumpValueLine?.trim()].filter(Boolean).join("\n");
}

/**
 * Datos de precio de una oferta complementaria aprobada, con la forma de `OfferFacts` para la vista y para
 * `publishProblems`; null si no está APROBADA con precio. Sin garantía, bonos ni condiciones: no los tiene.
 */
export function complementPriceFacts(c: PricedComplement | null | undefined): (OfferFacts & { archived: boolean }) | null {
  if (!c || !isApproved(c)) return null;
  return { headline: c.name, promise: null, price: dec(c.approvedPrice).toFixed(2), currency: c.currency, bonuses: [], guarantee: null, terms: null, archived: false };
}

interface ComplementTexts {
  name: string;
  includes: string;
  rationale?: string | null;
}

/**
 * Reglas duras de una oferta complementaria frente al precio vigente de la principal y al upsell activo: las
 * comprueban la solicitud de aprobación, el manejador de la decisión y la publicación de su página. El rango
 * del order bump no es regla dura para una persona (solo un aviso, `complementWarnings`).
 */
export function complementHardProblems(input: {
  kind: ComplementaryOfferKind;
  self: Money & ComplementTexts;
  main: Money | null;
  upsell: (Money & ComplementTexts) | null;
}): string[] {
  const { kind, self, main, upsell } = input;
  if (!main) return ["La oferta principal no tiene una versión aprobada: apruébala antes que sus ofertas complementarias."];
  if (kind === "ORDER_BUMP") return [...currencyProblems(main, self, "order bump"), ...positiveProblems(self, "order bump")];
  if (kind === "UPSELL") return upsellPriceProblems(main, self);
  if (!upsell) return ["El downsell solo se ofrece si se rechaza un upsell: esta oferta no tiene un upsell activo."];
  return [...downsellPriceProblems(upsell, self), ...downsellDistinctProblems(upsell, self)];
}

/**
 * Avisos para la pantalla, por tipo: el order bump fuera del rango recomendado y las reglas duras que no se
 * cumplen con el precio actual de las ofertas (precio vigente de cada una: el aprobado o, si no, el propuesto).
 */
export function complementWarnings(
  main: Money | null,
  all: { kind: ComplementaryOfferKind; price: DecimalInput; currency: string; name: string; includes: string; rationale?: string | null }[],
): Record<ComplementaryOfferKind, string[]> {
  const out: Record<ComplementaryOfferKind, string[]> = { ORDER_BUMP: [], UPSELL: [], DOWNSELL: [] };
  if (!main) return out;
  const upsell = all.find((c) => c.kind === "UPSELL");
  for (const c of all) {
    const self = { amount: c.price, currency: c.currency, name: c.name, includes: c.includes, rationale: c.rationale };
    if (c.kind === "ORDER_BUMP") {
      const outside = bumpPriceProblems(main, self).length > 0 && currencyProblems(main, self, "order bump").length === 0;
      const { min, max } = orderBumpRange(main.amount);
      if (outside) out.ORDER_BUMP.push(`Fuera del rango recomendado: entre ${money(min, main.currency)} y ${money(max, main.currency)} (10–30 % del precio principal).`);
    }
    const upsellMoney = upsell ? { amount: upsell.price, currency: upsell.currency, name: upsell.name, includes: upsell.includes, rationale: upsell.rationale } : null;
    out[c.kind].push(...complementHardProblems({ kind: c.kind, self, main, upsell: upsellMoney }));
  }
  return { ORDER_BUMP: [...new Set(out.ORDER_BUMP)], UPSELL: [...new Set(out.UPSELL)], DOWNSELL: [...new Set(out.DOWNSELL)] };
}
