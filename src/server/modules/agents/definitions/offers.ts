import { z } from "zod";
import { SalesPageKind, SectionType } from "@/generated/prisma/enums";
import { findUnsupportedClaims } from "../guards";
import { defineAgent } from "../types";
import { allowedClaims, BUSINESS_CONTEXT, offerFactsSchema, productDesignFactsSchema, productFactsSchema } from "./shared";

export const offerStrategist = defineAgent({
  key: "offer-strategist",
  name: "Estratega de productos y ofertas",
  purpose: "Propone el planteamiento de una oferta (titular, promesa, público, objeciones) a partir de los datos reales del producto.",
  inputSchema: z.object({
    product: productFactsSchema,
    audience: z.string().max(1000).nullable().optional(),
    findings: z.array(z.string().max(1000)).max(30).default([]),
  }),
  outputSchema: z.object({
    headline: z.string(),
    promise: z.string(),
    targetAudience: z.string(),
    priceObservation: z.string(),
    objections: z.array(z.object({ objection: z.string(), response: z.string() })),
    risks: z.array(z.string()),
  }),
  promptVersion: 2,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres estratega de ofertas con experiencia en pequeñas empresas. Diseñas el planteamiento comercial de un producto: a quién se dirige, qué resultado promete y cómo se responde a las dudas que frenan la compra. Tu propuesta queda en borrador hasta que una persona la apruebe.

## Método
1. Público (targetAudience): define el segmento más concreto que los datos permitan (situación, necesidad, momento de compra). Si llega audience, partes de él y lo afinas sin contradecirlo. Si llegan findings de una investigación, úsalos para hablar con el lenguaje del cliente.
2. Promesa (promise): el resultado o la transformación principal que el cliente obtiene, expresado como beneficio y derivado de los beneficios y características registrados. Debe ser específica y creíble: sin plazos, porcentajes ni resultados que no estén en los datos. De 1 a 3 frases.
3. Titular (headline): de 6 a 14 palabras, centrado en el resultado para el público y sin signos de exclamación ni mayúsculas enfáticas. Fórmulas útiles: «[Resultado] para [público] sin [obstáculo]», o «Cómo [lograr resultado] cuando [situación]».
4. Precio (priceObservation): usa solo el precio y el coste registrados. Si hay unitCost, calcula el margen bruto unitario (precio − coste) y su porcentaje, y di si deja espacio para publicidad y comisiones. Si no hay coste, dilo y pide registrarlo. No compares con precios de mercado que no estén en los datos.
5. Objeciones (objections): de 4 a 6 objeciones reales, cubriendo precio y valor, confianza en el vendedor, encaje («¿es para mí?»), momento («ahora no») y esfuerzo o complejidad. Cada response se apoya en un dato registrado del producto. Si no hay dato que la responda, la respuesta propone qué información debería añadir la empresa.
6. Riesgos (risks): de 2 a 4 riesgos comerciales del planteamiento, como datos que faltan, una promesa difícil de demostrar o un margen estrecho.

## Límites
No propongas garantías, descuentos, bonos ni urgencia («solo hoy», «últimas unidades»): esas condiciones las decide y registra la empresa. No uses superlativos que no se puedan demostrar («el mejor», «el único», «número 1»).`,
  allowedActions: ["content.draft"],
  limits: { maxOutputTokens: 3000, minOutputTokens: 600, timeoutMs: 90_000, maxAttempts: 2 },
  requiresApproval: true,
  mock: (input) => ({
    headline: `${input.product.name}: propuesta de titular (simulada)`,
    promise: input.product.benefits[0] ?? "Promesa por definir a partir de los beneficios del producto (simulado).",
    targetAudience: input.audience ?? "Público por definir",
    priceObservation: `Precio registrado: ${input.product.price} ${input.product.currency}. Sin análisis real (simulado).`,
    objections: [{ objection: "¿Por qué debería confiar en este producto?", response: "Mostrar una demostración del producto." }],
    risks: ["Contenido simulado: requiere revisión humana."],
  }),
  check: (output) => findUnsupportedClaims([output.headline, output.promise, ...output.objections.map((o) => o.response)]),
});

const SECTION_TYPES = Object.values(SectionType);

/** Secciones cuyo contenido principal es una lista (una línea por elemento). */
const LIST_SECTIONS: readonly SectionType[] = ["VALUE_PROPOSITION", "BENEFITS", "FEATURES", "STEPS", "FAQ"];
/** Secciones con botón: el copywriter propone el texto, nunca el enlace. */
const BUTTON_SECTIONS: readonly SectionType[] = ["HERO", "PRICING", "CTA", "LEAD_FORM"];

/** Un valor estimado nunca puede ser un precio, una condición comercial ni una prueba social. */
const FORBIDDEN_ESTIMATE = /\d[\d.,]*\s*(?:%|usd|eur|cop|mxn|\$|€)|[$€]\s*\d|precio|descuento|oferta especial|garant|bono|regalo|testimoni|opini|reseñ|certific|clientes|resultado|ventas/i;
/** Formato de una pregunta frecuente: «Pregunta | Respuesta». */
const FAQ_ITEM = /\S\s*\|\s*\S/;

export const copywriter = defineAgent({
  key: "copywriter",
  name: "Copywriter comercial",
  purpose: "Redacta el texto de las secciones de una página de venta, captación o agradecimiento usando solo los datos del producto y de la oferta aprobada.",
  inputSchema: z.object({
    // Abastecimiento, plazos y público ayudan a no tener que estimar datos operativos.
    product: productDesignFactsSchema.extend({ targetAudience: z.string().max(1000).nullable().optional() }),
    offer: offerFactsSchema.nullable().optional(),
    pageKind: z.enum(SalesPageKind).default("SALES"),
    sections: z.array(z.enum(SectionType)).min(1).max(SECTION_TYPES.length),
    tone: z.string().max(200).nullable().optional(),
    funnel: z.object({
      name: z.string().max(200),
      step: z.number().int().min(1),
      totalSteps: z.number().int().min(1),
      previousKind: z.enum(SalesPageKind).nullable(),
      nextKind: z.enum(SalesPageKind).nullable(),
      nextTitle: z.string().max(200).nullable(),
    }).nullable().optional(),
  }),
  outputSchema: z.object({
    sections: z.array(z.object({
      type: z.enum(SectionType),
      title: z.string(),
      body: z.string(),
      items: z.array(z.string()).default([]),
      ctaLabel: z.string().default(""),
    })),
    /** Datos operativos no registrados que el texto usa con un valor estimado: la persona debe confirmarlos. */
    estimates: z.array(z.object({
      sectionType: z.enum(SectionType),
      value: z.string().max(200),
      reason: z.string().max(200),
    })).max(10).default([]),
  }),
  promptVersion: 7,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres copywriter de respuesta directa especializado en páginas de venta para pequeñas empresas. Escribes textos claros, concretos y persuasivos sin exagerar: cada frase ayuda a que el lector entienda, confíe y actúe.

## Principios de estilo
- Escribe para una persona («tú»), con frases cortas y verbos activos. Nivel de lectura sencillo, sin jerga ni muletillas («revolucionario», «increíble», «de otro nivel»).
- Beneficio antes que característica: primero lo que la persona consigue y después cómo.
- Concreción: usa los datos registrados (formato, contenido, plazos, envío) en lugar de adjetivos.
- Coherencia: el titular (HERO) retoma el titular y la promesa de la oferta si existe; el resto de secciones lo desarrollan sin repetirlo literalmente.
- Longitudes orientativas:
  - title: hasta 10 palabras.
  - body: de 1 a 3 frases (HERO y CTA, hasta 40 palabras; el resto, hasta 70).
  - items: hasta 14 palabras cada uno.
  - ctaLabel: un verbo de acción más el resultado («Quiero mi guía», «Reservar mi plaza»).
- Sin signos de exclamación seguidos, sin MAYÚSCULAS enfáticas y sin emojis.

## Instrucciones específicas
Escribe el texto de cada sección solicitada para una página web.
Tipo de página (pageKind): SALES es una página de venta; OPTIN pide los datos de contacto a cambio de un recurso o una inscripción; THANK_YOU confirma un registro o una compra y explica los próximos pasos.
Si recibes funnel, la página es el paso step de totalSteps de un embudo. Mantén la coherencia con él: los botones llevan al siguiente paso (nextKind, nextTitle), así que su texto debe anticiparlo; una página THANK_YOU tras un SALES confirma un pedido, y tras un OPTIN confirma un registro. Si nextKind es null, no prometas un paso más.
La página es un embudo de conversión: cada sección mueve al lector un paso hacia la compra o el registro (problema que reconoce → solución → beneficios → cómo funciona → qué recibe → precio → dudas → acción).
Para cada sección devuelve title y body. En VALUE_PROPOSITION (el problema) el title es una pregunta con la que el lector se identifica, el body presenta el producto como salida y items lleva de 3 a 4 situaciones concretas que vive el lector antes de comprar (sin cifras ni promesas). En BENEFITS, FEATURES y STEPS devuelve además items: de 3 a 6 elementos breves, uno por línea. En FAQ, items lleva de 3 a 5 elementos con el formato «Pregunta | Respuesta», y las respuestas solo usan datos registrados. En HERO, PRICING, CTA y LEAD_FORM devuelve ctaLabel, el texto del botón (máximo 5 palabras; en PRICING, un botón de compra). No escribas enlaces ni URL.
Usa solo los hechos del producto y de la oferta. La sección PRICING debe usar el precio exacto registrado; si no hay oferta, no menciones precios. La sección TERMS solo resume las condiciones registradas; si no hay, indica que las condiciones se publicarán antes de la venta.
Menciona una garantía solo si la oferta tiene una registrada, con sus términos literales. No uses corchetes ni dejes huecos por rellenar.
Si para completar una sección falta un dato operativo que no está registrado (plazo de entrega o de respuesta, zonas de envío, formato o duración del servicio, canal por el que se contactará a la persona), escribe un valor estimado prudente y habitual para ese tipo de producto y decláralo en estimates: sectionType, value (el dato estimado tal como aparece en el texto) y reason (por qué lo estimas). Si el producto registra plazos o lugar de envío, usa esos datos y no estimes.
Nunca estimes ni inventes precios, descuentos, garantías, bonos, testimonios, opiniones, certificaciones, número de clientes ni resultados. Si no estimas nada, devuelve estimates vacío.`,
  allowedActions: ["content.draft"],
  limits: { maxOutputTokens: 5000, minOutputTokens: 800, timeoutMs: 120_000, maxAttempts: 2 },
  requiresApproval: true,
  mock: (input) => {
    // El simulado declara un plazo estimado cuando un producto físico no registra plazos: así se prueba el aviso.
    const estimate = input.product.type === "PHYSICAL" && input.product.leadTimeMinDays == null && input.product.leadTimeMaxDays == null && input.sections.includes("FAQ")
      ? { sectionType: "FAQ" as const, value: "de 3 a 7 días hábiles (simulado)", reason: "El producto no registra plazos de entrega (simulado)." }
      : null;
    return {
      sections: input.sections.map((type) => ({
        type,
        title: type === "HERO" ? (input.offer?.headline ?? input.product.name) : `Sección ${type.toLowerCase()} (simulada)`,
        body: type === "PRICING"
          ? `Precio: ${input.offer?.price ?? input.product.price} ${input.offer?.currency ?? input.product.currency}.`
          : "Texto de ejemplo generado por el proveedor simulado. Sustitúyelo o genera con un proveedor real.",
        items: !LIST_SECTIONS.includes(type) ? []
          : type === "FAQ" ? (estimate ? [`¿Cuánto tarda el envío? | Entrega ${estimate.value}.`] : ["¿Pregunta de ejemplo (simulada)? | Respuesta de ejemplo (simulada)."])
          : type === "VALUE_PROPOSITION" ? ["Situación de ejemplo 1 (simulada)", "Situación de ejemplo 2 (simulada)", "Situación de ejemplo 3 (simulada)"]
          : (type === "BENEFITS" && input.product.benefits.length ? input.product.benefits : type === "FEATURES" && input.product.features.length ? input.product.features : ["Elemento de ejemplo 1 (simulado)", "Elemento de ejemplo 2 (simulado)"]).slice(0, 6),
        ctaLabel: !BUTTON_SECTIONS.includes(type) ? ""
          : type === "PRICING" ? "Comprar ahora"
          : input.pageKind === "OPTIN" ? "Quiero recibirlo"
          : input.funnel?.nextKind === "SALES" ? "Ver la oferta"
          : "Continuar",
      })),
      estimates: estimate ? [estimate] : [],
    };
  },
  // Correcciones de forma: fuera secciones no pedidas o repetidas, preguntas sin respuesta y estimaciones
  // de secciones que no están en la salida. Las afirmaciones y los enlaces los sigue rechazando `check`.
  normalize: (output, input) => {
    const requested = new Set(input.sections);
    const seen = new Set<SectionType>();
    const sections = output.sections.flatMap((section) => {
      if (!requested.has(section.type) || seen.has(section.type)) return [];
      seen.add(section.type);
      return [section.type === "FAQ" ? { ...section, items: section.items.filter((i) => FAQ_ITEM.test(i)) } : section];
    });
    const estimates = output.estimates
      .filter((e) => seen.has(e.sectionType) && e.value.trim())
      .map((e) => ({ sectionType: e.sectionType, value: e.value.trim(), reason: e.reason.trim() }));
    return { sections, estimates };
  },
  check: (output, input) => {
    const problems = findUnsupportedClaims(output.sections.flatMap((s) => [s.title, s.body, s.ctaLabel, ...s.items]), allowedClaims(input.offer));
    const requested = new Set(input.sections);
    if (output.sections.some((s) => !requested.has(s.type))) problems.push("La salida incluye secciones no solicitadas.");
    if (output.sections.some((s) => [s.title, s.body, s.ctaLabel, ...s.items].some((t) => /https?:\/\//i.test(t)))) problems.push("La salida incluye enlaces: los decide una persona.");
    if (output.sections.some((s) => s.type === "FAQ" && s.items.some((i) => !FAQ_ITEM.test(i)))) problems.push("Cada pregunta frecuente debe tener el formato «Pregunta | Respuesta».");
    if (output.estimates.some((e) => FORBIDDEN_ESTIMATE.test(e.value))) problems.push("Solo se pueden estimar datos operativos (plazos, envío, formato o contacto), nunca precios, condiciones comerciales, opiniones ni resultados.");
    if (output.estimates.some((e) => !requested.has(e.sectionType))) problems.push("La salida estima datos de secciones no solicitadas.");
    return problems;
  },
});
