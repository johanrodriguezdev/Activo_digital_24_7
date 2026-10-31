import { z } from "zod";
import { CampaignChannel, ContentKind } from "@/generated/prisma/enums";
import { findUnsupportedClaims } from "../guards";
import { defineAgent } from "../types";
import { allowedClaims, BUSINESS_CONTEXT, offerFactsSchema } from "./shared";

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
  }),
  outputSchema: z.object({
    variants: z.array(z.object({ kind: z.enum(ContentKind), title: z.string(), body: z.string(), callToAction: z.string(), angle: z.string() })),
    utm: z.object({ source: z.string(), medium: z.string(), campaign: z.string() }),
    testNotes: z.string(),
  }),
  promptVersion: 2,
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

## Límites
No propongas inversión, presupuesto ni pujas, ni actives campañas. No incluyas URL. No uses prueba social, urgencia ni condiciones que no estén en la oferta registrada.`,
  allowedActions: ["content.draft"],
  limits: { maxOutputTokens: 3000, minOutputTokens: 600, timeoutMs: 90_000, maxAttempts: 2 },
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
  }),
  check: (output, input) => {
    const problems = findUnsupportedClaims(output.variants.flatMap((v) => [v.title, v.body, v.callToAction]), allowedClaims(input.offer));
    if (Object.values(output.utm).some((v) => !/^[a-z0-9._-]+$/.test(v))) problems.push("Los parámetros UTM deben estar en minúsculas y sin espacios.");
    return problems;
  },
});
