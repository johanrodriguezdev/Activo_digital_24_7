import "server-only";
import type { AgentRunStatus, Prisma } from "@/generated/prisma/client";
import { dec, Decimal } from "@/lib/money";
import { aggregateCosts, computeCost, maxOutputTokensWithin, type CostResult, type PricingRate } from "@/server/ai/cost";
import { evaluateBudget } from "@/server/ai/limits";
import { getProvider, isFreeProvider } from "@/server/ai/registry";
import { canFallback, isInstantRejection, loadRoutePlan, routeLabel, type RouteCandidate, type TextTaskClass } from "@/server/ai/router";
import { AiProviderError, estimateTokens, type AiMessage, type AiProvider, type ProviderId } from "@/server/ai/types";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { parseInput, PolicyError } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { dataBlock, SAFETY_RULES } from "./guards";
import { getAgent, type AGENTS, type ModelAgentKey } from "./registry";
import { AGENT_TASK_CLASS } from "./task-class";
import type { AgentDefinition } from "./types";

/** Profundidad máxima: 0 = ejecución directa, 1 = paso de un flujo del coordinador. */
export const MAX_AGENT_DEPTH = 1;

type Output<K extends ModelAgentKey> = (typeof AGENTS)[K] extends AgentDefinition<unknown, infer O> ? O : never;

