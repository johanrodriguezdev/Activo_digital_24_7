import { describe, expect, it } from "vitest";
import { canFallback, planRoutes } from "@/server/ai/router";
import { AiProviderError, invalidOutputError, type AiErrorCode, type AiProvider, type GenerateRequest, type ProviderId } from "@/server/ai/types";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { deleteModelRoute, getModelRouting, saveModelRoute } from "@/server/modules/admin/model-routes";
import { runAgent } from "@/server/modules/agents/runner";
import { addMember, createTestTenant } from "./helpers";

const ENV = { AI_DEFAULT_PROVIDER: "mock", DEEPSEEK_API_KEY: "clave-de-prueba", OPENROUTER_API_KEY: "clave-de-prueba" };
const INPUT = { topic: "Jardinería urbana", sources: [{ title: "Informe", excerpt: "El interés creció." }] };
const PRIMARY = { provider: "deepseek", model: "modelo-a" };
const BACKUP = { provider: "openrouter", model: "modelo-b" };

/** Proveedores falsos por id: cada uno falla con el código indicado o responde con la salida simulada. */
function fakes(behaviour: Partial<Record<ProviderId, AiErrorCode | "ok">>) {
  const calls: string[] = [];
  const getProvider = (id: ProviderId): AiProvider => ({
    id,
    async generate<T>(req: GenerateRequest<T>) {
      calls.push(`${id}/${req.model}`);
      const b = behaviour[id] ?? "ok";
      if (b !== "ok") throw new AiProviderError(b, `fallo ${b}`);
      return { output: req.mock(), provider: id, model: req.model, inputTokens: 1000, outputTokens: 500, tokensEstimated: false, simulated: false };
    },
  });
  return { calls, deps: { env: ENV, getProvider, sleep: async () => undefined } };
}

async function tenantWithRoutes({ priced = [PRIMARY, BACKUP] } = {}) {
  const ctx = await createTestTenant();
  await saveModelRoute(ctx, { taskClass: "BULK_TEXT", priority: "0", ...PRIMARY });
  await saveModelRoute(ctx, { taskClass: "BULK_TEXT", priority: "1", ...BACKUP });
  for (const p of priced) {
    await db.modelPricing.create({ data: { organizationId: ctx.organizationId, ...p, inputPerMillionUsd: "1", outputPerMillionUsd: "2", verifiedAt: new Date() } });
  }
  return ctx;
}

describe("plan de rutas", () => {
  it("sin rutas usa el proveedor global", () => {
    expect(planRoutes([], ENV)).toMatchObject({ routed: false, candidates: [{ provider: "mock" }] });
  });

  it("conserva el orden y descarta los proveedores sin clave, sin caer en el simulado", () => {
    expect(planRoutes([PRIMARY, BACKUP], ENV).candidates).toEqual([PRIMARY, BACKUP]);
    const plan = planRoutes([{ provider: "openai", model: "x" }], ENV);
    expect(plan.candidates).toEqual([]);
    expect(plan.skipped[0].reason).toBe("Falta OPENAI_API_KEY.");
  });

  it("no busca otro modelo cuando uno rechaza el contenido", () => {
    expect(canFallback("REFUSAL")).toBe(false);
    expect(canFallback("UNAVAILABLE")).toBe(true);
  });
});

