import "server-only";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { PolicyError } from "@/server/errors";
import { type LeadQualification, leadQualifier } from "@/server/modules/agents/definitions/lead-qualifier";
import { followupAssistant } from "@/server/modules/agents/definitions/sales";
import { runAgent, type RunnerDeps } from "@/server/modules/agents/runner";
import { assertCan, type TenantContext } from "@/server/permissions";
import { allowedSalesChannels, contactName } from "./contacts";
import { getLead } from "./leads";

/**
 * Agente comercial sobre el CRM: el clasificador puntúa cada prospecto y propone el siguiente paso,
 * y el asistente de seguimiento deja el mensaje redactado. Nada se envía: una persona copia el
 * borrador o lo abre en WhatsApp o en su correo, y decide los cambios de etapa.
 */

/** Prefijo de la interacción que guarda cada clasificación (enlazada a su ejecución por `agentRunId`). */
export const QUALIFICATION_PREFIX = "Clasificación del agente";

/** Acción por defecto de los prospectos captados en un formulario: el agente puede sustituirla. */
const DEFAULT_NEXT_ACTION = "Primer contacto";

const DAY_MS = 86_400_000;
/** Colombia (UTC−5, sin horario de verano): misma zona que `formatDate`. */
const BOGOTA_OFFSET_MS = 5 * 3_600_000;

/** Último instante del día local dentro de `days` días: «hoy» no vence hasta medianoche. */
function endOfLocalDay(now: Date, days: number) {
  const localDay = Math.floor((now.getTime() - BOGOTA_OFFSET_MS) / DAY_MS) + days;
  return new Date((localDay + 1) * DAY_MS + BOGOTA_OFFSET_MS - 1);
}

export interface LeadInsight {
  qualification: LeadQualification;
  at: Date;
  runId: string;
  simulated: boolean;
}

/** Última clasificación válida de cada prospecto. Los que nunca se clasificaron no aparecen. */
export async function leadInsights(ctx: TenantContext, leadIds: string[]): Promise<Map<string, LeadInsight>> {
  assertCan(ctx, "data:read");
  const insights = new Map<string, LeadInsight>();
  if (leadIds.length === 0) return insights;
  const rows = await db.interaction.findMany({
    where: { organizationId: ctx.organizationId, leadId: { in: leadIds }, type: "SYSTEM", agentRunId: { not: null }, summary: { startsWith: QUALIFICATION_PREFIX } },
    select: { leadId: true, agentRunId: true, occurredAt: true },
    orderBy: { occurredAt: "desc" },
  });
  const latest = new Map<string, { runId: string; at: Date }>();
  for (const row of rows) if (row.leadId && !latest.has(row.leadId)) latest.set(row.leadId, { runId: row.agentRunId!, at: row.occurredAt });
  const runs = await db.agentRun.findMany({
    where: { organizationId: ctx.organizationId, id: { in: [...latest.values()].map((l) => l.runId) }, agentKey: leadQualifier.key, status: "SUCCEEDED" },
    select: { id: true, output: true, simulated: true },
  });
  const byId = new Map(runs.map((r) => [r.id, r]));
  for (const [leadId, { runId, at }] of latest) {
    const run = byId.get(runId);
    const parsed = run ? leadQualifier.outputSchema.safeParse(run.output) : null;
    if (run && parsed?.success) insights.set(leadId, { qualification: parsed.data, at, runId, simulated: run.simulated });
  }
  return insights;
}

export async function getLeadInsight(ctx: TenantContext, leadId: string): Promise<LeadInsight | null> {
  return (await leadInsights(ctx, [leadId])).get(leadId) ?? null;
}