export interface RunnerDeps {
  env?: Record<string, string | undefined>;
  /** Sustituye al proveedor seleccionado (pruebas). */
  provider?: AiProvider;
  /** Sustituye la creación de cada proveedor del plan (pruebas del respaldo). */
  getProvider?: (id: ProviderId) => AiProvider;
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

/** Mensaje para que el modelo rehaga una salida rechazada. La nueva salida pasa por la misma validación. */
function correctionMessages(text: string, violations: string[]): AiMessage[] {
  return [
    { role: "assistant", content: text },
    {
      role: "user",
      content: `Tu respuesta no se puede usar porque incumple estas reglas:\n${violations.map((v) => `- ${v}`).join("\n")}\nDevuelve la respuesta completa corregida, en el mismo formato. Quita o reformula lo que incumple, incluso si lo mencionabas para decir que falta. No añadas datos nuevos.`,
    },
  ];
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

  const taskClass = AGENT_TASK_CLASS[key];
  const plan = await loadRoutePlan(ctx.organizationId, taskClass, deps.env);
  const providerFor = (id: ProviderId) => deps.provider ?? deps.getProvider?.(id) ?? getProvider(id, deps.env);
  const primary = plan.candidates[0] ?? plan.skipped[0];
  // El presupuesto mensual solo se omite si ningún candidato tiene coste.
  const free = plan.candidates.length > 0 && plan.candidates.every((c) => isFreeProvider(c.provider));
  const simulated = primary.provider === "mock";

  const promptVersion = await ensurePromptVersion(ctx.organizationId, definition);
  const system = buildSystemPrompt(promptVersion.systemPrompt);
  const userMessage = dataBlock(input);
  const estimatedInputTokens = estimateTokens(system + userMessage);

  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [org, monthUsage, monthMedia, workflowRuns, workflowMedia, userRunsLastHour] = await Promise.all([
    db.organization.findUniqueOrThrow({
      where: { id: ctx.organizationId },
      select: { aiMonthlyBudgetUsd: true, aiMaxCostPerRunUsd: true, aiRunsPerUserPerHour: true, aiAlertThresholdPct: true },
    }),
    db.aiUsage.aggregate({ where: { organizationId: ctx.organizationId, createdAt: { gte: monthStart } }, _sum: { costUsd: true } }),
    db.mediaAsset.aggregate({ where: { organizationId: ctx.organizationId, createdAt: { gte: monthStart } }, _sum: { costUsd: true } }),
    ctx.spend ? db.agentRun.aggregate({ where: { workflowStep: { workflowId: ctx.spend.workflowId } }, _sum: { costUsd: true } }) : null,
    ctx.spend ? db.mediaAsset.aggregate({ where: { workflowId: ctx.spend.workflowId }, _sum: { costUsd: true } }) : null,
    ctx.userId && depth === 0
      ? db.agentRun.count({
          where: { organizationId: ctx.organizationId, triggeredById: ctx.userId, depth: 0, startedAt: { gte: new Date(now.getTime() - 3_600_000) } },
        })
      : Promise.resolve(0),
  ]);
  const monthSpent = dec(monthUsage._sum.costUsd).plus(dec(monthMedia._sum.costUsd));
  /** Lo que queda del tope que la persona fijó para este lanzamiento. */
  const workflowLeft = ctx.spend ? dec(ctx.spend.budgetUsd).minus(dec(workflowRuns?._sum.costUsd)).minus(dec(workflowMedia?._sum.costUsd)) : null;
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
      workflowStepId: ctx.spend?.stepId ?? null,
      depth,
      input: input as Prisma.InputJsonValue,
      simulated,
      provider: primary.provider,
      model: primary.model,
      correlationId: ctx.correlationId,
      startedAt: now,
    },
  });

  const costs: CostResult[] = [];
  let inputTokens = 0;
  let outputTokens = 0;
  let steps = 0;

  const finish = async (status: AgentRunStatus, extra: { output?: unknown; error?: string | null; violations?: string[]; route?: RouteCandidate; model?: string } = {}) => {
    const total = aggregateCosts(costs, free);
    const finishedAt = new Date();
    await db.$transaction(async (tx) => {
      await tx.agentRun.update({
        where: { id: run.id },
        data: {
          status,
          output: extra.output === undefined ? undefined : (extra.output as Prisma.InputJsonValue),
          error: extra.error ?? null,
          provider: extra.route?.provider,
          model: extra.model ?? extra.route?.model,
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
        metadata: { agentKey: key, status, simulated, provider: extra.route?.provider ?? primary.provider, costStatus: total.costStatus, violations: extra.violations ?? [] },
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
  if (workflowLeft && !free && workflowLeft.lte(0)) return finish("BUDGET_EXCEEDED", { error: `Se alcanzó el tope de ${ctx.spend!.budgetUsd} USD de este lanzamiento. Súbelo para continuar.` });

  if (plan.candidates.length === 0) {
    return finish("REJECTED_POLICY", {
      error: `Ninguna ruta de modelos se puede usar: ${plan.skipped.map((s) => `${routeLabel(s)} (${s.reason})`).join(" ")} Revísalas en Administración › Modelos de IA.`,
    });
  }

  // Cada proveedor de pago necesita su propia tarifa; los que no la tienen no se llaman.
  const routes: { candidate: RouteCandidate; free: boolean; pricing: PricingRate | null }[] = [];
  for (const candidate of plan.candidates) {
    const routeFree = isFreeProvider(candidate.provider);
    const pricing = routeFree ? null : await findPricing(ctx.organizationId, candidate.provider, candidate.model);
    if (routeFree || pricing) routes.push({ candidate, free: routeFree, pricing });
  }
  if (routes.length === 0) {
    return finish("REJECTED_POLICY", {
      error: `No hay tarifa registrada para ${plan.candidates.map(routeLabel).join(", ")}. Regístrala en Administración con su fecha de verificación antes de usar un proveedor de pago.`,
    });
  }
  const runCap = Decimal.min(dec(org.aiMaxCostPerRunUsd), dec(org.aiMonthlyBudgetUsd).minus(monthSpent), ...(workflowLeft ? [workflowLeft] : []));

  let lastError: AiProviderError | null = null;
  let index = 0;
  let fallbackFrom: string | null = null;
  let lastRoute = routes[0].candidate;
  // Los intentos se reparten entre las rutas: el tiempo máximo del agente no crece al añadir respaldos.
  let countedAttempts = 0;
  // `output` solo existe si la salida cumplía el esquema pero no las reglas de negocio.
  let rejected: { text: string; violations: string[]; output?: unknown } | null = null;
  const rejectedError = (violations: string[]) => `La salida incumple reglas de negocio y no se aplicará: ${violations.join(" ")}`;
  try {
    while (countedAttempts < definition.limits.maxAttempts) {
      const { candidate, free: routeFree, pricing } = routes[index];
      lastRoute = candidate;
      const messages: AiMessage[] = [{ role: "user", content: userMessage }, ...(rejected ? correctionMessages(rejected.text, rejected.violations) : [])];
      const promptTokens = estimatedInputTokens + (rejected ? estimateTokens(messages.slice(1).map((m) => m.content).join("")) : 0);
      let maxOutputTokens = definition.limits.maxOutputTokens;
      if (pricing) {
        const spentOnRun = costs.reduce((acc, c) => acc.plus(dec(c.costUsd)), dec(0));
        maxOutputTokens = Math.min(maxOutputTokens, maxOutputTokensWithin(pricing, promptTokens, runCap.minus(spentOnRun)));
        if (maxOutputTokens < definition.limits.minOutputTokens) {
          // Sin presupuesto para corregir: se informa el rechazo original.
          if (rejected?.output !== undefined) return finish("REJECTED_POLICY", { output: rejected.output, violations: rejected.violations, route: candidate, error: rejectedError(rejected.violations) });
          if (lastError) break;
          return finish("BUDGET_EXCEEDED", { route: candidate, error: "El presupuesto por ejecución no alcanza para una respuesta útil. Revisa los límites de IA en Administración." });
        }
      }

      steps += 1;
      const startedAt = Date.now();
      const usageBase = { provider: candidate.provider, taskClass, fallbackFrom, attempt: steps };
      try {
        const result = await providerFor(candidate.provider).generate({
          model: candidate.model,
          system,
          messages,
          schema: definition.outputSchema,
          maxOutputTokens,
          timeoutMs: definition.limits.timeoutMs,
          mock: () => definition.mock(input),
        });
        // Con fallback de servidor el modelo efectivo puede ser otro: se busca su propia tarifa.
        const effectivePricing = result.model === candidate.model ? pricing : await findPricing(ctx.organizationId, candidate.provider, result.model);
        const cost = computeCost({ pricing: effectivePricing, inputTokens: result.inputTokens, outputTokens: result.outputTokens, tokensEstimated: result.tokensEstimated, free: routeFree });
        costs.push(cost);
        inputTokens += result.inputTokens;
        outputTokens += result.outputTokens;
        await recordUsage(ctx, run.id, key, { ...usageBase, model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens, tokensEstimated: result.tokensEstimated, cost, latencyMs: Date.now() - startedAt, success: true });

        const output = definition.normalize ? definition.normalize(result.output, input) : result.output;
        const violations = definition.check?.(output, input) ?? [];
        if (violations.length > 0) {
          countedAttempts += 1;
          if (!result.simulated && countedAttempts < definition.limits.maxAttempts) {
            rejected = { text: JSON.stringify(output), violations, output };
            continue;
          }
          return finish("REJECTED_POLICY", { output, error: rejectedError(violations), violations, route: candidate, model: result.model });
        }
        return finish("SUCCEEDED", { output, route: candidate, model: result.model });
      } catch (error) {
        const err = error instanceof AiProviderError ? error : new AiProviderError("UNAVAILABLE", "Error inesperado del proveedor de IA.");
        const cost: CostResult = err.usage
          ? computeCost({ pricing, ...err.usage, tokensEstimated: false, free: routeFree })
          : err.code === "TIMEOUT" && !routeFree
            ? { costUsd: null, costStatus: "UNKNOWN" } // el proveedor pudo facturar una respuesta que no llegó
            : { costUsd: "0.000000", costStatus: routeFree ? "FREE" : "CALCULATED" };
        costs.push(cost);
        inputTokens += err.usage?.inputTokens ?? 0;
        outputTokens += err.usage?.outputTokens ?? 0;
        await recordUsage(ctx, run.id, key, { ...usageBase, model: candidate.model, inputTokens: err.usage?.inputTokens ?? 0, outputTokens: err.usage?.outputTokens ?? 0, tokensEstimated: false, cost, latencyMs: Date.now() - startedAt, success: false, errorCode: err.code });
        lastError = err;
        if (canFallback(err.code) && index + 1 < routes.length) {
          if (!isInstantRejection(err.code)) countedAttempts += 1;
          fallbackFrom = routeLabel(candidate);
          index += 1;
          continue;
        }
        countedAttempts += 1;
        if (err.invalid && !rejected) {
          rejected = { text: err.invalid.text, violations: err.invalid.problems };
          continue;
        }
        if (!err.retryable) break;
        if (countedAttempts < definition.limits.maxAttempts) await sleep(500 * 2 ** (countedAttempts - 1));
      }
    }
  } catch (error) {
    // Fallo interno (p. ej. base de datos): la ejecución no queda en estado RUNNING.
    await finish("FAILED", { error: "Error interno durante la ejecución." }).catch(() => undefined);
    throw error;
  }

  return finish(lastError?.code === "TIMEOUT" ? "TIMED_OUT" : "FAILED", { route: lastRoute, error: lastError?.message ?? "La ejecución falló." });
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
  u: { provider: string; model: string; taskClass: TextTaskClass; fallbackFrom: string | null; inputTokens: number; outputTokens: number; tokensEstimated: boolean; cost: CostResult; latencyMs: number; success: boolean; errorCode?: string; attempt: number },
) {
  await db.aiUsage.create({
    data: {
      organizationId: ctx.organizationId,
      agentRunId,
      userId: ctx.userId,
      module: `agent:${module}`,
      provider: u.provider,
      model: u.model,
      taskClass: u.taskClass,
      fallbackFrom: u.fallbackFrom,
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
