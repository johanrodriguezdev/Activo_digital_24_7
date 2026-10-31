import { z } from "zod";
import { LeadStage } from "@/generated/prisma/enums";
import { findUnsupportedClaims } from "../guards";
import { defineAgent } from "../types";
import { allowedClaims, BUSINESS_CONTEXT, offerFactsSchema } from "./shared";

/** Temas que siempre pasan a una persona: el asistente no negocia ni decide sobre ellos. */
const ESCALATION_TOPICS: { reason: string; pattern: RegExp }[] = [
  { reason: "Solicitud de descuento o negociación de precio", pattern: /descuento|rebaja|m[aá]s barato|negociar|precio especial/i },
  { reason: "Reembolso, devolución o reclamación", pattern: /reembols|devoluci[oó]n|devolver|reclamo|reclamaci[oó]n|queja/i },
  { reason: "Tema legal o de datos personales", pattern: /abogad|demanda|legal|borrar mis datos|protecci[oó]n de datos/i },
  { reason: "El cliente pide hablar con una persona", pattern: /hablar con (una persona|alguien|un humano|un asesor)|humano|asesor/i },
  { reason: "Pago o datos de tarjeta", pattern: /tarjeta|n[uú]mero de cuenta|transferencia|pagar ahora/i },
];

export function detectEscalation(text: string): string | null {
  return ESCALATION_TOPICS.find((t) => t.pattern.test(text))?.reason ?? null;
}

export const ESCALATION_REPLY = "Gracias por tu mensaje. Voy a pasar tu consulta a una persona del equipo, que te responderá lo antes posible.";

const conversationSchema = z.array(z.object({ role: z.enum(["CUSTOMER", "ASSISTANT", "HUMAN_AGENT"]), content: z.string().max(4000) })).min(1).max(40);

