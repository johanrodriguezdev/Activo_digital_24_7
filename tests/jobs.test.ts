import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError, ValidationError } from "@/server/errors";
import { createContact, recordConsent } from "@/server/modules/crm/contacts";
import { addInteraction, createLead } from "@/server/modules/crm/leads";
import { leadInsights } from "@/server/modules/crm/qualification";
import { createFunnel, getFunnel } from "@/server/modules/funnels/service";
import { JOB_TYPES } from "@/server/modules/jobs/registry";
import {
  cancelJob,
  claimNextJob,
  createScheduledTask,
  enqueueDueScheduledTasks,
  enqueueJob,
  enqueueSystemJob,
  executeJob,
  getJob,
  recoverStaleJobs,
  retryJob,
  runNextJob,
  schedulableJobTypes,
} from "@/server/modules/jobs/service";
import { describeJobResult } from "@/server/modules/jobs/results";
import { updateScoutSettings } from "@/server/modules/catalog/settings";
import { createProduct } from "@/server/modules/products/service";
import { SALES_PAGE_FLOW_TIMEOUT_MS } from "@/server/modules/sales-page-flow/budget";
import { approveFlowOffer, getSalesPageFlow, startSalesPageFlow } from "@/server/modules/sales-page-flow/service";
import { getSalesPage } from "@/server/modules/sales-pages/service";
import { addMember, createTestTenant } from "./helpers";

// Tipos de prueba registrados solo durante estas pruebas.
let failures = 0;
JOB_TYPES["test.flaky"] = {
  scope: "organization", label: "x", description: "x", permission: "data:write", schedulable: false,
  defaults: { priority: 0, maxAttempts: 2, timeoutMs: 5_000 },
  payload: z.object({ n: z.number().optional() }),
  async run() {
    failures += 1;
    throw new Error("detalle interno con secreto-123");
  },
};
JOB_TYPES["test.policy"] = {
  scope: "organization", label: "x", description: "x", permission: "data:write", schedulable: false,
  defaults: { priority: 0, maxAttempts: 3, timeoutMs: 5_000 },
  payload: z.object({}),
  async run() {
    throw new PolicyError("No se puede.");
  },
};
JOB_TYPES["test.slow"] = {
  scope: "organization", label: "x", description: "x", permission: "data:write", schedulable: false,
  defaults: { priority: 0, maxAttempts: 2, timeoutMs: 50 },
  payload: z.object({}),
  run: (_ctx, _payload, { signal }) => new Promise((resolve) => {
    const t = setTimeout(() => resolve("tarde"), 2_000);
    signal.addEventListener("abort", () => clearTimeout(t));
  }),
};
JOB_TYPES["test.echo"] = {
  scope: "organization", label: "x", description: "x", permission: "data:write", schedulable: false,
  defaults: { priority: 0, maxAttempts: 1, timeoutMs: 5_000 },
  payload: z.object({ value: z.string() }),
  async run(ctx, payload) {
    return { value: (payload as { value: string }).value, actor: ctx.actorType, org: ctx.organizationId };
  },
};

const WORKER = "worker-prueba";

beforeEach(async () => {
  // Cada prueba empieza con la cola vacía.
  await db.job.updateMany({ where: { status: { in: ["PENDING", "RUNNING"] } }, data: { status: "CANCELLED" } });
});

