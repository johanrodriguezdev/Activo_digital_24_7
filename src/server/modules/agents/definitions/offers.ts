import { z } from "zod";
import { SalesPageKind, SectionType } from "@/generated/prisma/enums";
import { formatPriceMentions } from "@/lib/format";
import { reviewSectionSchema } from "./claims-review";
import { label } from "@/lib/labels";
import { HUMAN_ONLY_SECTION_TYPES, isPlaceholderOnly, SOCIAL_PROOF_PLACEHOLDER } from "@/server/modules/sales-pages/content";
import {
  IMAGE_BRIEF_MAX,
  imagePromptProblems,
  mockImageScene,
  NO_IMAGE_SECTION_TYPES,
  paletteClause,
  staticImageBrief,
  withImageClosing,
} from "@/server/modules/sales-pages/image-prompts";
import { findUnsupportedClaims } from "../guards";
import { FORBIDDEN_ESTIMATE, stripKnownNames } from "../honesty";
import { findSensitiveClaims } from "../sensitive-claims";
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
  promptVersion: 3,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres estratega de ofertas con experiencia en pequeñas empresas. Diseñas el planteamiento comercial de un producto: a quién se dirige, qué resultado promete y cómo se responde a las dudas que frenan la compra. Tu propuesta queda en borrador hasta que una persona la apruebe.

## Método
1. Público (targetAudience): define el segmento más concreto que los datos permitan (situación, necesidad, momento de compra). Si llega audience, partes de él y lo afinas sin contradecirlo. Si llegan findings de una investigación, úsalos para hablar con el lenguaje del cliente.
2. Promesa (promise): el resultado o la transformación principal que el cliente obtiene, expresado como beneficio y derivado de los beneficios y características registrados. Debe ser específica y creíble: sin plazos, porcentajes ni resultados que no estén en los datos. De 1 a 3 frases.
3. Titular (headline): de 6 a 14 palabras, centrado en el resultado para el público y sin signos de exclamación ni mayúsculas enfáticas. Fórmulas útiles: «[Resultado] para [público] sin [obstáculo]», o «Cómo [lograr resultado] cuando [situación]».
4. Precio (priceObservation): usa solo el precio y el coste registrados. Si hay unitCost, calcula el margen bruto unitario (precio − coste) y su porcentaje, y di si deja espacio para publicidad y comisiones. Si no hay coste, dilo y pide registrarlo. No compares con precios de mercado que no estén en los datos.
5. Objeciones (objections): de 4 a 6 objeciones reales, cubriendo precio y valor, confianza en el vendedor, encaje («¿es para mí?»), momento («ahora no») y esfuerzo o complejidad. Cada response se apoya en un dato registrado del producto. Si no hay dato que la responda, la respuesta propone qué información debería añadir la empresa. En headline, promise y response no escribas «garantía», «descuento», «testimonio», «reseñas de clientes» ni «certificado», ni siquiera para decir que faltan: propón una demostración, muestras del contenido o datos de contacto.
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
const LIST_SECTIONS: readonly SectionType[] = ["VALUE_PROPOSITION", "BENEFITS", "FEATURES", "STEPS", "FAQ", "AGITATION", "MECHANISM", "SOCIAL_PROOF"];
/** Secciones con botón: el copywriter propone el texto, nunca el enlace. URGENCY nunca llega al modelo. */
const BUTTON_SECTIONS: readonly SectionType[] = ["HERO", "PRICING", "CTA", "LEAD_FORM"];

/** Formato de una pregunta frecuente: «Pregunta | Respuesta». */
const FAQ_ITEM = /\S\s*\|\s*\S/;
/** Cualquier corchete: solo se admiten en la prueba social (marcadores para que una persona los complete). */
const BRACKET = /[[\]]/;

type CopySection = { type: SectionType; title: string; body: string; items: string[]; ctaLabel: string; imageBrief: string; imagePrompt: string };

const sectionTexts = (s: Pick<CopySection, "title" | "body" | "ctaLabel" | "items">) => [s.title, s.body, s.ctaLabel, ...s.items];

/**
 * Prueba social de la IA: siempre los marcadores fijos. Nada del modelo sobrevive en esta sección, ni siquiera
 * un texto entero entre corchetes («[Más de 500 alumnos felices]» también sería una cifra inventada).
 */
