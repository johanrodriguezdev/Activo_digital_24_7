import "server-only";
import type { DataOrigin } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { leadInsights } from "@/server/modules/crm/qualification";
import { EVENT } from "@/server/modules/funnels/analytics";
import { relativeTime } from "@/server/modules/notifications/service";
import { assertCan, type TenantContext } from "@/server/permissions";

/** Pendientes del equipo: recuentos reales, sin estimaciones. */
export async function workQueue(ctx: TenantContext, origin: DataOrigin, now = new Date()) {
  assertCan(ctx, "data:read");
  const org = { organizationId: ctx.organizationId };
  const [pendingApprovals, escalatedConversations, openLeads, overdueTasks] = await Promise.all([
    db.approval.count({ where: { ...org, status: "PENDING" } }),
    db.conversation.count({ where: { ...org, status: "ESCALATED", dataOrigin: origin } }),
    db.lead.count({ where: { ...org, dataOrigin: origin, stage: { notIn: ["WON", "LOST"] } } }),
    db.crmTask.count({ where: { ...org, status: "OPEN", dueAt: { lt: now } } }),
  ]);
  return { pendingApprovals, escalatedConversations, openLeads, overdueTasks };
}

/**
 * Primeros pasos para lanzar un producto. Cada paso se marca solo con datos guardados; el formulario
 * de una página cuenta también en modo prueba, porque sirve para comprobar que el recorrido funciona.
 */
export async function onboardingSteps(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  const org = { organizationId: ctx.organizationId };
  const [organization, products, approvedOffers, publishedPages, webContacts, realSales] = await Promise.all([
    db.organization.findUnique({ where: { id: ctx.organizationId }, select: { privacyPolicyUrl: true, privacyContactEmail: true } }),
    db.product.count({ where: org }),
    db.offer.count({ where: { ...org, currentVersionId: { not: null } } }),
    db.salesPage.count({ where: { ...org, status: "PUBLISHED" } }),
    db.contact.count({ where: { ...org, source: "WEB_FORM" } }),
    // Solo cuentan ventas reales confirmadas: los pedidos de prueba o de demostración no son la primera venta.
    db.order.count({ where: { ...org, dataOrigin: "REAL", status: { in: ["CONFIRMED", "FULFILLED"] } } }),
  ]);
  return [
    { key: "privacy", done: Boolean(organization?.privacyPolicyUrl || organization?.privacyContactEmail), label: "Indica tu política de privacidad", detail: "Obligatoria para publicar formularios.", href: "/admin" },
    { key: "product", done: products > 0, label: "Registra un producto", detail: "Cuéntalo en el Centro de mando y los agentes lo crean.", href: "/dashboard/command-center" },
    { key: "offer", done: approvedOffers > 0, label: "Crea y aprueba una oferta", detail: "La preparan los agentes con tu precio.", href: "/dashboard/command-center" },
    { key: "publish", done: publishedPages > 0, label: "Lanza un embudo y publícalo", detail: "Los agentes lo construyen y tú lo apruebas.", href: "/dashboard/command-center" },
    { key: "contact", done: webContacts > 0, label: "Prueba el formulario de tu página", detail: "Usa «Probar embudo»: el registro queda como dato de prueba.", href: "/embudos" },
    { key: "sale", done: realSales > 0, label: "Registra tu primera venta real", detail: "Cuando alguien pague, regístrala como pedido confirmado.", href: "/pedidos/nuevo" },
  ];
}

/** Saludo según la hora local de la organización (mañana 5–12, tarde 12–19, noche el resto). */
export function greetingFor(hour: number) {
  if (hour >= 5 && hour < 12) return "Buenos días";
  if (hour >= 12 && hour < 19) return "Buenas tardes";
  return "Buenas noches";
}

/**
 * Cabecera del panel: saludo y fecha en la zona horaria de la organización, y un resumen
 * de la configuración básica (solo datos guardados, nada estimado).
 */
export async function workspaceOverview(ctx: TenantContext, now = new Date()) {
  assertCan(ctx, "data:read");
  const org = await db.organization.findUniqueOrThrow({
    where: { id: ctx.organizationId },
    select: { name: true, currency: true, timezone: true, requireApprovalToPublish: true, privacyPolicyUrl: true, privacyContactEmail: true, aiMonthlyBudgetUsd: true },
  });
  const [members, user] = await Promise.all([
    db.membership.count({ where: { organizationId: ctx.organizationId } }),
    ctx.userId ? db.user.findUnique({ where: { id: ctx.userId }, select: { name: true } }) : null,
  ]);
  let timeZone = org.timezone;
  try {
    new Intl.DateTimeFormat("es", { timeZone }).format(now);
  } catch {
    timeZone = "UTC";
  }
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(now));
  const dateLabel = new Intl.DateTimeFormat("es-CO", { timeZone, weekday: "long", day: "numeric", month: "long" }).format(now);
  return {
    greeting: greetingFor(hour),
    firstName: (user?.name ?? "").trim().split(/\s+/)[0] ?? "",
    dateLabel: dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1),
    settings: {
      currency: org.currency,
      timezone: org.timezone,
      requireApprovalToPublish: org.requireApprovalToPublish,
      hasPrivacyPolicy: Boolean(org.privacyPolicyUrl || org.privacyContactEmail),
      aiMonthlyBudgetUsd: org.aiMonthlyBudgetUsd.toString(),
      members,
    },
  };
}

