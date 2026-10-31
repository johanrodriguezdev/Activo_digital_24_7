import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { ConversationStatus, DataOrigin } from "@/generated/prisma/enums";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { label } from "@/lib/labels";
import { ForbiddenError, NotFoundError, parseInput, PolicyError, ValidationError } from "@/server/errors";
import { ESCALATION_REPLY } from "@/server/modules/agents/definitions/sales";
import { runAgent, type RunnerDeps } from "@/server/modules/agents/runner";
import { offerFacts } from "@/server/modules/offers/service";
import { parseFaq, readContent } from "@/server/modules/sales-pages/content";
import { assertCan, type TenantContext } from "@/server/permissions";
import { id, optionalId, requiredText } from "@/server/validation";

/**
 * Simulador de conversaciones de venta. El asistente de ventas responde con los datos de la versión
 * aprobada de la oferta y las preguntas frecuentes de sus páginas de venta. Los temas sensibles, la
 * intención de compra y cualquier fallo del agente escalan a una persona; a partir de ahí el asistente
 * deja de responder. Solo existe el canal SIMULATOR: ningún mensaje sale a un cliente real.
 */

/** Tope de mensajes de cliente por conversación (acota el gasto de IA del simulador). */
export const MAX_CUSTOMER_MESSAGES = 30;
/** Mensajes recientes que se envían al modelo como contexto. */
const HISTORY_WINDOW = 20;

export const startConversationSchema = z.object({
  offerId: id,
  contactId: optionalId,
  leadId: optionalId,
  dataOrigin: z.enum(DataOrigin).default("TEST"),
});

const messageSchema = z.object({ content: requiredText(2000, "Escribe un mensaje.") });

async function approvedOffer(ctx: TenantContext, offerId: string, client: Tx = db) {
  const offer = await client.offer.findFirst({
    where: { id: offerId, organizationId: ctx.organizationId },
    include: { currentVersion: true },
  });
  if (!offer) throw new ValidationError("Revisa los campos marcados.", { offerId: ["Oferta no encontrada."] });
  if (!offer.currentVersion || offer.status === "ARCHIVED") {
    throw new ValidationError("Revisa los campos marcados.", { offerId: ["La oferta necesita una versión aprobada: el asistente solo usa precio y condiciones decididos por una persona."] });
  }
  return { ...offer, currentVersion: offer.currentVersion };
}

export async function startConversation(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(startConversationSchema, raw);
  const offer = await approvedOffer(ctx, input.offerId);
  let contactId = input.contactId;
  if (input.leadId) {
    const lead = await db.lead.findFirst({ where: { id: input.leadId, organizationId: ctx.organizationId }, select: { contactId: true } });
    if (!lead) throw new ValidationError("Revisa los campos marcados.", { leadId: ["Prospecto no encontrado."] });
    if (contactId && contactId !== lead.contactId) throw new ValidationError("Revisa los campos marcados.", { leadId: ["El prospecto pertenece a otro contacto."] });
    contactId = lead.contactId;
  } else if (contactId && !(await db.contact.findFirst({ where: { id: contactId, organizationId: ctx.organizationId }, select: { id: true } }))) {
    throw new ValidationError("Revisa los campos marcados.", { contactId: ["Contacto no encontrado."] });
  }
  return db.$transaction(async (tx) => {
    const conversation = await tx.conversation.create({
      data: {
        organizationId: ctx.organizationId,
        offerId: offer.id,
        productId: offer.productId,
        contactId,
        leadId: input.leadId,
        channel: "SIMULATOR",
        dataOrigin: input.dataOrigin,
        createdById: ctx.userId,
      },
    });
    await tx.message.create({
      data: { organizationId: ctx.organizationId, conversationId: conversation.id, role: "SYSTEM", content: `Simulación con la oferta «${offer.name}» (versión ${offer.currentVersion.versionNumber}).` },
    });
    await audit(ctx, { action: "conversation.start", entityType: "Conversation", entityId: conversation.id, riskLevel: 1, metadata: { offerId: offer.id, dataOrigin: input.dataOrigin } }, tx);
    return conversation;
  });
}

async function getConversationRow(ctx: TenantContext, conversationId: string, client: Tx = db) {
  const conversation = await client.conversation.findFirst({ where: { id: conversationId, organizationId: ctx.organizationId } });
  if (!conversation) throw new NotFoundError("La conversación");
  return conversation;
}

