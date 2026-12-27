import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, PolicyError, ValidationError } from "@/server/errors";
import { AiProviderError, type AiProvider, type GenerateRequest } from "@/server/ai/types";
import { runFlow } from "@/server/modules/agents/coordinator";
import { AGENTS, getAgent } from "@/server/modules/agents/registry";
import { runAgent } from "@/server/modules/agents/runner";
import { activatePromptVersion, importCodePromptVersion } from "@/server/modules/agents/service";
import { productScout, type ProductScoutInput } from "@/server/modules/agents/definitions/product-scout";
import { mockCatalogItems } from "@/server/modules/catalog/mock-provider";
import { templateSectionTypes } from "@/server/modules/sales-pages/templates";
import { addMember, createTestTenant } from "./helpers";

const PAID_ENV = { AI_DEFAULT_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "clave-de-prueba" };
const noSleep = async () => undefined;

const researchInput = { topic: "Café de especialidad", sources: [{ title: "Informe sectorial", excerpt: "El consumo creció." }] };

/** Proveedor de pago falso: responde según la secuencia indicada (salida o error). */
function fakeProvider(sequence: ((req: GenerateRequest<unknown>) => unknown)[]): AiProvider & { calls: GenerateRequest<unknown>[] } {
  const calls: GenerateRequest<unknown>[] = [];
  return {
    id: "anthropic",
    calls,
    async generate<T>(req: GenerateRequest<T>) {
      calls.push(req as GenerateRequest<unknown>);
      const output = sequence[Math.min(calls.length - 1, sequence.length - 1)](req as GenerateRequest<unknown>);
      return { output: output as T, provider: "anthropic", model: req.model, inputTokens: 1000, outputTokens: 500, tokensEstimated: false, simulated: false };
    },
  };
}

async function addPricing(organizationId: string) {
  await db.modelPricing.create({
    data: { organizationId, provider: "anthropic", model: "claude-opus-5-5", inputPerMillionUsd: "4", outputPerMillionUsd: "20", verifiedAt: new Date() },
  });
}

