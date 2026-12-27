import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError } from "@/server/errors";
import { AiProviderError } from "@/server/ai/types";
import { mockProvider } from "@/server/ai/providers/mock";
import { amountsIn, commandCoordinator } from "@/server/modules/agents/definitions/command-coordinator";
import { approveLaunch, getCommandCenter, sendMessage, setAutopilot, startLaunch } from "@/server/modules/command-center/service";
import { runNextJob } from "@/server/modules/jobs/service";
import { generateMediaAsset, requestMedia, saveMediaModel } from "@/server/modules/media/service";
import { LAUNCH_STEPS, latestSteps, readySteps, withDependents } from "@/server/modules/workflows/definition";
import { advanceWorkflow, cancelWorkflow, requestAdjustments, retryWorkflow, runWorkflowStep } from "@/server/modules/workflows/engine";
import type { FileStorage } from "@/server/integrations/types";
import { addMember, createTestTenant } from "./helpers";

type Ctx = Awaited<ReturnType<typeof createTestTenant>>;
const NOW = new AbortController().signal;

beforeEach(async () => {
  await db.job.updateMany({ where: { status: { in: ["PENDING", "RUNNING"] } }, data: { status: "CANCELLED" } });
});

async function launch(ctx: Ctx, budgetUsd = "0.50") {
  const { workflowId } = await sendMessage(ctx, { message: "Quiero vender un curso de costura a 120.000" });
  await startLaunch(ctx, workflowId, { name: "Curso de costura", price: "120000", budgetUsd });
  return workflowId;
}

async function drain(max = 20) {
  const types: string[] = [];
  for (let i = 0; i < max; i += 1) {
    const ran = await runNextJob("prueba");
    if (!ran) break;
    types.push(ran.job.type);
  }
  return types;
}

const step = async (workflowId: string, key: string) => latestSteps(await db.workflowStep.findMany({ where: { workflowId } })).get(key)!;

