import { z } from "zod";
import { formatPriceMentions } from "@/lib/format";
import { CampaignChannel, ContentKind, ProductType } from "@/generated/prisma/enums";
import { adKitOutputSchema, adRatioFor, HOOK_ANGLES, type AdFormat, type AdKit, type HookAngle } from "@/server/modules/campaigns/ad-kit";
import { paletteClause, ratioPromptProblems, withRatioClosing } from "@/server/modules/sales-pages/image-prompts";
import { findUnsupportedClaims } from "../guards";
import { findUrgency, findUrls, normalizeForCompare } from "../honesty";
import { findSensitiveClaims } from "../sensitive-claims";
import { defineAgent } from "../types";
import { allowedClaims, BUSINESS_CONTEXT, offerFactsSchema, type OfferFacts } from "./shared";

const slug = (text: string) => text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

export const campaignAssistant = defineAgent({
  key: "campaign-assistant",
  name: "Asistente de campañas",
  purpose: "Genera variantes de anuncios, publicaciones y emails para probar, con parámetros UTM. No publica ni gasta presupuesto.",
  inputSchema: z.object({
    campaign: z.object({
      name: z.string().max(200),
      objective: z.string().max(1000),
      audience: z.string().max(1000).nullable().optional(),
      channel: z.enum(CampaignChannel),
    }),
    offer: offerFactsSchema,
    kinds: z.array(z.enum(ContentKind)).min(1).max(6),
    variantsPerKind: z.number().int().min(1).max(3).default(2),
    // Anuncio gancho: solo lo pide el paso «Campaña» del flujo (generateVariants no lo pasa).
    adKit: z.boolean().default(false),
    product: z.object({ name: z.string().max(200), type: z.enum(ProductType) }).optional(),
    /** Color de acento de la página de entrada (#rrggbb) para la paleta de los prompts. */
    accent: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional(),
  }),
  outputSchema: z.object({
    variants: z.array(z.object({ kind: z.enum(ContentKind), title: z.string(), body: z.string(), callToAction: z.string(), angle: z.string() })),
    utm: z.object({ source: z.string(), medium: z.string(), campaign: z.string() }),
    testNotes: z.string(),
    adKit: adKitOutputSchema.optional(),
  }),
  promptVersion: 4,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres especialista en marketing de resultados para pequeñas empresas. Preparas variantes de contenido listas para probar en una campaña, cada una con un ángulo distinto, para descubrir qué mensaje funciona con el público. Solo produces borradores: una persona decide qué se publica y cuánto se invierte.

## Método
1. Lee el objetivo (objective), el público (audience) y el canal (channel) de la campaña y los datos de la oferta aprobada (offer).
2. Para cada tipo de contenido (kinds) genera variantsPerKind variantes. Cada una usa un ángulo distinto y lo nombra en angle. Ángulos posibles:
   - dolor: el problema que resuelve;
   - deseo: el resultado que se consigue;
   - objeción: responde a la duda principal;
   - producto: muestra qué recibe la persona exactamente;
   - curiosidad: una pregunta o un dato del producto;
   - oferta: precio, bonos o garantía, solo si están registrados.
3. Adapta el formato al canal y al tipo:
   - AD en META o TIKTOK: title de hasta 40 caracteres; body de 1 a 3 frases (lo esencial en los primeros 125 caracteres).
   - AD en GOOGLE: title de hasta 30 caracteres; body de hasta 90 caracteres.
   - EMAIL: title es el asunto, de hasta 50 caracteres y sin aspecto de spam; body de 60 a 150 palabras con un único llamado a la acción.
   - SOCIAL_POST: gancho en la primera línea; body de hasta 120 palabras.
   - SMS: body de hasta 160 caracteres, con la identificación del remitente.
   - LANDING_COPY: titular y párrafo de apoyo.
4. callToAction: un verbo de acción claro, coherente con el objetivo (por ejemplo, «Ver la guía», «Reservar», «Escribirnos»).
5. utm: source es la plataforma (facebook, instagram, google, tiktok, newsletter, whatsapp u organic); medium es el tipo de tráfico (paid_social, cpc, email, social o referral); campaign es el nombre de la campaña en minúsculas, sin acentos y con guiones. Todo en minúsculas y sin espacios.
6. testNotes: qué hipótesis compara cada par de variantes, qué métrica decidir (CTR, coste por registro, respuestas) y cuándo declarar ganadora. Por ejemplo: «con al menos 1000 impresiones por variante, o 7 días».

## Anuncio gancho (solo si adKit es true)
Si adKit es false o no llega, no devuelvas adKit. Si es true, devuelve además adKit con el anuncio que lleva tráfico al embudo:
1. hooks: exactamente 3, uno por ángulo y con textos distintos entre sí:
   - PAIN: el dolor que la persona reconoce en su día a día, con sus palabras;
   - CURIOSITY_MECHANISM: una pregunta o el mecanismo del producto que despierta curiosidad;
   - RESULT_IDENTITY: el resultado que busca o la persona en la que se quiere convertir.
   Cada hook es la primera frase del anuncio (hasta 220 caracteres): directa y sin signos de exclamación seguidos.
2. format: uno solo para los 3 hooks, para que la prueba A/B compare solo el gancho: IMAGE (imagen en el feed), CAROUSEL (varias imágenes en el feed) o SHORT_VIDEO (Reels, historias o TikTok).
3. videoOpening: con SHORT_VIDEO, el guion de los primeros 3 segundos de cada hook (qué se ve y qué se dice, en 1 o 2 frases). Con IMAGE o CAROUSEL, videoOpening va vacío.
4. primaryText: el texto principal del anuncio, común a los 3 hooks (de 2 a 4 frases, lo esencial en los primeros 125 caracteres). headline: el titular, de 40 caracteres como máximo. callToAction: un verbo más el resultado («Quiero mi guía», «Ver cómo funciona»), de 40 caracteres como máximo.
5. imagePrompt: en inglés, un párrafo con este orden: sujeto (rasgos coherentes con el público latinoamericano), acción y emoción, entorno concreto, encuadre, luz, estilo y paleta (si recibes accent, «color accents of» seguido de ese hexadecimal; si no, «neutral palette»). Termina siempre exactamente en «no text, no letters, no logos, no watermark --ar 4:5» con IMAGE o CAROUSEL (feed) y en «no text, no letters, no logos, no watermark --ar 9:16» con SHORT_VIDEO (historias y Reels). Nunca pidas texto dentro de la imagen, no uses comillas y no escribas enlaces. imageRatio es «4:5» o «9:16», el mismo que el del cierre.
6. Producto físico (product.type PHYSICAL): las imágenes son escenas de estilo de vida o del problema, nunca el producto exacto (el generador no lo reproduce).
7. Honestidad: no inventes testimonios, cifras, «clientes satisfechos», descuentos, garantías no registradas ni urgencia («solo hoy», «últimas unidades»). No prometas curar ni tratar nada (salud) ni ingresos o ganancias.

## Límites
No propongas inversión, presupuesto ni pujas, ni actives campañas. No incluyas URL. No uses prueba social, urgencia ni condiciones que no estén en la oferta registrada.`,
  allowedActions: ["content.draft"],
  // Peor caso: 2 × 120 s + 0,5 s = 240,5 s; cabe en el paso «Campaña» (840 s).
  limits: { maxOutputTokens: 4500, minOutputTokens: 600, timeoutMs: 120_000, maxAttempts: 2 },
  requiresApproval: true,
  mock: (input) => ({
    variants: input.kinds.flatMap((kind) =>
      Array.from({ length: input.variantsPerKind }, (_, i) => ({
        kind,
        title: `${input.offer.headline} — variante ${i + 1} (simulada)`,
        body: "Texto de ejemplo del proveedor simulado.",
        callToAction: "Más información",
        angle: i === 0 ? "beneficio principal" : "objeción frecuente",
      })),
    ),
    utm: { source: input.campaign.channel.toLowerCase(), medium: "paid", campaign: slug(input.campaign.name) || "campana" },
    testNotes: "Comparación simulada entre beneficio principal y objeción frecuente.",
    ...(input.adKit ? { adKit: mockAdKit(input.product?.type ?? null, input.accent ?? null) } : {}),
  }),
  // Correcciones de forma: sin adKit pedido, fuera el bloque (generateVariants no cambia); con adKit, la
  // proporción y el cierre que tocan al formato y sin guion fuera del video. No reordena ni inventa hooks.
  normalize: (output, input) => {
    const priced = (text: string) => formatPriceMentions(text, input.offer.price, input.offer.currency);
    const { adKit, ...raw } = output;
    const rest = { ...raw, variants: raw.variants.map((v) => ({ ...v, title: priced(v.title), body: priced(v.body) })) };
    if (!input.adKit || !adKit) return rest;
    const ratio = adRatioFor(adKit.format);
    return {
      ...rest,
      adKit: {
        format: adKit.format,
        primaryText: priced(adKit.primaryText.trim()),
        headline: priced(adKit.headline.trim()),
        callToAction: adKit.callToAction.trim(),
        hooks: adKit.hooks.map((h) => ({
          angle: h.angle,
          hook: priced(h.hook.trim()),
          videoOpening: adKit.format === "SHORT_VIDEO" ? h.videoOpening.trim() : "",
          imagePrompt: withRatioClosing(h.imagePrompt, ratio),
          imageRatio: ratio,
        })),
      },
    };
  },
  check: (output, input) => {
    const problems = findUnsupportedClaims(output.variants.flatMap((v) => [v.title, v.body, v.callToAction]), allowedClaims(input.offer));
    if (Object.values(output.utm).some((v) => !/^[a-z0-9._-]+$/.test(v))) problems.push("Los parámetros UTM deben estar en minúsculas y sin espacios.");
    if (input.adKit) problems.push(...adKitProblems(output.adKit, input.offer));
    return [...new Set(problems)];
  },
});

/** Reglas del anuncio gancho (mensajes en español, como requisito o prohibición). */
function adKitProblems(kit: AdKit | undefined, offer: OfferFacts): string[] {
  if (!kit) return ["Falta el anuncio gancho."];
  const problems: string[] = [];
  if (kit.hooks.length !== 3) problems.push("El anuncio gancho debe tener exactamente 3 hooks.");
  if (new Set(kit.hooks.map((h) => h.angle)).size !== kit.hooks.length) {
    problems.push("Cada hook debe usar un ángulo distinto: dolor, curiosidad o mecanismo, y resultado o identidad.");
  }
  if (kit.hooks.some((h) => !h.hook.trim())) problems.push("Cada hook necesita su texto.");
  else if (new Set(kit.hooks.map((h) => normalizeForCompare(h.hook))).size !== kit.hooks.length) problems.push("Los 3 hooks deben tener textos distintos.");
  const video = kit.format === "SHORT_VIDEO";
  if (video && kit.hooks.some((h) => !h.videoOpening.trim())) problems.push("En video, cada hook necesita el guion de los 3 primeros segundos.");
  if (!video && kit.hooks.some((h) => h.videoOpening.trim())) problems.push("Solo el video lleva guion de 3 segundos.");
  const ratio = adRatioFor(kit.format);
  kit.hooks.forEach((h, i) => {
    problems.push(...ratioPromptProblems(h.imagePrompt, ratio, `hook ${i + 1}`));
    if (h.imageRatio !== ratio) problems.push(`El hook ${i + 1} debe usar la proporción ${ratio} del formato elegido.`);
  });
  if (!kit.primaryText.trim() || !kit.headline.trim() || !kit.callToAction.trim()) problems.push("El anuncio gancho necesita texto principal, titular y llamada a la acción.");
  if (kit.headline.trim().length > 40) problems.push("El titular del anuncio debe tener 40 caracteres como máximo.");
  const texts = [...kit.hooks.flatMap((h) => [h.hook, h.videoOpening]), kit.primaryText, kit.headline, kit.callToAction];
  problems.push(...findUrls(texts));
  problems.push(...findUnsupportedClaims(texts, allowedClaims(offer)));
  problems.push(...findSensitiveClaims(texts));
  problems.push(...findUrgency(texts));
  return problems;
}

/** Escenas fijas del simulado (en inglés, sin texto): una por ángulo. */
const MOCK_AD_SCENES: Record<"DIGITAL" | "PHYSICAL", Record<HookAngle, string>> = {
  DIGITAL: {
    PAIN: "Latina woman in her 30s at a cluttered desk at night, rubbing her eyes in front of a laptop, tired but hopeful expression, small apartment, medium close-up, warm desk lamp light, realistic editorial photography",
    CURIOSITY_MECHANISM: "Hands arranging three simple cards on a clean desk next to a laptop, curious focused mood, bright home office, top-down view, soft natural window light, clean editorial photography",
    RESULT_IDENTITY: "Latino man in his 30s closing his laptop with a calm confident smile, tidy bright living room, medium shot, soft golden hour light, editorial lifestyle photography",
  },
  PHYSICAL: {
    PAIN: "Latina woman in her 40s at home dealing with an everyday hassle, slightly frustrated expression, kitchen in the late afternoon, medium shot, warm practical light, realistic editorial photography",
    CURIOSITY_MECHANISM: "Close-up of hands discovering a simple everyday solution on a wooden table, curious expression in soft focus, bright home, shallow depth of field, soft natural window light, lifestyle photography",
    RESULT_IDENTITY: "Latino family relaxed and smiling in a tidy bright home, everyday moment, medium wide shot, warm afternoon light, editorial lifestyle photography",
  },
};

const MOCK_HOOKS: Record<HookAngle, string> = {
  PAIN: "¿Otra vez el mismo problema de siempre? Hay una forma más sencilla (simulado).",
  CURIOSITY_MECHANISM: "Lo que cambia todo es un paso que casi nadie hace (simulado).",
  RESULT_IDENTITY: "Imagina resolverlo y dedicar ese tiempo a lo que te importa (simulado).",
};

/** Anuncio gancho determinista: video corto en físicos (9:16) e imagen en el resto (4:5). */
function mockAdKit(productType: ProductType | null, accent: string | null): AdKit {
  const format: AdFormat = productType === "PHYSICAL" ? "SHORT_VIDEO" : "IMAGE";
  const ratio = adRatioFor(format);
  const variant = productType === "PHYSICAL" ? "PHYSICAL" : "DIGITAL";
  return {
    format,
    primaryText: "Texto principal de ejemplo del proveedor simulado. Sustitúyelo o genera con un proveedor real (simulado).",
    headline: "Titular de ejemplo (simulado)",
    callToAction: "Ver cómo funciona",
    hooks: HOOK_ANGLES.map((angle) => ({
      angle,
      hook: MOCK_HOOKS[angle],
      videoOpening: format === "SHORT_VIDEO" ? "Plano cercano de la escena del problema; una voz dice el hook en los primeros 3 segundos (simulado)." : "",
      imagePrompt: withRatioClosing(`${MOCK_AD_SCENES[variant][angle]}, ${paletteClause(accent)}`, ratio),
      imageRatio: ratio,
    })),
  };
}
