import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { DataOrigin, InteractionDirection, InteractionType, LeadStage } from "@/generated/prisma/enums";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { ForbiddenError, NotFoundError, parseInput, PolicyError, ValidationError } from "@/server/errors";
import { runAgent, type RunnerDeps } from "@/server/modules/agents/runner";
import { assertCan, type TenantContext } from "@/server/permissions";
import { currency, id, optionalDate, optionalId, optionalMoney, optionalText, requiredText } from "@/server/validation";
import { allowedSalesChannels, contactName } from "./contacts";

/**
 * Prospectos (oportunidades), interacciones y tareas. El embudo usa por defecto solo datos reales.
 * Un agente puede sugerir seguimientos (crea una tarea), pero nunca envía mensajes ni cierra ventas.
 */

export const STAGE_ORDER: LeadStage[] = ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL", "NEGOTIATION", "WON", "LOST"];
const CLOSED: LeadStage[] = ["WON", "LOST"];

export const leadInputSchema = z.object({
  title: requiredText(200, "Escribe un título para el prospecto."),
  contactId: id,
  productId: optionalId,
  offerId: optionalId,
  ownerId: optionalId,
  estimatedValue: optionalMoney(),
  currency: currency.optional(),
  nextAction: optionalText(300),
  nextActionAt: optionalDate,
  dataOrigin: z.enum(DataOrigin).default("REAL"),
});

export const stageChangeSchema = z
  .object({
    stage: z.enum(LeadStage, { error: "Elige una etapa." }),
    lostReason: optionalText(500),
    note: optionalText(1000),
  })
  .refine((v) => v.stage !== "LOST" || v.lostReason, { message: "Indica el motivo de pérdida.", path: ["lostReason"] });

export const interactionInputSchema = z.object({
  type: z.enum(InteractionType).refine((t) => t !== "STAGE_CHANGE" && t !== "SYSTEM", "Tipo no permitido."),
  direction: z.enum(InteractionDirection).default("OUTBOUND"),
  summary: requiredText(4000, "Resume la interacción."),
  occurredAt: optionalDate,
  leadId: optionalId,
});

export const taskInputSchema = z.object({
  title: requiredText(300, "Describe la tarea."),
  dueAt: optionalDate,
  assigneeId: optionalId,
  leadId: optionalId,
  contactId: optionalId,
});

async function assertMember(ctx: TenantContext, userId: string | null, field: string) {
  if (!userId) return;
  const member = await db.membership.findFirst({ where: { organizationId: ctx.organizationId, userId }, select: { id: true } });
  if (!member) throw new ValidationError("Revisa los campos marcados.", { [field]: ["Debe ser un miembro de la organización."] });
}

async function assertLinks(ctx: TenantContext, input: { contactId?: string | null; productId?: string | null; offerId?: string | null }) {
  const org = ctx.organizationId;
  const errors: Record<string, string[]> = {};
  if (input.contactId && !(await db.contact.findFirst({ where: { id: input.contactId, organizationId: org }, select: { id: true } }))) errors.contactId = ["Contacto no encontrado."];
  if (input.productId && !(await db.product.findFirst({ where: { id: input.productId, organizationId: org }, select: { id: true } }))) errors.productId = ["Producto no encontrado."];
  if (input.offerId) {
    const offer = await db.offer.findFirst({ where: { id: input.offerId, organizationId: org }, select: { productId: true } });
    if (!offer) errors.offerId = ["Oferta no encontrada."];
    else if (input.productId && offer.productId !== input.productId) errors.offerId = ["La oferta pertenece a otro producto."];
  }
  if (Object.keys(errors).length) throw new ValidationError("Revisa los campos marcados.", errors);
}

async function getLeadRow(ctx: TenantContext, leadId: string, client: Tx = db) {
  const lead = await client.lead.findFirst({ where: { id: leadId, organizationId: ctx.organizationId } });
  if (!lead) throw new NotFoundError("El prospecto");
  return lead;
}

function systemInteraction(ctx: TenantContext, lead: { id: string; contactId: string; dataOrigin: DataOrigin }, type: "STAGE_CHANGE" | "SYSTEM", summary: string) {
  return {
    organizationId: ctx.organizationId,
    contactId: lead.contactId,
    leadId: lead.id,
    type,
    direction: "INTERNAL" as const,
    summary,
    createdByType: ctx.actorType,
    createdById: ctx.userId,
    agentRunId: ctx.agentRunId ?? null,
    dataOrigin: lead.dataOrigin,
  };
}

