import "server-only";
import type { DataOrigin } from "@/generated/prisma/enums";
import { db } from "@/server/db";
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
    db.organization.findUnique({ where: { id: ctx.organizationId }, select: { privacyPolicyUrl: true } }),
    db.product.count({ where: org }),
    db.offer.count({ where: { ...org, currentVersionId: { not: null } } }),
    db.salesPage.count({ where: { ...org, status: "PUBLISHED" } }),
    db.contact.count({ where: { ...org, source: "WEB_FORM" } }),
    // Solo cuentan ventas reales confirmadas: los pedidos de prueba o de demostración no son la primera venta.
    db.order.count({ where: { ...org, dataOrigin: "REAL", status: { in: ["CONFIRMED", "FULFILLED"] } } }),
  ]);
  return [
    { key: "privacy", done: Boolean(organization?.privacyPolicyUrl), label: "Indica tu política de privacidad", detail: "Obligatoria para publicar formularios.", href: "/admin" },
    { key: "product", done: products > 0, label: "Registra un producto", detail: "Precio, costes y qué incluye.", href: "/productos/nuevo" },
    { key: "offer", done: approvedOffers > 0, label: "Crea y aprueba una oferta", detail: "Precio y condiciones que mostrarán las páginas.", href: "/ofertas/nueva" },
    { key: "publish", done: publishedPages > 0, label: "Lanza un embudo y publícalo", detail: "Desde la ficha del producto: «Lanzar embudo».", href: "/productos" },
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
    select: { name: true, currency: true, timezone: true, requireApprovalToPublish: true, privacyPolicyUrl: true, aiMonthlyBudgetUsd: true },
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
      hasPrivacyPolicy: Boolean(org.privacyPolicyUrl),
      aiMonthlyBudgetUsd: org.aiMonthlyBudgetUsd.toString(),
      members,
    },
  };
}
