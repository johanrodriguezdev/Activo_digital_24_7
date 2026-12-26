import "server-only";
import { getModelRouting } from "@/server/modules/admin/model-routes";
import { z } from "zod";
import type { AgentRunStatus } from "@/generated/prisma/enums";
import { AgentRunStatus as AgentRunStatusEnum } from "@/generated/prisma/enums";
import { dec } from "@/lib/money";
import { evaluateBudget } from "@/server/ai/limits";
import { isFreeProvider, selectProvider } from "@/server/ai/registry";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { NotFoundError, parseInput, PolicyError } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { getAgent, isModelAgentKey } from "./registry";
import { ensurePromptVersion } from "./runner";

export async function listRuns(ctx: TenantContext, filters: { agentKey?: string; status?: string } = {}) {
  assertCan(ctx, "data:read");
  const status = AgentRunStatusEnum[filters.status as AgentRunStatus] as AgentRunStatus | undefined;
  return db.agentRun.findMany({
    where: { organizationId: ctx.organizationId, agentKey: filters.agentKey || undefined, status },
    orderBy: { startedAt: "desc" },
    take: 100,
    select: {
      id: true, agentKey: true, status: true, simulated: true, provider: true, model: true, depth: true, parentRunId: true,
      costUsd: true, costStatus: true, inputTokens: true, outputTokens: true, startedAt: true, durationMs: true, triggeredByType: true,
    },
  });
}

export async function getRun(ctx: TenantContext, id: string) {
  assertCan(ctx, "data:read");
  const run = await db.agentRun.findFirst({
    where: { id, organizationId: ctx.organizationId },
    include: {
      usages: { orderBy: { createdAt: "asc" } },
      promptVersion: { select: { id: true, version: true } },
      childRuns: { orderBy: { startedAt: "asc" }, select: { id: true, agentKey: true, status: true, costUsd: true, costStatus: true } },
    },
  });
  if (!run) throw new NotFoundError("La ejecución");
  return run;
}

export type AgentRunDetail = Awaited<ReturnType<typeof getRun>>;

export async function listPromptVersions(ctx: TenantContext, agentKey: string) {
  assertCan(ctx, "data:read");
  if (!isModelAgentKey(agentKey)) throw new NotFoundError("El agente");
  await ensurePromptVersion(ctx.organizationId, getAgent(agentKey));
  return db.agentPromptVersion.findMany({
    where: { organizationId: ctx.organizationId, agentKey },
    orderBy: { version: "desc" },
  });
}

export const promptVersionInputSchema = z.object({
  systemPrompt: z.string().trim().min(20, { error: "Las instrucciones deben tener al menos 20 caracteres." }).max(12000),
  notes: z.string().trim().max(500).optional().transform((v) => v || null),
});

/** Crea una versión nueva (inactiva). Las reglas de seguridad se añaden siempre en el ejecutor, no son editables. */
export async function createPromptVersion(ctx: TenantContext, agentKey: string, raw: unknown) {
  assertCan(ctx, "settings:manage");
  if (!isModelAgentKey(agentKey)) throw new NotFoundError("El agente");
  const input = parseInput(promptVersionInputSchema, raw);
  await ensurePromptVersion(ctx.organizationId, getAgent(agentKey));
  return db.$transaction(async (tx) => {
    const last = await tx.agentPromptVersion.findFirst({ where: { organizationId: ctx.organizationId, agentKey }, orderBy: { version: "desc" }, select: { version: true } });
    const created = await tx.agentPromptVersion.create({
      data: { organizationId: ctx.organizationId, agentKey, version: (last?.version ?? 0) + 1, systemPrompt: input.systemPrompt, notes: input.notes, createdById: ctx.userId, isActive: false },
    });
    await audit(ctx, { action: "agent.prompt.create", entityType: "AgentPromptVersion", entityId: created.id, riskLevel: 2, metadata: { agentKey, version: created.version } }, tx);
    return created;
  });
}

/** Instrucciones incluidas en el código para un agente, y si la organización ya tiene una versión con ese texto. */
export function codePromptVersion(agentKey: string, stored: { systemPrompt: string }[]) {
  if (!isModelAgentKey(agentKey)) return null;
  const definition = getAgent(agentKey);
  return { version: definition.promptVersion, systemPrompt: definition.systemPrompt, imported: stored.some((v) => v.systemPrompt.trim() === definition.systemPrompt.trim()) };
}

/**
 * Copia como versión nueva (inactiva) las instrucciones del código, para que las organizaciones creadas
 * antes de una mejora puedan revisarla y activarla. No cambia la versión activa.
 */
