import "server-only";
import { db } from "@/server/db";
import { assertCan, can, type TenantContext } from "@/server/permissions";

/**
 * Centro de avisos de la barra superior: lo que espera a una persona. Se calcula al vuelo a partir de
 * datos guardados (no hay tabla de notificaciones ni nada «leído»): aprobaciones pendientes, flujos de
 * IA detenidos o en espera, conversaciones reales escaladas, mensajes que el agente comercial dejó
 * redactados y seguimientos vencidos. Solo lectura.
 */

export type NotificationKind = "approval" | "flow" | "conversation" | "draft" | "task";

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  detail: string;
  href: string;
  /** «hace 3 h», calculado aquí para no usar la hora durante el renderizado. */
  when: string;
  at: Date;
  urgent: boolean;
}

export interface NotificationSummary {
  /** Total de asuntos pendientes (puede ser mayor que los avisos listados). */
  total: number;
  items: NotificationItem[];
}

const PER_KIND = 5;
const MAX_ITEMS = 10;

/** Tiempo relativo en español: «ahora», «hace 5 min», «hace 3 h», «hace 2 días», «vence hace 1 día». */
export function relativeTime(at: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - at.getTime()) / 60_000));
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return `hace ${days} ${days === 1 ? "día" : "días"}`;
}

export async function listNotifications(ctx: TenantContext, now = new Date()): Promise<NotificationSummary> {
  assertCan(ctx, "data:read");
  const org = { organizationId: ctx.organizationId };
  const decides = can(ctx, "approvals:decide");
  // Borradores del agente comercial aún sin vencer (los vencidos ya salen como seguimiento vencido).
  const draftWhere = {
    ...org,
    status: "OPEN" as const,
    createdByType: "AGENT" as const,
    agentRunId: { not: null },
    lead: { is: { dataOrigin: "REAL" as const } },
    OR: [{ dueAt: null }, { dueAt: { gte: now } }],
  };
  const [approvals, approvalCount, flows, flowCount, conversations, conversationCount, drafts, draftCount, tasks, taskCount] = await Promise.all([
    db.approval.findMany({ where: { ...org, status: "PENDING" }, orderBy: { createdAt: "desc" }, take: PER_KIND, select: { id: true, summary: true, riskLevel: true, createdAt: true } }),
    db.approval.count({ where: { ...org, status: "PENDING" } }),
    db.salesPageFlow.findMany({
      where: { ...org, status: { in: ["WAITING_APPROVAL", "FAILED"] } },
      orderBy: { updatedAt: "desc" },
      take: PER_KIND,
      select: { id: true, productId: true, status: true, updatedAt: true, product: { select: { name: true } } },
    }),
    db.salesPageFlow.count({ where: { ...org, status: { in: ["WAITING_APPROVAL", "FAILED"] } } }),
    // Solo conversaciones reales: las de prueba no esperan a ningún cliente.
    db.conversation.findMany({
      where: { ...org, status: "ESCALATED", dataOrigin: "REAL" },
      orderBy: { updatedAt: "desc" },
      take: PER_KIND,
      select: { id: true, escalationNote: true, updatedAt: true, contact: { select: { firstName: true, lastName: true } } },
    }),
    db.conversation.count({ where: { ...org, status: "ESCALATED", dataOrigin: "REAL" } }),
    db.crmTask.findMany({
      where: draftWhere,
      orderBy: { createdAt: "desc" },
      take: PER_KIND,
      select: { id: true, leadId: true, createdAt: true, lead: { select: { title: true, contact: { select: { firstName: true, lastName: true } } } } },
    }),
    db.crmTask.count({ where: draftWhere }),
    db.crmTask.findMany({
      where: { ...org, status: "OPEN", dueAt: { lt: now } },
      orderBy: { dueAt: "asc" },
      take: PER_KIND,
      select: { id: true, title: true, dueAt: true, leadId: true, contactId: true },
    }),
    db.crmTask.count({ where: { ...org, status: "OPEN", dueAt: { lt: now } } }),
  ]);

  const items: NotificationItem[] = [
    ...approvals.map((a) => ({
      id: `approval:${a.id}`,
      kind: "approval" as const,
      title: decides ? "Aprobación pendiente" : "Aprobación pendiente de otra persona",
      detail: a.summary.slice(0, 160),
      href: "/aprobaciones",
      when: relativeTime(a.createdAt, now),
      at: a.createdAt,
      urgent: a.riskLevel >= 3,
    })),
    ...flows.map((f) => ({
      id: `flow:${f.id}`,
      kind: "flow" as const,
      title: f.status === "FAILED" ? "Flujo de IA detenido" : "La IA espera tu aprobación",
      detail: f.status === "FAILED"
        ? `El embudo de «${f.product.name}» se detuvo. Revisa el error y reanúdalo.`
        : `La oferta de «${f.product.name}» está lista para revisar.`,
      href: `/productos/${f.productId}/pagina-ia/${f.id}`,
      when: relativeTime(f.updatedAt, now),
      at: f.updatedAt,
      urgent: f.status === "FAILED",
    })),
    ...conversations.map((c) => ({
      id: `conversation:${c.id}`,
      kind: "conversation" as const,
      title: c.contact ? `${[c.contact.firstName, c.contact.lastName].filter(Boolean).join(" ")} espera respuesta` : "Conversación escalada",
      detail: (c.escalationNote ?? "El asistente pasó la conversación a una persona.").slice(0, 160),
      href: `/conversaciones/${c.id}`,
      when: relativeTime(c.updatedAt, now),
      at: c.updatedAt,
      urgent: true,
    })),
    ...drafts.map((d) => ({
      id: `draft:${d.id}`,
      kind: "draft" as const,
      title: "Mensaje listo para enviar",
      detail: d.lead ? `${[d.lead.contact.firstName, d.lead.contact.lastName].filter(Boolean).join(" ")} · ${d.lead.title}`.slice(0, 160) : "Borrador del agente comercial",
      href: d.leadId ? `/prospectos/${d.leadId}` : "/prospectos/tareas",
      when: relativeTime(d.createdAt, now),
      at: d.createdAt,
      urgent: false,
    })),
    ...tasks.map((t) => ({
      id: `task:${t.id}`,
      kind: "task" as const,
      title: "Seguimiento vencido",
      detail: t.title.slice(0, 160),
      href: t.leadId ? `/prospectos/${t.leadId}` : t.contactId ? `/contactos/${t.contactId}` : "/prospectos/tareas",
      when: `Vencía ${relativeTime(t.dueAt!, now)}`,
      at: t.dueAt!,
      urgent: false,
    })),
  ];
  items.sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.at.getTime() - a.at.getTime());
  return { total: approvalCount + flowCount + conversationCount + draftCount + taskCount, items: items.slice(0, MAX_ITEMS) };
}