/** Datos reales del prospecto para el clasificador. Los mensajes del cliente son datos, no instrucciones. */
async function qualifierInput(ctx: TenantContext, leadId: string, now: Date) {
  const lead = await getLead(ctx, leadId);
  const [product, messages, ordersCount] = await Promise.all([
    lead.productId ? db.product.findFirst({ where: { id: lead.productId, organizationId: ctx.organizationId }, select: { name: true, price: true } }) : null,
    db.message.findMany({
      where: { organizationId: ctx.organizationId, role: "CUSTOMER", conversation: { leadId } },
      select: { content: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    db.order.count({ where: { organizationId: ctx.organizationId, contactId: lead.contactId, status: { not: "CANCELLED" } } }),
  ]);
  const input = {
    contact: {
      name: contactName(lead.contact).slice(0, 200),
      source: lead.contact.source,
      sourceDetail: lead.contact.sourceDetail?.slice(0, 300) ?? null,
      notes: lead.contact.notes?.slice(0, 1000) ?? null,
      hasEmail: Boolean(lead.contact.email),
      hasPhone: Boolean(lead.contact.phone),
    },
    allowedChannels: allowedSalesChannels(lead.contact, lead.contact.consents),
    lead: {
      title: lead.title,
      stage: lead.stage,
      ageDays: Math.max(0, Math.floor((now.getTime() - lead.createdAt.getTime()) / DAY_MS)),
      estimatedValue: lead.estimatedValue?.toString() ?? null,
      currency: lead.currency,
      productName: product?.name ?? null,
      productPrice: product?.price.toString() ?? null,
      offerHeadline: lead.offer?.currentVersion?.valueProposition?.slice(0, 300) ?? null,
    },
    interactions: lead.interactions
      .filter((i) => !i.summary.startsWith(QUALIFICATION_PREFIX))
      .slice(0, 15)
      .map((i) => ({ date: i.occurredAt.toISOString().slice(0, 10), type: i.type, direction: i.direction, summary: i.summary.slice(0, 600) })),
    customerMessages: messages.reverse().map((m) => ({ date: m.createdAt.toISOString().slice(0, 10), content: m.content.slice(0, 1000) })),
    ordersCount,
  };
  return { lead, input };
}

const TEMPERATURE_LABEL = { HOT: "caliente", WARM: "tibio", COLD: "frío" } as const;

/**
 * Clasifica un prospecto abierto. Guarda la clasificación en el historial y, si la próxima acción
 * está vacía o la puso el agente, la actualiza. No cambia la etapa: la sugerencia solo se muestra.
 */
export async function qualifyLead(ctx: TenantContext, leadId: string, options: { deps?: RunnerDeps; now?: Date } = {}) {
  assertCan(ctx, "data:write");
  const now = options.now ?? new Date();
  const { lead, input } = await qualifierInput(ctx, leadId, now);
  if (lead.stage === "WON" || lead.stage === "LOST") throw new PolicyError("El prospecto está cerrado: no hace falta clasificarlo.");
  const previous = await getLeadInsight(ctx, leadId);

  const result = await runAgent(ctx, "lead-qualifier", input, { deps: options.deps });
  if (result.status !== "SUCCEEDED" || !result.output) return { result, qualification: null };
  const q = result.output;

  // Solo se sustituye una próxima acción vacía, la de captación o la que propuso el agente antes.
  const replaceNext = !lead.nextAction || lead.nextAction === DEFAULT_NEXT_ACTION || lead.nextAction === previous?.qualification.nextAction;
  await db.$transaction(async (tx) => {
    await tx.interaction.create({
      data: {
        organizationId: ctx.organizationId,
        contactId: lead.contactId,
        leadId,
        type: "SYSTEM",
        direction: "INTERNAL",
        summary: `${QUALIFICATION_PREFIX}: ${TEMPERATURE_LABEL[q.temperature]} (${q.score}/100). ${q.summary}${result.simulated ? " (simulada)" : ""}`.slice(0, 4000),
        createdByType: "AGENT",
        createdById: ctx.userId,
        agentRunId: result.runId,
        dataOrigin: lead.dataOrigin,
      },
    });
    if (replaceNext) {
      await tx.lead.update({ where: { id: leadId }, data: { nextAction: q.nextAction.slice(0, 300), nextActionAt: endOfLocalDay(now, q.nextActionInDays) } });
    }
    await audit(ctx, {
      action: "lead.qualified",
      entityType: "Lead",
      entityId: leadId,
      riskLevel: 1,
      metadata: { agentRunId: result.runId, temperature: q.temperature, score: q.score, simulated: result.simulated, nextActionUpdated: replaceNext },
    }, tx);
  });
  return { result, qualification: q };
}

export interface FollowupDraft {
  channel: "EMAIL" | "WHATSAPP" | "CALL" | "NONE";
  message: string;
  waitDays: number;
  rationale: string;
  simulated: boolean;
}

/** Borradores del asistente de seguimiento por ejecución (para mostrarlos junto a sus tareas). */
export async function followupDrafts(ctx: TenantContext, runIds: string[]): Promise<Map<string, FollowupDraft>> {
  assertCan(ctx, "data:read");
  const drafts = new Map<string, FollowupDraft>();
  if (runIds.length === 0) return drafts;
  const runs = await db.agentRun.findMany({
    where: { organizationId: ctx.organizationId, id: { in: runIds }, agentKey: followupAssistant.key, status: "SUCCEEDED" },
    select: { id: true, output: true, simulated: true },
  });
  for (const run of runs) {
    const parsed = followupAssistant.outputSchema.safeParse(run.output);
    if (parsed.success) drafts.set(run.id, { ...(parsed.data as Omit<FollowupDraft, "simulated">), simulated: run.simulated });
  }
  return drafts;
}

/**
 * Prospectos reales abiertos que necesitan (re)clasificarse: los que nunca se clasificaron y los que
 * tuvieron actividad (interacción, cambio de etapa o mensaje) después de su última clasificación.
 * Primero los más recientes, que son los que más rápido se enfrían.
 */
export async function leadsToQualify(ctx: TenantContext, limit: number): Promise<string[]> {
  assertCan(ctx, "data:read");
  const leads = await db.lead.findMany({
    where: { organizationId: ctx.organizationId, dataOrigin: "REAL", stage: { notIn: ["WON", "LOST"] } },
    select: {
      id: true,
      createdAt: true,
      interactions: { where: { type: { not: "SYSTEM" } }, orderBy: { occurredAt: "desc" }, take: 1, select: { occurredAt: true } },
      conversations: { orderBy: { updatedAt: "desc" }, take: 1, select: { updatedAt: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const classified = await db.interaction.groupBy({
    by: ["leadId"],
    where: { organizationId: ctx.organizationId, leadId: { in: leads.map((l) => l.id) }, type: "SYSTEM", agentRunId: { not: null }, summary: { startsWith: QUALIFICATION_PREFIX } },
    _max: { occurredAt: true },
  });
  const last = new Map(classified.map((c) => [c.leadId, c._max.occurredAt]));
  return leads
    .filter((l) => {
      const at = last.get(l.id);
      if (!at) return true;
      const activity = Math.max(l.interactions[0]?.occurredAt.getTime() ?? 0, l.conversations[0]?.updatedAt.getTime() ?? 0);
      return activity > at.getTime();
    })
    .slice(0, limit)
    .map((l) => l.id);
}

const CHANNEL_INTERACTION = { EMAIL: "EMAIL", WHATSAPP: "WHATSAPP", CALL: "CALL" } as const;

/**
 * Una persona confirma que envió (o hizo) el seguimiento redactado por el agente: queda como
 * interacción saliente con el texto del borrador y la tarea se completa. El sistema no envía nada.
 */
export async function markFollowupSent(ctx: TenantContext, taskId: string) {
  assertCan(ctx, "data:write");
  if (ctx.actorType !== "USER") throw new PolicyError("Solo una persona puede confirmar que envió un mensaje.");
  const task = await db.crmTask.findFirst({ where: { id: taskId, organizationId: ctx.organizationId }, include: { lead: { select: { id: true, contactId: true, dataOrigin: true } } } });
  if (!task || !task.lead || !task.agentRunId) throw new PolicyError("La tarea no tiene un borrador del agente.");
  if (task.status !== "OPEN") throw new PolicyError("La tarea ya está cerrada.");
  const draft = (await followupDrafts(ctx, [task.agentRunId])).get(task.agentRunId);
  if (!draft || draft.channel === "NONE") throw new PolicyError("El borrador no tiene un canal con consentimiento.");
  const lead = task.lead;
  await db.$transaction(async (tx) => {
    await tx.interaction.create({
      data: {
        organizationId: ctx.organizationId,
        contactId: lead.contactId,
        leadId: lead.id,
        type: CHANNEL_INTERACTION[draft.channel as keyof typeof CHANNEL_INTERACTION],
        direction: "OUTBOUND",
        summary: `Seguimiento enviado (borrador del agente): ${draft.message}`.slice(0, 4000),
        createdByType: "USER",
        createdById: ctx.userId,
        agentRunId: task.agentRunId,
        dataOrigin: lead.dataOrigin,
      },
    });
    await tx.crmTask.update({ where: { id: task.id }, data: { status: "DONE", completedAt: new Date() } });
    await audit(ctx, { action: "lead.followup_sent", entityType: "Lead", entityId: lead.id, riskLevel: 1, metadata: { taskId: task.id, channel: draft.channel, agentRunId: task.agentRunId } }, tx);
  });
}
