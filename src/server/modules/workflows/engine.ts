import "server-only";
import { z } from "zod";
import type { Prisma, Workflow, WorkflowStep } from "@/generated/prisma/client";
import { dec, Decimal } from "@/lib/money";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { AppError, ForbiddenError, NotFoundError, parseInput, PolicyError } from "@/server/errors";
import type { RunnerDeps } from "@/server/modules/agents/runner";
import { enqueueJob } from "@/server/modules/jobs/service";
import { WORKFLOW_STEP_TIMEOUT_MS } from "@/server/modules/jobs/timeouts";
import { cancelSalesPageFlow, getSalesPageFlow } from "@/server/modules/sales-page-flow/service";
import { assertCan, type TenantContext } from "@/server/permissions";
import { ADJUSTMENT_TARGETS, LAUNCH_STEPS, latestSteps, readySteps, withDependents, type AdjustmentTarget } from "./definition";
import { STEP_AGENTS, stepInfo } from "./registry";
import type { LaunchInput, StepKey } from "./types";

/**
 * Motor de flujos. Cada paso es una tarea `workflow.step` de la cola: al terminar, se encolan todos los
 * pasos cuyas dependencias ya están completas, así que los independientes corren a la vez. El paso
 * `review` nunca se ejecuta: deja el flujo esperando a una persona.
 */
export const WORKFLOW_STEP_JOB = "workflow.step";
const MAX_ERROR = 500;