export interface HotLeadItem {
  id: string;
  name: string;
  title: string;
  score: number;
  /** «hace 3 h»: desde la clasificación, calculado aquí para no usar la hora en el renderizado. */
  when: string;
  simulated: boolean;
}

/**
 * Trabajo que los agentes dejaron listo para una persona, solo con datos reales:
 * - prospectos calientes sin atender: abiertos, cuya última clasificación es «caliente» y sin ninguna
 *   interacción registrada por una persona después de esa clasificación;
 * - mensajes listos para enviar: borradores del agente comercial sin vencer (los vencidos ya cuentan
 *   como seguimiento vencido, igual que en el centro de avisos).
 */
export async function agentDesk(ctx: TenantContext, now = new Date(), limit = 5) {
  assertCan(ctx, "data:read");
  const org = { organizationId: ctx.organizationId };
  const [leads, readyDrafts] = await Promise.all([
    db.lead.findMany({
      where: { ...org, dataOrigin: "REAL", stage: { notIn: ["WON", "LOST"] } },
      select: { id: true, title: true, contact: { select: { firstName: true, lastName: true } } },
      orderBy: { updatedAt: "desc" },
      take: 500,
    }),
    db.crmTask.count({
      where: {
        ...org,
        status: "OPEN",
        createdByType: "AGENT",
        agentRunId: { not: null },
        lead: { is: { dataOrigin: "REAL" } },
        OR: [{ dueAt: null }, { dueAt: { gte: now } }],
      },
    }),
  ]);
  const insights = await leadInsights(ctx, leads.map((l) => l.id));
  const hot = leads.filter((l) => insights.get(l.id)?.qualification.temperature === "HOT");
  const touched = hot.length
    ? await db.interaction.groupBy({
      by: ["leadId"],
      where: { ...org, leadId: { in: hot.map((l) => l.id) }, createdByType: "USER" },
      _max: { occurredAt: true },
    })
    : [];
  const lastHuman = new Map(touched.map((t) => [t.leadId, t._max.occurredAt]));
  const unattended = hot
    .map((l) => ({ lead: l, insight: insights.get(l.id)! }))
    .filter(({ lead, insight }) => {
      const at = lastHuman.get(lead.id);
      return !at || at < insight.at;
    })
    .sort((a, b) => b.insight.qualification.score - a.insight.qualification.score || b.insight.at.getTime() - a.insight.at.getTime());
  const hotLeads: HotLeadItem[] = unattended.slice(0, limit).map(({ lead, insight }) => ({
    id: lead.id,
    name: [lead.contact.firstName, lead.contact.lastName].filter(Boolean).join(" "),
    title: lead.title,
    score: insight.qualification.score,
    when: relativeTime(insight.at, now),
    simulated: insight.simulated,
  }));
  return { hotLeadCount: unattended.length, hotLeads, readyDrafts };
}

export interface PageActivity {
  views: number;
  clicks: number;
  leads: number;
}

/**
 * Actividad de las páginas públicas en el periodo, separada por tipo de dato (REAL, TEST, DEMO).
 * Son eventos, no visitantes únicos (no hay cookies), y nunca se suman entre tipos.
 */
export async function pageActivity(ctx: TenantContext, range: { from: Date | null; to: Date | null }) {
  assertCan(ctx, "data:read");
  const org = { organizationId: ctx.organizationId };
  const empty = (): PageActivity => ({ views: 0, clicks: 0, leads: 0 });
  const byOrigin: Record<DataOrigin, PageActivity> = { REAL: empty(), TEST: empty(), DEMO: empty() };
  const [publishedPages, rows] = await Promise.all([
    db.salesPage.count({ where: { ...org, status: "PUBLISHED" } }),
    db.analyticsEvent.groupBy({
      by: ["type", "dataOrigin"],
      where: {
        ...org,
        type: { in: Object.values(EVENT) },
        occurredAt: { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) },
      },
      _count: { _all: true },
    }),
  ]);
  for (const row of rows) {
    const stats = byOrigin[row.dataOrigin];
    if (row.type === EVENT.view) stats.views = row._count._all;
    else if (row.type === EVENT.click) stats.clicks = row._count._all;
    else if (row.type === EVENT.lead) stats.leads = row._count._all;
  }
  return { publishedPages, byOrigin };
}
