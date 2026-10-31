import "server-only";
import type { AgentRunStatus, Prisma } from "@/generated/prisma/client";
import { dec, Decimal } from "@/lib/money";
import { aggregateCosts, computeCost, maxOutputTokensWithin, type CostResult, type PricingRate } from "@/server/ai/cost";
import { evaluateBudget } from "@/server/ai/limits";
import { getProvider, isFreeProvider, selectProvider } from "@/server/ai/registry";
import { AiProviderError, estimateTokens, type AiProvider } from "@/server/ai/types";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { parseInput, PolicyError } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { dataBlock, SAFETY_RULES } from "./guards";
import { getAgent, type AGENTS, type ModelAgentKey } from "./registry";
import type { AgentDefinition } from "./types";

/** Profundidad máxima: 0 = ejecución directa, 1 = paso de un flujo del coordinador. */
export const MAX_AGENT_DEPTH = 1;

type Output<K extends ModelAgentKey> = (typeof AGENTS)[K] extends AgentDefinition<unknown, infer O> ? O : never;

export interface RunnerDeps {
  env?: Record<string, string | undefined>;
  /** Sustituye al proveedor seleccionado (pruebas). */
  provider?: AiProvider;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

export interface RunAgentOptions {
  parentRunId?: string;
  depth?: number;
  deps?: RunnerDeps;
}

export interface AgentRunResult<O> {
  runId: string;
  status: AgentRunStatus;
  output: O | null;
  simulated: boolean;
  error: string | null;
  violations: string[];
  costUsd: string | null;
  costStatus: CostResult["costStatus"];
  /** El consumo mensual superó el umbral de alerta configurado. */
  budgetAlert: boolean;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Instrucciones efectivas: la versión activa de la organización más las reglas de seguridad fijas. */
export function buildSystemPrompt(promptText: string): string {
  return `${promptText.trim()}\n\n${SAFETY_RULES}`;
}

const CODE_PROMPT_NOTES = "Versión inicial incluida en el código.";
const AUTO_UPGRADE_NOTES = "Actualización automática a las instrucciones del código";

/** Una versión activa se actualiza sola solo si la creó el sistema a partir del código; las editadas por personas no se tocan. */
function isAutoUpgradable(active: { createdById: string | null; notes: string | null; version: number; systemPrompt: string }, definition: AgentDefinition<unknown, unknown>) {
  const fromCode = active.createdById === null && (active.notes === CODE_PROMPT_NOTES || (active.notes ?? "").startsWith(AUTO_UPGRADE_NOTES));
  return fromCode && active.version < definition.promptVersion && active.systemPrompt.trim() !== definition.systemPrompt.trim();
}

/**
 * Garantiza que exista una versión activa de las instrucciones (la del código si no hay ninguna).
 * Si la activa procede de una versión anterior del código, se sustituye por la actual conservando el historial.
 */
export async function ensurePromptVersion(organizationId: string, definition: AgentDefinition<unknown, unknown>) {
  const active = await db.agentPromptVersion.findFirst({
    where: { organizationId, agentKey: definition.key, isActive: true },
    orderBy: { version: "desc" },
  });
  if (active && !isAutoUpgradable(active, definition)) return active;
  if (active) {
    try {
      return await db.$transaction(async (tx) => {
        const latest = await tx.agentPromptVersion.findFirst({ where: { organizationId, agentKey: definition.key }, orderBy: { version: "desc" }, select: { version: true } });
        await tx.agentPromptVersion.updateMany({ where: { organizationId, agentKey: definition.key, isActive: true }, data: { isActive: false } });
        return tx.agentPromptVersion.create({
          data: {
            organizationId, agentKey: definition.key, version: Math.max(definition.promptVersion, (latest?.version ?? 0) + 1),
            systemPrompt: definition.systemPrompt, isActive: true, notes: `${AUTO_UPGRADE_NOTES} (v${definition.promptVersion}).`,
          },
        });
      });
    } catch {
      // Otra ejecución simultánea hizo la actualización: se usa la versión activa que dejó.
      return db.agentPromptVersion.findFirstOrThrow({ where: { organizationId, agentKey: definition.key, isActive: true }, orderBy: { version: "desc" } });
    }
  }
  return db.agentPromptVersion.upsert({
    where: { organizationId_agentKey_version: { organizationId, agentKey: definition.key, version: definition.promptVersion } },
    create: { organizationId, agentKey: definition.key, version: definition.promptVersion, systemPrompt: definition.systemPrompt, isActive: true, notes: CODE_PROMPT_NOTES },
    update: { isActive: true },
  });
}

/**
 * Ejecuta un agente con todas las salvaguardas: permisos, profundidad, presupuesto mensual,
 * límite por usuario, tarifa obligatoria para proveedores de pago, coste máximo por ejecución
 * (limitando max_tokens), tiempo máximo, reintentos acotados, validación de salida y reglas de negocio.
 * Cada intento queda en AiUsage y la ejecución en AgentRun y en la auditoría.
 */
export async function runAgent<K extends ModelAgentKey>(
  ctx: TenantContext,
  key: K,
  rawInput: unknown,
  options: RunAgentOptions = {},
): Promise<AgentRunResult<Output<K>>> {
  assertCan(ctx, "ai:run");
  const depth = options.depth ?? 0;
  if (depth > MAX_AGENT_DEPTH) throw new PolicyError("Se superó la profundidad máxima de ejecución de agentes.");

  const definition = getAgent(key);
  const input = parseInput(definition.inputSchema, rawInput);
  const deps = options.deps ?? {};
  const now = deps.now?.() ?? new Date();
  const sleep = deps.sleep ?? defaultSleep;

  const selection = selectProvider(deps.env);
  const provider = deps.provider ?? getProvider(selection.provider, deps.env);
  const free = isFreeProvider(selection.provider);
  const simulated = selection.provider === "mock";

  const promptVersion = await ensurePromptVersion(ctx.organizationId, definition);
  const system = buildSystemPrompt(promptVersion.systemPrompt);
  const userMessage = dataBlock(input);
  const estimatedInputTokens = estimateTokens(system + userMessage);

  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [org, monthUsage, userRunsLastHour] = await Promise.all([
    db.organization.findUniqueOrThrow({
      where: { id: ctx.organizationId },
      select: { aiMonthlyBudgetUsd: true, aiMaxCostPerRunUsd: true, aiRunsPerUserPerHour: true, aiAlertThresholdPct: true },
    }),
    db.aiUsage.aggregate({ where: { organizationId: ctx.organizationId, createdAt: { gte: monthStart } }, _sum: { costUsd: true } }),
    ctx.userId && depth === 0
      ? db.agentRun.count({
          where: { organizationId: ctx.organizationId, triggeredById: ctx.userId, depth: 0, startedAt: { gte: new Date(now.getTime() - 3_600_000) } },
        })
      : Promise.resolve(0),
  ]);
  const monthSpent = dec(monthUsage._sum.costUsd);
  const budget = evaluateBudget({
    monthSpentUsd: monthSpent,
    monthlyBudgetUsd: org.aiMonthlyBudgetUsd,
    userRunsLastHour,
    runsPerUserPerHour: org.aiRunsPerUserPerHour,
    alertThresholdPct: org.aiAlertThresholdPct,
    freeProvider: free,
  });

  const run = await db.agentRun.create({
    data: {
      organizationId: ctx.organizationId,
      agentKey: key,
      promptVersionId: promptVersion.id,
      status: "RUNNING",
      triggeredByType: ctx.actorType,
      triggeredById: ctx.userId,
      parentRunId: options.parentRunId ?? null,
      depth,
      input: input as Prisma.InputJsonValue,
      simulated,
      provider: selection.provider,
      model: selection.model,
      correlationId: ctx.correlationId,
      startedAt: now,
    },
  });

  const costs: CostResult[] = [];
  let inputTokens = 0;
  let outputTokens = 0;
  let steps = 0;

  const finish = async (status: AgentRunStatus, extra: { output?: unknown; error?: string | null; violations?: string[]; model?: string } = {}) => {
    const total = aggregateCosts(costs, free);
    const finishedAt = new Date();
    await db.$transaction(async (tx) => {
      await tx.agentRun.update({
        where: { id: run.id },
        data: {
          status,
          output: extra.output === undefined ? undefined : (extra.output as Prisma.InputJsonValue),
          error: extra.error ?? null,
          model: extra.model,
          steps,
          inputTokens,
          outputTokens,
          costUsd: total.costUsd,
          costStatus: total.costStatus,
          finishedAt,
          durationMs: finishedAt.getTime() - now.getTime(),
        },
      });
      await audit(ctx, {
        action: "agent.run",
        entityType: "AgentRun",
        entityId: run.id,
        riskLevel: 1,
        metadata: { agentKey: key, status, simulated, provider: selection.provider, costStatus: total.costStatus, violations: extra.violations ?? [] },
      }, tx);
    });
    return {
      runId: run.id,
      status,
      output: (extra.output ?? null) as Output<K> | null,
      simulated,
      error: extra.error ?? null,
      violations: extra.violations ?? [],
      costUsd: total.costUsd,
      costStatus: total.costStatus,
      budgetAlert: budget.alert,
    };
  };

  if (!budget.allowed) return finish("BUDGET_EXCEEDED", { error: budget.reason });

  let pricing: PricingRate | null = null;
  let runCap: Decimal | null = null;
  if (!free) {
    pricing = await findPricing(ctx.organizationId, selection.provider, selection.model);
    if (!pricing) {
      return finish("REJECTED_POLICY", {
        error: `No hay tarifa registrada para ${selection.provider}/${selection.model}. Regístrala en Administración con su fecha de verificación antes de usar un proveedor de pago.`,
      });
    }
    const remainingMonth = dec(org.aiMonthlyBudgetUsd).minus(monthSpent);
    runCap = Decimal.min(dec(org.aiMaxCostPerRunUsd), remainingMonth);
  }

  let lastError: AiProviderError | null = null;
  try {
    for (let attempt = 1; attempt <= definition.limits.maxAttempts; attempt++) {
      let maxOutputTokens = definition.limits.maxOutputTokens;
      if (pricing && runCap) {
        const spentOnRun = costs.reduce((acc, c) => acc.plus(dec(c.costUsd)), dec(0));
        maxOutputTokens = Math.min(maxOutputTokens, maxOutputTokensWithin(pricing, estimatedInputTokens, runCap.minus(spentOnRun)));
        if (maxOutputTokens < definition.limits.minOutputTokens) {
          return finish("BUDGET_EXCEEDED", { error: "El presupuesto por ejecución no alcanza para una respuesta útil. Revisa los límites de IA en Administración." });
        }
      }

      steps = attempt;
      const startedAt = Date.now();
      try {
        const result = await provider.generate({
          model: selection.model,
          system,
          messages: [{ role: "user", content: userMessage }],
          schema: definition.outputSchema,
          maxOutputTokens,
          timeoutMs: definition.limits.timeoutMs,
          mock: () => definition.mock(input),
        });
        // Con fallback de servidor el modelo efectivo puede ser otro: se busca su propia tarifa.
        const effectivePricing = result.model === selection.model ? pricing : await findPricing(ctx.organizationId, selection.provider, result.model);
        const cost = computeCost({ pricing: effectivePricing, inputTokens: result.inputTokens, outputTokens: result.outputTokens, tokensEstimated: result.tokensEstimated, free });
        costs.push(cost);
        inputTokens += result.inputTokens;
        outputTokens += result.outputTokens;
        await recordUsage(ctx, run.id, key, { provider: selection.provider, model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens, tokensEstimated: result.tokensEstimated, cost, latencyMs: Date.now() - startedAt, success: true, attempt });

        const output = definition.normalize ? definition.normalize(result.output, input) : result.output;
        const violations = definition.check?.(output, input) ?? [];
        if (violations.length > 0) {
          return finish("REJECTED_POLICY", { output, error: `La salida incumple reglas de negocio y no se aplicará: ${violations.join(" ")}`, violations, model: result.model });
        }
        return finish("SUCCEEDED", { output, model: result.model });
      } catch (error) {
        const err = error instanceof AiProviderError ? error : new AiProviderError("UNAVAILABLE", "Error inesperado del proveedor de IA.");
        const cost: CostResult = err.usage
          ? computeCost({ pricing, ...err.usage, tokensEstimated: false, free })
          : err.code === "TIMEOUT" && !free
            ? { costUsd: null, costStatus: "UNKNOWN" } // el proveedor pudo facturar una respuesta que no llegó
            : { costUsd: "0.000000", costStatus: free ? "FREE" : "CALCULATED" };
        costs.push(cost);
        inputTokens += err.usage?.inputTokens ?? 0;
        outputTokens += err.usage?.outputTokens ?? 0;
        await recordUsage(ctx, run.id, key, { provider: selection.provider, model: selection.model, inputTokens: err.usage?.inputTokens ?? 0, outputTokens: err.usage?.outputTokens ?? 0, tokensEstimated: false, cost, latencyMs: Date.now() - startedAt, success: false, errorCode: err.code, attempt });
        lastError = err;
        if (!err.retryable) break;
        if (attempt < definition.limits.maxAttempts) await sleep(500 * 2 ** (attempt - 1));
      }
    }
  } catch (error) {
    // Fallo interno (p. ej. base de datos): la ejecución no queda en estado RUNNING.
    await finish("FAILED", { error: "Error interno durante la ejecución." }).catch(() => undefined);
    throw error;
  }

  return finish(lastError?.code === "TIMEOUT" ? "TIMED_OUT" : "FAILED", { error: lastError?.message ?? "La ejecución falló." });
}

async function findPricing(organizationId: string, provider: string, model: string): Promise<PricingRate | null> {
  return db.modelPricing.findUnique({
    where: { organizationId_provider_model: { organizationId, provider, model } },
    select: { inputPerMillionUsd: true, outputPerMillionUsd: true },
  });
}

async function recordUsage(
  ctx: TenantContext,
  agentRunId: string,
  module: string,
  u: { provider: string; model: string; inputTokens: number; outputTokens: number; tokensEstimated: boolean; cost: CostResult; latencyMs: number; success: boolean; errorCode?: string; attempt: number },
) {
  await db.aiUsage.create({
    data: {
      organizationId: ctx.organizationId,
      agentRunId,
      userId: ctx.userId,
      module: `agent:${module}`,
      provider: u.provider,
      model: u.model,
      inputTokens: u.inputTokens,
      outputTokens: u.outputTokens,
      tokensEstimated: u.tokensEstimated,
      costUsd: u.cost.costUsd,
      costStatus: u.cost.costStatus,
      latencyMs: u.latencyMs,
      success: u.success,
      errorCode: u.errorCode ?? null,
      attempt: u.attempt,
    },
  });
}
