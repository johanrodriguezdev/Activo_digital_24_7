import { z } from "zod";
import {
  ACCESS_MARKER,
  CARRIER_MARKER,
  DELIVERY_DAY_MARKER,
  EMAIL_BODY_MAX,
  EMAIL_SUBJECT_MAX,
  FOLLOWUP_CHANNELS,
  FOLLOWUP_MESSAGES,
  followupEstimateSchema,
  followupMessageSchema,
  REFERRAL_MARKER,
  TRACKING_MARKER,
  WHATSAPP_BODY_MAX,
  type FollowupChannel,
  type FollowupMessage,
  type FollowupPurpose,
} from "@/server/modules/followup-sequences/schema";
import { findUnsupportedClaims } from "../guards";
import { daysMentioned, FORBIDDEN_ESTIMATE, findUrgency, findUrls, markerProblems, offendingExcerpt, REWARD_PATTERN, stripMarkers } from "../honesty";
import { findSensitiveClaims } from "../sensitive-claims";
import { formatPriceMentions } from "@/lib/format";
import { defineAgent } from "../types";
import { allowedClaims, BUSINESS_CONTEXT, offerFactsSchema, productDesignFactsSchema } from "./shared";

const inputSchema = z
  .object({
    product: productDesignFactsSchema,
    offer: offerFactsSchema,
    /** Pago contra entrega efectivo: lo calcula el servicio (cashOnDeliveryFor), nunca el modelo. */
    cashOnDelivery: z.boolean(),
    allowedChannels: z.array(z.enum(FOLLOWUP_CHANNELS)).min(1).max(2),
    preferredChannel: z.enum(FOLLOWUP_CHANNELS),
    thankYouPageTitle: z.string().max(200).nullable().optional(),
  })
  .refine((i) => i.allowedChannels.includes(i.preferredChannel), "El canal preferido debe estar entre los permitidos.")
  .refine((i) => !i.cashOnDelivery || i.allowedChannels.includes("WHATSAPP"), "Con pago contra entrega, WhatsApp debe estar permitido.");

type Input = z.infer<typeof inputSchema>;
type Output = { messages: FollowupMessage[]; estimates: z.infer<typeof followupEstimateSchema>[] };

const PHYSICAL_ORDER: readonly FollowupPurpose[] = ["ORDER_CONFIRMATION", "SHIPPING", "DELIVERY", "REVIEW"];
const isPhysical = (input: Pick<Input, "product">) => input.product.type === "PHYSICAL";