export async function createLead(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(leadInputSchema, raw);
  await assertLinks(ctx, input);
  await assertMember(ctx, input.ownerId, "ownerId");
  const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { currency: true } });
  return db.$transaction(async (tx) => {
    const lead = await tx.lead.create({
      data: {
        organizationId: ctx.organizationId,
        contactId: input.contactId,
        productId: input.productId,
        offerId: input.offerId,
        ownerId: input.ownerId ?? (ctx.actorType === "USER" ? ctx.userId : null),
        title: input.title,
        estimatedValue: input.estimatedValue,
        currency: input.currency ?? org.currency,
        nextAction: input.nextAction,
        nextActionAt: input.nextActionAt,
        dataOrigin: input.dataOrigin,
      },
    });
    await tx.interaction.create({ data: systemInteraction(ctx, lead, "SYSTEM", `Prospecto creado: ${lead.title}`) });
    await audit(ctx, { action: "lead.create", entityType: "Lead", entityId: lead.id, riskLevel: 1, metadata: { dataOrigin: lead.dataOrigin } }, tx);
    return lead;
  });
}

export async function updateLead(ctx: TenantContext, leadId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(leadInputSchema, raw);
  const lead = await getLeadRow(ctx, leadId);
  if (input.contactId !== lead.contactId) throw new ValidationError("Revisa los campos marcados.", { contactId: ["No se puede cambiar el contacto de un prospecto existente."] });
  await assertLinks(ctx, input);
  await assertMember(ctx, input.ownerId, "ownerId");
  await db.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: leadId },
      data: {
        title: input.title,
        productId: input.productId,
        offerId: input.offerId,
        ownerId: input.ownerId,
        estimatedValue: input.estimatedValue,
        currency: input.currency ?? lead.currency,
        nextAction: input.nextAction,
        nextActionAt: input.nextActionAt,
        dataOrigin: input.dataOrigin,
      },
    });
    await audit(ctx, { action: "lead.update", entityType: "Lead", entityId: leadId, riskLevel: 1 }, tx);
  });
}

/**
 * Cambia la etapa. Cerrar (ganado/perdido) o reabrir es decisión humana; perder exige motivo.
 * Cada cambio queda como interacción STAGE_CHANGE en el historial del contacto.
 */