describe("ejecutor de agentes", () => {
  it("con el proveedor simulado registra la ejecución, el uso y la auditoría", async () => {
    const ctx = await createTestTenant();
    const result = await runAgent(ctx, "market-researcher", researchInput);
    expect(result).toMatchObject({ status: "SUCCEEDED", simulated: true, costStatus: "FREE" });
    expect(result.output?.findings[0].kind).toBe("FACT");

    const run = await db.agentRun.findUniqueOrThrow({ where: { id: result.runId }, include: { usages: true, promptVersion: true } });
    expect(run).toMatchObject({ provider: "mock", simulated: true, depth: 0, steps: 1 });
    expect(run.usages).toHaveLength(1);
    expect(run.usages[0]).toMatchObject({ success: true, costStatus: "FREE", tokensEstimated: true });
    expect(run.promptVersion?.version).toBe(getAgent("market-researcher").promptVersion);
    expect(await db.auditLog.count({ where: { organizationId: ctx.organizationId, action: "agent.run", entityId: run.id } })).toBe(1);
  });

  it("valida permisos, entrada y profundidad", async () => {
    const owner = await createTestTenant();
    const viewer = await addMember(owner, "VIEWER");
    await expect(runAgent(viewer, "market-researcher", researchInput)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(runAgent(owner, "market-researcher", { topic: "x", sources: [] })).rejects.toBeInstanceOf(ValidationError);
    await expect(runAgent(owner, "market-researcher", researchInput, { depth: 2 })).rejects.toBeInstanceOf(PolicyError);
  });

  it("rechaza un proveedor de pago sin tarifa registrada sin llamarlo", async () => {
    const ctx = await createTestTenant();
    const provider = fakeProvider([(req) => req.mock()]);
    const result = await runAgent(ctx, "market-researcher", researchInput, { deps: { env: PAID_ENV, provider } });
    expect(result.status).toBe("REJECTED_POLICY");
    expect(result.error).toContain("tarifa");
    expect(provider.calls).toHaveLength(0);
  });

  it("calcula el coste con la tarifa y limita max_tokens al presupuesto por ejecución", async () => {
    const ctx = await createTestTenant();
    await addPricing(ctx.organizationId);
    const provider = fakeProvider([(req) => req.mock()]);
    const result = await runAgent(ctx, "market-researcher", researchInput, { deps: { env: PAID_ENV, provider } });
    expect(result).toMatchObject({ status: "SUCCEEDED", simulated: false, costStatus: "CALCULATED", costUsd: "0.014000" });
    // 0,05 USD por ejecución a 20 USD/M de salida → menos de 2.500 tokens, por debajo de los 4.000 del agente.
    expect(provider.calls[0].maxOutputTokens).toBeLessThan(2500);
  });

  it("reintenta errores transitorios y no los permanentes", async () => {
    const ctx = await createTestTenant();
    await addPricing(ctx.organizationId);
    const flaky = fakeProvider([() => { throw new AiProviderError("RATE_LIMIT", "429"); }, (req) => req.mock()]);
    const ok = await runAgent(ctx, "market-researcher", researchInput, { deps: { env: PAID_ENV, provider: flaky, sleep: noSleep } });
    expect(ok.status).toBe("SUCCEEDED");
    expect(flaky.calls).toHaveLength(2);
    expect(await db.aiUsage.count({ where: { agentRunId: ok.runId } })).toBe(2);

    const auth = fakeProvider([() => { throw new AiProviderError("AUTH", "401"); }]);
    const failed = await runAgent(ctx, "market-researcher", researchInput, { deps: { env: PAID_ENV, provider: auth, sleep: noSleep } });
    expect(failed.status).toBe("FAILED");
    expect(auth.calls).toHaveLength(1);

    const slow = fakeProvider([() => { throw new AiProviderError("TIMEOUT", "timeout"); }]);
    const timedOut = await runAgent(ctx, "market-researcher", researchInput, { deps: { env: PAID_ENV, provider: slow, sleep: noSleep } });
    expect(timedOut).toMatchObject({ status: "TIMED_OUT", costStatus: "UNKNOWN" });
    expect(slow.calls).toHaveLength(2);
  });

  it("bloquea al agotar el presupuesto mensual y al superar el límite por hora", async () => {
    const ctx = await createTestTenant();
    await addPricing(ctx.organizationId);
    await db.aiUsage.create({ data: { organizationId: ctx.organizationId, module: "test", provider: "anthropic", model: "claude-opus-5-5", costUsd: "5", costStatus: "CALCULATED", latencyMs: 1, success: true } });
    const provider = fakeProvider([(req) => req.mock()]);
    const blocked = await runAgent(ctx, "market-researcher", researchInput, { deps: { env: PAID_ENV, provider } });
    expect(blocked.status).toBe("BUDGET_EXCEEDED");
    expect(provider.calls).toHaveLength(0);

    const other = await createTestTenant();
    await db.organization.update({ where: { id: other.organizationId }, data: { aiRunsPerUserPerHour: 1 } });
    expect((await runAgent(other, "market-researcher", researchInput)).status).toBe("SUCCEEDED");
    expect((await runAgent(other, "market-researcher", researchInput)).status).toBe("BUDGET_EXCEEDED");
  });

  it("rechaza salidas que inventan garantías aunque cumplan el esquema", async () => {
    const ctx = await createTestTenant();
    await addPricing(ctx.organizationId);
    const provider = fakeProvider([() => ({
      headline: "Resultados garantizados", promise: "Te lo garantizamos", targetAudience: "Todos", priceObservation: "-", objections: [], risks: [],
    })]);
    const result = await runAgent(ctx, "offer-strategist", { product: { name: "Café", type: "PHYSICAL", price: "30000", currency: "COP" } }, { deps: { env: PAID_ENV, provider } });
    expect(result.status).toBe("REJECTED_POLICY");
    expect(result.violations.length).toBeGreaterThan(0);
  });
});

describe("versiones de instrucciones", () => {
  it("actualiza sola la versión creada desde el código y respeta la editada por una persona", async () => {
    const owner = await createTestTenant();
    const definition = getAgent("market-researcher");
    await db.agentPromptVersion.create({ data: { organizationId: owner.organizationId, agentKey: "market-researcher", version: 1, systemPrompt: "Instrucciones antiguas.", isActive: true, notes: "Versión inicial incluida en el código." } });
    await db.agentPromptVersion.create({ data: { organizationId: owner.organizationId, agentKey: "offer-strategist", version: 1, systemPrompt: "Instrucciones de la empresa.", isActive: true, createdById: owner.userId } });

    const first = await runAgent(owner, "market-researcher", researchInput);
    const run = await db.agentRun.findUniqueOrThrow({ where: { id: first.runId }, include: { promptVersion: true } });
    expect(run.promptVersion).toMatchObject({ version: definition.promptVersion, systemPrompt: definition.systemPrompt, isActive: true });
    expect(await db.agentPromptVersion.count({ where: { organizationId: owner.organizationId, agentKey: "market-researcher" } })).toBe(2);
    await runAgent(owner, "market-researcher", researchInput);
    expect(await db.agentPromptVersion.count({ where: { organizationId: owner.organizationId, agentKey: "market-researcher" } })).toBe(2);

    const offer = await runAgent(owner, "offer-strategist", { product: { name: "Café", type: "PHYSICAL", price: "30000", currency: "COP" } });
    const offerRun = await db.agentRun.findUniqueOrThrow({ where: { id: offer.runId }, include: { promptVersion: true } });
    expect(offerRun.promptVersion).toMatchObject({ version: 1, systemPrompt: "Instrucciones de la empresa." });
  });

  it("copia las instrucciones del código como versión inactiva para organizaciones con una anterior", async () => {
    const owner = await createTestTenant();
    const member = await addMember(owner, "MEMBER");
    // Organización creada antes de la mejora: su versión activa es un texto antiguo.
    await db.agentPromptVersion.create({ data: { organizationId: owner.organizationId, agentKey: "copywriter", version: 1, systemPrompt: "Instrucciones antiguas del copywriter.", isActive: true } });
    await expect(importCodePromptVersion(member, "copywriter")).rejects.toBeInstanceOf(ForbiddenError);

    const created = await importCodePromptVersion(owner, "copywriter");
    expect(created).toMatchObject({ version: 2, isActive: false, systemPrompt: getAgent("copywriter").systemPrompt });
    const active = await db.agentPromptVersion.findFirstOrThrow({ where: { organizationId: owner.organizationId, agentKey: "copywriter", isActive: true } });
    expect(active.version).toBe(1);
    await expect(importCodePromptVersion(owner, "copywriter")).rejects.toBeInstanceOf(PolicyError);

    await activatePromptVersion(owner, created.id);
    const result = await runAgent(owner, "copywriter", { product: { name: "Guía", type: "DIGITAL", price: "1", currency: "COP" }, sections: ["HERO"] });
    const run = await db.agentRun.findUniqueOrThrow({ where: { id: result.runId }, include: { promptVersion: true } });
    expect(run.promptVersion?.version).toBe(2);
  });
});

describe("coordinador", () => {
  it("ejecuta un flujo fijo con pasos de profundidad 1 vinculados al padre", async () => {
    const ctx = await createTestTenant();
    const flow = await runFlow(ctx, "research-to-opportunities", researchInput);
    expect(flow.status).toBe("SUCCEEDED");
    expect(flow.steps.map((s) => s.status)).toEqual(["SUCCEEDED", "SUCCEEDED"]);
    const children = await db.agentRun.findMany({ where: { parentRunId: flow.runId } });
    expect(children).toHaveLength(2);
    expect(children.every((c) => c.depth === 1)).toBe(true);
    const parent = await db.agentRun.findUniqueOrThrow({ where: { id: flow.runId } });
    expect(parent).toMatchObject({ agentKey: "task-coordinator", status: "SUCCEEDED", steps: 2 });
  });

  it("se detiene en el primer paso fallido", async () => {
    const ctx = await createTestTenant();
    const flow = await runFlow(ctx, "offer-draft", { product: { name: "Café", type: "PHYSICAL", price: "30000", currency: "COP" } }, {
      env: PAID_ENV,
      provider: fakeProvider([() => { throw new AiProviderError("AUTH", "401"); }]),
    });
    expect(flow.status).toBe("REJECTED_POLICY"); // sin tarifa registrada el primer paso no se ejecuta
    expect(flow.steps).toHaveLength(1);
  });
});

describe("diseñador de página y revisor de afirmaciones", () => {
  const designer = getAgent("page-designer");
  const reviewer = getAgent("claims-reviewer");
  const offer: { headline: string; price: string; currency: string; bonuses: string[]; guarantee: string | null } = { headline: "Lanzamiento", price: "180000", currency: "COP", bonuses: [], guarantee: null };
  const product = (type: "PHYSICAL" | "DIGITAL" | "SERVICE", sourcing: string | null = "OWN") => ({ name: "Producto", type, price: "180000", currency: "COP", sourcing });
  type Design = { template: string; sections: { type: string; enabled: boolean }[]; design: Record<string, string>; rationale: string };
  const mockDesign = (input: unknown) => designer.mock(input) as Design;
  const check = (output: Design, input = { product: product("PHYSICAL"), offer }) => designer.check!(output, input);

  it("el mock elige la plantilla por tipo de producto y activa las condiciones con terceros (CA-14)", () => {
    // Desde el diseñador v7, «Venta PAS» es la plantilla por defecto de digitales y físicos (CA-21).
    expect(mockDesign({ product: product("PHYSICAL"), offer }).template).toBe("venta-pas");
    expect(mockDesign({ product: product("DIGITAL"), offer }).template).toBe("venta-pas");
    expect(mockDesign({ product: product("SERVICE"), offer }).template).toBe("venta-corta");
    const terms = (sourcing: string) => mockDesign({ product: product("PHYSICAL", sourcing), offer }).sections.find((s) => s.type === "TERMS")?.enabled;
    expect(terms("DROPSHIPPING")).toBe(true);
    expect(terms("MADE_TO_ORDER")).toBe(true);
    expect(terms("OWN")).toBe(false);
    const own = mockDesign({ product: product("PHYSICAL"), offer });
    expect(check(own)).toEqual([]);
    expect(own.sections.filter((s) => s.enabled).map((s) => s.type)).not.toEqual(expect.arrayContaining(["IMAGE"]));
  });

  it("check rechaza plantillas que no son de venta (CA-14)", () => {
    const base = mockDesign({ product: product("PHYSICAL"), offer });
    expect(check({ ...base, template: "captacion" }).join(" ")).toContain("no es una plantilla de venta");
    expect(check({ ...base, template: "gracias" }).join(" ")).toContain("no es una plantilla de venta");
  });

  it("con la plantilla «gracias» permitida (paso de un embudo), la salida simulada es válida", () => {
    const input = { product: product("DIGITAL"), offer, allowedTemplates: ["gracias"], funnelStep: { kind: "THANK_YOU", step: 3, totalSteps: 3, nextKind: null } };
    const output = mockDesign(input);
    expect(output.template).toBe("gracias");
    expect(designer.check!(output, input)).toEqual([]);
  });

  it("check rechaza secciones ajenas o repetidas (CA-14)", () => {
    const base = mockDesign({ product: product("PHYSICAL"), offer });
    expect(check({ ...base, sections: [...base.sections, { type: "LEAD_FORM", enabled: false }] }).join(" ")).toContain("no pertenece");
    expect(check({ ...base, sections: [...base.sections, base.sections[0]!] }).join(" ")).toContain("repetida");
  });

  it("normalize ajusta una salida que mezcla secciones de varias plantillas y la deja válida", () => {
    const input = { product: product("PHYSICAL", "DROPSHIPPING"), offer };
    const messy: Design = {
      template: "producto-fisico",
      sections: [
        { type: "HERO", enabled: true },
        { type: "VALUE_PROPOSITION", enabled: true },
        { type: "BONUSES", enabled: true },
        { type: "VIDEO", enabled: true },
        { type: "DEMO", enabled: true },
        { type: "LEAD_FORM", enabled: true },
        { type: "HERO", enabled: false },
      ],
      design: { theme: "neon", font: "serif", width: "normal", accent: "rojo" },
      rationale: "Propuesta del modelo.",
    };
    expect(check(messy, input).length).toBeGreaterThan(0);
    const fixed = designer.normalize!(messy, input) as Design;
    expect(check(fixed, input)).toEqual([]);
    expect(fixed.sections[0]).toEqual({ type: "HERO", enabled: true });
    // Las secciones de la plantilla que eligió el modelo (producto-fisico), no las de la plantilla por defecto.
    expect(fixed.template).toBe("producto-fisico");
    expect(fixed.sections.map((s) => s.type).sort()).toEqual([...templateSectionTypes("producto-fisico")].sort());
    // VALUE_PROPOSITION es de la plantilla y venía encendida: se conserva. Las añadidas entran apagadas.
    expect(fixed.sections.find((s) => s.type === "VALUE_PROPOSITION")).toEqual({ type: "VALUE_PROPOSITION", enabled: true });
    expect(fixed.sections.filter((s) => s.type !== "HERO" && s.type !== "VALUE_PROPOSITION").every((s) => !s.enabled)).toBe(true);
    expect(fixed.design).toEqual({ theme: "premium", font: "serif", width: "normal", accent: "#4f46e5" });
    expect(fixed.rationale).toContain("Ajustado");
    // Plantilla no permitida: se usa la de por defecto del tipo de producto (venta-pas desde el diseñador v7).
    expect(designer.normalize!({ ...messy, template: "captacion" }, input)).toMatchObject({ template: "venta-pas" });
  });

  it("normalize no cambia una salida que ya es válida", () => {
    const input = { product: product("DIGITAL"), offer };
    const good = mockDesign(input);
    expect(designer.normalize!(good, input)).toEqual(good);
  });

  it("check rechaza garantía o bonos sin registrar (CA-14)", () => {
    const base = mockDesign({ product: product("DIGITAL"), offer });
    const enable = (type: string) => ({ ...base, sections: base.sections.map((s) => (s.type === type ? { ...s, enabled: true } : s)) });
    const input = { product: product("DIGITAL"), offer };
    expect(check(enable("GUARANTEE"), input).join(" ")).toContain("garantía");
    expect(check(enable("BONUSES"), input).join(" ")).toContain("bonos");
    expect(check(enable("GUARANTEE"), { ...input, offer: { ...offer, guarantee: "30 días" } })).toEqual([]);
  });

  it("check rechaza imágenes o videos activos (CA-14)", () => {
    const base = mockDesign({ product: product("PHYSICAL"), offer });
    const withMedia = { ...base, sections: base.sections.map((s) => (s.type === "IMAGE" || s.type === "VIDEO" ? { ...s, enabled: true } : s)) };
    expect(withMedia.sections.some((s) => s.type === "IMAGE" || s.type === "VIDEO")).toBe(true);
    expect(check(withMedia).join(" ")).toContain("No actives la imagen ni el video");
  });

  it("check rechaza temas, fuentes o colores fuera de la lista (CA-14)", () => {
    const base = mockDesign({ product: product("PHYSICAL"), offer });
    expect(check({ ...base, design: { ...base.design, theme: "neon" } }).join(" ")).toContain("fuera de las listas");
    expect(check({ ...base, design: { ...base.design, font: "comic" } }).join(" ")).toContain("fuera de las listas");
    expect(check({ ...base, design: { ...base.design, accent: "red" } }).join(" ")).toContain("fuera de las listas");
  });

  it("el revisor simulado señala garantías, testimonios y descuentos no registrados y nada más (CA-15)", async () => {
    const section = (type: string, body: string) => ({ type, title: null, body, items: [], ctaLabel: null });
    const input = {
      product: { name: "Producto", type: "DIGITAL", price: "180000", currency: "COP" },
      offer,
      sections: [
        section("HERO", "Garantía de satisfacción total."),
        section("BENEFITS", "Lee el testimonio de nuestros alumnos."),
        section("PRICING", "Hoy con 20% de descuento: 180.000 COP."),
        section("FAQ", "Lecciones cortas y prácticas."),
      ],
    };
    const { warnings } = reviewer.mock(input) as { warnings: { sectionType: string; excerpt: string; reason: string }[] };
    expect(warnings.map((w) => w.sectionType).sort()).toEqual(["BENEFITS", "HERO", "PRICING"]);
    expect(warnings.find((w) => w.sectionType === "HERO")!.excerpt).toBe("Garantía de satisfacción total.");
    expect(reviewer.check!({ warnings }, input)).toEqual([]);
    expect(reviewer.check!({ warnings: [{ sectionType: "CTA", excerpt: "x", reason: "y" }] }, input)).toHaveLength(1);

    const ctx = await createTestTenant();
    const run = await runAgent(ctx, "claims-reviewer", { ...input, sections: [section("FAQ", "Lecciones cortas y prácticas.")] });
    expect(run).toMatchObject({ status: "SUCCEEDED", simulated: true, output: { warnings: [] } });
  });
});

describe("buscador de productos (product-scout)", () => {
  const healthItem = mockCatalogItems().find((i) => i.externalId === "sim-005")!;
  const input: ProductScoutInput = productScout.inputSchema.parse({
    candidate: {
      name: healthItem.name,
      description: healthItem.description,
      category: healthItem.category,
      supplierName: healthItem.supplierName,
      imageCount: 0,
      currency: "COP",
      supplierCost: "20000.00",
      suggestedPrice: "79900.00",
      stock: 120,
    },
    computed: { unitMargin: "-5000.00", marginRatioPct: "-6.3", marginPoints: 0, stockPoints: 10, marginNegative: true, missing: ["demanda"] },
    assumptions: { shippingCost: { value: "50000.00", label: "supuesto" }, returnRatePct: { value: "20.00", label: "supuesto" }, returnCost: { value: "74500.00", label: "supuesto" } },
  });

  it("CA-18: está registrado y su mock es válido y detecta el riesgo de salud del ítem simulado", () => {
    expect(AGENTS["product-scout"]).toBe(productScout);
    expect(productScout).toMatchObject({ allowedActions: ["content.draft"], requiresApproval: false });
    const output = productScout.outputSchema.parse(productScout.mock(input));
    expect(output.risks.some((r) => r.kind === "SALUD_INVIMA" && r.severity === "ALTA")).toBe(true);
    expect(output.summary).toContain("(análisis simulado)");
    expect(productScout.check!(output, input)).toEqual([]);
  });

  it("CA-19: normalize sustituye el total y la clasificación del modelo y recorta los puntos", () => {
    const fromModel = {
      pas: { points: 35, problem: "Dolor de espalda al trabajar sentado.", justification: "Problema claro." },
      demo: { points: 40, justification: "Se ve en video." },
      risks: [],
      summary: "Buen candidato.",
      missingData: ["fotos reales"],
      score: { total: 100, verdict: "GANADOR" as const, breakdown: [] },
    };
    const normalized = productScout.normalize!(fromModel, input);
    expect(normalized.pas.points).toBe(20);
    expect(normalized.demo.points).toBe(15);
    // Margen negativo calculado por el código: DESCARTAR aunque el modelo diga GANADOR con 100.
    expect(normalized.score).toMatchObject({ verdict: "DESCARTAR" });
    expect(normalized.score!.total).toBe(0 + 10 + 0 + 20 + 15 + 15);
    expect(normalized.missingData).toEqual(["demanda", "fotos reales"]);
  });

  it("CA-20: check rechaza ventas o tendencias inventadas, pero no la evidencia de un riesgo ni cifras de la entrada", () => {
    const ok = productScout.mock(input);
    expect(productScout.check!({ ...ok, summary: "Se vendieron 5.000 unidades el mes pasado." }, input).length).toBeGreaterThan(0);
    expect(productScout.check!({ ...ok, summary: "Es viral en redes." }, input).length).toBeGreaterThan(0);
    expect(productScout.check!({ ...ok, summary: "Convierte al 12 % de clientes." }, input).length).toBeGreaterThan(0);
    expect(productScout.check!({ ...ok, demo: { points: 10, justification: "Elimina el dolor en minutos." } }, input).length).toBeGreaterThan(0);
    // La evidencia de un riesgo puede citar lo que promete el proveedor.
    expect(productScout.check!({ ...ok, risks: [{ kind: "SALUD_INVIMA", severity: "ALTA", evidence: "Promete que elimina el dolor y es viral." }] }, input)).toEqual([]);
    // Una cifra que estaba en la entrada (stock 120) no se marca; tampoco «sin datos de tendencia» ni «el proveedor promete que cura».
    expect(productScout.check!({ ...ok, summary: "Hay 120 unidades en stock. Sin datos de tendencia. El proveedor promete que cura." }, input)).toEqual([]);
  });

  it("con el proveedor simulado, runAgent devuelve la puntuación del código", async () => {
    const ctx = await createTestTenant();
    const run = await runAgent(ctx, "product-scout", input);
    expect(run.status).toBe("SUCCEEDED");
    expect(run.simulated).toBe(true);
    expect(run.output?.score?.verdict).toBe("DESCARTAR");
  });
});