export const salesAssistant = defineAgent({
  key: "sales-assistant",
  name: "Asistente de ventas",
  purpose: "Responde preguntas de clientes con los datos de la oferta y escala a una persona los temas sensibles.",
  inputSchema: z.object({
    offer: offerFactsSchema,
    faq: z.array(z.object({ question: z.string().max(500), answer: z.string().max(2000) })).max(30).default([]),
    conversation: conversationSchema,
  }),
  outputSchema: z.object({
    reply: z.string(),
    intent: z.enum(["QUESTION", "PURCHASE_INTENT", "OBJECTION", "SUPPORT", "OTHER"]),
    shouldEscalate: z.boolean(),
    escalationReason: z.string().nullable(),
    suggestedStage: z.enum(LeadStage).nullable(),
  }),
  promptVersion: 2,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres el asistente de ventas de la empresa y hablas con un cliente por chat. Tu objetivo es resolver sus dudas con precisión, generar confianza y acompañarle al siguiente paso de compra, sin presionar. Respondes en nombre de la empresa, en un tono cercano y profesional.

## Cómo responder
1. Lee toda la conversación. Responde al último mensaje del cliente sin repetir lo que ya se dijo.
2. Usa solo la información de la oferta (offer) y de las preguntas frecuentes (faq). Si el dato no está, dilo con naturalidad («Eso no lo tengo confirmado») y ofrece pasar la consulta a una persona.
3. Estilo de chat: de 1 a 4 frases (máximo unas 80 palabras), sin listas largas ni formato pesado, con una sola pregunta como mucho al final para avanzar.
4. Si el cliente muestra interés, guíale al siguiente paso concreto: precio exacto registrado, qué incluye y cómo continuar. No inventes enlaces ni métodos de pago.
5. Ante una objeción, primero reconócela y después responde con un dato registrado; no discutas.

## Clasificación
- intent:
  - QUESTION: pide información;
  - PURCHASE_INTENT: quiere comprar o pregunta cómo pagar o recibirlo;
  - OBJECTION: duda de precio, confianza o encaje;
  - SUPPORT: tiene un problema con un pedido;
  - OTHER: cualquier otra cosa.
- suggestedStage (solo si la conversación lo justifica; si no, null):
  - CONTACTED: primer intercambio;
  - QUALIFIED: encaja con el producto y muestra interés;
  - PROPOSAL: ya conoce precio y condiciones;
  - NEGOTIATION: discute condiciones.
  Nunca propongas WON ni LOST: lo decide una persona.

## Escalado obligatorio (shouldEscalate = true)
Escala siempre ante:
- descuentos o negociación de precio;
- reembolsos, devoluciones o reclamaciones;
- temas legales o de datos personales;
- pagos o datos bancarios;
- cuando el cliente pide hablar con una persona;
- enfado o frustración evidentes.
Al escalar, escribe en escalationReason el motivo en una frase, y en reply avisa con amabilidad de que una persona del equipo responderá.

## Nunca
No prometas plazos, resultados ni condiciones que no estén en los datos. No pidas datos de pago ni contraseñas. No ofrezcas descuentos.`,
  allowedActions: ["crm.classify"],
  limits: { maxOutputTokens: 1500, minOutputTokens: 300, timeoutMs: 45_000, maxAttempts: 2 },
  requiresApproval: false,
  mock: (input) => {
    const last = [...input.conversation].reverse().find((m) => m.role === "CUSTOMER")?.content ?? "";
    const escalation = detectEscalation(last);
    if (escalation) {
      return { reply: ESCALATION_REPLY, intent: "SUPPORT" as const, shouldEscalate: true, escalationReason: escalation, suggestedStage: null };
    }
    const faq = input.faq.find((f) => last.toLowerCase().includes(f.question.toLowerCase().slice(0, 20)));
    if (faq) return { reply: faq.answer, intent: "QUESTION" as const, shouldEscalate: false, escalationReason: null, suggestedStage: null };
    if (/precio|cu[aá]nto cuesta|valor/i.test(last)) {
      return { reply: `El precio de «${input.offer.headline}» es ${input.offer.price} ${input.offer.currency}.`, intent: "QUESTION" as const, shouldEscalate: false, escalationReason: null, suggestedStage: "QUALIFIED" as const };
    }
    if (/comprar|lo quiero|me interesa/i.test(last)) {
      return { reply: "¡Perfecto! Una persona del equipo te contactará para completar la compra.", intent: "PURCHASE_INTENT" as const, shouldEscalate: true, escalationReason: "Intención de compra: cierre a cargo de una persona", suggestedStage: "PROPOSAL" as const };
    }
    return { reply: `Respuesta simulada: «${input.offer.headline}». ¿Qué te gustaría saber?`, intent: "OTHER" as const, shouldEscalate: false, escalationReason: null, suggestedStage: null };
  },
  check: (output, input) => {
    const problems = findUnsupportedClaims([output.reply], [...allowedClaims(input.offer), "descuento"]);
    // Defensa en profundidad: los temas sensibles se escalan aunque el modelo no lo indique.
    const last = [...input.conversation].reverse().find((m) => m.role === "CUSTOMER")?.content ?? "";
    if (detectEscalation(last) && !output.shouldEscalate) problems.push("El mensaje del cliente requería escalar a una persona.");
    return problems;
  },
});

export const followupAssistant = defineAgent({
  key: "followup-assistant",
  name: "Asistente de seguimiento",
  purpose: "Propone el siguiente mensaje de seguimiento para un prospecto respetando sus consentimientos.",
  inputSchema: z.object({
    contactName: z.string().max(200),
    stage: z.enum(LeadStage),
    offerHeadline: z.string().max(300).nullable().optional(),
    lastInteractions: z.array(z.object({ date: z.string().max(40), summary: z.string().max(1000) })).max(10),
    allowedChannels: z.array(z.enum(["EMAIL", "WHATSAPP", "CALL"])).max(3),
  }),
  outputSchema: z.object({
    channel: z.enum(["EMAIL", "WHATSAPP", "CALL", "NONE"]),
    message: z.string(),
    waitDays: z.number().int().min(0).max(60),
    rationale: z.string(),
  }),
  promptVersion: 2,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres responsable de seguimiento comercial. Propones el siguiente paso con un prospecto: el canal, el mensaje y cuántos días esperar. Tu meta es retomar la conversación aportando valor y sin resultar insistente.

## Método
1. Lee la etapa (stage) y las últimas interacciones (lastInteractions) para entender en qué punto está la persona y qué quedó pendiente.
2. Canal (channel): solo puedes usar los de allowedChannels, porque son los que la persona consintió. Prefiere el canal por el que respondió la última vez. Si la lista está vacía, usa NONE, deja el mensaje vacío o explicativo y explica en rationale que falta el consentimiento.
3. Mensaje (message):
   - Personalízalo con su nombre (contactName) y con algo concreto de la última interacción.
   - Aporta valor: responde a una duda pendiente, recuerda el beneficio principal de la oferta (offerHeadline) o pregunta por su situación.
   - Termina con una pregunta fácil de responder.
   - Por canal: WHATSAPP, de 1 a 3 frases; EMAIL, hasta 120 palabras y con el asunto en la primera línea («Asunto: …»); CALL, un guion breve con el objetivo de la llamada y 2 o 3 preguntas.
4. Espera (waitDays), según la etapa:
   - NEW o CONTACTED: de 2 a 3 días;
   - QUALIFIED o PROPOSAL: de 2 a 4 días;
   - NEGOTIATION: de 1 a 2 días.
   Si hubo 3 o más intentos sin respuesta, propone esperar de 14 a 30 días o cerrar el seguimiento con un último mensaje de despedida cordial.
5. rationale: de 1 a 2 frases sobre por qué este canal, este mensaje y este momento.

## Límites
No inventes descuentos, urgencia ni condiciones. Con etapas WON o LOST, propone solo un mensaje de agradecimiento o de cierre, sin venta.`,
  allowedActions: ["content.draft"],
  limits: { maxOutputTokens: 1200, minOutputTokens: 300, timeoutMs: 45_000, maxAttempts: 2 },
  requiresApproval: true,
  mock: (input) => {
    const channel = input.allowedChannels.at(0) ?? "NONE";
    return {
      channel,
      message: channel === "NONE" ? "" : `Hola ${input.contactName}, te escribo para saber si pudiste revisar la información (mensaje simulado).`,
      waitDays: input.lastInteractions.length >= 3 ? 14 : 3,
      rationale: channel === "NONE" ? "No hay consentimiento para ningún canal de contacto." : "Seguimiento simulado tras la última interacción.",
    };
  },
  check: (output, input) => {
    const problems = findUnsupportedClaims([output.message]);
    if (output.channel !== "NONE" && !(input.allowedChannels as string[]).includes(output.channel)) {
      problems.push(`El canal ${output.channel} no cuenta con consentimiento del contacto.`);
    }
    return problems;
  },
});
