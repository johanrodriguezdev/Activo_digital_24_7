import "server-only";
import { z } from "zod";
import type { AgentRunStatus, Prisma } from "@/generated/prisma/client";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { parseInput } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { aggregateCosts } from "@/server/ai/cost";
import { selectProvider } from "@/server/ai/registry";
import { productFactsSchema } from "./definitions/shared";
import type { ModelAgentKey } from "./registry";
import { runAgent, type AgentRunResult, type RunnerDeps } from "./runner";

/**
 * Coordinador de tareas: ejecuta flujos FIJOS declarados aquí. Cada paso es un agente
 * a profundidad 1 (que no puede lanzar otros agentes), los pasos se ejecutan en orden,
 * el flujo se detiene en el primer paso que no termine con éxito y el número de pasos
 * está acotado por la propia definición.
 */
interface FlowStep<I> {
  agent: ModelAgentKey;
  /** Construye la entrada del paso a partir de la entrada del flujo y las salidas anteriores. */
  input: (flowInput: I, previous: unknown[]) => unknown;
}

interface FlowDefinition<I> {
  key: string;
  name: string;
  description: string;
  inputSchema: z.ZodType<I>;
  steps: FlowStep<I>[];
}

function defineFlow<I>(flow: FlowDefinition<I>): FlowDefinition<I> {
  return flow;
}

export const MAX_FLOW_STEPS = 4;

const researchFlowInput = z.object({
  topic: z.string().min(3).max(300),
  market: z.string().max(200).nullable().optional(),
  sources: z.array(z.object({ title: z.string().max(300), url: z.string().max(2000).nullable().optional(), excerpt: z.string().max(8000) })).max(20),
});

const offerFlowInput = z.object({
  product: productFactsSchema,
  audience: z.string().max(1000).nullable().optional(),
});

type ResearchOut = { findings: { kind: string; category: string; statement: string; confidence: string }[] };
type StrategistOut = { headline: string; promise: string };

export const FLOWS = {
  "research-to-opportunities": defineFlow({
    key: "research-to-opportunities",
    name: "Investigación → oportunidades",
    description: "Analiza las fuentes aportadas y propone oportunidades con experimentos de validación.",
    inputSchema: researchFlowInput,
    steps: [
      { agent: "market-researcher", input: (i) => ({ topic: i.topic, market: i.market, sources: i.sources }) },
      {
        agent: "opportunity-analyst",
        input: (i, prev) => ({
          topic: i.topic,
          findings: (prev[0] as ResearchOut).findings.map(({ kind, category, statement, confidence }) => ({ kind, category, statement, confidence })),
        }),
      },
    ],
  }),
  "offer-draft": defineFlow({
    key: "offer-draft",
    name: "Producto → borrador de oferta y página",
    description: "Propone el planteamiento de la oferta y redacta las secciones principales de la página de venta (borradores para revisión).",
    inputSchema: offerFlowInput,
    steps: [
      { agent: "offer-strategist", input: (i) => ({ product: i.product, audience: i.audience }) },
      {
        agent: "copywriter",
        input: (i, prev) => {
          const strategy = prev[0] as StrategistOut;
          return {
            product: i.product,
            // Sin garantía ni bonos: solo existen si un humano los registra en la oferta.
            offer: { headline: strategy.headline, promise: strategy.promise, price: i.product.price, currency: i.product.currency, bonuses: [], guarantee: null },
            sections: ["HERO", "VALUE_PROPOSITION", "BENEFITS", "FAQ", "PRICING", "CTA"],
          };
        },
      },
    ],
  }),
};

export type FlowKey = keyof typeof FLOWS;

export function isFlowKey(key: string): key is FlowKey {
  return Object.hasOwn(FLOWS, key);
}

export interface FlowResult {
  runId: string;
  status: AgentRunStatus;
  steps: AgentRunResult<unknown>[];
  error: string | null;
}

export async function runFlow(ctx: TenantContext, flowKey: FlowKey, rawInput: unknown, deps?: RunnerDeps): Promise<FlowResult> {
  assertCan(ctx, "ai:run");
  const flow = FLOWS[flowKey] as unknown as FlowDefinition<unknown>;
  if (flow.steps.length > MAX_FLOW_STEPS) throw new Error(`El flujo ${flowKey} supera el máximo de pasos.`);
  const input = parseInput(flow.inputSchema, rawInput);
  const selection = selectProvider(deps?.env);
  const startedAt = new Date();

  const parent = await db.agentRun.create({
    data: {
      organizationId: ctx.organizationId,
      agentKey: "task-coordinator",
      status: "RUNNING",
      triggeredByType: ctx.actorType,
      triggeredById: ctx.userId,
      depth: 0,
      input: { flow: flowKey, input } as Prisma.InputJsonValue,
      simulated: selection.provider === "mock",
      provider: "internal",
      model: `flow:${flowKey}`,
      correlationId: ctx.correlationId,
    },
  });

  const results: AgentRunResult<unknown>[] = [];
  let status: AgentRunStatus = "SUCCEEDED";
  let error: string | null = null;
  try {
    for (const step of flow.steps) {
      const stepInput = step.input(input, results.map((r) => r.output));
      const result = await runAgent(ctx, step.agent, stepInput, { parentRunId: parent.id, depth: 1, deps });
      results.push(result);
      if (result.status !== "SUCCEEDED") {
        status = result.status;
        error = `El paso «${step.agent}» terminó con estado ${result.status}: ${result.error ?? "sin detalle"}`;
        break;
      }
    }
  } catch (e) {
    status = "FAILED";
    error = e instanceof Error && "code" in e ? e.message : "Error interno durante el flujo.";
  }

  const total = aggregateCosts(results.map((r) => ({ costUsd: r.costUsd, costStatus: r.costStatus })), results.every((r) => r.costStatus === "FREE"));
  const finishedAt = new Date();
  await db.$transaction(async (tx) => {
    await tx.agentRun.update({
      where: { id: parent.id },
      data: {
        status,
        error,
        steps: results.length,
        // El router decide por paso: el flujo es simulado si lo fue alguno de sus pasos.
        simulated: results.length > 0 ? results.some((r) => r.simulated) : undefined,
        output: { steps: results.map((r) => ({ runId: r.runId, status: r.status })) },
        costUsd: total.costUsd,
        costStatus: total.costStatus,
        finishedAt,
        durationMs: finishedAt.getTime() - startedAt.getTime(),
      },
    });
    await audit(ctx, { action: "agent.flow", entityType: "AgentRun", entityId: parent.id, riskLevel: 1, metadata: { flow: flowKey, status, steps: results.length } }, tx);
  });

  return { runId: parent.id, status, steps: results, error };
}
