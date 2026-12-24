import { z } from "zod";
import type { ProductType } from "@/generated/prisma/enums";

/**
 * Secuencia de seguimiento posventa (etapa 6 del método de `.claude/skills/embudo-de-ventas`): 5 mensajes en
 * borrador para copiar. Esquemas y reglas puras, sin `db`: los usan el agente, el servicio, la pantalla y las
 * pruebas. La aplicación no envía estos mensajes (véase docs/SECURITY_MODEL.md).
 */

export const FOLLOWUP_PURPOSES = ["ORDER_CONFIRMATION", "SHIPPING", "DELIVERY", "ACTIVATION", "REVIEW", "REPURCHASE", "REFERRAL"] as const;
export const FOLLOWUP_CHANNELS = ["EMAIL", "WHATSAPP"] as const;
export type FollowupPurpose = (typeof FOLLOWUP_PURPOSES)[number];
export type FollowupChannel = (typeof FOLLOWUP_CHANNELS)[number];

/** Marcadores literales: datos que la aplicación no tiene y que una persona completa antes de enviar. */
export const ACCESS_MARKER = "[enlace de acceso]";
export const TRACKING_MARKER = "[número de guía]";
export const CARRIER_MARKER = "[transportadora]";
export const REFERRAL_MARKER = "[beneficio por referido: solo si lo ofreces]";
export const DELIVERY_DAY_MARKER = "[día de entrega estimado]";

export const FOLLOWUP_MESSAGES = 5;
export const EMAIL_SUBJECT_MAX = 60;
export const EMAIL_BODY_MAX = 2000;
export const WHATSAPP_BODY_MAX = 700;

export const followupMessageSchema = z.object({
  position: z.number().int().min(1).max(5),
  purpose: z.enum(FOLLOWUP_PURPOSES),
  channel: z.enum(FOLLOWUP_CHANNELS),
  /** Momento de envío orientativo («inmediato», «día 2»…). */
  timing: z.string().max(40),
  dayOffset: z.number().int().min(0).max(120),
  /** Solo en email (el check exige ≤ 60 caracteres); vacío en WhatsApp. */
  subject: z.string().max(120),
  /** El check exige ≤ 700 caracteres en WhatsApp y ≤ 2000 en email. */
  body: z.string().max(2500),
});

/** Dato operativo que el texto usa con un valor estimado (plazos): la persona debe confirmarlo. */
export const followupEstimateSchema = z.object({
  position: z.number().int().min(1).max(5),
  value: z.string().max(120),
  reason: z.string().max(300),
});

export const storedMessagesSchema = z.array(followupMessageSchema).length(FOLLOWUP_MESSAGES);
export const storedEstimatesSchema = z.array(followupEstimateSchema).max(10);

export type FollowupMessage = z.infer<typeof followupMessageSchema>;
export type FollowupEstimate = z.infer<typeof followupEstimateSchema>;

/** Pago contra entrega efectivo (S-6): solo en productos físicos con el campo marcado. No se analiza ningún texto. */
export function cashOnDeliveryFor(p: { type: ProductType; cashOnDelivery: boolean }): boolean {
  return p.type === "PHYSICAL" && p.cashOnDelivery === true;
}

/**
 * Canales permitidos y preferido (S-7). Físico: WhatsApp preferido y email permitido. Digital y servicio: email
 * preferido (entrega del acceso) y WhatsApp permitido. Con contra entrega, WhatsApp siempre está permitido.
 */
export function followupChannels(a: { type: ProductType; cashOnDelivery: boolean }): { allowed: FollowupChannel[]; preferred: FollowupChannel } {
  const physical = a.type === "PHYSICAL";
  const allowed: FollowupChannel[] = physical ? ["WHATSAPP", "EMAIL"] : ["EMAIL", "WHATSAPP"];
  if (cashOnDeliveryFor(a) && !allowed.includes("WHATSAPP")) allowed.unshift("WHATSAPP");
  return { allowed, preferred: physical ? "WHATSAPP" : "EMAIL" };
}

/** Texto de «Copiar»: en email, el asunto, una línea en blanco y el cuerpo; en WhatsApp, solo el cuerpo. */
export function messageCopyText(m: Pick<FollowupMessage, "channel" | "subject" | "body">): string {
  return m.channel === "EMAIL" ? `${m.subject}\n\n${m.body}` : m.body;
}

/**
 * Momento de envío para la pantalla (D-1 de la fase 3): «{timing} · día N», salvo que `timing` ya diga «día N»
 * (sin distinguir mayúsculas ni acentos), para no repetir «día 1 · día 1».
 */
export function timingLabel(timing: string | null, dayOffset: number): string {
  const text = (timing ?? "").trim();
  const plain = text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (new RegExp(`(?<![\\p{L}\\d])dia\\s+${dayOffset}(?!\\d)`, "u").test(plain)) return text;
  return `${text || "—"} · día ${dayOffset}`;
}
