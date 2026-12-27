import { z } from "zod";
import { dec } from "@/lib/money";
import {
  bumpPriceProblems,
  downsellDistinctProblems,
  downsellPriceProblems,
  roundProposedPrice,
  upsellPriceProblems,
} from "@/server/modules/offers/complementary-rules";
import {
  IMAGE_BRIEF_MAX,
  imagePromptProblems,
  mockImageScene,
  paletteClause,
  ratioPromptProblems,
  withImageClosing,
  withRatioClosing,
} from "@/server/modules/sales-pages/image-prompts";
import { findUnsupportedClaims } from "../guards";
import { DISCOUNT_PATTERN, findUrgency, findUrls, offendingExcerpt, REWARD_PATTERN, stripKnownNames } from "../honesty";
import { findSensitiveClaims } from "../sensitive-claims";
import { defineAgent } from "../types";
import { BUSINESS_CONTEXT, offerFactsSchema, productDesignFactsSchema } from "./shared";

/**
 * Estratega de ofertas complementarias (etapas 4 y 5 del método de `.claude/skills/embudo-de-ventas`, con las
 * variantes de `references/variantes-producto.md`). En una sola ejecución propone el order bump, el upsell y el
 * downsell de la oferta aprobada, el texto de la casilla del bump y el de las dos páginas cortas. El precio es una
 * PROPUESTA declarada (`proposedPrice`, cadena decimal): no se usa en ninguna página hasta que una persona (o la
 * regla del dueño único) aprueba la oferta complementaria. Sin enlaces, garantías, bonos, descuentos ni urgencia.
 */

/** Cadena decimal del precio propuesto (sin coma flotante del JSON): «39000» o «49.90». */
const PRICE = /^\d{1,12}(?:\.\d{1,2})?$/;
/** Importes en textos que no son el precio: el precio solo va en `proposedPrice`. */
const AMOUNT = /\d[\d.,]*\s*(?:cop|usd|eur|mxn|\$|€)|[$€]\s*\d/i;
/** Bonos (la oferta no los registra para las complementarias). */
const BONUS = /\bbon(?:o|os|us)\b/i;
/** Pago en cuotas o a plazos: solo si las condiciones de compra registradas ya lo mencionan. */
const INSTALLMENTS = /cuotas?|a\s+plazos|pago\s+(?:en|a)\s+plazos/i;
/** Corchetes: las ofertas complementarias no llevan textos por completar (los nombres reales se quitan antes, O-1). */
const BRACKET = /[[\]]/;

const PAGE_SECTION_TYPES = ["HERO", "VALUE_PROPOSITION", "FEATURES"] as const;
type PageSectionType = (typeof PAGE_SECTION_TYPES)[number];
const SECTION_NAME: Record<PageSectionType, string> = { HERO: "titular", VALUE_PROPOSITION: "por qué ahora", FEATURES: "qué incluye" };

const inputSchema = z.object({
  // Solo digital y físico: la skill no describe la variante para servicios (S-6).
  product: productDesignFactsSchema.extend({ type: z.enum(["DIGITAL", "PHYSICAL"]) }),
  /** Versión APROBADA de la oferta principal. `purchaseConditions` dice si existen cuotas. */
  offer: offerFactsSchema.extend({ name: z.string().max(200), purchaseConditions: z.string().max(4000).nullable() }),
  /** Color de acento de la página de venta (#rrggbb) para la paleta de los prompts. */
  accent: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional(),
});

const proposal = {
  name: z.string(),
  includes: z.string(),
  rationale: z.string(),
  proposedPrice: z.string(),
  priceNote: z.string(),
};

const pageCopySchema = z.object({
  headline: z.string(),
  whyNow: z.string(),
  includesItems: z.array(z.string()).min(2).max(6),
  sections: z.array(z.object({ type: z.enum(PAGE_SECTION_TYPES), imageBrief: z.string(), imagePrompt: z.string() })).min(1).max(6),
});

