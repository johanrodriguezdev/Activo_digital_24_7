import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { createContact, recordConsent } from "@/server/modules/crm/contacts";
import { addInteraction, createLead } from "@/server/modules/crm/leads";
import { qualifyLead } from "@/server/modules/crm/qualification";
import { agentDesk, pageActivity } from "@/server/modules/dashboard/service";
import { EVENT } from "@/server/modules/funnels/analytics";
import { createTestTenant } from "./helpers";

describe("panel", () => {
  it("lista los prospectos calientes reales sin atender y los borradores listos, aislados por organización", async () => {
    const owner = await createTestTenant();
    const org = { organizationId: owner.organizationId };
    // Ana pregunta el precio y consintió el contacto: el clasificador la marca como caliente.
    const ana = await createContact(owner, { firstName: "Ana", phone: "+57 300 000 0001" });
    await recordConsent(owner, ana.id, { purpose: "SALES_CONTACT", granted: "true", source: "Prueba" });
    const hot = await createLead(owner, { title: "Café", contactId: ana.id });
    await db.lead.update({ where: { id: hot.id }, data: { stage: "QUALIFIED" } });
    const conversation = await db.conversation.create({ data: { ...org, contactId: ana.id, leadId: hot.id, channel: "WHATSAPP", dataOrigin: "REAL" } });
    await db.message.create({ data: { ...org, conversationId: conversation.id, role: "CUSTOMER", content: "¿Cuánto cuesta? Lo quiero, ¿cómo pago?" } });
    const { qualification } = await qualifyLead(owner, hot.id);
    expect(qualification?.temperature).toBe("HOT");

    // Borradores del agente: uno sin vencer (cuenta), uno vencido (es un seguimiento vencido) y uno de prueba.
    const run = await db.agentRun.findFirstOrThrow({ where: org, select: { id: true } });
    const test = await createLead(owner, { title: "Prueba", contactId: ana.id, dataOrigin: "TEST" });
    await db.crmTask.createMany({
      data: [
        { ...org, leadId: hot.id, title: "Enviar mensaje", createdByType: "AGENT", agentRunId: run.id, dueAt: new Date("2999-01-01") },
        { ...org, leadId: hot.id, title: "Vencido", createdByType: "AGENT", agentRunId: run.id, dueAt: new Date("2020-01-01") },
        { ...org, leadId: test.id, title: "De prueba", createdByType: "AGENT", agentRunId: run.id },
      ],
    });

    const now = new Date(Date.now() + 2 * 3_600_000);
    const desk = await agentDesk(owner, now);
    expect(desk.hotLeadCount).toBe(1);
    expect(desk.readyDrafts).toBe(1);
    expect(desk.hotLeads[0]).toMatchObject({ id: hot.id, name: "Ana", title: "Café", when: "hace 2 h", simulated: true });

    // Cuando una persona registra un contacto después de la clasificación, deja de estar «sin atender».
    await addInteraction(owner, ana.id, { type: "CALL", direction: "OUTBOUND", summary: "La llamé", leadId: hot.id, occurredAt: new Date(Date.now() + 60_000).toISOString() });
    expect((await agentDesk(owner, now)).hotLeadCount).toBe(0);

    const other = await createTestTenant();
    expect(await agentDesk(other)).toEqual({ hotLeadCount: 0, hotLeads: [], readyDrafts: 0 });
  });

  it("separa la actividad de las páginas por tipo de dato y por periodo", async () => {
    const owner = await createTestTenant();
    const other = await createTestTenant();
    const at = new Date("2026-10-15T12:00:00Z");
    await db.analyticsEvent.createMany({
      data: [
        { organizationId: owner.organizationId, type: EVENT.view, dataOrigin: "REAL", occurredAt: at },
        { organizationId: owner.organizationId, type: EVENT.view, dataOrigin: "REAL", occurredAt: at },
        { organizationId: owner.organizationId, type: EVENT.lead, dataOrigin: "REAL", occurredAt: at },
        { organizationId: owner.organizationId, type: EVENT.view, dataOrigin: "TEST", occurredAt: at },
        { organizationId: owner.organizationId, type: EVENT.view, dataOrigin: "REAL", occurredAt: new Date("2026-09-15T12:00:00Z") },
        { organizationId: other.organizationId, type: EVENT.view, dataOrigin: "REAL", occurredAt: at },
      ],
    });
    const range = { from: new Date("2026-10-01T00:00:00Z"), to: new Date("2026-11-01T00:00:00Z") };
    const activity = await pageActivity(owner, range);
    expect(activity.publishedPages).toBe(0);
    expect(activity.byOrigin).toEqual({
      REAL: { views: 2, clicks: 0, leads: 1 },
      TEST: { views: 1, clicks: 0, leads: 0 },
      DEMO: { views: 0, clicks: 0, leads: 0 },
    });
  });
});