describe("coordinador del Centro de mando", () => {
  const base = { history: [], currency: "COP", products: [{ id: "p1", name: "Café", type: "PHYSICAL" as const, price: "30000 COP" }], business: { activeLaunches: 0, pendingApprovals: 0, openLeads: 0, hotLeads: 0, publishedPages: 0, paidOrders: 0 } };
  const product = { name: "Curso", type: "DIGITAL" as const, description: "", targetAudience: "", benefits: [], price: "120000" };

  it("lee los importes que escribe una persona", () => {
    expect(amountsIn("a 120.000 o 49,90")).toEqual([120000, 49.9]);
    expect(amountsIn("120 mil, 80k y 1,5 millones")).toEqual([120000, 80000, 1500000]);
  });

  it("solo acepta un precio que escribió la persona", () => {
    const out = { reply: "ok", action: "LAUNCH_PRODUCT" as const, productId: null, newProduct: product, price: null };
    const run = (message: string, history: { role: "USER" | "ASSISTANT"; content: string }[] = []) => commandCoordinator.normalize!(out, { ...base, message, history }).newProduct?.price;
    expect(run("Vender un curso a 120 mil")).toBe("120000");
    expect(run("Vender un curso")).toBeNull();
    expect(run("Sí, ese", [{ role: "ASSISTANT", content: "¿Lo ponemos a 120000?" }])).toBeNull();
    expect(run("Eso", [{ role: "USER", content: "a $120.000" }])).toBe("120000");
  });

  it("rechaza productos que no existen y limpia lo que no toca", () => {
    expect(commandCoordinator.check!({ reply: "ok", action: "LAUNCH_PRODUCT", productId: "otro", newProduct: null, price: null }, { ...base, message: "x" })).toHaveLength(1);
    expect(commandCoordinator.normalize!({ reply: "ok", action: "ANSWER", productId: "p1", newProduct: product, price: null }, { ...base, message: "x" })).toMatchObject({ productId: null, newProduct: null });
  });

  it("guarda la conversación, propone un plan y no crea nada hasta «Empezar»", async () => {
    const ctx = await createTestTenant();
    const { workflowId } = await sendMessage(ctx, { message: "Quiero vender un curso de costura" });
    let view = await getCommandCenter(ctx, workflowId);
    expect(view.proposal).toMatchObject({ price: null, type: "DIGITAL" });
    const again = await sendMessage(ctx, { workflowId, message: "a 120.000" });
    expect(again.workflowId).toBe(workflowId);
    view = await getCommandCenter(ctx, workflowId);
    expect(view.proposal?.price).toBe("120000");
    expect(view.messages.map((m) => m.type)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(await db.product.count({ where: { organizationId: ctx.organizationId } })).toBe(0);
    expect(await db.job.count({ where: { organizationId: ctx.organizationId } })).toBe(0);
  });

  it("pone a trabajar al agente comercial cuando se lo piden", async () => {
    const ctx = await createTestTenant();
    const { workflowId } = await sendMessage(ctx, { message: "Atiende a mis prospectos" });
    expect(await db.job.count({ where: { organizationId: ctx.organizationId, type: "crm.qualify-leads" } })).toBe(1);
    expect((await getCommandCenter(ctx, workflowId)).messages.at(-1)?.type).toBe("link.leads");
  });

  it("exige permiso y aísla las organizaciones", async () => {
    const ctx = await createTestTenant();
    const other = await createTestTenant();
    const { workflowId } = await sendMessage(ctx, { message: "Hola" });
    await expect(sendMessage(await addMember(ctx, "VIEWER"), { message: "Hola" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(sendMessage({ ...ctx, actorType: "AGENT" }, { message: "Hola" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getCommandCenter(other, workflowId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(sendMessage(other, { workflowId, message: "Hola" })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("definición del flujo", () => {
  const rows = (status: Record<string, string>) => LAUNCH_STEPS.map((s) => ({ key: s.key, revision: 1, dependsOn: [...s.dependsOn], status: status[s.key] ?? "PENDING" }));
  it("libera a la vez los pasos independientes y respeta las dependencias", () => {
    expect(readySteps(rows({})).map((s) => s.key)).toEqual(["research"]);
    expect(readySteps(rows({ research: "COMPLETED" })).map((s) => s.key)).toEqual(["copy", "build"]);
    expect(readySteps(rows({ research: "COMPLETED", copy: "FAILED", build: "COMPLETED" })).map((s) => s.key)).toEqual(["quality"]);
  });
  it("un ajuste rehace el paso y los que dependen de él", () => {
    expect(withDependents(["copy"])).toEqual(["copy", "media", "review"]);
    expect(withDependents(["build"])).toEqual(["build", "quality", "media", "tech", "review"]);
  });
});

describe("motor de lanzamientos", () => {
  it("recorre los agentes hasta la aprobación, sin publicar nada", async () => {
    const ctx = await createTestTenant();
    const id = await launch(ctx);
    expect(await db.job.count({ where: { organizationId: ctx.organizationId, status: "PENDING" } })).toBe(1);
    await runNextJob("prueba");
    // Guion y constructor quedan en cola a la vez.
    expect(await db.job.count({ where: { organizationId: ctx.organizationId, status: "PENDING", type: "workflow.step" } })).toBe(2);
    await drain();
    const view = await getCommandCenter(ctx, id);
    expect(view).toMatchObject({ status: "WAITING_APPROVAL", simulated: true, live: false, error: null });
    expect(view.steps.map((s) => s.status)).toEqual(["COMPLETED", "COMPLETED", "COMPLETED", "COMPLETED", "COMPLETED", "COMPLETED", "WAITING_APPROVAL"]);
    expect(view.result?.media?.images).toHaveLength(3);
    expect(view.result?.media?.metaAds).toMatchObject({ campaign: { status: "PAUSED" }, ad_set: { daily_budget: null } });
    expect(await db.salesPage.count({ where: { organizationId: ctx.organizationId, status: "PUBLISHED" } })).toBe(0);
    // La oferta usa la investigación y las ejecuciones quedan enlazadas al lanzamiento.
    expect((await db.offer.findFirstOrThrow({ where: { organizationId: ctx.organizationId } })).researchId).toBe(view.result?.research?.researchId);
    expect(await db.agentRun.count({ where: { workflowStep: { workflowId: id } } })).toBeGreaterThan(5);
    const findings = await db.researchFinding.findMany({ where: { organizationId: ctx.organizationId } });
    expect(findings.every((f) => f.kind === "HYPOTHESIS")).toBe(true);
    // El texto simulado no se publica aunque la persona apruebe.
    await expect(approveLaunch(ctx, id, { checkoutUrl: "https://pago.example/curso", privacyPolicyUrl: "https://example.com/privacidad" })).rejects.toBeInstanceOf(PolicyError);
    expect((await getCommandCenter(ctx, id)).status).toBe("WAITING_APPROVAL");
  });

  it("publica cuando la persona aprueba y no quedan problemas", async () => {
    const ctx = await createTestTenant();
    const id = await launch(ctx);
    await drain();
    // Simula que el texto ya es real: quita la marca y los marcadores de plantilla.
    for (const section of await db.salesPageSection.findMany({ where: { page: { organizationId: ctx.organizationId } } })) {
      const text = JSON.stringify({ ...(section.content as object), simulated: false }).replace(/\[[^\]"]*[a-záéíóúñ][^\]"]*\](?=[^,}]*")/gi, "texto");
      await db.salesPageSection.update({ where: { id: section.id }, data: { content: JSON.parse(text) } });
    }
    const before = (await getCommandCenter(ctx, id)).result!.tech;
    expect(before.needsCheckout).toBe(true);
    await expect(approveLaunch(ctx, id, {})).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(approveLaunch({ ...ctx, actorType: "AGENT" }, id, {})).rejects.toBeInstanceOf(ForbiddenError);
    if (before.problems.length) return expect(before.problems).toEqual([]);
    await approveLaunch(ctx, id, { checkoutUrl: "https://pago.example/curso", privacyPolicyUrl: "https://example.com/privacidad" });
    const view = await getCommandCenter(ctx, id);
    expect(view.status).toBe("COMPLETED");
    expect(view.result!.pages.filter((p) => p.kind === "SALES").every((p) => p.status === "PUBLISHED")).toBe(true);
  });

  it("no repite pasos terminados ni crea tareas dobles", async () => {
    const ctx = await createTestTenant();
    const id = await launch(ctx);
    await advanceWorkflow(ctx, id);
    await advanceWorkflow(ctx, id);
    expect(await db.job.count({ where: { organizationId: ctx.organizationId } })).toBe(1);
    const research = await step(id, "research");
    await Promise.all([runWorkflowStep(ctx, research.id, NOW), runWorkflowStep(ctx, research.id, NOW)]);
    await runWorkflowStep(ctx, research.id, NOW);
    expect(await db.research.count({ where: { organizationId: ctx.organizationId } })).toBe(1);
    expect(await db.job.count({ where: { organizationId: ctx.organizationId, type: "workflow.step" } })).toBe(3);
    await expect(startLaunch(ctx, id, { name: "x", price: "1", budgetUsd: "1" })).rejects.toBeInstanceOf(PolicyError);
  });

  it("si un agente falla, se detiene y el reintento conserva lo hecho", async () => {
    const ctx = await createTestTenant();
    const id = await launch(ctx);
    await runNextJob("prueba");
    const copy = await step(id, "copy");
    const broken = { ...mockProvider, generate: async () => { throw new AiProviderError("BAD_REQUEST", "Petición rechazada."); } };
    await runWorkflowStep(ctx, copy.id, NOW, { provider: broken as typeof mockProvider });
    let view = await getCommandCenter(ctx, id);
    expect(view).toMatchObject({ status: "FAILED", canRetry: true });
    expect(view.steps.find((s) => s.key === "copy")?.error).toContain("Petición rechazada");
    await retryWorkflow(ctx, id, { budgetUsd: "1" });
    await drain();
    view = await getCommandCenter(ctx, id);
    expect(view).toMatchObject({ status: "WAITING_APPROVAL", budgetUsd: "1.00" });
    expect(await db.research.count({ where: { organizationId: ctx.organizationId } })).toBe(1);
  });

  it("se detiene al alcanzar el tope de gasto", async () => {
    const ctx = await createTestTenant();
    const id = await launch(ctx, "0.01");
    const research = await step(id, "research");
    await db.agentRun.create({ data: { organizationId: ctx.organizationId, agentKey: "copywriter", status: "SUCCEEDED", triggeredByType: "SYSTEM", input: {}, simulated: false, provider: "x", model: "x", correlationId: "x", costUsd: "0.02", workflowStepId: research.id } });
    await runWorkflowStep(ctx, research.id, NOW);
    expect((await getCommandCenter(ctx, id)).error).toContain("tope de 0.01 USD");
    expect(await db.research.count({ where: { organizationId: ctx.organizationId } })).toBe(0);
  });

  it("solicitar ajustes rehace solo lo afectado y vuelve a pedir aprobación", async () => {
    const ctx = await createTestTenant();
    const id = await launch(ctx);
    await drain();
    await requestAdjustments(ctx, id, { target: "VIDEO", feedback: "Hazlo más cercano" });
    await drain();
    const view = await getCommandCenter(ctx, id);
    expect(view.status).toBe("WAITING_APPROVAL");
    expect(Object.fromEntries(view.steps.map((s) => [s.key, s.revision]))).toEqual({ research: 1, copy: 2, build: 1, quality: 1, media: 2, tech: 1, review: 2 });
    expect(view.result?.vsl?.scenes[0]?.voiceover).toContain("Hazlo más cercano");
    await requestAdjustments(ctx, id, { target: "PAGES", feedback: "Tono más formal" });
    await drain();
    expect((await getCommandCenter(ctx, id)).status).toBe("WAITING_APPROVAL");
    const inputs = await db.agentRun.findMany({ where: { organizationId: ctx.organizationId, agentKey: "copywriter", input: { path: ["feedback"], equals: "Tono más formal" } } });
    expect(inputs.length).toBeGreaterThan(0);
  });

  it("si quien lanza no puede aprobar, espera a la oferta y continúa solo después", async () => {
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const member = await addMember(owner, "MEMBER");
    const id = await launch(member);
    await drain();
    expect((await step(id, "build")).status).toBe("WAITING_APPROVAL");
    const { decideApproval } = await import("@/server/modules/approvals/service");
    const { resumeFlowsForOffer } = await import("@/server/modules/sales-page-flow/service");
    const approval = await db.approval.findFirstOrThrow({ where: { organizationId: owner.organizationId, status: "PENDING", entityType: "OfferVersion" } });
    await decideApproval(owner, approval.id, { decision: "APPROVED" });
    const offer = await db.offer.findFirstOrThrow({ where: { organizationId: owner.organizationId } });
    await resumeFlowsForOffer(owner, offer.id, approval.id);
    await drain();
    expect((await getCommandCenter(owner, id)).status).toBe("WAITING_APPROVAL");
    expect((await step(id, "build")).status).toBe("COMPLETED");
  });

  it("si un paso del embudo falla, el constructor lo repite solo una vez", async () => {
    const ctx = await createTestTenant();
    const id = await launch(ctx);
    await runNextJob("prueba");
    let failures = 0;
    const flaky = { ...mockProvider, generate: async (request: Parameters<typeof mockProvider.generate>[0]) => {
      if (request.system.includes("secuencia de seguimiento posventa")) { failures += 1; throw new AiProviderError("BAD_REQUEST", "Petición rechazada."); }
      return mockProvider.generate(request);
    } } as typeof mockProvider;
    await runWorkflowStep(ctx, (await step(id, "build")).id, NOW, { provider: flaky });
    expect(failures).toBe(1);
    expect((await step(id, "build")).status).toBe("WAITING_APPROVAL");
    await drain();
    expect((await getCommandCenter(ctx, id)).status).toBe("WAITING_APPROVAL");
    expect((await step(id, "build")).status).toBe("COMPLETED");
  });

  it("cancelar detiene los pasos pendientes y el embudo", async () => {
    const ctx = await createTestTenant();
    const id = await launch(ctx);
    await cancelWorkflow(ctx, id);
    await drain();
    expect((await db.workflowStep.findMany({ where: { workflowId: id } })).every((s) => s.status === "CANCELLED")).toBe(true);
    expect((await db.salesPageFlow.findFirstOrThrow({ where: { organizationId: ctx.organizationId } })).status).toBe("CANCELLED");
    await expect(retryWorkflow(ctx, id)).rejects.toBeInstanceOf(PolicyError);
  });

  it("el piloto automático se activa una sola vez y se pausa", async () => {
    const ctx = await createTestTenant();
    await setAutopilot(ctx, true);
    await setAutopilot(ctx, false);
    await setAutopilot(ctx, true);
    const tasks = await db.scheduledTask.findMany({ where: { organizationId: ctx.organizationId } });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ enabled: true, jobType: "crm.qualify-leads" });
  });
});

describe("imágenes y video", () => {
  const env = { REPLICATE_API_TOKEN: "token-de-prueba" };
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const memory = () => {
    const files = new Map<string, Uint8Array>();
    const storage = { provider: "memoria", put: async (key: string, body: Uint8Array, contentType: string) => { files.set(key, body); return { key, contentType, size: body.byteLength }; }, read: async (key: string) => files.get(key) ?? null, delete: async (key: string) => { files.delete(key); } } as FileStorage;
    return { files, storage };
  };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const ready = async (ctx: Ctx, budget = "0.50") => {
    const id = await launch(ctx, budget);
    await drain();
    return { workflowId: id, taskClass: "IMAGE", index: 0 };
  };
  const model = { taskClass: "IMAGE", model: "black-forest-labs/flux-schnell", pricePerUnit: "0.003", verifiedAt: "2026-12-26", sourceUrl: "https://replicate.com/pricing" };

  it("sin clave simula sin coste; con clave exige modelo y precio", async () => {
    const ctx = await createTestTenant();
    const input = await ready(ctx);
    expect(await requestMedia(ctx, input, {})).toMatchObject({ simulated: true, status: "SUCCEEDED", storageKey: null });
    await expect(requestMedia(ctx, input, env)).rejects.toBeInstanceOf(PolicyError);
    await expect(requestMedia({ ...ctx, actorType: "AGENT" }, input, env)).rejects.toBeInstanceOf(ForbiddenError);
    await saveMediaModel(ctx, model);
    const asset = await requestMedia(ctx, input, env);
    expect(asset).toMatchObject({ simulated: false, status: "PENDING", model: "black-forest-labs/flux-schnell" });
    expect(asset.costUsd?.toString()).toBe("0.003");
    await expect(requestMedia(ctx, input, env)).rejects.toThrow("ya se está generando");
    await expect(requestMedia(await createTestTenant(), input, env)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("no supera el tope del lanzamiento", async () => {
    const ctx = await createTestTenant();
    const input = await ready(ctx, "0.01");
    await saveMediaModel(ctx, { ...model, pricePerUnit: "0.02" });
    await expect(requestMedia(ctx, input, env)).rejects.toThrow("tope de 0.01 USD");
  });

  it("pide una vez, espera, descarga y guarda su copia", async () => {
    const ctx = await createTestTenant();
    const input = await ready(ctx);
    await saveMediaModel(ctx, model);
    const asset = await requestMedia(ctx, input, env);
    const calls: { url: string; init?: RequestInit }[] = [];
    const { files, storage } = memory();
    const fetchFake = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/models/black-forest-labs/flux-schnell/predictions")) return reply({ id: "pred-1-" + asset.id, status: "starting" }, 201);
      if (url.includes("/predictions/")) return reply({ id: "pred-1-" + asset.id, status: "succeeded", output: ["https://replicate.delivery/x/out.png"] });
      return new Response(PNG);
    }) as typeof fetch;
    const deps = { env, fetch: fetchFake, storage, sleep: async () => undefined };
    expect(await generateMediaAsset(ctx, asset.id, deps)).toMatchObject({ status: "SUCCEEDED" });
    await generateMediaAsset(ctx, asset.id, deps);
    expect(calls.filter((c) => c.init?.method === "POST")).toHaveLength(1);
    expect(JSON.parse(String(calls[0]!.init!.body)).input.aspect_ratio).toMatch(/^(4:5|9:16)$/);
    expect([...files.keys()][0]).toMatch(new RegExp(`^org/${ctx.organizationId}/media/.+\\.png$`));
  });

  it("no descarga de otros dominios, no paga dos veces y registra el rechazo sin coste", async () => {
    const ctx = await createTestTenant();
    const input = await ready(ctx);
    await saveMediaModel(ctx, model);
    const run = async (fetchFake: (url: string, init?: RequestInit) => Promise<Response>) => {
      const asset = await requestMedia(ctx, input, env);
      await generateMediaAsset(ctx, asset.id, { env, fetch: fetchFake as typeof fetch, storage: memory().storage, sleep: async () => undefined });
      return db.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } });
    };
    expect(await run(async () => reply({ id: `evil-${ctx.organizationId}`, status: "succeeded", output: "https://evil.example/x.png" }))).toMatchObject({ status: "FAILED", costStatus: "UNKNOWN" });
    const rejected = await run(async () => reply({}, 401));
    expect(rejected).toMatchObject({ status: "FAILED", costStatus: "CALCULATED" });
    expect(rejected.costUsd?.toNumber()).toBe(0);
    expect(rejected.error).not.toContain("token-de-prueba");
    const asset = await requestMedia(ctx, input, env);
    await db.mediaAsset.update({ where: { id: asset.id }, data: { status: "RUNNING" } });
    let called = false;
    await generateMediaAsset(ctx, asset.id, { env, fetch: (async () => { called = true; return reply({}); }) as typeof fetch });
    expect(called).toBe(false);
  });
});