describe("respaldo entre proveedores", () => {
  it("usa el principal y registra la clase de tarea", async () => {
    const ctx = await tenantWithRoutes();
    const { calls, deps } = fakes({});
    const result = await runAgent(ctx, "market-researcher", INPUT, { deps });
    expect(result).toMatchObject({ status: "SUCCEEDED", simulated: false, costUsd: "0.002000" });
    expect(calls).toEqual(["deepseek/modelo-a"]);
    expect(await db.aiUsage.findFirstOrThrow({ where: { agentRunId: result.runId } })).toMatchObject({ taskClass: "BULK_TEXT", fallbackFrom: null });
  });

  it.each(["UNAVAILABLE", "RATE_LIMIT", "TIMEOUT", "AUTH", "INVALID_OUTPUT"] as const)("pasa al respaldo ante %s", async (code) => {
    const ctx = await tenantWithRoutes();
    const { calls, deps } = fakes({ deepseek: code });
    const result = await runAgent(ctx, "market-researcher", INPUT, { deps });
    expect(result.status).toBe("SUCCEEDED");
    expect(calls).toEqual(["deepseek/modelo-a", "openrouter/modelo-b"]);
    expect(await db.agentRun.findUniqueOrThrow({ where: { id: result.runId } })).toMatchObject({ ...BACKUP, steps: 2 });
    const usages = await db.aiUsage.findMany({ where: { agentRunId: result.runId }, orderBy: { attempt: "asc" } });
    expect(usages.map((u) => [u.success, u.fallbackFrom])).toEqual([[false, null], [true, "deepseek/modelo-a"]]);
  });

  it("un rechazo de contenido termina la ejecución", async () => {
    const ctx = await tenantWithRoutes();
    const { calls, deps } = fakes({ deepseek: "REFUSAL" });
    expect((await runAgent(ctx, "market-researcher", INPUT, { deps })).status).toBe("FAILED");
    expect(calls).toHaveLength(1);
  });

  it("si todos fallan no supera los intentos del agente ni devuelve datos simulados", async () => {
    const ctx = await tenantWithRoutes();
    const { calls, deps } = fakes({ deepseek: "UNAVAILABLE", openrouter: "UNAVAILABLE" });
    expect(await runAgent(ctx, "market-researcher", INPUT, { deps })).toMatchObject({ status: "FAILED", output: null, simulated: false });
    expect(calls).toHaveLength(2);
  });

  it("salta la ruta sin tarifa y bloquea si ninguna la tiene", async () => {
    const partial = await tenantWithRoutes({ priced: [BACKUP] });
    const first = fakes({});
    expect((await runAgent(partial, "market-researcher", INPUT, { deps: first.deps })).status).toBe("SUCCEEDED");
    expect(first.calls).toEqual(["openrouter/modelo-b"]);

    const none = await tenantWithRoutes({ priced: [] });
    const second = fakes({});
    const blocked = await runAgent(none, "market-researcher", INPUT, { deps: second.deps });
    expect(blocked.status).toBe("REJECTED_POLICY");
    expect(blocked.error).toContain("tarifa");
    expect(second.calls).toHaveLength(0);
  });

  it("con rutas sin clave falla de forma visible en lugar de simular", async () => {
    const ctx = await tenantWithRoutes();
    const { calls, deps } = fakes({});
    const result = await runAgent(ctx, "market-researcher", INPUT, { deps: { ...deps, env: { AI_DEFAULT_PROVIDER: "mock" } } });
    expect(result).toMatchObject({ status: "REJECTED_POLICY", output: null });
    expect(result.error).toContain("Falta DEEPSEEK_API_KEY.");
    expect(calls).toHaveLength(0);
  });
});