/** Preguntas frecuentes de las páginas de venta de la oferta (publicadas primero). */
async function offerFaq(ctx: TenantContext, offerId: string) {
  const sections = await db.salesPageSection.findMany({
    where: { type: "FAQ", enabled: true, page: { organizationId: ctx.organizationId, offerId, status: { in: ["PUBLISHED", "DRAFT", "PENDING_APPROVAL"] } } },
    include: { page: { select: { status: true } } },
    take: 5,
  });
  sections.sort((a, b) => Number(b.page.status === "PUBLISHED") - Number(a.page.status === "PUBLISHED"));
  const seen = new Set<string>();
  const faq: { question: string; answer: string }[] = [];
  for (const s of sections) {
    const content = readContent(s.content);
    if (content.simulated) continue; // Texto simulado no es información de la empresa.
    for (const f of parseFaq(content.items)) {
      const key = f.question.toLowerCase();
      if (!f.answer || seen.has(key)) continue;
      seen.add(key);
      faq.push({ question: f.question.slice(0, 500), answer: f.answer.slice(0, 2000) });
    }
  }
  return faq.slice(0, 30);
}

async function escalate(ctx: TenantContext, conversation: { id: string; contactId: string | null; leadId: string | null; dataOrigin: DataOrigin }, reason: string, tx: Tx) {
  await tx.conversation.update({ where: { id: conversation.id }, data: { status: "ESCALATED", escalationNote: reason.slice(0, 500) } });
  await tx.message.create({ data: { organizationId: ctx.organizationId, conversationId: conversation.id, role: "SYSTEM", content: `Escalada a una persona: ${reason}`.slice(0, 2000) } });
  if (conversation.contactId) {
    await tx.interaction.create({
      data: {
        organizationId: ctx.organizationId,
        contactId: conversation.contactId,
        leadId: conversation.leadId,
        conversationId: conversation.id,
        type: "CHAT",
        direction: "INBOUND",
        summary: `Conversación escalada a una persona: ${reason}`.slice(0, 4000),
        createdByType: "SYSTEM",
        dataOrigin: conversation.dataOrigin,
      },
    });
  }
  await audit(ctx, { action: "conversation.escalate", entityType: "Conversation", entityId: conversation.id, riskLevel: 1, metadata: { reason: reason.slice(0, 300) } }, tx);
}

/**
 * Registra un mensaje del cliente simulado y, si la conversación está abierta, obtiene la respuesta del
 * asistente. Si el agente falla o pide escalar, la conversación pasa a una persona.
 */
export async function sendCustomerMessage(ctx: TenantContext, conversationId: string, raw: unknown, options: { deps?: RunnerDeps } = {}) {
  assertCan(ctx, "data:write");
  const { content } = parseInput(messageSchema, raw);
  const conversation = await getConversationRow(ctx, conversationId);
  if (conversation.status === "CLOSED") throw new PolicyError("La conversación está cerrada.");
  const customerCount = await db.message.count({ where: { conversationId, role: "CUSTOMER" } });
  if (customerCount >= MAX_CUSTOMER_MESSAGES) throw new PolicyError(`Se alcanzó el máximo de ${MAX_CUSTOMER_MESSAGES} mensajes del cliente en esta simulación. Inicia otra.`);

  await db.message.create({ data: { organizationId: ctx.organizationId, conversationId, role: "CUSTOMER", content } });
  if (conversation.status === "ESCALATED") return { replied: false as const, escalated: true, run: null };
  if (!conversation.offerId) {
    await db.$transaction((tx) => escalate(ctx, conversation, "La conversación no tiene oferta vinculada.", tx));
    return { replied: false as const, escalated: true, run: null };
  }

  const offer = await approvedOffer(ctx, conversation.offerId).catch(() => null);
  if (!offer) {
    await db.$transaction((tx) => escalate(ctx, conversation, "La oferta ya no tiene una versión aprobada.", tx));
    return { replied: false as const, escalated: true, run: null };
  }
  const history = await db.message.findMany({
    where: { conversationId, role: { in: ["CUSTOMER", "ASSISTANT", "HUMAN_AGENT"] } },
    // Mismo instante dentro de una transacción: el id (cuid) desempata en orden de creación.
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: HISTORY_WINDOW,
    select: { role: true, content: true },
  });
  const run = await runAgent(ctx, "sales-assistant", {
    offer: offerFacts(offer.name, offer.currentVersion),
    faq: await offerFaq(ctx, offer.id),
    conversation: history.reverse().map((m) => ({ role: m.role as "CUSTOMER" | "ASSISTANT" | "HUMAN_AGENT", content: m.content.slice(0, 4000) })),
  }, { deps: options.deps });

  await db.$transaction(async (tx) => {
    if (run.status !== "SUCCEEDED" || !run.output) {
      // Sin respuesta fiable: se informa al cliente y se pasa a una persona.
      await tx.message.create({ data: { organizationId: ctx.organizationId, conversationId, role: "ASSISTANT", content: ESCALATION_REPLY, agentRunId: run.runId, simulated: false } });
      await escalate(ctx, conversation, `El asistente no pudo responder (${run.status}${run.error ? `: ${run.error}` : ""}).`, tx);
      return;
    }
    const output = run.output;
    await tx.message.create({ data: { organizationId: ctx.organizationId, conversationId, role: "ASSISTANT", content: output.reply.slice(0, 4000), agentRunId: run.runId, simulated: run.simulated } });
    if (output.suggestedStage && conversation.leadId) {
      // Sugerencia, no cambio: la etapa la cambia una persona desde el prospecto.
      await tx.message.create({ data: { organizationId: ctx.organizationId, conversationId, role: "SYSTEM", content: `Etapa sugerida para el prospecto: ${label("leadStage", output.suggestedStage)} (intención: ${output.intent}). Cambiarla es decisión de una persona.` } });
    }
    if (output.shouldEscalate) await escalate(ctx, conversation, output.escalationReason ?? "El asistente pidió ayuda de una persona.", tx);
    else await tx.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
  });
  return { replied: true as const, escalated: run.status !== "SUCCEEDED" || Boolean(run.output?.shouldEscalate), run };
}