const outputSchema = z.object({
  orderBump: z.object({ ...proposal, headline: z.string(), valueLine: z.string(), imageBrief: z.string(), imagePrompt: z.string() }),
  upsell: z.object({ ...proposal, page: pageCopySchema }),
  downsell: z.object({ ...proposal, differsFromUpsell: z.string(), page: pageCopySchema }),
});

type Input = z.infer<typeof inputSchema>;
export type OfferComplementsOutput = z.infer<typeof outputSchema>;
type PageCopy = z.infer<typeof pageCopySchema>;

const clip = (text: string, max: number) => text.trim().replace(/\s+/g, " ").slice(0, max);

function shapePage(page: PageCopy): PageCopy {
  const seen = new Set<PageSectionType>();
  return {
    headline: clip(page.headline, 120),
    whyNow: clip(page.whyNow, 600),
    includesItems: page.includesItems.map((i) => clip(i, 200)).filter(Boolean),
    sections: page.sections.flatMap((s) => {
      if (seen.has(s.type)) return [];
      seen.add(s.type);
      return [{ type: s.type, imageBrief: clip(s.imageBrief, IMAGE_BRIEF_MAX), imagePrompt: withImageClosing(s.type, s.imagePrompt) }];
    }),
  };
}

const roundedPrice = (raw: string, currency: string) => (PRICE.test(raw.trim()) ? roundProposedPrice(raw.trim(), currency).toFixed() : raw.trim());

function pageTexts(page: PageCopy): string[] {
  return [page.headline, page.whyNow, ...page.includesItems];
}

/** Textos que verá el cliente (sin la nota interna del precio). */
function customerTexts(o: OfferComplementsOutput): string[] {
  return [
    o.orderBump.name, o.orderBump.includes, o.orderBump.rationale, o.orderBump.headline, o.orderBump.valueLine,
    o.upsell.name, o.upsell.includes, o.upsell.rationale, ...pageTexts(o.upsell.page),
    o.downsell.name, o.downsell.includes, o.downsell.rationale, o.downsell.differsFromUpsell, ...pageTexts(o.downsell.page),
  ];
}

function priceProblems(o: OfferComplementsOutput, input: Input): string[] {
  const problems: string[] = [];
  const entries = [["order bump", o.orderBump.proposedPrice], ["upsell", o.upsell.proposedPrice], ["downsell", o.downsell.proposedPrice]] as const;
  for (const [name, raw] of entries) {
    if (!PRICE.test(raw.trim())) problems.push(`El precio propuesto del ${name} debe ser un número decimal sin símbolos (p. ej. 39000 o 49.90).`);
  }
  if (problems.length) return problems;
  const currency = input.offer.currency;
  const main = { amount: dec(input.offer.price), currency };
  const upsell = { amount: dec(o.upsell.proposedPrice.trim()), currency };
  problems.push(
    ...bumpPriceProblems(main, { amount: dec(o.orderBump.proposedPrice.trim()), currency }),
    ...upsellPriceProblems(main, upsell),
    ...downsellPriceProblems(upsell, { amount: dec(o.downsell.proposedPrice.trim()), currency }),
  );
  return problems;
}

function imageProblems(o: OfferComplementsOutput): string[] {
  const problems: string[] = [];
  if (!o.orderBump.imageBrief.trim()) problems.push("Falta la imagen sugerida (imageBrief) del order bump.");
  problems.push(...ratioPromptProblems(o.orderBump.imagePrompt, "1:1", "order bump"));
  for (const [kind, page] of [["upsell", o.upsell.page], ["downsell", o.downsell.page]] as const) {
    for (const type of PAGE_SECTION_TYPES) {
      const section = page.sections.find((s) => s.type === type);
      const name = `${SECTION_NAME[type]} del ${kind}`;
      if (!section) {
        problems.push(`Falta la imagen de la sección «${name}» (${type}).`);
        continue;
      }
      if (!section.imageBrief.trim()) problems.push(`Falta la imagen sugerida (imageBrief) de «${name}».`);
      if (!section.imagePrompt.trim()) problems.push(`Falta el prompt de imagen de «${name}».`);
      problems.push(...imagePromptProblems(type, section.imagePrompt, name));
    }
  }
  return problems;
}

