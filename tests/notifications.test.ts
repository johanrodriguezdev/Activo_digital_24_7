import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { listNotifications, relativeTime } from "@/server/modules/notifications/service";
import { createTestTenant } from "./helpers";

const NOW = new Date("2026-10-26T12:00:00Z");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

describe("tiempo relativo", () => {
  it("redondea a minutos, horas y días", () => {
    expect(relativeTime(NOW, NOW)).toBe("ahora");
    expect(relativeTime(ago(5), NOW)).toBe("hace 5 min");
    expect(relativeTime(ago(180), NOW)).toBe("hace 3 h");
    expect(relativeTime(ago(60 * 24), NOW)).toBe("hace 1 día");
    expect(relativeTime(ago(60 * 24 * 3), NOW)).toBe("hace 3 días");
  });
});

describe("avisos de la barra superior", () => {
  it("sin nada pendiente devuelve una lista vacía", async () => {
    const owner = await createTestTenant();
    expect(await listNotifications(owner, NOW)).toEqual({ total: 0, items: [] });
  });

  it("reúne aprobaciones, conversaciones reales escaladas y seguimientos vencidos, con lo urgente primero", async () => {
    const owner = await createTestTenant();
    const other = await createTestTenant();
    const org = { organizationId: owner.organizationId };
    await db.approval.create({ data: { ...org, entityType: "Offer", entityId: "x", action: "offer.approve", riskLevel: 2, summary: "Aprobar la oferta", requestedByType: "AGENT", createdAt: ago(60) } });
    await db.approval.create({ data: { ...org, entityType: "Offer", entityId: "y", action: "offer.publish", riskLevel: 3, summary: "Publicar la página", requestedByType: "AGENT", createdAt: ago(600) } });
    // Otra organización: no debe aparecer.
    await db.approval.create({ data: { organizationId: other.organizationId, entityType: "Offer", entityId: "z", action: "offer.approve", riskLevel: 3, summary: "Ajena", requestedByType: "AGENT" } });
    const contact = await db.contact.create({ data: { ...org, firstName: "Ana", lastName: "Pérez", source: "MANUAL" } });
    await db.conversation.create({ data: { ...org, contactId: contact.id, channel: "WHATSAPP", status: "ESCALATED", dataOrigin: "REAL", escalationNote: "Pregunta por el envío" } });
    // Las conversaciones de prueba no esperan a ningún cliente.
    await db.conversation.create({ data: { ...org, channel: "SIMULATOR", status: "ESCALATED", dataOrigin: "TEST" } });
    await db.crmTask.create({ data: { ...org, title: "Llamar a Ana", dueAt: ago(60 * 48), createdByType: "USER", contactId: contact.id } });
    await db.crmTask.create({ data: { ...org, title: "Aún no vence", dueAt: new Date(NOW.getTime() + 60_000), createdByType: "USER" } });
    await db.crmTask.create({ data: { ...org, title: "Hecha", dueAt: ago(60), status: "DONE", createdByType: "USER" } });

    const { total, items } = await listNotifications(owner, NOW);
    expect(total).toBe(4);
    expect(items.map((i) => i.kind)).toEqual(["conversation", "approval", "approval", "task"]);
    expect(items[0]).toMatchObject({ title: "Ana Pérez espera respuesta", detail: "Pregunta por el envío", href: expect.stringMatching(/^\/conversaciones\//), urgent: true });
    expect(items[1]).toMatchObject({ detail: "Publicar la página", urgent: true, when: "hace 10 h" });
    expect(items[2]).toMatchObject({ detail: "Aprobar la oferta", urgent: false, href: "/aprobaciones" });
    expect(items[3]).toMatchObject({ detail: "Llamar a Ana", when: "Vencía hace 2 días", href: `/contactos/${contact.id}` });
  });

  it("avisa de los mensajes que el agente comercial dejó redactados en prospectos reales", async () => {
    const owner = await createTestTenant();
    const org = { organizationId: owner.organizationId };
    const contact = await db.contact.create({ data: { ...org, firstName: "Luis", source: "MANUAL" } });
    const real = await db.lead.create({ data: { ...org, title: "Café", contactId: contact.id, currency: "EUR", dataOrigin: "REAL" } });
    const test = await db.lead.create({ data: { ...org, title: "Prueba", contactId: contact.id, currency: "EUR", dataOrigin: "TEST" } });
    const draft = { ...org, title: "Escribir por WhatsApp", createdByType: "AGENT" as const, agentRunId: "run-1", createdAt: ago(30), dueAt: new Date(NOW.getTime() + 60_000) };
    await db.crmTask.create({ data: { ...draft, leadId: real.id } });
    await db.crmTask.create({ data: { ...draft, leadId: test.id } });
    await db.crmTask.create({ data: { ...draft, leadId: real.id, status: "DONE" } });

    const { total, items } = await listNotifications(owner, NOW);
    expect(total).toBe(1);
    expect(items[0]).toMatchObject({ kind: "draft", title: "Mensaje listo para enviar", detail: "Luis · Café", href: `/prospectos/${real.id}`, when: "hace 30 min" });
  });
});