function socialProofPlaceholder(section: CopySection): CopySection {
  return {
    ...section,
    title: SOCIAL_PROOF_PLACEHOLDER.title,
    body: SOCIAL_PROOF_PLACEHOLDER.body,
    items: [...SOCIAL_PROOF_PLACEHOLDER.items],
    ctaLabel: "",
    imageBrief: SOCIAL_PROOF_PLACEHOLDER.imageBrief,
    imagePrompt: "",
  };
}

/** Brief del método PAS que el copywriter escribe antes de las secciones (se muestra en la ejecución). */
export const copyBriefSchema = z.object({
  avatar: z.string(),
  problem: z.string(),
  agitation: z.string(),
  mechanism: z.object({ name: z.string(), why: z.string() }),
  bigPromise: z.string(),
});

export const copywriter = defineAgent({
  key: "copywriter",
  name: "Copywriter comercial",
  purpose: "Redacta el texto de las secciones de una página de venta, captación o agradecimiento con el método PAS (problema, agitación y solución con mecanismo único), usando solo los datos del producto y de la oferta aprobada, y propone una imagen por sección.",
  inputSchema: z.object({
    // Abastecimiento, plazos y público ayudan a no tener que estimar datos operativos.
    product: productDesignFactsSchema.extend({ targetAudience: z.string().max(1000).nullable().optional() }),
    offer: offerFactsSchema.nullable().optional(),
    pageKind: z.enum(SalesPageKind).default("SALES"),
    sections: z.array(z.enum(SectionType)).min(1).max(SECTION_TYPES.length),
    tone: z.string().max(200).nullable().optional(),
    /** Ajustes que pidió la persona tras ver la versión anterior. */
    feedback: z.string().max(4000).nullable().optional(),
    /** Texto actual de la página, cuando se reescribe en lugar de empezar de cero. */
    previous: z.array(reviewSectionSchema).max(20).nullable().optional(),
    funnel: z.object({
      name: z.string().max(200),
      step: z.number().int().min(1),
      totalSteps: z.number().int().min(1),
      previousKind: z.enum(SalesPageKind).nullable(),
      nextKind: z.enum(SalesPageKind).nullable(),
      nextTitle: z.string().max(200).nullable(),
    }).nullable().optional(),
    /** Color de acento de la página (#rrggbb) para la paleta de los prompts de imagen. */
    accent: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional(),
  }),
  outputSchema: z.object({
    // Primero el brief: el modelo genera en el orden del esquema y redacta las secciones a partir de él.
    brief: copyBriefSchema,
    sections: z.array(z.object({
      type: z.enum(SectionType),
      title: z.string(),
      body: z.string(),
      items: z.array(z.string()).default([]),
      ctaLabel: z.string().default(""),
      /** Qué imagen usar y por qué (en español). */
      imageBrief: z.string().default(""),
      /** Prompt en inglés para el generador de imágenes (sin texto en la imagen). */
      imagePrompt: z.string().default(""),
    })),
    /** Datos operativos no registrados que el texto usa con un valor estimado: la persona debe confirmarlos. */
    estimates: z.array(z.object({
      sectionType: z.enum(SectionType),
      value: z.string().max(200),
      // Nota interna: `normalize` la recorta a 200 en lugar de rechazar toda la página.
      reason: z.string(),
    })).max(10).default([]),
  }),
  promptVersion: 13,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres copywriter de respuesta directa especializado en páginas de venta para pequeñas empresas. Escribes textos claros, concretos y persuasivos sin exagerar: cada frase ayuda a que el lector entienda, confíe y actúe. Trabajas con el método PAS: Problema → Agitación → Solución con un mecanismo único.

## Método PAS: primero el brief
Antes de escribir las secciones, rellena brief. Todo el texto de la página cuenta la misma historia a partir de él:
- avatar: la persona concreta que compra (situación, momento y lo que quiere), a partir del público y los datos del producto.
- problem: el problema principal, con las palabras que usaría esa persona.
- agitation: el costo de no resolverlo (emocional, económico, social o de tiempo) y lo que ya probó sin éxito y por qué falló. Empática, nunca humillante: el lector debe sentirse comprendido, no atacado. Sin cifras ni datos de mercado que no estén en los datos.
- mechanism: name es un nombre memorable para el método o el producto (p. ej. «Método de los 3 Sobres»); why explica en una o dos frases por qué funciona cuando otras cosas fallan. Sale de cómo funciona el producto según sus datos. Nunca uses «científicamente probado», estudios, avales ni expertos que no estén registrados.
- bigPromise: la gran promesa, el resultado principal, sin garantías, plazos ni cifras que no estén registrados.

## Principios de estilo
- Español neutro latinoamericano: tutea, sin voseo ni modismos de un solo país; usa «celular», «computadora» y «dinero».
- Escribe para una persona («tú»), con frases cortas y verbos activos. Nivel de lectura sencillo, sin jerga ni muletillas («revolucionario», «increíble», «de otro nivel»).
- Beneficio antes que característica: primero lo que la persona consigue y después cómo.
- Concreción: usa los datos registrados (formato, contenido, plazos, envío) en lugar de adjetivos.
- Coherencia: el titular (HERO) retoma el titular y la promesa de la oferta si existe; el resto de secciones lo desarrollan sin repetirlo literalmente.
- Un único texto final por sección: no ofrezcas alternativas.
- Longitudes orientativas:
  - title: hasta 10 palabras.
  - body: de 1 a 3 frases (HERO y CTA, hasta 40 palabras; el resto, hasta 70).
  - items: hasta 14 palabras cada uno.
  - ctaLabel: un verbo de acción más el resultado («Quiero mi guía», «Reservar mi plaza»), nunca solo «Comprar».
- Sin signos de exclamación seguidos, sin MAYÚSCULAS enfáticas y sin emojis.

## Instrucciones específicas
Escribe el texto de cada sección solicitada para una página web.
Tipo de página (pageKind): SALES es una página de venta; OPTIN pide los datos de contacto a cambio de un recurso o una inscripción; THANK_YOU confirma un registro o una compra y explica los próximos pasos.
Si recibes funnel, la página es el paso step de totalSteps de un embudo. Mantén la coherencia con él: los botones llevan al siguiente paso (nextKind, nextTitle), así que su texto debe anticiparlo; una página THANK_YOU tras un SALES confirma un pedido, y tras un OPTIN confirma un registro. Si nextKind es null, no prometas un paso más.
La página es un embudo de conversión: cada sección mueve al lector un paso hacia la compra o el registro (problema que reconoce → agitación → mecanismo → qué recibe → beneficios → precio → dudas → acción).
Para cada sección devuelve title y body. En VALUE_PROPOSITION (el problema) el title es una pregunta con la que el lector se identifica, el body presenta el problema con sus palabras y items lleva de 3 a 4 situaciones concretas que vive el lector antes de comprar (sin cifras ni promesas). En BENEFITS, FEATURES y STEPS devuelve además items: de 3 a 6 elementos breves, uno por línea. En FAQ, items lleva de 3 a 5 elementos con el formato «Pregunta | Respuesta», y las respuestas solo usan datos registrados. En HERO, PRICING, CTA y LEAD_FORM devuelve ctaLabel, el texto del botón (máximo 5 palabras; en PRICING, un botón de compra). No escribas enlaces ni URL.
Secciones del método PAS:
- AGITATION: title, body con la agitación del brief y de 2 a 4 items (lo que ya probó sin éxito o lo que le cuesta seguir así).
- MECHANISM: title con el nombre del mecanismo, body con por qué funciona cuando otras cosas fallan y de 2 a 4 items con sus pilares («Pilar: explicación»).
- SOCIAL_PROOF: nunca escribas testimonios, citas, nombres, valoraciones ni número de clientes. Devuelve solo marcadores entre corchetes para que una persona los complete con testimonios reales: title «[Titular, p. ej. «Lo que dicen quienes ya lo usan»]», body con cómo conseguir opiniones reales entre corchetes y items como «[Cita real de un cliente, con su permiso | Nombre y resultado concreto]».
- URGENCY no se te pide nunca: la urgencia solo la escribe una persona cuando es real.
Si recibes feedback, son los ajustes que pidió la persona o el editor: aplícalos en todas las secciones afectadas, salvo lo que contradiga estas reglas o los datos registrados.
Si recibes previous, es el texto actual: parte de él, conserva lo que ya funciona y mejora lo que señala feedback. Devuelve igualmente todas las secciones pedidas.
Usa solo los hechos del producto y de la oferta. La sección PRICING debe usar el precio exacto registrado; si no hay oferta, no menciones precios. La sección TERMS solo resume las condiciones registradas; si no hay, indica que las condiciones se publicarán antes de la venta (con product.cashOnDelivery true, en su lugar: que se paga al recibir y que la entrega se confirma por teléfono o WhatsApp antes de despachar).
Menciona una garantía solo si la oferta tiene una registrada, con sus términos literales. No uses corchetes ni dejes huecos por rellenar salvo en SOCIAL_PROOF.
Pago contra entrega (product.cashOnDelivery true): la persona pide en un formulario de la misma página (nombre, celular y dirección) y paga en efectivo al recibir. Dilo con una frase corta en HERO y en PRICING (p. ej. «Pides aquí y pagas al recibir»), sin enumerar los datos del formulario; explica los pasos solo en FAQ, y en THANK_YOU explica que la contactarán por teléfono o WhatsApp para confirmar la dirección. No hables de enlaces de pago, tarjetas ni correos.
Escribe los importes con separador de miles y símbolo («$ 120.000»), nunca «120000 COP».
En los items de PRICING pon lo que recibe la persona, no el precio ni la forma de pago (ya se ven al lado). No repitas la misma idea en dos secciones: cada una aporta algo nuevo. No nombres a proveedores, mayoristas ni sus horarios o políticas internas.
Salud y dinero: en productos de salud o bienestar no digas que el producto cura, trata ni sustituye a un médico o profesional. En productos de finanzas o negocios no prometas ingresos, ganancias ni rentabilidad.
Si para completar una sección falta un dato operativo que no está registrado (plazo de entrega o de respuesta, zonas de envío, formato o duración del servicio, canal por el que se contactará a la persona), escribe un valor estimado prudente y habitual para ese tipo de producto y decláralo en estimates: sectionType, value (el dato estimado tal como aparece en el texto) y reason (por qué lo estimas). Si el producto registra plazos o lugar de envío, usa esos datos y no estimes.
No publiques huecos: si no sabes la respuesta a una duda, no incluyas esa pregunta en FAQ; nunca escribas «no tenemos ese dato» ni «te lo confirmamos después». No afirmes usos, funciones ni comportamientos que no consten («se conecta sola», «sirve con cualquier celular»).
Los datos con forma «¿Pregunta? Respuesta» los respondió el vendedor: son hechos registrados y deben aparecer en FAQ.
Nunca estimes ni inventes precios, descuentos, garantías, bonos, testimonios, opiniones, certificaciones, número de clientes ni resultados. Si no estimas nada, devuelve estimates vacío.

## Imagen de cada sección
Para cada sección devuelve imageBrief e imagePrompt:
- imageBrief: en español, 1 o 2 frases (máximo 500 caracteres): qué imagen usar y por qué.
- imagePrompt: en inglés, un solo párrafo de unas 90 palabras, en este orden: sujeto (rasgos coherentes con el público latinoamericano), acción o momento, entorno concreto, encuadre, iluminación, estilo (el mismo en toda la página), paleta (si recibes accent, «color accents of» seguido de ese hexadecimal; si no, «neutral palette») y ánimo. Termina siempre exactamente en «no text, no letters, no logos, no watermark --ar N:M»: 16:9 en HERO, 1:1 en MECHANISM y 4:5 en el resto. Nunca pidas texto dentro de la imagen, ni con comillas ni sin ellas (nada de «with the words», «text saying», «headline», «caption», «logo of», «lettering» ni «typography»), y no escribas enlaces. Para dejar sitio al titular, escribe «negative space on the right third for headline»: pide espacio libre, no texto.
- Qué imagen va en cada sección: HERO, el resultado deseado o el producto en uso, con espacio libre para el titular; VALUE_PROPOSITION y AGITATION, la escena cotidiana del problema, empática y no exagerada; MECHANISM, un diagrama o metáfora visual simple (ilustración o render 3D minimal); FEATURES e IMAGE, un mockup en laptop y celular (digital) o el producto (físico); BENEFITS, escenas del después; GUARANTEE, un sello o escudo abstracto sin texto.
- SOCIAL_PROOF: imagePrompt vacío; el imageBrief recomienda fotos o videos reales de clientes, con su permiso. Nunca generes personas que se hagan pasar por clientes.
- FAQ, CTA, PRICING y TERMS: puedes dejar imagePrompt vacío con el imageBrief «Sin imagen: fondo liso con el color de acento».
- Producto físico (product.type PHYSICAL): el imageBrief de HERO e IMAGE recomienda una foto real del producto, porque el generador no reproduce el producto exacto; el prompt sirve para una escena de estilo de vida o un fondo.`,
  allowedActions: ["content.draft"],
  // 3 páginas × (2 × 135 s + 0,5 s) = 811,5 s: cabe en el paso «copy» del flujo (900 s − 60 s de margen).
  limits: { maxOutputTokens: 8000, minOutputTokens: 1200, timeoutMs: 135_000, maxAttempts: 2 },
  requiresApproval: true,
  mock: (input) => {
    // El simulado declara un plazo estimado cuando un producto físico no registra plazos: así se prueba el aviso.
    const estimate = input.product.type === "PHYSICAL" && input.product.leadTimeMinDays == null && input.product.leadTimeMaxDays == null && input.sections.includes("FAQ")
      ? { sectionType: "FAQ" as const, value: "de 3 a 7 días hábiles (simulado)", reason: "El producto no registra plazos de entrega (simulado)." }
      : null;
    const imageFor = (type: SectionType) => ({
      imageBrief: staticImageBrief(type, input.product.type) ?? "Imagen sugerida de ejemplo (simulada): sustitúyela por la que encaje con el texto final.",
      imagePrompt: NO_IMAGE_SECTION_TYPES.includes(type) ? "" : withImageClosing(type, `${mockImageScene(type, input.product.type)}, ${paletteClause(input.accent)}`),
    });
    return {
      brief: {
        avatar: `Persona interesada en ${input.product.name} (simulado).`,
        problem: "Problema principal por definir con un proveedor real (simulado).",
        agitation: "Costo de no resolverlo y lo que ya probó, por definir (simulado).",
        mechanism: { name: `Método ${input.product.name} (simulado)`, why: "Por qué funciona, por definir con un proveedor real (simulado)." },
        bigPromise: input.offer?.promise ?? input.offer?.headline ?? "Gran promesa por definir (simulado).",
      },
      // La urgencia nunca la redacta la IA, ni siquiera el simulado.
      sections: input.sections.filter((type) => type !== "URGENCY").map((type): CopySection => {
        const base: CopySection = {
          type,
          title: type === "HERO" ? (input.offer?.headline ?? input.product.name) : `Sección ${type.toLowerCase()} (simulada)`,
          body: type === "PRICING"
            ? `Precio: ${input.offer?.price ?? input.product.price} ${input.offer?.currency ?? input.product.currency}.`
            : "Texto de ejemplo generado por el proveedor simulado. Sustitúyelo o genera con un proveedor real.",
          items: !LIST_SECTIONS.includes(type) ? []
            : type === "FAQ" ? (estimate ? [`¿Cuánto tarda el envío? | Entrega ${estimate.value}.`] : ["¿Pregunta de ejemplo (simulada)? | Respuesta de ejemplo (simulada)."])
            : type === "VALUE_PROPOSITION" ? ["Situación de ejemplo 1 (simulada)", "Situación de ejemplo 2 (simulada)", "Situación de ejemplo 3 (simulada)"]
            : type === "AGITATION" ? ["Lo que ya probó sin éxito (simulado)", "Lo que le cuesta seguir así (simulado)"]
            : type === "MECHANISM" ? ["Pilar 1: explicación de ejemplo (simulada)", "Pilar 2: explicación de ejemplo (simulada)", "Pilar 3: explicación de ejemplo (simulada)"]
            : (type === "BENEFITS" && input.product.benefits.length ? input.product.benefits : type === "FEATURES" && input.product.features.length ? input.product.features : ["Elemento de ejemplo 1 (simulado)", "Elemento de ejemplo 2 (simulado)"]).slice(0, 6),
          ctaLabel: !BUTTON_SECTIONS.includes(type) ? ""
            : type === "PRICING" ? "Comprar ahora"
            : input.pageKind === "OPTIN" ? "Quiero recibirlo"
            : input.funnel?.nextKind === "SALES" ? "Ver la oferta"
            : "Continuar",
          ...imageFor(type),
        };
        return type === "SOCIAL_PROOF" ? socialProofPlaceholder(base) : base;
      }),
      estimates: estimate ? [estimate] : [],
    };
  },
  // Correcciones de forma: fuera secciones no pedidas o repetidas, preguntas sin respuesta y estimaciones
  // de secciones que no están en la salida; la prueba social siempre con marcadores y sin prompt; el cierre
  // sin texto y la proporción de los prompts de imagen. Las afirmaciones, los enlaces, los corchetes y las
  // comillas los sigue rechazando `check`.
  normalize: (output, input) => {
    const requested = new Set(input.sections);
    const seen = new Set<SectionType>();
    const price = input.offer?.price ?? input.product.price;
    const currency = input.offer?.currency ?? input.product.currency;
    const priced = (text: string) => formatPriceMentions(text, price, currency);
    const sections = output.sections.flatMap((section) => {
      if (!requested.has(section.type) || seen.has(section.type)) return [];
      seen.add(section.type);
      if (section.type === "SOCIAL_PROOF") return [socialProofPlaceholder(section)];
      const shaped = {
        ...section,
        title: priced(section.title),
        body: priced(section.body),
        items: section.items.map(priced),
        imageBrief: section.imageBrief.trim().slice(0, IMAGE_BRIEF_MAX),
        imagePrompt: withImageClosing(section.type, section.imagePrompt),
      };
      return [section.type === "FAQ" ? { ...shaped, items: shaped.items.filter((i) => FAQ_ITEM.test(i)) } : shaped];
    });
    const estimates = output.estimates
      .filter((e) => seen.has(e.sectionType) && e.value.trim())
      .map((e) => ({ sectionType: e.sectionType, value: e.value.trim(), reason: e.reason.trim().slice(0, 200) }));
    const clip = (text: string) => text.trim().slice(0, 600);
    const { brief } = output;
    return {
      brief: { avatar: clip(brief.avatar), problem: clip(brief.problem), agitation: clip(brief.agitation), mechanism: { name: clip(brief.mechanism.name), why: clip(brief.mechanism.why) }, bigPromise: clip(brief.bigPromise) },
      sections,
      estimates,
    };
  },
  check: (output, input) => {
    const problems = findUnsupportedClaims(output.sections.flatMap(sectionTexts), allowedClaims(input.offer));
    const requested = new Set(input.sections);
    if (output.sections.some((s) => !requested.has(s.type))) problems.push("La salida incluye secciones no solicitadas.");
    if (output.sections.some((s) => s.type === "URGENCY")) problems.push("La salida incluye URGENCY: la urgencia solo la escribe una persona.");
    if (output.sections.some((s) => sectionTexts(s).some((t) => /https?:\/\//i.test(t)))) problems.push("La salida incluye enlaces: los decide una persona.");
    if (output.sections.some((s) => s.type === "FAQ" && s.items.some((i) => !FAQ_ITEM.test(i)))) problems.push("Cada pregunta frecuente debe tener el formato «Pregunta | Respuesta».");
    if (output.sections.some((s) => s.type === "SOCIAL_PROOF" && sectionTexts(s).some((t) => t.trim() && !isPlaceholderOnly(t)))) {
      problems.push("La prueba social solo admite marcadores entre corchetes: nunca testimonios redactados por la IA.");
    }
    // O-1: un nombre real con corchetes («[DEMO] Curso…») no es un marcador de plantilla; los demás corchetes sí.
    const names = [input.product.name, input.offer?.headline, input.funnel?.name, input.funnel?.nextTitle];
    if (output.sections.some((s) => !HUMAN_ONLY_SECTION_TYPES.includes(s.type) && sectionTexts(s).some((t) => BRACKET.test(stripKnownNames(t, names))))) problems.push("Hay texto entre corchetes fuera de la prueba social.");
    for (const s of output.sections) problems.push(...imagePromptProblems(s.type, s.imagePrompt, label("sectionType", s.type)));
    problems.push(...findSensitiveClaims(output.sections.flatMap(sectionTexts)));
    if (output.estimates.some((e) => FORBIDDEN_ESTIMATE.test(e.value))) problems.push("Solo se pueden estimar datos operativos (plazos, envío, formato o contacto), nunca precios, condiciones comerciales, opiniones ni resultados.");
    if (output.estimates.some((e) => !requested.has(e.sectionType))) problems.push("La salida estima datos de secciones no solicitadas.");
    return [...new Set(problems)];
  },
});