function honestyProblems(o: OfferComplementsOutput, input: Input): string[] {
  const customer = customerTexts(o);
  const all = [...customer, o.orderBump.priceNote, o.upsell.priceNote, o.downsell.priceNote];
  const names = [input.product.name, input.offer.name, input.offer.headline];
  const problems = [
    ...findUnsupportedClaims(all, []),
    ...findUrgency(all),
    ...findUrls(all),
    ...findSensitiveClaims(all),
  ];
  if (customer.some((t) => REWARD_PATTERN.test(t))) problems.push(`No ofrezcas cupones, regalos, productos gratis ni porcentajes: no están registrados${offendingExcerpt(customer, REWARD_PATTERN)}. Los porcentajes sobre el precio solo van en priceNote.`);
  if (all.some((t) => BONUS.test(t))) problems.push(`No ofrezcas bonos: la oferta no los registra${offendingExcerpt(all, BONUS)}.`);
  if (all.some((t) => DISCOUNT_PATTERN.test(t))) problems.push(`No hables de descuentos, rebajas, «más barato», «precio especial» ni la segunda unidad con descuento: describe en qué es más simple o qué añade${offendingExcerpt(all, DISCOUNT_PATTERN)}.`);
  if (all.some((t) => BRACKET.test(stripKnownNames(t, names)))) problems.push("No uses corchetes ni textos por completar en las ofertas complementarias.");
  const pricedTexts = [
    o.orderBump.name, o.orderBump.includes, o.orderBump.headline, o.orderBump.valueLine,
    o.upsell.name, o.upsell.includes, ...pageTexts(o.upsell.page),
    o.downsell.name, o.downsell.includes, ...pageTexts(o.downsell.page),
  ];
  if (pricedTexts.some((t) => AMOUNT.test(stripKnownNames(t, names)))) {
    problems.push("El precio no va en los nombres, titulares, línea de valor, «qué incluye» ni en las páginas: solo en proposedPrice.");
  }
  if (!INSTALLMENTS.test(input.offer.purchaseConditions ?? "") && all.some((t) => INSTALLMENTS.test(t))) {
    problems.push("Solo propone el pago en cuotas si las condiciones de compra de la oferta ya lo mencionan.");
  }
  return problems;
}

function emptyProblems(o: OfferComplementsOutput): string[] {
  const required: [string, string][] = [
    ["el nombre del order bump", o.orderBump.name], ["qué incluye el order bump", o.orderBump.includes], ["el titular de la casilla del order bump", o.orderBump.headline], ["la línea de valor del order bump", o.orderBump.valueLine],
    ["el nombre del upsell", o.upsell.name], ["qué incluye el upsell", o.upsell.includes], ["el titular de la página de upsell", o.upsell.page.headline],
    ["el nombre del downsell", o.downsell.name], ["qué incluye el downsell", o.downsell.includes], ["en qué se diferencia el downsell del upsell", o.downsell.differsFromUpsell], ["el titular de la página de downsell", o.downsell.page.headline],
  ];
  return required.filter(([, value]) => !value.trim()).map(([name]) => `Falta ${name}.`);
}