export const followupSequence = defineAgent({
  key: "followup-sequence",
  name: "Redactor de secuencias de seguimiento",
  purpose: "Redacta en borrador una secuencia posventa de 5 mensajes (entrega, activación o uso, reseña real, recompra y referidos) por email o WhatsApp. No envía nada: una persona la copia y la envía solo a contactos con consentimiento.",
  inputSchema,
  outputSchema: z.object({
    messages: z.array(followupMessageSchema).length(FOLLOWUP_MESSAGES, "La secuencia lleva exactamente 5 mensajes."),
    estimates: z.array(followupEstimateSchema).max(10),
  }),
  promptVersion: 3,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Redactas la secuencia de seguimiento posventa de un producto: 5 mensajes que se envían después de la compra para que la persona reciba bien lo que compró, lo use, deje una opinión real y vuelva a comprar o recomiende. Solo produces borradores: la aplicación no envía mensajes y una persona decide a quién y cuándo enviarlos (solo a contactos con consentimiento).

## Variante según el tipo de producto (product.type)
- DIGITAL o SERVICE: el foco es la activación, la primera victoria rápida. Los propósitos (purpose) van en este orden: 1 DELIVERY (entrega del acceso, con el marcador ${ACCESS_MARKER}), 2 ACTIVATION (el primer paso concreto que da un resultado pequeño en minutos), 3 ACTIVATION o REVIEW, 4 REPURCHASE (invita a seguir avanzando o a volver a comprar, sin inventar otros productos) y 5 REFERRAL. REPURCHASE y REFERRAL son obligatorios: si pides una opinión, hazlo en el mensaje 3.
- PHYSICAL: el foco es la confianza durante la espera y el uso correcto. Los propósitos van exactamente en este orden: 1 ORDER_CONFIRMATION (confirmación del pedido), 2 SHIPPING (guía de envío con ${TRACKING_MARKER} y ${CARRIER_MARKER}), 3 DELIVERY (entrega con instrucciones de uso), 4 REVIEW (pide una foto o una reseña real; nunca redactes una reseña ni la cites) y 5 REPURCHASE o REFERRAL.
- Si cashOnDelivery es true (pago contra entrega): el mensaje 1 es ORDER_CONFIRMATION por WHATSAPP y pide confirmar el pedido y la dirección de entrega, para evitar pedidos que no se reciben.

## Formato de cada mensaje
- position: de 1 a 5, en orden de envío.
- channel: solo uno de allowedChannels; usa preferredChannel salvo que otro canal permitido encaje mejor con ese mensaje.
- timing: el momento de envío en pocas palabras («inmediato», «día 1», «al confirmar la entrega», «día 7»). dayOffset: los días desde la compra (0 en el mensaje 1), sin bajar de un mensaje al siguiente.
- EMAIL: subject de ${EMAIL_SUBJECT_MAX} caracteres como máximo y body de ${EMAIL_BODY_MAX} como máximo, con un único llamado a la acción.
- WHATSAPP: subject vacío y body corto y conversacional, de ${WHATSAPP_BODY_MAX} caracteres como máximo, sin emojis en exceso.
- Español neutro latinoamericano: tutea, sin modismos de un solo país.

## Datos que no tienes
Usa estos marcadores tal cual, entre corchetes, para que una persona los complete: ${ACCESS_MARKER}, ${TRACKING_MARKER}, ${CARRIER_MARKER}, ${REFERRAL_MARKER}, [dirección de entrega], [nombre de tu tienda]. Dentro de un marcador nunca van cifras. No uses corchetes para nada más.
- Plazos de envío: usa solo leadTimeMinDays y leadTimeMaxDays si están registrados. Si no, escribe ${DELIVERY_DAY_MARKER} o declara el valor estimado en estimates (position, value tal como aparece en el texto y reason). Nunca escribas un número de días que no venga de los datos o de estimates. timing no cuenta como plazo.
- Referidos y recompra: no ofrezcas descuentos, cupones, regalos, porcentajes ni recompensas que no estén registrados; usa ${REFERRAL_MARKER}.
- No incluyas enlaces ni dominios: usa ${ACCESS_MARKER} o un marcador.

## Honestidad
No inventes testimonios, opiniones, «clientes satisfechos», cifras, descuentos, garantías no registradas ni urgencia («solo hoy», «últimas unidades»). En productos de salud o bienestar no digas que el producto cura, trata ni sustituye a un profesional; en finanzas o negocios no prometas ingresos ni ganancias. estimates solo admite datos operativos (plazos), nunca precios, condiciones comerciales, opiniones ni resultados.`,
  allowedActions: ["content.draft"],
  // Peor caso: 2 × 90 s + 0,5 s = 180,5 s; cabe en el paso «Seguimiento» (840 s).
  limits: { maxOutputTokens: 3500, minOutputTokens: 800, timeoutMs: 90_000, maxAttempts: 2 },
  requiresApproval: true,
  mock: (input) => ({ messages: mockMessages(input), estimates: [] }),
  // Correcciones de forma: orden por posición (1 a 5), sin asunto en WhatsApp, recortes y fuera las
  // estimaciones que no son operativas. No cambia canales ni propósitos: eso lo rechaza `check`.
  normalize: (output, input) => ({
    messages: [...output.messages]
      .sort((a, b) => a.position - b.position)
      .map((m, i) => ({
        ...m,
        position: i + 1,
        timing: m.timing.trim(),
        subject: m.channel === "WHATSAPP" ? "" : m.subject.trim(),
        body: formatPriceMentions(m.body.trim(), input.offer.price, input.offer.currency),
      })),
    estimates: output.estimates
      .filter((e) => e.value.trim() && !FORBIDDEN_ESTIMATE.test(e.value))
      .map((e) => ({ position: e.position, value: e.value.trim(), reason: e.reason.trim() })),
  }),
  check: (output, input) => [...new Set([...shapeProblems(output, input), ...variantProblems(output, input), ...honestyProblems(output, input)])],
});

/** Número, orden, momento y canal de los mensajes. */
function shapeProblems(output: Output, input: Input): string[] {
  const problems: string[] = [];
  const { messages } = output;
  if (messages.length !== FOLLOWUP_MESSAGES) problems.push("La secuencia debe tener exactamente 5 mensajes.");
  if (messages.some((m, i) => m.position !== i + 1)) problems.push("Los mensajes deben ir numerados del 1 al 5, en orden.");
  if (messages[0] && messages[0].dayOffset !== 0) problems.push("El mensaje 1 se envía el mismo día de la compra (dayOffset 0).");
  if (messages.some((m, i) => i > 0 && m.dayOffset < messages[i - 1]!.dayOffset)) problems.push("Los días de envío (dayOffset) no pueden retroceder de un mensaje al siguiente.");
  messages.forEach((m, i) => {
    const n = i + 1;
    if (!input.allowedChannels.includes(m.channel)) problems.push(`El mensaje ${n} usa un canal no permitido: solo ${input.allowedChannels.map(channelName).join(" o ")}.`);
    if (!m.body.trim()) problems.push(`El mensaje ${n} necesita su texto.`);
    if (!m.timing.trim()) problems.push(`El mensaje ${n} necesita su momento de envío.`);
    if (m.channel === "EMAIL") {
      if (!m.subject.trim()) problems.push(`El email del mensaje ${n} necesita un asunto.`);
      if (m.subject.trim().length > EMAIL_SUBJECT_MAX) problems.push(`El asunto del mensaje ${n} debe tener ${EMAIL_SUBJECT_MAX} caracteres como máximo.`);
      if (m.body.length > EMAIL_BODY_MAX) problems.push(`El email del mensaje ${n} debe tener ${EMAIL_BODY_MAX} caracteres como máximo.`);
    } else {
      if (m.subject.trim()) problems.push(`El WhatsApp del mensaje ${n} va sin asunto.`);
      if (m.body.length > WHATSAPP_BODY_MAX) problems.push(`El WhatsApp del mensaje ${n} debe tener ${WHATSAPP_BODY_MAX} caracteres como máximo.`);
    }
  });
  return problems;
}

/** Orden de propósitos según el tipo de producto y el pago contra entrega. */
function variantProblems(output: Output, input: Input): string[] {
  const problems: string[] = [];
  const purposes = output.messages.map((m) => m.purpose);
  const [m1, m2] = output.messages;
  if (isPhysical(input)) {
    const last = purposes[4];
    if (PHYSICAL_ORDER.some((p, i) => purposes[i] !== p) || (last !== "REPURCHASE" && last !== "REFERRAL")) {
      problems.push("En un producto físico, los mensajes deben ser, en orden: confirmación del pedido, envío, entrega, reseña y, al final, recompra o referidos.");
    }
    const shipping = output.messages.find((m) => m.purpose === "SHIPPING");
    if (shipping && !shipping.body.includes(TRACKING_MARKER)) problems.push(`El mensaje de envío debe incluir el marcador ${TRACKING_MARKER}.`);
    const review = output.messages.find((m) => m.purpose === "REVIEW");
    if (review && !/foto|reseña|opini/i.test(review.body)) problems.push("El mensaje de reseña debe pedir una foto o una reseña real.");
    if (review && /[“"«]/.test(review.body)) problems.push("El mensaje de reseña no puede citar ni redactar una reseña: solo la pide.");
  } else {
    const firstTwo = new Set([m1?.purpose, m2?.purpose]);
    if (!firstTwo.has("DELIVERY") || !firstTwo.has("ACTIVATION")) problems.push("En un producto digital o un servicio, los mensajes 1 y 2 deben ser la entrega del acceso y la activación (la primera victoria rápida).");
    if (m1 && !m1.body.includes(ACCESS_MARKER)) problems.push(`El mensaje 1 debe incluir el marcador ${ACCESS_MARKER}.`);
    if (!purposes.includes("REPURCHASE") || !purposes.includes("REFERRAL")) problems.push("La secuencia debe incluir un mensaje de recompra (purpose REPURCHASE, el 4) y otro de referidos (purpose REFERRAL, el 5).");
  }
  if (input.cashOnDelivery && m1) {
    if (m1.purpose !== "ORDER_CONFIRMATION" || m1.channel !== "WHATSAPP") problems.push("Con pago contra entrega, el mensaje 1 debe ser la confirmación del pedido por WhatsApp.");
    else if (!/confirm/i.test(m1.body) || !/direcci[oó]n/i.test(m1.body)) problems.push("Con pago contra entrega, el mensaje 1 debe pedir que se confirmen el pedido y la dirección.");
  }
  return problems;
}

/** Nada inventado: enlaces, afirmaciones, urgencia, recompensas, plazos y corchetes. */
function honestyProblems(output: Output, input: Input): string[] {
  const texts = output.messages.flatMap((m) => [m.subject, m.body]);
  const problems = [
    ...findUrls(texts),
    ...findUnsupportedClaims(texts, allowedClaims(input.offer)),
    ...findSensitiveClaims(texts),
    ...findUrgency(texts),
    ...markerProblems(texts, "la secuencia"),
  ];
  if (texts.some((t) => REWARD_PATTERN.test(stripMarkers(t)))) {
    problems.push(`No ofrezcas cupones, regalos, porcentajes ni recompensas que la oferta no registra${offendingExcerpt(texts.map(stripMarkers), REWARD_PATTERN)}: usa el marcador ${REFERRAL_MARKER}.`);
  }
  const known = new Set<number>([input.product.leadTimeMinDays, input.product.leadTimeMaxDays].filter((d): d is number => typeof d === "number"));
  for (const e of output.estimates) for (const d of daysMentioned(e.value)) known.add(d);
  // También valen los plazos escritos por la persona en la ficha («respondemos en 2 días hábiles»).
  for (const text of [input.product.description ?? "", ...input.product.features, ...input.product.benefits]) for (const d of daysMentioned(text)) known.add(d);
  // El nombre del producto no cuenta como plazo («Reto 21 días»).
  const withoutName = (t: string) => (input.product.name.trim() ? t.split(input.product.name).join(" ") : t);
  const unknownDays = [...new Set(texts.flatMap((t) => daysMentioned(stripMarkers(withoutName(t)))).filter((d) => !known.has(d)))];
  if (unknownDays.length) {
    problems.push(`No escribas plazos en días (${unknownDays.join(", ")}) que no estén registrados en el producto ni declarados en estimates: usa ${DELIVERY_DAY_MARKER} o declara la estimación.`);
  }
  if (output.estimates.some((e) => FORBIDDEN_ESTIMATE.test(e.value))) {
    problems.push("Solo se pueden estimar datos operativos (plazos), nunca precios, condiciones comerciales, opiniones ni resultados.");
  }
  return problems;
}

const channelName = (c: FollowupChannel) => (c === "EMAIL" ? "email" : "WhatsApp");

/** Secuencia determinista del proveedor simulado: válida para su variante y sus canales. */
function mockMessages(input: Input): FollowupMessage[] {
  const pick = (wanted: FollowupChannel): FollowupChannel => (input.allowedChannels.includes(wanted) ? wanted : input.preferredChannel);
  const msg = (position: number, purpose: FollowupPurpose, channel: FollowupChannel, timing: string, dayOffset: number, subject: string, body: string): FollowupMessage => ({
    position, purpose, channel, timing, dayOffset, subject: channel === "EMAIL" ? subject : "", body: `${body} (simulado)`,
  });
  const name = input.product.name;
  if (!isPhysical(input)) {
    return [
      msg(1, "DELIVERY", input.preferredChannel, "inmediato", 0, "Tu acceso está listo", `Gracias por tu compra de ${name}. Entra aquí: ${ACCESS_MARKER}. Guarda este mensaje para volver cuando quieras.`),
      msg(2, "ACTIVATION", pick("WHATSAPP"), "día 1", 1, "Tu primer paso", `Hola, ¿ya entraste a ${name}? Empieza por el primer módulo: en pocos minutos tendrás tu primer avance. Si algo no te funciona, responde este mensaje.`),
      msg(3, "ACTIVATION", input.preferredChannel, "día 3", 3, "Sigue con el siguiente paso", `Si ya diste el primer paso, sigue con el siguiente. Si te quedaste a mitad, retoma donde lo dejaste en ${ACCESS_MARKER}.`),
      msg(4, "REPURCHASE", input.preferredChannel, "día 7", 7, "¿Cómo te va?", `Cuéntanos cómo te va con ${name}. Si quieres seguir avanzando, responde y te contamos qué más tenemos para ti.`),
      msg(5, "REFERRAL", pick("WHATSAPP"), "día 14", 14, "¿Conoces a alguien?", `Si ${name} te sirvió, compártelo con alguien a quien le pueda ayudar. ${REFERRAL_MARKER}`),
    ];
  }
  const max = input.product.leadTimeMaxDays;
  const min = input.product.leadTimeMinDays;
  const window = min != null && max != null ? `entre ${min} y ${max} días hábiles` : max != null ? `en ${max} días hábiles como máximo` : `el ${DELIVERY_DAY_MARKER}`;
  const deliveryDay = Math.max(1, max ?? 2);
  const first = input.cashOnDelivery
    ? msg(1, "ORDER_CONFIRMATION", "WHATSAPP", "inmediato", 0, "", `Hola, recibimos tu pedido de ${name}. Para enviarlo, confirma tu pedido y tu dirección de entrega: [dirección de entrega]. Pagas al recibirlo.`)
    : msg(1, "ORDER_CONFIRMATION", input.preferredChannel, "inmediato", 0, "Recibimos tu pedido", `Hola, recibimos tu pedido de ${name}. Te avisaremos cuando salga. Si necesitas cambiar algo, confírmalo respondiendo a este mensaje.`);
  return [
    first,
    msg(2, "SHIPPING", input.preferredChannel, "día 1", 1, "Tu pedido va en camino", `Tu pedido ya salió con ${CARRIER_MARKER}. Tu número de guía es ${TRACKING_MARKER}. Llega ${window}.`),
    msg(3, "DELIVERY", input.preferredChannel, max != null ? `día ${max}` : "al entregarse", deliveryDay, "Cómo usar tu producto", `¿Ya tienes tu ${name}? Antes de usarlo, revisa las instrucciones de la caja y empieza por lo básico. Si algo no llegó bien, responde este mensaje.`),
    msg(4, "REVIEW", input.preferredChannel, "3 días tras la entrega", deliveryDay + 3, "¿Nos cuentas cómo te fue?", "¿Cómo te ha ido? Si te animas, mándanos una foto real usándolo o tu opinión sincera. Nos ayuda mucho."),
    msg(5, "REFERRAL", input.preferredChannel, "10 días tras la entrega", deliveryDay + 10, "¿Conoces a alguien?", `Si te gustó, compártelo con alguien a quien le sirva. ${REFERRAL_MARKER}`),
  ];
}