export async function changeLeadStage(ctx: TenantContext, leadId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(stageChangeSchema, raw);
  await db.$transaction(async (tx) => {
    const lead = await getLeadRow(ctx, leadId, tx);
    if (lead.stage === input.stage) throw new PolicyError("El prospecto ya está en esa etapa.");
    const closing = CLOSED.includes(input.stage);
    const reopening = CLOSED.includes(lead.stage);
    if ((closing || reopening) && ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede cerrar o reabrir un prospecto.");
    await tx.lead.update({
      where: { id: leadId },
      data: {
        stage: input.stage,
        lostReason: input.stage === "LOST" ? input.lostReason : null,
        closedAt: closing ? new Date() : null,
      },
    });
    const summary = [`Etapa: ${lead.stage} → ${input.stage}`, input.stage === "LOST" ? `Motivo: ${input.lostReason}` : null, input.note].filter(Boolean).join(". ");
    await tx.interaction.create({ data: systemInteraction(ctx, lead, "STAGE_CHANGE", summary) });
    await audit(ctx, { action: "lead.stage", entityType: "Lead", entityId: leadId, riskLevel: closing ? 2 : 1, metadata: { from: lead.stage, to: input.stage } }, tx);
  });
}

export interface LeadFilters {
  q?: string;
  stage?: string;
  ownerId?: string;
  overdue?: boolean;
  origin?: string;
}

function leadWhere(ctx: TenantContext, filters: LeadFilters): Prisma.LeadWhereInput {
  const where: Prisma.LeadWhereInput = { organizationId: ctx.organizationId };
  const q = filters.q?.trim().slice(0, 100);
  if (q) {
    where.OR = [
      { title: { contains: q, mode: "insensitive" } },
      { contact: { firstName: { contains: q, mode: "insensitive" } } },
      { contact: { lastName: { contains: q, mode: "insensitive" } } },
      { contact: { emailNormalized: { contains: q.toLowerCase() } } },
    ];
  }
  const stage = z.enum(LeadStage).safeParse(filters.stage);
  if (stage.success) where.stage = stage.data;
  if (filters.ownerId) where.ownerId = filters.ownerId;
  if (filters.overdue) {
    where.nextActionAt = { lt: new Date() };
    where.stage = stage.success ? stage.data : { notIn: CLOSED };
  }
  // Por defecto solo datos reales: las pruebas y demos no se mezclan con la actividad comercial.
  const origin = z.enum(DataOrigin).safeParse(filters.origin);
  where.dataOrigin = origin.success ? origin.data : "REAL";
  return where;
}

/** Prospectos abiertos para selectores de otros módulos (simulador de conversaciones). */
export async function listOpenLeadOptions(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  return db.lead.findMany({
    where: { organizationId: ctx.organizationId, stage: { notIn: CLOSED } },
    select: { id: true, title: true, dataOrigin: true, contact: { select: { firstName: true, lastName: true } } },
    orderBy: { updatedAt: "desc" },
    take: 500,
  });
}

export async function listLeads(ctx: TenantContext, filters: LeadFilters = {}) {
  assertCan(ctx, "data:read");
  return db.lead.findMany({
    where: leadWhere(ctx, filters),
    include: { contact: { select: { id: true, firstName: true, lastName: true } }, offer: { select: { name: true } } },
    orderBy: [{ nextActionAt: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }],
    take: 300,
  });
}

/** Embudo: número de prospectos y valor estimado por moneda en cada etapa. No convierte monedas. */
export async function leadFunnel(ctx: TenantContext, filters: Pick<LeadFilters, "origin" | "ownerId"> = {}) {
  assertCan(ctx, "data:read");
  const rows = await db.lead.groupBy({
    by: ["stage", "currency"],
    where: leadWhere(ctx, filters),
    _count: { _all: true },
    _sum: { estimatedValue: true },
  });
  return STAGE_ORDER.map((stage) => {
    const forStage = rows.filter((r) => r.stage === stage);
    return {
      stage,
      count: forStage.reduce((n, r) => n + r._count._all, 0),
      values: forStage.filter((r) => r._sum.estimatedValue !== null).map((r) => ({ currency: r.currency, total: r._sum.estimatedValue!.toString() })),
    };
  });
}

const leadInclude = {
  contact: { include: { consents: true } },
  product: { select: { id: true, name: true } },
  offer: { select: { id: true, name: true, currentVersion: { select: { valueProposition: true } } } },
  interactions: { orderBy: { occurredAt: "desc" }, take: 50 },
  crmTasks: { orderBy: [{ status: "asc" }, { dueAt: "asc" }] },
} satisfies Prisma.LeadInclude;

export type LeadDetail = Prisma.LeadGetPayload<{ include: typeof leadInclude }>;

export async function getLead(ctx: TenantContext, leadId: string): Promise<LeadDetail> {
  assertCan(ctx, "data:read");
  const lead = await db.lead.findFirst({ where: { id: leadId, organizationId: ctx.organizationId }, include: leadInclude });
  if (!lead) throw new NotFoundError("El prospecto");
  return lead;
}

/* Interacciones */

export async function addInteraction(ctx: TenantContext, contactId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(interactionInputSchema, raw);
  const occurredAt = input.occurredAt ?? new Date();
  if (occurredAt.getTime() > Date.now() + 5 * 60_000) throw new ValidationError("Revisa los campos marcados.", { occurredAt: ["Una interacción no puede estar en el futuro; usa una tarea."] });
  return db.$transaction(async (tx) => {
    const contact = await tx.contact.findFirst({ where: { id: contactId, organizationId: ctx.organizationId }, select: { id: true, dataOrigin: true } });
    if (!contact) throw new NotFoundError("El contacto");
    if (input.leadId) {
      const lead = await getLeadRow(ctx, input.leadId, tx);
      if (lead.contactId !== contactId) throw new ValidationError("Revisa los campos marcados.", { leadId: ["El prospecto pertenece a otro contacto."] });
    }
    const interaction = await tx.interaction.create({
      data: {
        organizationId: ctx.organizationId,
        contactId,
        leadId: input.leadId,
        type: input.type,
        direction: input.direction,
        summary: input.summary,
        occurredAt,
        createdByType: ctx.actorType,
        createdById: ctx.userId,
        agentRunId: ctx.agentRunId ?? null,
        dataOrigin: contact.dataOrigin,
      },
    });
    await audit(ctx, { action: "interaction.create", entityType: "Contact", entityId: contactId, riskLevel: 1, metadata: { type: input.type, leadId: input.leadId } }, tx);
    return interaction;
  });
}

/* Tareas */

export async function createTask(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(taskInputSchema, raw);
  await assertMember(ctx, input.assigneeId, "assigneeId");
  let contactId = input.contactId;
  if (input.leadId) {
    const lead = await getLeadRow(ctx, input.leadId);
    if (contactId && contactId !== lead.contactId) throw new ValidationError("Revisa los campos marcados.", { contactId: ["El prospecto pertenece a otro contacto."] });
    contactId = lead.contactId;
  } else if (contactId) {
    await assertLinks(ctx, { contactId });
  } else {
    throw new ValidationError("Revisa los campos marcados.", { contactId: ["Vincula la tarea a un contacto o prospecto."] });
  }
  return db.$transaction(async (tx) => {
    const task = await tx.crmTask.create({
      data: {
        organizationId: ctx.organizationId,
        leadId: input.leadId,
        contactId,
        title: input.title,
        dueAt: input.dueAt,
        assigneeId: input.assigneeId ?? (ctx.actorType === "USER" ? ctx.userId : null),
        createdByType: ctx.actorType,
        createdById: ctx.userId,
        agentRunId: ctx.agentRunId ?? null,
      },
    });
    await audit(ctx, { action: "task.create", entityType: "CrmTask", entityId: task.id, riskLevel: 1 }, tx);
    return task;
  });
}

export async function setTaskStatus(ctx: TenantContext, taskId: string, status: "DONE" | "CANCELLED" | "OPEN") {
  assertCan(ctx, "data:write");
  await db.$transaction(async (tx) => {
    const task = await tx.crmTask.findFirst({ where: { id: taskId, organizationId: ctx.organizationId } });
    if (!task) throw new NotFoundError("La tarea");
    if (task.status === status) return;
    await tx.crmTask.update({ where: { id: taskId }, data: { status, completedAt: status === "DONE" ? new Date() : null } });
    await audit(ctx, { action: `task.${status.toLowerCase()}`, entityType: "CrmTask", entityId: taskId, riskLevel: 1 }, tx);
  });
}

export async function listTasks(ctx: TenantContext, filters: { status?: string; assigneeId?: string; overdue?: boolean } = {}) {
  assertCan(ctx, "data:read");
  const where: Prisma.CrmTaskWhereInput = { organizationId: ctx.organizationId };
  where.status = filters.status === "DONE" || filters.status === "CANCELLED" ? filters.status : "OPEN";
  if (filters.assigneeId) where.assigneeId = filters.assigneeId;
  if (filters.overdue) where.dueAt = { lt: new Date() };
  return db.crmTask.findMany({
    where,
    include: { contact: { select: { id: true, firstName: true, lastName: true } }, lead: { select: { id: true, title: true } } },
    orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    take: 300,
  });
}

/* Seguimiento sugerido por IA */

/**
 * Pide al asistente de seguimiento un siguiente paso para el prospecto. Solo ofrece los canales con
 * consentimiento vigente. El resultado se guarda como tarea abierta asignada al responsable:
 * nada se envía automáticamente.
 */
export async function suggestFollowup(ctx: TenantContext, leadId: string, options: { deps?: RunnerDeps } = {}) {
  assertCan(ctx, "data:write");
  const lead = await getLead(ctx, leadId);
  if (CLOSED.includes(lead.stage)) throw new PolicyError("El prospecto está cerrado: no requiere seguimiento.");
  const channels = allowedSalesChannels(lead.contact, lead.contact.consents);

  const result = await runAgent(ctx, "followup-assistant", {
    contactName: lead.contact.firstName,
    stage: lead.stage,
    offerHeadline: lead.offer?.currentVersion?.valueProposition?.slice(0, 300) ?? null,
    lastInteractions: lead.interactions.slice(0, 10).map((i) => ({ date: i.occurredAt.toISOString().slice(0, 10), summary: i.summary.slice(0, 1000) })),
    allowedChannels: channels,
  }, { deps: options.deps });
  if (result.status !== "SUCCEEDED" || !result.output) return { result, task: null };

  const output = result.output;
  const dueAt = new Date(Date.now() + output.waitDays * 86_400_000);
  const title = output.channel === "NONE"
    ? `Sin canal con consentimiento para ${contactName(lead.contact)}: ${output.rationale}`.slice(0, 300)
    : `Seguimiento por ${output.channel.toLowerCase()} a ${contactName(lead.contact)}${result.simulated ? " (sugerencia simulada)" : ""}`.slice(0, 300);
  const task = await db.$transaction(async (tx) => {
    const created = await tx.crmTask.create({
      data: {
        organizationId: ctx.organizationId,
        leadId,
        contactId: lead.contactId,
        title,
        dueAt,
        assigneeId: lead.ownerId,
        createdByType: "AGENT",
        createdById: ctx.userId,
        agentRunId: result.runId,
      },
    });
    await audit(ctx, { action: "lead.followup_suggested", entityType: "Lead", entityId: leadId, riskLevel: 1, metadata: { agentRunId: result.runId, channel: output.channel, simulated: result.simulated } }, tx);
    return created;
  });
  return { result, task };
}