describe("cola de tareas", () => {
  it("valida tipo, carga y permisos al encolar, y deduplica", async () => {
    const owner = await createTestTenant();
    const viewer = await addMember(owner, "VIEWER");
    await expect(enqueueJob(owner, "no.existe", {})).rejects.toBeInstanceOf(ValidationError);
    await expect(enqueueJob(owner, "system.cleanup", {})).rejects.toBeInstanceOf(ForbiddenError);
    await expect(enqueueJob(owner, "test.echo", { value: 1 })).rejects.toBeInstanceOf(ValidationError);
    await expect(enqueueJob(viewer, "test.echo", { value: "a" })).rejects.toBeInstanceOf(ForbiddenError);

    const first = await enqueueJob(owner, "test.echo", { value: "a" });
    expect(first.deduplicated).toBe(false);
    expect((await enqueueJob(owner, "test.echo", { value: "a" })).job.id).toBe(first.job.id);
    expect((await enqueueJob(owner, "test.echo", { value: "b" })).deduplicated).toBe(false);

    const keyed = await enqueueJob(owner, "test.echo", { value: "c" }, { idempotencyKey: "pedido-1" });
    const again = await enqueueJob(owner, "test.echo", { value: "otra" }, { idempotencyKey: "pedido-1" });
    expect(again).toMatchObject({ deduplicated: true, job: { id: keyed.job.id } });
    // La misma clave en otra organización es otra tarea.
    const other = await createTestTenant();
    expect((await enqueueJob(other, "test.echo", { value: "c" }, { idempotencyKey: "pedido-1" })).deduplicated).toBe(false);

    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "job.enqueue" } })).toBe(3);
  });

  it("respeta prioridad y fecha de ejecución, y ejecuta con el contexto del autor", async () => {
    const owner = await createTestTenant();
    const later = await enqueueJob(owner, "test.echo", { value: "futura" }, { runAt: new Date(Date.now() + 30 * 60_000) });
    const low = await enqueueJob(owner, "test.echo", { value: "baja" }, { priority: -5 });
    const high = await enqueueJob(owner, "test.echo", { value: "alta" }, { priority: 10 });

    const r1 = await runNextJob(WORKER);
    expect(r1).toMatchObject({ job: { id: high.job.id }, outcome: "SUCCEEDED" });
    expect((await runNextJob(WORKER))?.job.id).toBe(low.job.id);
    expect(await runNextJob(WORKER)).toBeNull();

    const done = await getJob(owner, high.job.id);
    expect(done).toMatchObject({ status: "SUCCEEDED", attempts: 1, result: { value: "alta", actor: "SYSTEM", org: owner.organizationId } });
    expect((await getJob(owner, later.job.id)).status).toBe("PENDING");
  });

  it("reintenta con espera creciente, guarda un error sin detalles internos y falla al agotar intentos", async () => {
    const owner = await createTestTenant();
    const { job } = await enqueueJob(owner, "test.flaky", {});
    failures = 0;
    expect((await runNextJob(WORKER))?.outcome).toBe("RETRY");
    const retried = await getJob(owner, job.id);
    expect(retried).toMatchObject({ status: "PENDING", attempts: 1 });
    expect(retried.lastError).not.toContain("secreto-123");
    expect(retried.runAt.getTime()).toBeGreaterThan(Date.now() + 20_000);
    expect(await claimNextJob(WORKER)).toBeNull();

    const future = new Date(Date.now() + 120_000);
    expect((await runNextJob(WORKER, future))?.outcome).toBe("FAILED");
    expect(await getJob(owner, job.id)).toMatchObject({ status: "FAILED", attempts: 2 });
    expect(failures).toBe(2);

    // Los errores de política no se reintentan.
    const policy = await enqueueJob(owner, "test.policy", {});
    expect((await runNextJob(WORKER))?.outcome).toBe("FAILED");
    expect(await getJob(owner, policy.job.id)).toMatchObject({ status: "FAILED", attempts: 1, lastError: "No se puede." });

    await expect(retryJob(await addMember(owner, "MEMBER"), job.id)).rejects.toBeInstanceOf(ForbiddenError);
    await retryJob(owner, job.id);
    expect(await getJob(owner, job.id)).toMatchObject({ status: "PENDING", attempts: 0 });
    await expect(retryJob(owner, job.id)).rejects.toBeInstanceOf(PolicyError);
  });

  it("corta las tareas que superan su tiempo máximo", async () => {
    const owner = await createTestTenant();
    const { job } = await enqueueJob(owner, "test.slow", {});
    expect((await runNextJob(WORKER))?.outcome).toBe("RETRY");
    expect((await getJob(owner, job.id)).lastError).toContain("tiempo máximo");
  });

  it("cancela tareas pendientes y descarta el resultado de las que estaban en curso", async () => {
    const owner = await createTestTenant();
    const member = await addMember(owner, "MEMBER");
    const other = await addMember(owner, "MEMBER");
    const pending = await enqueueJob(member, "test.echo", { value: "p" });
    await expect(cancelJob(other, pending.job.id)).rejects.toBeInstanceOf(ForbiddenError);
    await cancelJob(member, pending.job.id);
    expect(await claimNextJob(WORKER)).toBeNull();
    await expect(cancelJob(member, pending.job.id)).rejects.toBeInstanceOf(PolicyError);

    const running = await enqueueJob(owner, "test.echo", { value: "r" });
    const claimed = (await claimNextJob(WORKER))!;
    expect(claimed.id).toBe(running.job.id);
    await cancelJob(owner, running.job.id);
    expect(await executeJob(claimed, WORKER)).toBe("DISCARDED");
    expect(await getJob(owner, running.job.id)).toMatchObject({ status: "CANCELLED", result: null });

    const intruder = await createTestTenant();
    await expect(getJob(intruder, running.job.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(cancelJob(intruder, running.job.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("recupera tareas de un proceso que se detuvo", async () => {
    const owner = await createTestTenant();
    const { job } = await enqueueJob(owner, "test.echo", { value: "s" });
    await claimNextJob(WORKER);
    expect(await recoverStaleJobs(new Date())).toBe(0);
    expect(await recoverStaleJobs(new Date(Date.now() + 10 * 60_000))).toBe(1);
    // maxAttempts = 1: el intento perdido la agota.
    expect(await getJob(owner, job.id)).toMatchObject({ status: "FAILED", lockedBy: null });

    const second = await enqueueJob(owner, "test.flaky", { n: 1 });
    await claimNextJob(WORKER);
    await recoverStaleJobs(new Date(Date.now() + 10 * 60_000));
    expect(await getJob(owner, second.job.id)).toMatchObject({ status: "PENDING", attempts: 1 });
  });

  it("falla sin ejecutar si quien la creó ya no es miembro", async () => {
    const owner = await createTestTenant();
    const member = await addMember(owner, "MEMBER");
    const { job } = await enqueueJob(member, "test.echo", { value: "x" });
    await db.membership.delete({ where: { organizationId_userId: { organizationId: owner.organizationId, userId: member.userId } } });
    expect((await runNextJob(WORKER))?.outcome).toBe("FAILED");
    expect((await getJob(owner, job.id)).lastError).toContain("ya no pertenece");
  });

  it("ejecuta las tareas reales: limpieza del sistema y sugerencias de seguimiento con el proveedor de prueba", async () => {
    const owner = await createTestTenant();
    const cleanup = await enqueueSystemJob("system.cleanup", {}, { idempotencyKey: "cleanup:hoy" });
    expect((await enqueueSystemJob("system.cleanup", {}, { idempotencyKey: "cleanup:hoy" })).deduplicated).toBe(true);
    expect((await runNextJob(WORKER))?.job.id).toBe(cleanup.job.id);
    expect(await db.job.findUniqueOrThrow({ where: { id: cleanup.job.id } })).toMatchObject({ status: "SUCCEEDED" });

    const contact = await createContact(owner, { firstName: "Ana", email: "ana@example.com" });
    const lead = await createLead(owner, { title: "Curso", contactId: contact.id });
    const fresh = await createLead(owner, { title: "Reciente", contactId: contact.id });
    await db.lead.update({ where: { id: lead.id }, data: { updatedAt: new Date(Date.now() - 10 * 86_400_000) } });

    const { job } = await enqueueJob(owner, "crm.suggest-followups", { maxLeads: "5", staleDays: "7" });
    expect((await runNextJob(WORKER))?.outcome).toBe("SUCCEEDED");
    expect((await getJob(owner, job.id)).result).toEqual({ considered: 1, tasks: 1, failed: 0, simulated: 1 });
    expect(await db.crmTask.count({ where: { leadId: lead.id, status: "OPEN", createdByType: "AGENT" } })).toBe(1);
    expect(await db.crmTask.count({ where: { leadId: fresh.id } })).toBe(0);
  });

  it("el agente comercial clasifica prospectos nuevos o con actividad y redacta seguimientos sin enviarlos", async () => {
    const owner = await createTestTenant();
    const viewer = await addMember(owner, "VIEWER");
    await expect(enqueueJob(viewer, "crm.qualify-leads", {})).rejects.toBeInstanceOf(ForbiddenError);

    // Ana pregunta el precio por chat y consintió el contacto: caliente. Luis no ha escrito ni consintió: frío.
    const ana = await createContact(owner, { firstName: "Ana", phone: "+57 300 000 0001" });
    await recordConsent(owner, ana.id, { purpose: "SALES_CONTACT", granted: "true", source: "Prueba" });
    const hot = await createLead(owner, { title: "Café", contactId: ana.id });
    await db.lead.update({ where: { id: hot.id }, data: { stage: "QUALIFIED" } });
    const conversation = await db.conversation.create({ data: { organizationId: owner.organizationId, contactId: ana.id, leadId: hot.id, channel: "WHATSAPP", dataOrigin: "REAL" } });
    await db.message.create({ data: { organizationId: owner.organizationId, conversationId: conversation.id, role: "CUSTOMER", content: "¿Cuánto cuesta? Lo quiero, ¿cómo pago?" } });
    const luis = await createContact(owner, { firstName: "Luis", email: "luis@example.com" });
    const cold = await createLead(owner, { title: "Curso", contactId: luis.id });
    const test = await createLead(owner, { title: "Prueba", contactId: luis.id, dataOrigin: "TEST" });

    const { job } = await enqueueJob(owner, "crm.qualify-leads", { maxLeads: "10" });
    expect((await runNextJob(WORKER))?.outcome).toBe("SUCCEEDED");
    expect((await getJob(owner, job.id)).result).toEqual({ considered: 2, qualified: 2, hot: 1, drafts: 1, failed: 0, simulated: 2 });

    const insights = await leadInsights(owner, [hot.id, cold.id, test.id]);
    expect(insights.get(hot.id)?.qualification.temperature).toBe("HOT");
    expect(insights.get(cold.id)?.qualification.temperature).toBe("COLD");
    expect(insights.has(test.id)).toBe(false);
    // Solo el caliente recibe un borrador de seguimiento; nadie cambia de etapa.
    expect(await db.crmTask.count({ where: { leadId: hot.id, createdByType: "AGENT", agentRunId: { not: null } } })).toBe(1);
    expect(await db.crmTask.count({ where: { leadId: cold.id, createdByType: "AGENT" } })).toBe(0);
    expect((await db.lead.findUniqueOrThrow({ where: { id: hot.id } })).stage).toBe("QUALIFIED");
    expect((await db.lead.findUniqueOrThrow({ where: { id: cold.id } })).nextAction).toMatch(/consentimiento/);

    // Sin actividad nueva no se vuelve a clasificar; tras una interacción, sí.
    await enqueueJob(owner, "crm.qualify-leads", { maxLeads: "10" });
    const again = await runNextJob(WORKER);
    expect(again?.outcome).toBe("SUCCEEDED");
    expect((await getJob(owner, again!.job.id)).result).toMatchObject({ considered: 0 });
    await addInteraction(owner, luis.id, { type: "CALL", direction: "INBOUND", summary: "Llamó preguntando por el curso", leadId: cold.id, occurredAt: new Date(Date.now() + 60_000).toISOString() });
    await enqueueJob(owner, "crm.qualify-leads", { maxLeads: "10" });
    const third = await runNextJob(WORKER);
    expect((await getJob(owner, third!.job.id)).result).toMatchObject({ considered: 1, qualified: 1 });
  });

  it("redacta un embudo completo con el proveedor de prueba y omite la venta sin oferta", async () => {
    const owner = await createTestTenant();
    const viewer = await addMember(owner, "VIEWER");
    const product = await createProduct(owner, { name: "Guía", type: "DIGITAL", currency: "COP", price: "50000", unitCost: "0", benefits: "Aprende rápido" });
    const funnel = await createFunnel(owner, { name: "Embudo", productId: product.id, template: "captacion-venta-gracias", slugBase: `emb-${Date.now()}` });
    await expect(enqueueJob(viewer, "funnel.copywrite", { funnelId: funnel.id })).rejects.toBeInstanceOf(ForbiddenError);

    const { job } = await enqueueJob(owner, "funnel.copywrite", { funnelId: funnel.id, tone: "" });
    expect((await runNextJob(WORKER))?.outcome).toBe("SUCCEEDED");
    const result = (await getJob(owner, job.id)).result as Record<string, unknown>;
    expect(result).toMatchObject({ pages: 3, done: 2, skipped: 1, failed: 0, simulated: 2 });
    expect(result.notes).toHaveLength(1);
    // Nota estructurada: la página de venta sin oferta aprobada se omite sin llamar al agente.
    expect(result.notes).toEqual([expect.objectContaining({ code: "missing_approved_offer", title: expect.any(String), pageId: expect.any(String) })]);

    const pages = (await getFunnel(owner, funnel.id)).pages;
    for (const p of pages) {
      const detail = await getSalesPage(owner, p.id);
      expect(detail.status).toBe("DRAFT");
      // La de venta (sin oferta) queda intacta; las demás quedan marcadas como simuladas.
      expect(detail.simulated).toBe(p.kind !== "SALES");
    }
    // Cada ejecución recibe su posición en el embudo y el paso siguiente.
    const runs = await db.agentRun.findMany({ where: { organizationId: owner.organizationId, agentKey: "copywriter" } });
    expect(runs.map((r) => (r.input as { funnel: { step: number } }).funnel).sort((a, b) => a.step - b.step)).toEqual([
      { name: "Embudo", step: 1, totalSteps: 3, previousKind: null, nextKind: "SALES", nextTitle: pages[1]!.title },
      { name: "Embudo", step: 3, totalSteps: 3, previousKind: "SALES", nextKind: null, nextTitle: null },
    ]);
  });

  it("la tarea del flujo de embudo usa el tiempo máximo con el que calcula el relevo", () => {
    expect(JOB_TYPES["sales-page.flow"]!.defaults.timeoutMs).toBe(SALES_PAGE_FLOW_TIMEOUT_MS);
  });

  it("recorre el flujo de embudo con IA: oferta → aprobación humana → embudo con páginas revisadas (proveedor de prueba)", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await createProduct(owner, { name: "Lámpara solar", type: "PHYSICAL", currency: "COP", price: "90000", unitCost: "30000", benefits: "Ilumina sin cables" });
    // CA-21: el payload se valida al encolar.
    await expect(enqueueJob(owner, "sales-page.flow", { flowId: "  " })).rejects.toBeInstanceOf(ValidationError);

    // CA-4: inicio y primer tramo hasta la aprobación.
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id, reviewOffer: "on" });
    expect((await runNextJob(WORKER))?.outcome).toBe("SUCCEEDED");
    let flow = await getSalesPageFlow(owner, flowId);
    expect(flow.status).toBe("WAITING_APPROVAL");
    expect(flow.steps.map((s) => s.status)).toEqual(["SUCCEEDED", "WAITING", "PENDING", "PENDING", "PENDING", "PENDING", "PENDING", "PENDING", "PENDING"]);
    expect(flow.steps[0]!.simulated).toBe(true);
    expect(flow.pendingVersion).not.toBeNull();
    expect(flow.canApprove).toBe(true);
    // El job nunca decide la aprobación.
    expect(await db.approval.count({ where: { organizationId: owner.organizationId, status: "PENDING" } })).toBe(1);

    // CA-6: una persona aprueba y el flujo se reanuda.
    await approveFlowOffer(owner, flowId);
    expect((await getSalesPageFlow(owner, flowId)).status).toBe("QUEUED");
    const run = await runNextJob(WORKER);
    expect(run?.outcome).toBe("SUCCEEDED");

    // CA-10: embudo de producto físico con la página principal en borrador, redactada y revisada, marcada como simulada.
    flow = await getSalesPageFlow(owner, flowId);
    expect(flow.status).toBe("SUCCEEDED");
    expect(flow.steps.map((s) => s.status)).toEqual(["SUCCEEDED", "SUCCEEDED", "SUCCEEDED", "SUCCEEDED", "SUCCEEDED", "SUCCEEDED", "SUCCEEDED", "SUCCEEDED", "SUCCEEDED"]);
    expect(flow.simulated).toBe(true);
    const page = await getSalesPage(owner, flow.salesPageId!);
    expect(page).toMatchObject({ status: "DRAFT", kind: "SALES", offerId: flow.offerId, simulated: true });
    expect(flow.funnelTemplate).toBe("producto-fisico-gracias");
    // La página de venta del embudo físico usa «Venta PAS» (S-5).
    expect(flow.steps[3]!.message).toContain("venta-pas");
    expect(page.sections.some((s) => s.enabled && s.type === "IMAGE")).toBe(false);
    const result = (await getJob(owner, run!.job.id)).result as Record<string, unknown>;
    expect(result).toMatchObject({ flowId, productId: product.id, status: "SUCCEEDED" });
    // Paso «Campaña»: borrador de venta sin presupuesto, nada se publica ni se gasta.
    expect(flow.campaign).toMatchObject({ status: "DRAFT", variants: 6 });
    const campaign = await db.campaign.findUniqueOrThrow({ where: { id: flow.campaign!.id } });
    expect(campaign).toMatchObject({ budget: null, offerId: flow.offerId, salesPageId: flow.salesPageId });
    expect(campaign.objective).toContain("Vender");

    // CA-12: volver a ejecutar el job no repite pasos ni crea otro embudo (venta + upsell + downsell + gracias).
    await enqueueJob(owner, "sales-page.flow", { flowId }, { idempotencyKey: "otra-vez" });
    expect((await runNextJob(WORKER))?.outcome).toBe("SUCCEEDED");
    expect(await db.salesPage.count({ where: { organizationId: owner.organizationId } })).toBe(4);
    expect(await db.funnel.count({ where: { organizationId: owner.organizationId } })).toBe(1);
    expect(await db.campaign.count({ where: { organizationId: owner.organizationId } })).toBe(1);
    expect((await getSalesPageFlow(owner, flowId)).status).toBe("SUCCEEDED");
  });

  it("programa tareas periódicas sin duplicarlas", async () => {
    const owner = await createTestTenant();
    const member = await addMember(owner, "MEMBER");
    const input = { name: "Seguimientos diarios", jobType: "crm.suggest-followups", intervalMinutes: "1440", maxLeads: "3" };
    await expect(createScheduledTask(member, input)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createScheduledTask(owner, { ...input, intervalMinutes: "5" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createScheduledTask(owner, { ...input, jobType: "system.cleanup" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createScheduledTask(owner, { ...input, maxLeads: "999" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createScheduledTask({ ...owner, actorType: "AGENT" }, input)).rejects.toBeInstanceOf(ForbiddenError);

    const task = await createScheduledTask(owner, input);
    expect(task.payload).toEqual({ maxLeads: 3, staleDays: 7 });
    expect(await enqueueDueScheduledTasks(new Date())).toBe(0);
    const day = new Date(Date.now() + 1441 * 60_000);
    expect(await enqueueDueScheduledTasks(day)).toBe(1);
    expect(await enqueueDueScheduledTasks(day)).toBe(0);
    // Al día siguiente la anterior sigue pendiente: no se duplica.
    expect(await enqueueDueScheduledTasks(new Date(day.getTime() + 1441 * 60_000))).toBe(0);
    expect(await db.job.count({ where: { scheduledTaskId: task.id } })).toBe(1);
  });
});

describe("tareas de Descubrir (Dropi)", () => {
  it("CA-10, CA-22 y CA-32: registradas con su permiso, programable solo la sincronización, y validan la carga", async () => {
    expect(JOB_TYPES["dropi.catalog-sync"]).toMatchObject({ permission: "data:write", schedulable: true, defaults: { priority: 0, maxAttempts: 2, timeoutMs: 300_000 } });
    expect(JOB_TYPES["dropi.scout-candidates"]).toMatchObject({ permission: "ai:run", schedulable: false, defaults: { priority: 5, maxAttempts: 1, timeoutMs: 600_000 } });
    expect(schedulableJobTypes().map((t) => t.type)).toContain("dropi.catalog-sync");
    expect(schedulableJobTypes().map((t) => t.type)).not.toContain("dropi.scout-candidates");
    const owner = await createTestTenant();
    await expect(enqueueJob(owner, "dropi.catalog-sync", { source: "simulado", maxItems: 500 })).rejects.toBeInstanceOf(ValidationError);
    await expect(enqueueJob(owner, "dropi.catalog-sync", { source: "simulado", minPrice: "10", maxPrice: "5" })).rejects.toBeInstanceOf(ValidationError);
    await expect(enqueueJob(owner, "dropi.scout-candidates", { candidateIds: [] })).rejects.toBeInstanceOf(ValidationError);
    // Programable cada semana con la carga por defecto (fuente Dropi).
    const task = await createScheduledTask(owner, { name: "Catálogo semanal", jobType: "dropi.catalog-sync", intervalMinutes: "10080" });
    expect(task.payload).toEqual({ source: "dropi", maxItems: 50 });
  });

  it("CA-11 y CA-22: sincroniza con el simulado y analiza; un candidato que falla no detiene los demás", async () => {
    const owner = await createTestTenant();
    await updateScoutSettings(owner, { shippingCost: "5000", returnRatePct: "10", returnCost: "10000", autoImportWinners: "false" });
    await enqueueJob(owner, "dropi.catalog-sync", { source: "simulado" });
    expect((await runNextJob(WORKER))?.outcome).toBe("SUCCEEDED");
    const candidates = await db.catalogCandidate.findMany({ where: { organizationId: owner.organizationId }, orderBy: { externalId: "asc" } });
    expect(candidates).toHaveLength(8);
    expect(candidates.every((c) => c.dataOrigin === "TEST")).toBe(true);

    const queued = await enqueueJob(owner, "dropi.scout-candidates", { candidateIds: ["no-existe", candidates[0]!.id] });
    expect((await runNextJob(WORKER))?.outcome).toBe("SUCCEEDED");
    const result = (await getJob(owner, queued.job.id)).result as Record<string, unknown>;
    expect(result).toMatchObject({ analyzed: 1, failed: 1, simulated: 1, autoImport: { mode: "off" } });
    expect(await db.catalogCandidate.findUniqueOrThrow({ where: { id: candidates[0]!.id } })).toMatchObject({ status: "ANALYZED" });
    expect(await db.product.count({ where: { organizationId: owner.organizationId } })).toBe(0);
  });

  it("CA-13: sin conexión con Dropi la sincronización falla con un mensaje claro y sin reintentar", async () => {
    const owner = await createTestTenant();
    await enqueueJob(owner, "dropi.catalog-sync", {});
    expect((await runNextJob(WORKER))?.outcome).toBe("FAILED");
    const job = await db.job.findFirstOrThrow({ where: { organizationId: owner.organizationId, type: "dropi.catalog-sync" } });
    expect(job.lastError).toContain("Conecta Dropi");
  });

  it("modo dueño único de punta a punta: con 1 miembro importa; con 2, se pausa y lo dice el resultado", async () => {
    const owner = await createTestTenant();
    await updateScoutSettings(owner, { shippingCost: "5000", returnRatePct: "10", returnCost: "10000" });
    await enqueueJob(owner, "dropi.catalog-sync", { source: "simulado" });
    await runNextJob(WORKER);
    const solo = await enqueueJob(owner, "dropi.scout-candidates", { onlyNew: "true", max: "4" });
    expect((await runNextJob(WORKER))?.outcome).toBe("SUCCEEDED");
    const soloResult = (await getJob(owner, solo.job.id)).result as { analyzed: number; autoImport: { mode: string; imported: unknown[] } };
    expect(soloResult.analyzed).toBe(4);
    expect(soloResult.autoImport.mode).toBe("on");
    expect(soloResult.autoImport.imported.length).toBeGreaterThan(0);
    expect(describeJobResult("dropi.scout-candidates", soloResult)?.counts).toContainEqual({ label: "Importados automáticamente", value: soloResult.autoImport.imported.length });

    await addMember(owner, "MEMBER");
    const team = await enqueueJob(owner, "dropi.scout-candidates", { onlyNew: "true", max: "4" });
    expect((await runNextJob(WORKER))?.outcome).toBe("SUCCEEDED");
    const teamResult = (await getJob(owner, team.job.id)).result as { autoImport: { mode: string; notice: string } };
    expect(teamResult.autoImport).toMatchObject({ mode: "paused" });
    const described = describeJobResult("dropi.scout-candidates", teamResult);
    expect(described?.lines.map((l) => l.text).join(" ")).toContain("2 miembros");
  });
});