/** Propuesta determinista del proveedor simulado, por tipo de producto y con precios dentro de las reglas. */
function mockOutput(input: Input): OfferComplementsOutput {
  const physical = input.product.type === "PHYSICAL";
  const currency = input.offer.currency;
  const main = dec(input.offer.price);
  const bump = roundProposedPrice(main.mul("0.20"), currency);
  const upsell = roundProposedPrice(main.mul("2.5"), currency);
  // Físico: la unidad sin accesorios no cuesta más que la oferta principal (D-3 de la fase 4).
  const downsell = roundProposedPrice(physical ? main.mul("0.8") : upsell.mul("0.6"), currency);
  const productType = input.product.type;
  const prompt = (type: PageSectionType) => withImageClosing(type, `${mockImageScene(type, productType)}, ${paletteClause(input.accent)}`);
  const page = (headline: string, whyNow: string, items: string[]): PageCopy => ({
    headline,
    whyNow,
    includesItems: items,
    sections: PAGE_SECTION_TYPES.map((type) => ({ type, imageBrief: `Imagen sugerida de ejemplo para «${SECTION_NAME[type]}» (simulada): sustitúyela por una real.`, imagePrompt: prompt(type) })),
  });
  const name = input.product.name;
  const priceNote = (what: string) => `Precio propuesto por la IA simulada (${what}). Revísalo antes de aprobarlo.`;
  return physical
    ? {
      orderBump: {
        name: "Accesorio de uso diario (simulado)",
        includes: `Un accesorio que se usa con ${name} todos los días (simulado).`,
        rationale: "Se usa con el producto y facilita su uso desde el primer día (simulado).",
        proposedPrice: bump.toFixed(),
        priceNote: priceNote("una quinta parte del precio principal"),
        headline: "Añade el accesorio (simulado)",
        valueLine: "Úsalo junto al producto desde que lo recibas (simulado).",
        imageBrief: "Foto real del accesorio junto al producto: el generador no reproduce tu producto exacto (simulado).",
        imagePrompt: withRatioClosing(`${mockImageScene("FEATURES", productType)}, ${paletteClause(input.accent)}`, "1:1"),
      },
      upsell: {
        name: "Kit completo (simulado)",
        includes: `${name} con todos sus accesorios en un solo kit (simulado).`,
        rationale: "Es el siguiente paso lógico: tener todo lo necesario en un solo envío (simulado).",
        proposedPrice: upsell.toFixed(),
        priceNote: priceNote("de mayor valor que la oferta principal"),
        page: page("Completa tu pedido con el kit (simulado)", "Ya elegiste el producto: el kit reúne lo que necesitas para usarlo (simulado).", ["El producto con sus accesorios (simulado)", "Todo en un solo envío (simulado)"]),
      },
      downsell: {
        name: "Unidad sin accesorios (simulado)",
        includes: "La unidad sola, sin los accesorios del kit (simulado).",
        rationale: "Una opción más sencilla para quien no necesita el kit (simulado).",
        differsFromUpsell: "No incluye los accesorios: solo la unidad (simulado).",
        proposedPrice: downsell.toFixed(),
        priceNote: priceNote("por debajo del upsell y del precio principal"),
        page: page("Una opción más sencilla (simulado)", "Si el kit no es para ti, puedes llevar solo la unidad (simulado).", ["La unidad sola (simulado)", "Sin accesorios adicionales (simulado)"]),
      },
    }
    : {
      orderBump: {
        name: "Plantillas de aplicación (simulado)",
        includes: `Plantillas descargables para aplicar ${name} desde el primer día (simulado).`,
        rationale: "Se usa con el producto: cada lección tiene su plantilla lista para usar (simulado).",
        proposedPrice: bump.toFixed(),
        priceNote: priceNote("una quinta parte del precio principal"),
        headline: "Añade las plantillas (simulado)",
        valueLine: "Aplica lo que aprendes desde el primer día (simulado).",
        imageBrief: "Mockup de las plantillas en una laptop y un celular (simulado).",
        imagePrompt: withRatioClosing(`${mockImageScene("FEATURES", productType)}, ${paletteClause(input.accent)}`, "1:1"),
      },
      upsell: {
        name: "Mentoría grupal (simulado)",
        includes: `Sesiones en grupo para resolver dudas y avanzar con ${name} (simulado).`,
        rationale: "Es el siguiente paso lógico: acompañamiento para aplicar lo aprendido (simulado).",
        proposedPrice: upsell.toFixed(),
        priceNote: priceNote("de mayor valor que la oferta principal"),
        page: page("Avanza con acompañamiento (simulado)", "Acabas de empezar: es el momento de tener a quién preguntar (simulado).", ["Sesiones grupales de dudas (simulado)", "Revisión de tus avances (simulado)"]),
      },
      downsell: {
        name: "Guía rápida de implementación (simulado)",
        includes: "Una guía paso a paso para aplicarlo por tu cuenta (simulado).",
        rationale: "Una opción más sencilla para avanzar a tu ritmo (simulado).",
        differsFromUpsell: "Sin sesiones en vivo: una guía para seguir por tu cuenta (simulado).",
        proposedPrice: downsell.toFixed(),
        priceNote: priceNote("por debajo del upsell"),
        page: page("Una opción más sencilla (simulado)", "Si ahora no quieres sesiones en vivo, esta guía te ayuda a avanzar solo (simulado).", ["Guía paso a paso (simulado)", "Para seguir a tu ritmo (simulado)"]),
      },
    };
}