export async function importCodePromptVersion(ctx: TenantContext, agentKey: string) {
  assertCan(ctx, "settings:manage");
  if (!isModelAgentKey(agentKey)) throw new NotFoundError("El agente");
  const definition = getAgent(agentKey);
  await ensurePromptVersion(ctx.organizationId, definition);
  return db.$transaction(async (tx) => {
    const stored = await tx.agentPromptVersion.findMany({ where: { organizationId: ctx.organizationId, agentKey }, select: { version: true, systemPrompt: true }, orderBy: { version: "desc" } });
    if (codePromptVersion(agentKey, stored)?.imported) throw new PolicyError("La organización ya tiene las instrucciones actuales del código.");
    const created = await tx.agentPromptVersion.create({
      data: {
        organizationId: ctx.organizationId, agentKey, version: (stored[0]?.version ?? 0) + 1, systemPrompt: definition.systemPrompt,
        notes: `Instrucciones v${definition.promptVersion} incluidas en el código.`, createdById: ctx.userId, isActive: false,
      },
    });
    await audit(ctx, { action: "agent.prompt.import", entityType: "AgentPromptVersion", entityId: created.id, riskLevel: 2, metadata: { agentKey, version: created.version, codeVersion: definition.promptVersion } }, tx);
    return created;
  });
}

export async function activatePromptVersion(ctx: TenantContext, versionId: string) {
  assertCan(ctx, "settings:manage");
  const version = await db.agentPromptVersion.findFirst({ where: { id: versionId, organizationId: ctx.organizationId } });
  if (!version) throw new NotFoundError("La versión");
  await db.$transaction(async (tx) => {
    await tx.agentPromptVersion.updateMany({ where: { organizationId: ctx.organizationId, agentKey: version.agentKey }, data: { isActive: false } });
    await tx.agentPromptVersion.update({ where: { id: version.id }, data: { isActive: true } });
    await audit(ctx, { action: "agent.prompt.activate", entityType: "AgentPromptVersion", entityId: version.id, riskLevel: 2, metadata: { agentKey: version.agentKey, version: version.version } }, tx);
  });
}

/** Estado del proveedor de IA y consumo del mes (sin revelar valores de credenciales). */
export async function getAiStatus(ctx: TenantContext, now = new Date()) {
  assertCan(ctx, "data:read");
  const selection = selectProvider();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [org, usage, unknownCalls, routing] = await Promise.all([
    db.organization.findUniqueOrThrow({
      where: { id: ctx.organizationId },
      select: { aiMonthlyBudgetUsd: true, aiMaxCostPerRunUsd: true, aiRunsPerUserPerHour: true, aiAlertThresholdPct: true },
    }),
    db.aiUsage.aggregate({ where: { organizationId: ctx.organizationId, createdAt: { gte: monthStart } }, _sum: { costUsd: true, inputTokens: true, outputTokens: true }, _count: true }),
    db.aiUsage.count({ where: { organizationId: ctx.organizationId, createdAt: { gte: monthStart }, costStatus: "UNKNOWN" } }),
    getModelRouting(ctx),
  ]);
  const spent = dec(usage._sum.costUsd);
  const active = routing.flatMap((r) => r.active ?? []);
  const simulatedClasses = routing.filter((r) => r.active?.provider === "mock").map((r) => r.taskClass);
  const budget = evaluateBudget({
    monthSpentUsd: spent, monthlyBudgetUsd: org.aiMonthlyBudgetUsd, userRunsLastHour: 0,
    runsPerUserPerHour: org.aiRunsPerUserPerHour, alertThresholdPct: org.aiAlertThresholdPct, freeProvider: active.length > 0 && active.every((a) => isFreeProvider(a.provider)),
  });
  return {
    selection,
    /** Todas las clases de tarea usan el proveedor simulado. */
    simulated: simulatedClasses.length === routing.length,
    /** Clases que siguen en simulado aunque otras usen un modelo real. */
    simulatedClasses,
    /** Clases sin ningún modelo listo (falta clave o tarifa). */
    blocked: routing.filter((r) => !r.active).map((r) => ({ taskClass: r.taskClass, problem: r.problem })),
    models: [...new Map(active.filter((a) => a.provider !== "mock").map((a) => [`${a.provider}/${a.model}`, a])).values()],
    limits: org,
    month: {
      spentUsd: spent.toFixed(6),
      calls: usage._count,
      inputTokens: usage._sum.inputTokens ?? 0,
      outputTokens: usage._sum.outputTokens ?? 0,
      unknownCostCalls: unknownCalls,
      usedPct: budget.usedPct,
      alert: budget.alert,
    },
  };
}
