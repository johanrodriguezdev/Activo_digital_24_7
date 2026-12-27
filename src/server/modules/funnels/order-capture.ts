import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { DataOrigin } from "@/generated/prisma/enums";
import { dec, round2 } from "@/lib/money";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import type { TenantContext } from "@/server/permissions";
import { hitRateLimit } from "@/server/rate-limit";
import { normalizePhone } from "../crm/contacts";
import { nextOrderNumber } from "../finance/orders";
import { isUniqueViolation, type PublicSalesPage } from "../sales-pages/service";
import { carryParams, EVENT, recordPublicEvent, type Utm } from "./analytics";
import type { CaptureResult } from "./capture";

/**
 * Pedido contra entrega desde la página pública. Mismas reglas que el formulario de captación (consentimiento
 * explícito, campo trampa, límites, sin modificar contactos existentes y sin enviar mensajes) y además:
 * - El precio sale de la oferta aprobada que muestra la página, nunca del formulario.
 * - El pedido nace PENDIENTE: no cuenta como venta hasta que una persona lo confirma.
 */
export const MAX_UNITS = 10;

export const orderCaptureSchema = z.object({
  firstName: z.string({ error: "Escribe tu nombre." }).trim().min(2, "Escribe tu nombre y apellido.").max(100, "Máximo 100 caracteres."),
  phone: z.string({ error: "Escribe tu celular." }).trim().max(40).refine((v) => normalizePhone(v) !== null, "Escribe un celular válido."),
  city: z.string({ error: "Escribe tu ciudad." }).trim().min(2, "Escribe tu ciudad.").max(120, "Máximo 120 caracteres."),
  address: z.string({ error: "Escribe la dirección de entrega." }).trim().min(5, "Escribe la dirección completa.").max(300, "Máximo 300 caracteres."),
  notes: z.string().trim().max(300, "Máximo 300 caracteres.").optional(),
  quantity: z.coerce.number({ error: "Elige la cantidad." }).int("Elige la cantidad.").min(1, "Elige la cantidad.").max(MAX_UNITS, `Máximo ${MAX_UNITS} unidades por pedido.`).default(1),
  consent: z.literal("on", { error: "Necesitamos tu autorización para gestionar el pedido." }),
  website: z.string().optional(),
});

const LIMIT = "Ya recibimos varios pedidos desde aquí. Espera un rato y vuelve a intentarlo.";
const MAX_ATTEMPTS = 4;