describe("corrección de salidas rechazadas", () => {
  const good = { headline: "Cultiva en tu balcón", promise: "Aprende a cultivar en poco espacio.", targetAudience: "Principiantes", priceObservation: "-", objections: [], risks: [] };
  const bad = { ...good, promise: "Resultados con garantía total." };

  async function run(outputs: unknown[]) {
    const ctx = await createTestTenant();
    await saveModelRoute(ctx, { taskClass: "REASONING", priority: "0", ...PRIMARY });
    await db.modelPricing.create({ data: { organizationId: ctx.organizationId, ...PRIMARY, inputPerMillionUsd: "1", outputPerMillionUsd: "2", verifiedAt: new Date() } });
    const requests: GenerateRequest<unknown>[] = [];
    const provider: AiProvider = {
      id: "deepseek",
      async generate<T>(req: GenerateRequest<T>) {
        requests.push(req as GenerateRequest<unknown>);
        const parsed = req.schema.safeParse(outputs[requests.length - 1]);
        if (!parsed.success) throw invalidOutputError(parsed.error, JSON.stringify(outputs[requests.length - 1]), { inputTokens: 1000, outputTokens: 500 });
        return { output: parsed.data, provider: "deepseek", model: req.model, inputTokens: 1000, outputTokens: 500, tokensEstimated: false, simulated: false };
      },
    };
    const input = { product: { name: "Curso", type: "DIGITAL", price: "120000", currency: "COP" } };
    return { result: await runAgent(ctx, "offer-strategist", input, { deps: { env: ENV, provider } }), requests };
  }

  it("pide una corrección con los motivos y suma el coste de ambos intentos", async () => {
    const { result, requests } = await run([bad, good]);
    expect(result).toMatchObject({ status: "SUCCEEDED", output: good, costUsd: "0.004000" });
    expect(requests[1].messages).toHaveLength(3);
    expect(requests[1].messages[2].content).toContain("garantía");
  });

  it("si vuelve a incumplir se rechaza, sin más intentos", async () => {
    const { result, requests } = await run([bad, bad, good]);
    expect(result.status).toBe("REJECTED_POLICY");
    expect(requests).toHaveLength(2);
  });

  it("corrige una vez una respuesta con formato inválido, indicando el campo", async () => {
    const { result, requests } = await run([{ ...good, risks: "ninguno" }, good]);
    expect(result).toMatchObject({ status: "SUCCEEDED", output: good, costUsd: "0.004000" });
    expect(requests[1].messages[2].content).toContain("risks:");
    const usages = await db.aiUsage.findMany({ where: { agentRunId: result.runId }, orderBy: { attempt: "asc" } });
    expect(usages.map((u) => u.errorCode)).toEqual(["INVALID_OUTPUT", null]);
  });

  it("si el formato sigue siendo inválido falla diciendo qué campo, sin más intentos", async () => {
    const invalid = { ...good, risks: "ninguno" };
    const { result, requests } = await run([invalid, invalid, good]);
    expect(result).toMatchObject({ status: "FAILED", output: null });
    expect(result.error).toContain("risks");
    expect(requests).toHaveLength(2);
  });
});

describe("configuración de rutas", () => {
  it("muestra el estado real, sustituye por orden y aísla organizaciones", async () => {
    const ctx = await tenantWithRoutes({ priced: [BACKUP] });
    const other = await createTestTenant();
    const [bulk, reasoning] = await getModelRouting(ctx, ENV);
    expect(bulk.active).toEqual(BACKUP);
    expect(bulk.routes.map((r) => r.blocked)).toEqual(["Falta la tarifa de deepseek/modelo-a.", null]);
    expect(reasoning).toMatchObject({ routed: false, active: { provider: "mock" } });

    await saveModelRoute(ctx, { taskClass: "BULK_TEXT", priority: "0", provider: "ollama", model: "local" });
    expect(await db.modelRoute.count({ where: { organizationId: ctx.organizationId } })).toBe(2);
    await expect(deleteModelRoute(other, bulk.routes[0].id)).rejects.toBeInstanceOf(NotFoundError);
    await deleteModelRoute(ctx, bulk.routes[0].id);
    expect(await db.auditLog.count({ where: { organizationId: ctx.organizationId, entityType: "ModelRoute" } })).toBe(4);
  });

  it("solo la cambia una persona con permiso y con datos válidos", async () => {
    const owner = await createTestTenant();
    const viewer = await addMember(owner, "VIEWER");
    const route = { taskClass: "COPY", priority: "0", ...PRIMARY };
    await expect(saveModelRoute(viewer, route)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveModelRoute({ ...owner, actorType: "AGENT" }, route)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveModelRoute(owner, { ...route, provider: "mock" })).rejects.toBeInstanceOf(ValidationError);
    await expect(saveModelRoute(owner, { ...route, taskClass: "VIDEO" })).rejects.toBeInstanceOf(ValidationError);
  });
});
