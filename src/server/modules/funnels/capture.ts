import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { DataOrigin } from "@/generated/prisma/enums";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import type { TenantContext } from "@/server/permissions";
import { hitRateLimit } from "@/server/rate-limit";
import { normalizeEmail, normalizePhone } from "../crm/contacts";
import { isUniqueViolation, type PublicSalesPage } from "../sales-pages/service";
import { carryParams, EVENT, recordPublicEvent, type Utm } from "./analytics";

/**
 * Formulario público de captación. Reglas:
 * - Consentimiento explícito obligatorio (tratamiento de datos y contacto comercial). El de marketing es
 *   opcional y solo se registra si se marca. El email no está verificado y así consta en el origen.
 * - Un contacto existente nunca se modifica ni recibe consentimientos desde un formulario anónimo
 *   (cualquiera podría escribir un email ajeno): se crea una tarea para que una persona lo revise.
 * - La respuesta es la misma tanto si el contacto existía como si no.
 * - Campo trampa para robots y límites por IP y por email. No se guarda la IP en claro.
 * - Ningún mensaje se envía automáticamente: se crea un prospecto y una tarea para el equipo.
 */

export const captureSchema = z.object({
  firstName: z.string({ error: "Escribe tu nombre." }).trim().min(1, "Escribe tu nombre.").max(100, "Máximo 100 caracteres."),
  email: z.string({ error: "Escribe tu email." }).trim().max(320).pipe(z.email("Escribe un email válido.")),
  phone: z.string().trim().max(40).optional().transform((v) => v || null)
    .refine((v) => v === null || normalizePhone(v) !== null, "Teléfono no válido (mínimo 7 dígitos)."),
  consent: z.literal("on", { error: "Necesitamos tu consentimiento para contactarte." }),
  marketing: z.literal("on").optional(),
  website: z.string().optional(), // campo trampa: invisible para personas
});

export type CaptureResult =
  | { status: "ok"; redirectTo: string | null }
  | { status: "error"; message: string; fieldErrors?: Record<string, string[]> };

const GENERIC_LIMIT = "Has enviado el formulario varias veces. Espera un rato y vuelve a intentarlo.";

export async function captureLead(
  page: PublicSalesPage,
  sectionId: string,
  raw: Record<string, unknown>,
  meta: { ip: string; test: boolean; utm: Utm; orgSlug: string },
  now = new Date(),
): Promise<CaptureResult> {
  const section = page.sections.find((s) => s.id === sectionId && s.type === "LEAD_FORM" && !s.content.orderForm);
  if (!section) return { status: "error", message: "Este formulario ya no está disponible." };
  const redirectTo = page.nextStepPath ? `${page.nextStepPath}${carryParams(meta.utm, meta.test)}` : null;

  // Robot: respuesta de éxito sin guardar nada.
  if (typeof raw.website === "string" && raw.website.trim() !== "") return { status: "ok", redirectTo };

  const parsed = captureSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return { status: "error", message: "Revisa los campos marcados.", fieldErrors };
  }
  const input = parsed.data;
  if (section.content.askPhone && !input.phone) return { status: "error", message: "Revisa los campos marcados.", fieldErrors: { phone: ["Escribe tu teléfono."] } };
  const phone = section.content.askPhone ? input.phone : null;
  const marketing = section.content.marketingOptIn && input.marketing === "on";

  const email = normalizeEmail(input.email)!;
  const byIp = await hitRateLimit({ scope: `lead:${page.id}`, subject: meta.ip, limit: 5, windowSeconds: 600, organizationId: page.organizationId }, now);
  if (!byIp.allowed) return { status: "error", message: GENERIC_LIMIT };
  const byEmail = await hitRateLimit({ scope: `lead-email:${page.organizationId}`, subject: email, limit: 3, windowSeconds: 3600, organizationId: page.organizationId }, now);
  if (!byEmail.allowed) return { status: "error", message: GENERIC_LIMIT };

  const ctx: TenantContext = { organizationId: page.organizationId, userId: null, role: "MEMBER", actorType: "SYSTEM", correlationId: randomUUID() };
  const origin: DataOrigin = meta.test ? "TEST" : "REAL";
  const phoneNormalized = normalizePhone(phone);

  const run = () => db.$transaction(async (tx) => {
    const existing = await tx.contact.findFirst({
      where: { organizationId: page.organizationId, OR: [{ emailNormalized: email }, ...(phoneNormalized ? [{ phoneNormalized }] : [])] },
      select: { id: true, dataOrigin: true },
    });
    // En modo prueba no se toca un contacto que ya existe.
    if (existing && meta.test) return { contactId: null as string | null, isNew: false };

    let contactId: string;
    if (existing) {
      contactId = existing.id;
    } else {
      const contact = await tx.contact.create({
        data: {
          organizationId: page.organizationId,
          firstName: input.firstName,
          email: input.email,
          emailNormalized: email,
          phone,
          phoneNormalized,
          source: "WEB_FORM",
          sourceDetail: `Página «${page.title}»`.slice(0, 300),
          dataOrigin: origin,
        },
      });
      contactId = contact.id;
      const source = `Formulario web «${page.title}» (email sin verificar)`.slice(0, 300);
      const purposes = ["DATA_PROCESSING", "SALES_CONTACT", ...(marketing ? (["MARKETING_EMAIL"] as const) : [])] as const;
      await tx.consent.createMany({ data: purposes.map((purpose) => ({ organizationId: page.organizationId, contactId, purpose, granted: true, source })) });
    }

    const leadOrigin: DataOrigin = existing ? existing.dataOrigin : origin;
    const openLead = await tx.lead.findFirst({
      where: { organizationId: page.organizationId, contactId, closedAt: null, stage: { notIn: ["WON", "LOST"] }, productId: page.productId },
      select: { id: true },
    });
    const leadId = openLead?.id ?? (await tx.lead.create({
      data: {
        organizationId: page.organizationId,
        contactId,
        productId: page.productId,
        offerId: page.offerId,
        title: `${input.firstName} · ${page.title}`.slice(0, 200),
        currency: page.currency,
        nextAction: "Primer contacto",
        nextActionAt: new Date(now.getTime() + 24 * 3600 * 1000),
        dataOrigin: leadOrigin,
      },
    })).id;

    await tx.crmTask.create({
      data: {
        organizationId: page.organizationId,
        leadId,
        contactId,
        title: existing
          ? `Nuevo envío del formulario de «${page.title}» con datos de un contacto existente: verifica antes de contactar`.slice(0, 300)
          : `Contactar: se registró en «${page.title}»`.slice(0, 300),
        dueAt: new Date(now.getTime() + 24 * 3600 * 1000),
        createdByType: "SYSTEM",
      },
    });
    await audit(ctx, {
      action: "lead.capture",
      entityType: "Lead",
      entityId: leadId,
      riskLevel: 1,
      metadata: { salesPageId: page.id, newContact: !existing, newLead: !openLead, marketing, test: meta.test },
    }, tx);
    return { contactId, isNew: !existing };
  });

  let result: { contactId: string | null; isNew: boolean };
  try {
    result = await run();
  } catch (error) {
    // Dos envíos simultáneos con el mismo email: el segundo encuentra el contacto ya creado.
    if (!isUniqueViolation(error)) throw error;
    result = await run();
  }

  await recordPublicEvent({
    organizationId: page.organizationId,
    salesPageId: page.id,
    funnelId: page.funnelId,
    type: EVENT.lead,
    origin,
    utm: meta.utm,
    ip: meta.ip,
    contactId: result.contactId,
  });
  return { status: "ok", redirectTo };
}
