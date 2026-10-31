import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError, ValidationError } from "@/server/errors";
import {
  allowedSalesChannels,
  createContact,
  currentConsents,
  getContact,
  listContacts,
  mergeContacts,
  normalizeEmail,
  normalizePhone,
  recordConsent,
  updateContact,
} from "@/server/modules/crm/contacts";
import {
  addInteraction,
  changeLeadStage,
  createLead,
  createTask,
  getLead,
  leadFunnel,
  listLeads,
  listTasks,
  setTaskStatus,
  suggestFollowup,
} from "@/server/modules/crm/leads";
import type { TenantContext } from "@/server/permissions";
import { createTestTenant } from "./helpers";

describe("normalización y consentimientos (puros)", () => {
  it("normaliza email y teléfono", () => {
    expect(normalizeEmail("  Ana@Example.COM ")).toBe("ana@example.com");
    expect(normalizeEmail("  ")).toBeNull();
    expect(normalizePhone("+57 300 123-4567")).toBe("+573001234567");
    expect(normalizePhone("(300) 123 4567")).toBe("3001234567");
    expect(normalizePhone("123")).toBeNull();
  });

  it("el consentimiento vigente es el último registrado y exige el dato del canal", () => {
    const t0 = new Date("2026-01-01");
    const t1 = new Date("2026-02-01");
    const consents = [
      { purpose: "SALES_CONTACT" as const, granted: true, recordedAt: t0, revokedAt: null },
      { purpose: "SALES_CONTACT" as const, granted: false, recordedAt: t1, revokedAt: null },
    ];
    expect(currentConsents(consents).get("SALES_CONTACT")).toBe(false);
    expect(allowedSalesChannels({ email: "a@b.co", phone: null }, consents)).toEqual([]);
    const granted = [{ purpose: "SALES_CONTACT" as const, granted: true, recordedAt: t1, revokedAt: null }];
    expect(allowedSalesChannels({ email: "a@b.co", phone: null }, granted)).toEqual(["EMAIL"]);
    expect(allowedSalesChannels({ email: null, phone: "3001234567" }, granted)).toEqual(["WHATSAPP", "CALL"]);
    // Otra finalidad no habilita el contacto comercial.
    expect(allowedSalesChannels({ email: "a@b.co", phone: null }, [{ purpose: "MARKETING_EMAIL", granted: true, recordedAt: t1, revokedAt: null }])).toEqual([]);
  });
});