/** Respuesta de una persona del equipo (toma el control de la conversación). */
export async function sendHumanReply(ctx: TenantContext, conversationId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede responder como agente humano.");
  const { content } = parseInput(messageSchema, raw);
  await db.$transaction(async (tx) => {
    const conversation = await getConversationRow(ctx, conversationId, tx);
    if (conversation.status === "CLOSED") throw new PolicyError("La conversación está cerrada.");
    await tx.message.create({ data: { organizationId: ctx.organizationId, conversationId, role: "HUMAN_AGENT", content } });
    await tx.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
  });
}

export async function setConversationStatus(ctx: TenantContext, conversationId: string, status: "CLOSED" | "OPEN") {
  assertCan(ctx, "data:write");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede cerrar o reabrir conversaciones.");
  await db.$transaction(async (tx) => {
    const conversation = await getConversationRow(ctx, conversationId, tx);
    if (conversation.status === status) return;
    // Reabrir devuelve el control al asistente, también tras una escalada.
    await tx.conversation.update({ where: { id: conversationId }, data: { status, escalationNote: status === "OPEN" ? null : conversation.escalationNote } });
    await tx.message.create({ data: { organizationId: ctx.organizationId, conversationId, role: "SYSTEM", content: status === "CLOSED" ? "Conversación cerrada." : "Conversación reabierta: el asistente vuelve a responder." } });
    await audit(ctx, { action: status === "CLOSED" ? "conversation.close" : "conversation.reopen", entityType: "Conversation", entityId: conversationId, riskLevel: 1 }, tx);
  });
}

export async function listConversations(ctx: TenantContext, filters: { status?: string } = {}) {
  assertCan(ctx, "data:read");
  const where: Prisma.ConversationWhereInput = { organizationId: ctx.organizationId };
  const status = z.enum(ConversationStatus).safeParse(filters.status);
  if (status.success) where.status = status.data;
  return db.conversation.findMany({
    where,
    include: {
      offer: { select: { name: true } },
      contact: { select: { id: true, firstName: true, lastName: true } },
      _count: { select: { messages: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
}

const conversationInclude = {
  offer: { select: { id: true, name: true } },
  contact: { select: { id: true, firstName: true, lastName: true } },
  lead: { select: { id: true, title: true, stage: true } },
  messages: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
} satisfies Prisma.ConversationInclude;

export type ConversationDetail = Prisma.ConversationGetPayload<{ include: typeof conversationInclude }>;

export async function getConversation(ctx: TenantContext, conversationId: string): Promise<ConversationDetail> {
  assertCan(ctx, "data:read");
  const conversation = await db.conversation.findFirst({ where: { id: conversationId, organizationId: ctx.organizationId }, include: conversationInclude });
  if (!conversation) throw new NotFoundError("La conversación");
  return conversation;
}