const json = (value: unknown) => JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;
const lock = (tx: Tx, workflowId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`workflow:${workflowId}`}))`;

export async function logEvent(ctx: TenantContext, workflowId: string, type: string, message: string, stepKey: string | null = null, client: Tx = db) {
  await client.workflowEvent.create({ data: { organizationId: ctx.organizationId, workflowId, type, stepKey, message: message.slice(0, 2000) } });
}

export async function findWorkflow(ctx: TenantContext, workflowId: string, client: Tx = db): Promise<Workflow & { steps: WorkflowStep[] }> {
  const workflow = await client.workflow.findFirst({ where: { id: workflowId, organizationId: ctx.organizationId }, include: { steps: { orderBy: [{ createdAt: "asc" }, { revision: "asc" }] } } });
  if (!workflow) throw new NotFoundError("El lanzamiento");
  return workflow;
}

/** Gasto de IA registrado del flujo: textos más imágenes y videos. */
export async function workflowSpend(workflowId: string): Promise<Decimal> {
  const [runs, media] = await Promise.all([
    db.agentRun.aggregate({ where: { workflowStep: { workflowId } }, _sum: { costUsd: true } }),
    db.mediaAsset.aggregate({ where: { workflowId }, _sum: { costUsd: true } }),
  ]);
  return dec(runs._sum.costUsd).plus(dec(media._sum.costUsd));
}

export function stepRows(ctx: TenantContext, workflowId: string): Prisma.WorkflowStepCreateManyInput[] {
  return LAUNCH_STEPS.map((s) => ({ organizationId: ctx.organizationId, workflowId, key: s.key, dependsOn: [...s.dependsOn] }));
}

/** Encola los pasos listos, o abre la revisión de la persona. Se puede repetir sin duplicar trabajo. */
export async function advanceWorkflow(ctx: TenantContext, workflowId: string): Promise<void> {
  const workflow = await findWorkflow(ctx, workflowId);
  if (workflow.status !== "RUNNING") return;
  for (const step of readySteps(workflow.steps)) {
    if (step.key === "review") {
      await db.$transaction(async (tx) => {
        await lock(tx, workflowId);
        const { count } = await tx.workflowStep.updateMany({ where: { id: step.id, status: "PENDING" }, data: { status: "WAITING_APPROVAL", startedAt: new Date() } });
        if (!count) return;
        await tx.workflow.updateMany({ where: { id: workflowId, status: "RUNNING" }, data: { status: "WAITING_APPROVAL" } });
        await logEvent(ctx, workflowId, "assistant", "¡Listo! Revisa el resultado aquí abajo. Si te gusta, apruébalo y se publica; si no, dime qué cambiar.", "review", tx);
      });
      continue;
    }
    // La última modificación distingue cada reintento; la misma clave nunca crea dos tareas.
    const { job } = await enqueueJob(ctx, WORKFLOW_STEP_JOB, { stepId: step.id }, { idempotencyKey: `workflow-step:${step.id}:${step.updatedAt.getTime()}`, priority: 8 });
    await db.$executeRaw`UPDATE "WorkflowStep" SET "jobId" = ${job.id} WHERE id = ${step.id}`;
  }
}

/** Paso «en curso» cuyo proceso murió: superó con creces su tiempo máximo. */
export function isAbandoned(step: { status: string; startedAt: Date | null }, now = new Date()): boolean {
  return step.status === "RUNNING" && step.startedAt !== null && step.startedAt.getTime() < now.getTime() - WORKFLOW_STEP_TIMEOUT_MS;
}

async function failStep(ctx: TenantContext, step: { id: string; key: string; workflowId: string }, error: string) {
  await db.$transaction(async (tx) => {
    await lock(tx, step.workflowId);
    const { count } = await tx.workflowStep.updateMany({ where: { id: step.id, status: { in: ["RUNNING", "WAITING_APPROVAL"] } }, data: { status: "FAILED", error: error.slice(0, MAX_ERROR), finishedAt: new Date() } });
    if (!count) return;
    await tx.workflow.updateMany({ where: { id: step.workflowId, status: "RUNNING" }, data: { status: "FAILED", error: error.slice(0, MAX_ERROR) } });
    await logEvent(ctx, step.workflowId, "step.fail", error.slice(0, MAX_ERROR), step.key, tx);
    await audit(ctx, { action: "workflow.step.fail", entityType: "Workflow", entityId: step.workflowId, riskLevel: 1, metadata: { step: step.key } }, tx);
  });
}

export interface StepJobResult { workflowId: string; step: string; status: string }

/** Ejecuta un paso. Idempotente: solo lo reclama si está pendiente, o si su proceso anterior murió. */
export async function runWorkflowStep(ctx: TenantContext, stepId: string, signal: AbortSignal, deps?: RunnerDeps): Promise<StepJobResult> {
  assertCan(ctx, "ai:run");
  const step = await db.workflowStep.findFirst({ where: { id: stepId, organizationId: ctx.organizationId }, include: { workflow: { include: { steps: true } } } });
  if (!step) throw new NotFoundError("El paso");
  const { workflow } = step;
  const result = (status: string): StepJobResult => ({ workflowId: workflow.id, step: step.key, status });
  const agent = step.key === "review" ? undefined : STEP_AGENTS[step.key as keyof typeof STEP_AGENTS];
  if (!agent) throw new PolicyError("Este paso solo lo resuelve una persona.");
  if (step.status === "COMPLETED") {
    await advanceWorkflow(ctx, workflow.id);
    return result(step.status);
  }
  const now = new Date();
  const abandoned = new Date(now.getTime() - WORKFLOW_STEP_TIMEOUT_MS);
  const { count } = await db.workflowStep.updateMany({
    where: { id: stepId, workflow: { status: "RUNNING" }, OR: [{ status: "PENDING" }, { status: "RUNNING", startedAt: { lt: abandoned } }] },
    data: { status: "RUNNING", startedAt: now, error: null },
  });
  if (!count) return result(step.status);

  const say = (message: string) => logEvent(ctx, workflow.id, "step.progress", message, step.key);
  try {
    if ((await workflowSpend(workflow.id)).gte(dec(workflow.budgetUsd))) throw new PolicyError(`Se alcanzó el tope de ${workflow.budgetUsd.toString()} USD de este lanzamiento. Súbelo para continuar.`);
    const latest = latestSteps(workflow.steps);
    const outputs = Object.fromEntries([...latest].filter(([, s]) => s.status === "COMPLETED").map(([key, s]) => [key, s.output]));
    const previous = workflow.steps.find((s) => s.key === step.key && s.revision === step.revision - 1)?.output ?? null;
    const input = parseInput(agent.inputSchema, agent.buildInput({ input: workflow.input as unknown as LaunchInput, outputs, feedback: step.feedback, previous }));
    await db.workflowStep.update({ where: { id: stepId }, data: { input: json(input) } });
    const scoped: TenantContext = { ...ctx, correlationId: workflow.correlationId, spend: { workflowId: workflow.id, stepId, budgetUsd: workflow.budgetUsd.toString() } };
    const outcome = await agent.run({ ctx: scoped, workflowId: workflow.id, stepId, signal, say, deps }, input);

    if (outcome.status === "WAITING") {
      await db.workflowStep.updateMany({ where: { id: stepId, status: "RUNNING" }, data: { status: "WAITING_APPROVAL" } });
      await say(outcome.summary);
      // Pudo terminar mientras se guardaba la espera.
      await wakeWaitingBuild(ctx, stepId);
      return result("WAITING_APPROVAL");
    }
    const output = parseInput(agent.outputSchema, outcome.output);
    const saved = await db.$transaction(async (tx) => {
      await lock(tx, workflow.id);
      const updated = await tx.workflowStep.updateMany({ where: { id: stepId, status: "RUNNING" }, data: { status: "COMPLETED", output: json(output), finishedAt: new Date() } });
      if (!updated.count) return false;
      if (outcome.simulated) await tx.workflow.update({ where: { id: workflow.id }, data: { simulated: true } });
      await logEvent(ctx, workflow.id, "step.done", outcome.summary, step.key, tx);
      return true;
    });
    if (saved) await advanceWorkflow(ctx, workflow.id);
    return result(saved ? "COMPLETED" : "CANCELLED");
  } catch (error) {
    const known = error instanceof AppError;
    if (!known) console.error(`[workflow.step ${step.key}]`, error);
    await failStep(ctx, step, known ? error.message : "Error interno en este paso. Pulsa «Reintentar».");
    return result("FAILED");
  }
}

/** Contexto de gasto del lanzamiento al que pertenece un embudo, para las tareas que lo continúan. */
export async function flowSpendContext(ctx: TenantContext, flowId: string): Promise<TenantContext> {
  const step = await db.workflowStep.findFirst({ where: { organizationId: ctx.organizationId, key: "build", input: { path: ["flowId"], equals: flowId } }, orderBy: { revision: "desc" }, include: { workflow: { select: { id: true, budgetUsd: true, correlationId: true } } } });
  return step ? { ...ctx, correlationId: step.workflow.correlationId, spend: { workflowId: step.workflow.id, stepId: step.id, budgetUsd: step.workflow.budgetUsd.toString() } } : ctx;
}

/** Reanuda el paso del constructor que esperaba a este embudo, cuando el embudo terminó. */
export async function wakeWorkflowForFlow(ctx: TenantContext, flowId: string): Promise<void> {
  const steps = await db.workflowStep.findMany({ where: { organizationId: ctx.organizationId, key: "build", status: "WAITING_APPROVAL", input: { path: ["flowId"], equals: flowId } }, select: { id: true } });
  for (const { id } of steps) await wakeWaitingBuild(ctx, id);
}

async function wakeWaitingBuild(ctx: TenantContext, stepId: string) {
  const step = await db.workflowStep.findFirst({ where: { id: stepId, organizationId: ctx.organizationId, status: "WAITING_APPROVAL" } });
  const flowId = (step?.input as { flowId?: string } | null)?.flowId;
  if (!step || !flowId) return;
  const view = await getSalesPageFlow(ctx, flowId);
  if (view.status === "FAILED" || view.status === "CANCELLED") return failStep(ctx, step, view.error ?? "El embudo se canceló.");
  if (view.status !== "SUCCEEDED") return;
  const { count } = await db.workflowStep.updateMany({ where: { id: stepId, status: "WAITING_APPROVAL" }, data: { status: "PENDING" } });
  if (count) await advanceWorkflow(ctx, step.workflowId);
}

// --- Acciones de personas ---

function assertPerson(ctx: TenantContext) {
  assertCan(ctx, "data:write");
  assertCan(ctx, "ai:run");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede decidir sobre un lanzamiento.");
}

export const budgetField = z.coerce.number({ error: "Escribe el tope en dólares." }).min(0.01, "Mínimo 0,01 USD.").max(50, "Máximo 50 USD por lanzamiento.");
const retrySchema = z.object({ budgetUsd: budgetField.optional() });

/** Repite solo los pasos que fallaron o quedaron esperando; lo terminado se conserva. */
export async function retryWorkflow(ctx: TenantContext, workflowId: string, raw: unknown = {}) {
  assertPerson(ctx);
  const { budgetUsd } = parseInput(retrySchema, raw);
  await db.$transaction(async (tx) => {
    await lock(tx, workflowId);
    const workflow = await findWorkflow(ctx, workflowId, tx);
    if (workflow.status !== "FAILED" && workflow.status !== "RUNNING") throw new PolicyError("Este lanzamiento no tiene nada que reintentar.");
    const stuck = [...latestSteps(workflow.steps).values()].filter((s) => s.key !== "review" && (s.status === "FAILED" || s.status === "WAITING_APPROVAL" || isAbandoned(s)));
    await tx.workflowStep.updateMany({ where: { id: { in: stuck.map((s) => s.id) } }, data: { status: "PENDING", error: null, finishedAt: null } });
    await tx.workflow.update({ where: { id: workflowId }, data: { status: "RUNNING", error: null, ...(budgetUsd === undefined ? {} : { budgetUsd }) } });
    await logEvent(ctx, workflowId, "info", "Reintentando desde donde se quedó.", null, tx);
    await audit(ctx, { action: "workflow.retry", entityType: "Workflow", entityId: workflowId, riskLevel: 1, metadata: { steps: stuck.map((s) => s.key), budgetUsd: budgetUsd ?? null } }, tx);
  });
  await advanceWorkflow(ctx, workflowId);
}

export async function cancelWorkflow(ctx: TenantContext, workflowId: string) {
  assertPerson(ctx);
  const flowIds = await db.$transaction(async (tx) => {
    await lock(tx, workflowId);
    const workflow = await findWorkflow(ctx, workflowId, tx);
    if (workflow.status === "COMPLETED" || workflow.status === "CANCELLED") throw new PolicyError("Este lanzamiento ya terminó.");
    await tx.workflow.update({ where: { id: workflowId }, data: { status: "CANCELLED", finishedAt: new Date() } });
    await tx.workflowStep.updateMany({ where: { workflowId, status: { in: ["PENDING", "RUNNING", "WAITING_APPROVAL"] } }, data: { status: "CANCELLED", finishedAt: new Date() } });
    await logEvent(ctx, workflowId, "info", "Lanzamiento cancelado. Lo que ya se creó queda en borrador.", null, tx);
    await audit(ctx, { action: "workflow.cancel", entityType: "Workflow", entityId: workflowId, riskLevel: 1 }, tx);
    const flowId = (workflow.input as { flowId?: string } | null)?.flowId;
    return flowId ? [flowId] : [];
  });
  for (const flowId of flowIds) await cancelSalesPageFlow(ctx, flowId).catch((error: unknown) => { if (!(error instanceof AppError)) throw error; });
}

export const adjustmentSchema = z.object({
  target: z.enum(Object.keys(ADJUSTMENT_TARGETS) as [AdjustmentTarget, ...AdjustmentTarget[]], { error: "Elige qué quieres cambiar." }),
  feedback: z.string({ error: "Escribe qué quieres cambiar." }).trim().min(5, "Cuéntalo con un poco más de detalle.").max(1000, "Máximo 1000 caracteres."),
});

/** «Solicitar ajustes»: crea una revisión nueva de los pasos afectados y de los que dependen de ellos. */
export async function requestAdjustments(ctx: TenantContext, workflowId: string, raw: unknown) {
  assertPerson(ctx);
  const { target, feedback } = parseInput(adjustmentSchema, raw);
  const starts: readonly StepKey[] = ADJUSTMENT_TARGETS[target];
  await db.$transaction(async (tx) => {
    await lock(tx, workflowId);
    const workflow = await findWorkflow(ctx, workflowId, tx);
    if (workflow.status !== "WAITING_APPROVAL") throw new PolicyError("Podrás pedir ajustes cuando el resultado esté listo para revisar.");
    const latest = latestSteps(workflow.steps);
    await tx.workflowStep.updateMany({ where: { workflowId, key: "review", status: "WAITING_APPROVAL" }, data: { status: "SKIPPED", feedback, finishedAt: new Date() } });
    await tx.workflowStep.createMany({
      // Un lanzamiento anterior al editor de calidad no tiene ese paso: se rehacen los suyos.
      data: withDependents(starts).filter((key) => latest.has(key)).map((key) => {
        const before = latest.get(key)!;
        return { organizationId: ctx.organizationId, workflowId, key, revision: before.revision + 1, dependsOn: before.dependsOn, feedback: starts.includes(key) ? feedback : null };
      }),
    });
    await tx.workflow.update({ where: { id: workflowId }, data: { status: "RUNNING" } });
    await logEvent(ctx, workflowId, "user", feedback, null, tx);
    await logEvent(ctx, workflowId, "assistant", `Entendido. Lo reparto entre ${starts.map((k) => stepInfo(k).name.toLowerCase()).join(" y ")} y te aviso cuando esté.`, null, tx);
    await audit(ctx, { action: "workflow.adjust", entityType: "Workflow", entityId: workflowId, riskLevel: 1, metadata: { target } }, tx);
  });
  await advanceWorkflow(ctx, workflowId);
}