describe("contactos", () => {
  it("detecta duplicados por email o teléfono normalizado y crea empresas una sola vez", async () => {
    const owner = await createTestTenant();
    const ana = await createContact(owner, { firstName: "Ana", email: "Ana@Example.com", phone: "+57 300 111 2222", companyName: "Cafés SAS" });
    expect(ana.emailNormalized).toBe("ana@example.com");

    await expect(createContact(owner, { firstName: "Otra", email: "ana@example.com " })).rejects.toBeInstanceOf(ValidationError);
    const dupPhone = await createContact(owner, { firstName: "Otra", phone: "+573001112222" }).catch((e: ValidationError) => e);
    expect(dupPhone).toBeInstanceOf(ValidationError);
    expect((dupPhone as ValidationError).fieldErrors?.phone?.[0]).toMatch(/Ana/);

    const luis = await createContact(owner, { firstName: "Luis", email: "luis@example.com", companyName: "cafés sas" });
    expect(luis.companyId).toBe(ana.companyId);
    await expect(updateContact(owner, luis.id, { firstName: "Luis", email: "ANA@example.com" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createContact(owner, { firstName: "X", email: "no-es-email" })).rejects.toBeInstanceOf(ValidationError);

    expect((await listContacts(owner, { q: "cafés" })).map((c) => c.id).sort()).toEqual([ana.id, luis.id].sort());
    expect((await listContacts(owner, { q: "300 111" })).map((c) => c.id)).toEqual([ana.id]);
  });

  it("registra consentimientos como historial y solo personas pueden hacerlo", async () => {
    const owner = await createTestTenant();
    const c = await createContact(owner, { firstName: "Eva", email: "eva@example.com" });
    await recordConsent(owner, c.id, { purpose: "SALES_CONTACT", granted: "true", source: "Formulario web" });
    await recordConsent(owner, c.id, { purpose: "SALES_CONTACT", granted: "false", source: "Pidió no ser contactada" });
    const detail = await getContact(owner, c.id);
    expect(detail.consents).toHaveLength(2);
    expect(allowedSalesChannels(detail, detail.consents)).toEqual([]);
    await expect(recordConsent({ ...owner, actorType: "AGENT" }, c.id, { purpose: "SALES_CONTACT", granted: "true", source: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(recordConsent(owner, c.id, { purpose: "SALES_CONTACT", granted: "true" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("fusiona duplicados moviendo historial y completando datos", async () => {
    const owner = await createTestTenant();
    const keep = await createContact(owner, { firstName: "Ana", email: "ana@example.com" });
    const drop = await createContact(owner, { firstName: "Ana M.", phone: "3001234567", notes: "Llamó por WhatsApp" });
    const lead = await createLead(owner, { title: "Curso", contactId: drop.id });
    await recordConsent(owner, drop.id, { purpose: "SALES_CONTACT", granted: "true", source: "WhatsApp" });

    await expect(mergeContacts({ ...owner, actorType: "AGENT" }, keep.id, drop.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(mergeContacts(owner, keep.id, keep.id)).rejects.toBeInstanceOf(PolicyError);
    await mergeContacts(owner, keep.id, drop.id);

    const merged = await getContact(owner, keep.id);
    expect(merged.phoneNormalized).toBe("3001234567");
    expect(merged.notes).toMatch(/WhatsApp/);
    expect(merged.leads.map((l) => l.id)).toEqual([lead.id]);
    expect(merged.consents).toHaveLength(1);
    await expect(getContact(owner, drop.id)).rejects.toBeInstanceOf(NotFoundError);
    const log = await db.auditLog.findFirst({ where: { organizationId: owner.organizationId, action: "contact.merge" } });
    expect(log?.metadata).toMatchObject({ mergedId: drop.id, mergedName: "Ana M." });
  });
});

describe("prospectos", () => {
  async function setup() {
    const owner = await createTestTenant();
    const contact = await createContact(owner, { firstName: "Ana", email: "ana@example.com" });
    const lead = await createLead(owner, { title: "Curso de café", contactId: contact.id, estimatedValue: "180000" });
    return { owner, contact, lead };
  }

  it("aplica reglas de etapa: perder exige motivo; cerrar o reabrir solo personas", async () => {
    const { owner, lead } = await setup();
    expect(lead.currency).toBe("COP");
    expect(lead.ownerId).toBe(owner.userId);
    const agent: TenantContext = { ...owner, actorType: "AGENT" };

    await changeLeadStage(agent, lead.id, { stage: "CONTACTED" });
    await expect(changeLeadStage(agent, lead.id, { stage: "WON" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(changeLeadStage(owner, lead.id, { stage: "LOST" })).rejects.toBeInstanceOf(ValidationError);
    await changeLeadStage(owner, lead.id, { stage: "LOST", lostReason: "Precio" });
    let detail = await getLead(owner, lead.id);
    expect(detail).toMatchObject({ stage: "LOST", lostReason: "Precio" });
    expect(detail.closedAt).not.toBeNull();
    await expect(changeLeadStage(agent, lead.id, { stage: "QUALIFIED" })).rejects.toBeInstanceOf(ForbiddenError);

    await changeLeadStage(owner, lead.id, { stage: "QUALIFIED" });
    detail = await getLead(owner, lead.id);
    expect(detail).toMatchObject({ stage: "QUALIFIED", lostReason: null, closedAt: null });
    expect(detail.interactions.filter((i) => i.type === "STAGE_CHANGE")).toHaveLength(3);
  });

  it("el embudo y los listados usan solo datos reales por defecto", async () => {
    const { owner, contact } = await setup();
    await createLead(owner, { title: "Demo", contactId: contact.id, estimatedValue: "999999", dataOrigin: "DEMO" });
    const funnel = await leadFunnel(owner);
    const fresh = funnel.find((f) => f.stage === "NEW")!;
    expect(fresh.count).toBe(1);
    expect(fresh.values).toEqual([{ currency: "COP", total: "180000" }]);
    expect((await leadFunnel(owner, { origin: "DEMO" })).find((f) => f.stage === "NEW")?.count).toBe(1);
    expect(await listLeads(owner)).toHaveLength(1);
    expect(await listLeads(owner, { q: "ana" })).toHaveLength(1);
  });

  it("registra interacciones y tareas validando pertenencia y fechas", async () => {
    const { owner, contact, lead } = await setup();
    await addInteraction(owner, contact.id, { type: "CALL", summary: "Interesada, pide precio", leadId: lead.id });
    await expect(addInteraction(owner, contact.id, { type: "CALL", summary: "x", occurredAt: "2099-01-01" })).rejects.toBeInstanceOf(ValidationError);
    await expect(addInteraction(owner, contact.id, { type: "STAGE_CHANGE", summary: "x" })).rejects.toBeInstanceOf(ValidationError);

    const other = await createContact(owner, { firstName: "Luis" });
    await expect(addInteraction(owner, other.id, { type: "NOTE", summary: "x", leadId: lead.id })).rejects.toBeInstanceOf(ValidationError);
    await expect(createTask(owner, { title: "Sin vínculo" })).rejects.toBeInstanceOf(ValidationError);

    const task = await createTask(owner, { title: "Enviar propuesta", leadId: lead.id, dueAt: "2026-01-01" });
    expect(task.contactId).toBe(contact.id);
    expect((await listTasks(owner, { overdue: true })).map((t) => t.id)).toEqual([task.id]);
    await setTaskStatus(owner, task.id, "DONE");
    expect(await listTasks(owner)).toHaveLength(0);
    expect((await listTasks(owner, { status: "DONE" }))[0]?.completedAt).not.toBeNull();
  });

  it("el seguimiento sugerido respeta el consentimiento y solo crea una tarea", async () => {
    const { owner, contact, lead } = await setup();
    const none = await suggestFollowup(owner, lead.id);
    expect(none.result.status).toBe("SUCCEEDED");
    expect(none.result.output?.channel).toBe("NONE");
    expect(none.task?.title).toMatch(/Sin canal/);

    await recordConsent(owner, contact.id, { purpose: "SALES_CONTACT", granted: "true", source: "Formulario web" });
    const email = await suggestFollowup(owner, lead.id);
    expect(email.result.output?.channel).toBe("EMAIL");
    expect(email.result.simulated).toBe(true);
    expect(email.task).toMatchObject({ createdByType: "AGENT", agentRunId: email.result.runId, status: "OPEN", assigneeId: owner.userId });
    expect(email.task?.title).toMatch(/simulada/);
    // No se envía nada: no hay interacciones salientes nuevas.
    const outbound = await db.interaction.count({ where: { contactId: contact.id, direction: "OUTBOUND" } });
    expect(outbound).toBe(0);

    await changeLeadStage(owner, lead.id, { stage: "WON" });
    await expect(suggestFollowup(owner, lead.id)).rejects.toBeInstanceOf(PolicyError);
  });

  it("aísla organizaciones", async () => {
    const { contact, lead } = await setup();
    const stranger = await createTestTenant();
    await expect(getContact(stranger, contact.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getLead(stranger, lead.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(createLead(stranger, { title: "x", contactId: contact.id })).rejects.toBeInstanceOf(ValidationError);
    await expect(changeLeadStage(stranger, lead.id, { stage: "CONTACTED" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(addInteraction(stranger, contact.id, { type: "NOTE", summary: "x" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(mergeContacts(stranger, contact.id, contact.id)).rejects.toBeInstanceOf(PolicyError);
    expect(await listContacts(stranger)).toHaveLength(0);
  });
});