export const offerComplements = defineAgent({
  key: "offer-complements",
  name: "Estratega de ofertas complementarias",
  purpose: "Propone el order bump, el upsell y el downsell de una oferta aprobada, con su precio propuesto, el texto de la casilla del checkout y las dos páginas cortas. Nada se usa hasta que se aprueba.",
  inputSchema,
  outputSchema,
  promptVersion: 3,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres estratega de ofertas. A partir del producto y de su oferta APROBADA (offer.price y offer.currency son el precio principal), propones tres ofertas complementarias que suben el valor del pedido sin engañar: el order bump del checkout, el upsell tras la compra y el downsell que solo ve quien rechaza el upsell. Todo queda en borrador: una persona aprueba cada oferta antes de usarla.

## Reglas del método
- Order bump: un complemento pequeño que se usa con el producto (no otro producto distinto). Su precio está entre el 10 % y el 30 % del precio principal. Se ofrece como casilla en el checkout: headline (titular corto, hasta 8 palabras) y valueLine (una línea de valor, hasta 20 palabras).
- Upsell: de mayor valor que la oferta principal (precio mayor que el principal) y el siguiente paso lógico tras comprar.
- Downsell: se ofrece solo si se rechaza el upsell. Es otra oferta distinta, más simple y de menor precio que el upsell; nunca el mismo producto rebajado. En differsFromUpsell explica en qué es más simple.
- Precios: proposedPrice es una cadena decimal sin símbolos ni separadores de miles (p. ej. «39000» o «49.90»), en la moneda de la oferta. En priceNote explica por qué ese precio y su relación con el principal. El precio es una propuesta: no lo escribas en ningún otro campo. Tampoco escribas porcentajes fuera de priceNote: en rationale explica por qué complementa al producto, sin hablar del precio.

## Catálogo por tipo de producto (product.type)
- DIGITAL: order bump = plantillas, audio, minicurso o taller grabado; upsell = mentoría, comunidad o versión avanzada; downsell = versión básica, o pago en cuotas solo si offer.purchaseConditions ya menciona las cuotas.
- PHYSICAL: order bump = accesorio o repuesto que el producto registre; si no registra ninguno, propón solo «Preparación y envío prioritario» (nunca un soporte, estuche, cable ni otra pieza que no conste); upsell = pack de 2 o 3 unidades o kit; downsell = unidad sin accesorios, con un precio que no supera el principal; si el producto no registra accesorios, un pack más pequeño que el upsell y de menor precio que él.

## Páginas de upsell y downsell
Para cada una devuelve page: headline (titular), whyNow (por qué tiene sentido ahora, en 1 o 2 frases, sin presión ni urgencia), includesItems (de 2 a 6 elementos de qué incluye) y sections con una imagen por sección: HERO, VALUE_PROPOSITION y FEATURES. El botón «Sí, lo quiero», el rechazo «No, gracias», el precio y los enlaces los pone la aplicación: no los escribas.

## Imágenes
imageBrief en español (qué imagen usar y por qué, máximo 500 caracteres). imagePrompt en inglés, un párrafo: sujeto, acción, entorno, encuadre, luz, estilo, paleta (si recibes accent, «color accents of» y ese hexadecimal; si no, «neutral palette») y ánimo. Termina exactamente en «no text, no letters, no logos, no watermark --ar N:M»: 1:1 en el order bump, 16:9 en HERO y 4:5 en el resto. Nunca pidas texto en la imagen (ni con comillas ni sin ellas: nada de «with the words», «text saying», «headline», «caption», «logo of», «lettering» ni «typography») y no escribas enlaces. Para dejar sitio al titular, escribe «negative space on the right third for headline».

## Prohibido
No inventes ni ofrezcas descuentos, rebajas, «más barato», «precio especial», la segunda unidad con descuento, bonos, regalos, cupones, productos gratis, garantías (tampoco garantía extendida), urgencia («solo hoy», «últimas unidades», cupos limitados), testimonios, opiniones, cifras de resultados ni enlaces. No uses corchetes. En salud no digas que cura o trata; en finanzas no prometas ingresos. Usa solo los datos del producto y de la oferta: en includes e includesItems no inventes accesorios, repuestos, guías ni piezas que no estén registrados. En PHYSICAL, si no hay accesorios registrados, el upsell es un pack de unidades del mismo producto y el downsell una versión más simple del upsell (p. ej. 2 unidades en lugar de 3), nunca la misma unidad que ya se compró.`,
  allowedActions: ["content.draft"],
  // Peor caso: 2 × 120 s + 0,5 s = 240,5 s; cabe en el paso «Ofertas complementarias» (840 s).
  limits: { maxOutputTokens: 6000, minOutputTokens: 1200, timeoutMs: 120_000, maxAttempts: 2 },
  requiresApproval: true,
  mock: mockOutput,
  // Correcciones de forma: recortes, precios redondeados (COP sin decimales), cierre y proporción de los prompts y
  // fuera las secciones repetidas. Las reglas de precio, honestidad e imágenes las sigue rechazando `check`.
  normalize: (output, input) => {
    const currency = input.offer.currency;
    const base = <T extends { name: string; includes: string; rationale: string; proposedPrice: string; priceNote: string }>(p: T): T => ({
      ...p,
      name: clip(p.name, 120),
      includes: p.includes.trim().slice(0, 1000),
      rationale: p.rationale.trim().slice(0, 1000),
      proposedPrice: roundedPrice(p.proposedPrice, currency),
      priceNote: p.priceNote.trim().slice(0, 500),
    });
    return {
      orderBump: {
        ...base(output.orderBump),
        headline: clip(output.orderBump.headline, 80),
        valueLine: clip(output.orderBump.valueLine, 160),
        imageBrief: clip(output.orderBump.imageBrief, IMAGE_BRIEF_MAX),
        imagePrompt: withRatioClosing(output.orderBump.imagePrompt, "1:1"),
      },
      upsell: { ...base(output.upsell), page: shapePage(output.upsell.page) },
      downsell: { ...base(output.downsell), differsFromUpsell: clip(output.downsell.differsFromUpsell, 500), page: shapePage(output.downsell.page) },
    };
  },
  check: (output, input) => {
    const problems = [
      ...emptyProblems(output),
      ...priceProblems(output, input),
      ...downsellDistinctProblems(output.upsell, { name: output.downsell.name, includes: output.downsell.includes, rationale: `${output.downsell.rationale} ${output.downsell.differsFromUpsell}` }),
      ...honestyProblems(output, input),
      ...imageProblems(output),
    ];
    return [...new Set(problems)];
  },
});