export async function captureOrder(
  page: PublicSalesPage,
  sectionId: string,
  raw: Record<string, unknown>,
  meta: { ip: string; test: boolean; utm: Utm },
  now = new Date(),
): Promise<CaptureResult> {
  const section = page.sections.find((s) => s.id === sectionId && s.type === "LEAD_FORM" && s.content.orderForm);
  const offer = page.offer;
  if (!section || !offer) return { status: "error", message: "Este formulario ya no está disponible." };
  const redirectTo = page.nextStepPath ? `${page.nextStepPath}${carryParams(meta.utm, meta.test)}` : null;
  if (typeof raw.website === "string" && raw.website.trim() !== "") return { status: "ok", redirectTo };

  const parsed = orderCaptureSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) (fieldErrors[String(issue.path[0] ?? "form")] ??= []).push(issue.message);
    return { status: "error", message: "Revisa los campos marcados.", fieldErrors };
  }
  const input = parsed.data;
  const phoneNormalized = normalizePhone(input.phone)!;
  const byIp = await hitRateLimit({ scope: `order:${page.id}`, subject: meta.ip, limit: 5, windowSeconds: 600, organizationId: page.organizationId }, now);
  if (!byIp.allowed) return { status: "error", message: LIMIT };
  const byPhone = await hitRateLimit({ scope: `order-phone:${page.organizationId}`, subject: phoneNormalized, limit: 3, windowSeconds: 3600, organizationId: page.organizationId }, now);
  if (!byPhone.allowed) return { status: "error", message: LIMIT };

  const ctx: TenantContext = { organizationId: page.organizationId, userId: null, role: "MEMBER", actorType: "SYSTEM", correlationId: randomUUID() };
  const formOrigin: DataOrigin = meta.test ? "TEST" : "REAL";
  const dueAt = new Date(now.getTime() + 24 * 3600 * 1000);

  const run = () => db.$transaction(async (tx) => {
    const existing = await tx.contact.findFirst({ where: { organizationId: page.organizationId, phoneNormalized }, select: { id: true, dataOrigin: true } });
    // Datos reales y de prueba no se mezclan: si el contacto es de otro origen, el pedido queda sin enlazar.
    let contactId = existing?.dataOrigin === formOrigin ? existing.id : null;
    if (!existing) {
      const contact = await tx.contact.create({
        data: {
          organizationId: page.organizationId, firstName: input.firstName, phone: input.phone, phoneNormalized,
          source: "WEB_FORM", sourceDetail: `Pedido en «${page.title}»`.slice(0, 300), dataOrigin: formOrigin,
        },
      });
      contactId = contact.id;
      const source = `Pedido web «${page.title}» (teléfono sin verificar)`.slice(0, 300);
      await tx.consent.createMany({ data: (["DATA_PROCESSING", "SALES_CONTACT"] as const).map((purpose) => ({ organizationId: page.organizationId, contactId: contact.id, purpose, granted: true, source })) });
    }

    let leadId: string | null = null;
    if (contactId) {
      const open = await tx.lead.findFirst({ where: { organizationId: page.organizationId, contactId, closedAt: null, stage: { notIn: ["WON", "LOST"] }, productId: page.productId }, select: { id: true } });
      leadId = open?.id ?? (await tx.lead.create({
        data: {
          organizationId: page.organizationId, contactId, productId: page.productId, offerId: page.offerId, title: `${input.firstName} · Pedido de ${page.productName}`.slice(0, 200),
          currency: offer.currency, nextAction: "Confirmar el pedido por teléfono o WhatsApp", nextActionAt: dueAt, dataOrigin: formOrigin,
        },
      })).id;
    }

    const product = await tx.product.findFirstOrThrow({ where: { id: page.productId, organizationId: page.organizationId }, select: { currency: true, unitCost: true, otherUnitCosts: true, shippingCost: true } });
    const comparable = product.currency === offer.currency;
    const order = await tx.order.create({
      data: {
        organizationId: page.organizationId, number: await nextOrderNumber(ctx, tx), contactId, leadId, currency: offer.currency, dataOrigin: formOrigin,
        shippingCost: comparable ? product.shippingCost : 0,
        notes: [
          `Pedido contra entrega desde «${page.title}».`, `Nombre: ${input.firstName}`, `Celular: ${input.phone}`, `Ciudad: ${input.city}`, `Dirección: ${input.address}`,
          ...(input.notes ? [`Indicaciones: ${input.notes}`] : []),
          ...(existing ? ["El celular ya existía en tus contactos: verifica la identidad antes de despachar."] : []),
        ].join("\n"),
        items: { create: {
          productId: page.productId, offerId: page.offerId, description: page.productName, quantity: input.quantity, unitPrice: offer.price,
          unitCost: comparable ? round2(dec(product.unitCost).plus(dec(product.otherUnitCosts))).toFixed(2) : "0",
        } },
      },
    });
    await tx.crmTask.create({
      data: { organizationId: page.organizationId, leadId, contactId, title: `Confirmar el pedido ${order.number} por teléfono o WhatsApp antes de despacharlo`, dueAt, createdByType: "SYSTEM" },
    });
    await audit(ctx, { action: "order.capture", entityType: "Order", entityId: order.id, riskLevel: 1, metadata: { number: order.number, salesPageId: page.id, quantity: input.quantity, newContact: !existing, test: meta.test } }, tx);
    return contactId;
  });

  let contactId: string | null = null;
  for (let attempt = 1; ; attempt += 1) {
    try {
      contactId = await run();
      break;
    } catch (error) {
      // Dos pedidos simultáneos pueden calcular el mismo número o crear el mismo contacto: se reintenta.
      if (!isUniqueViolation(error) || attempt >= MAX_ATTEMPTS) throw error;
    }
  }
  await recordPublicEvent({ organizationId: page.organizationId, salesPageId: page.id, funnelId: page.funnelId, type: EVENT.lead, origin: formOrigin, utm: meta.utm, ip: meta.ip, contactId });
  return { status: "ok", redirectTo };
}
