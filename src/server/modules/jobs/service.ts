import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma, type Job } from "@/generated/prisma/client";
import { JobStatus } from "@/generated/prisma/enums";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { AppError, ForbiddenError, NotFoundError, parseInput, PolicyError, ValidationError } from "@/server/errors";
import { assertCan, can, type TenantContext } from "@/server/permissions";
import { requiredText } from "@/server/validation";
import { jobDefinition, JOB_TYPES, type JobDefinition } from "./registry";

// Cola de tareas en PostgreSQL: prioridades, reintentos con espera creciente, deduplicación,
// cancelación y recuperación de tareas bloqueadas. Varios procesos pueden reclamar tareas a la vez
// (FOR UPDATE SKIP LOCKED) sin ejecutar la misma dos veces.

const ACTIVE: JobStatus[] = ["PENDING", "RUNNING"];
const FINISHED: JobStatus[] = ["SUCCEEDED", "FAILED", "CANCELLED"];
/** Errores que no mejoran al reintentar: datos, permisos, políticas o presupuesto. */
const NON_RETRYABLE = new Set(["VALIDATION", "FORBIDDEN", "NOT_FOUND", "POLICY", "LIMIT_EXCEEDED"]);
const STALE_GRACE_MS = 60_000;
const MAX_ERROR_LENGTH = 1000;
const WORKER_IDLE_MS = 5 * 60_000;

export interface EnqueueOptions {
  priority?: number;
  runAt?: Date;
  maxAttempts?: number;
  /** Clave de idempotencia: la misma clave devuelve siempre la misma tarea. */
  idempotencyKey?: string;
  scheduledTaskId?: string;
}

const optionsSchema = z.object({
  priority: z.number().int().min(-100).max(100).optional(),
  runAt: z.date().optional(),
  maxAttempts: z.number().int().min(1).max(10).optional(),
  idempotencyKey: z.string().min(1).max(200).optional(),
  scheduledTaskId: z.string().optional(),
});

function requireDefinition(type: string): JobDefinition {
  const def = jobDefinition(type);
  if (!def) throw new ValidationError("Tipo de tarea desconocido.", { type: ["Tipo de tarea desconocido."] });
  return def;
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;
}

async function insertJob(
  organizationId: string | null,
  createdById: string | null,
  correlationId: string,
  type: string,
  def: JobDefinition,
  payload: unknown,
  options: EnqueueOptions,
): Promise<{ job: Job; deduplicated: boolean }> {
  const opts = optionsSchema.parse(options);
  const data = {
    organizationId,
    createdById,
    correlationId,
    type,
    payload: toJson(payload),
    priority: opts.priority ?? def.defaults.priority,
    runAt: opts.runAt ?? new Date(),
    maxAttempts: opts.maxAttempts ?? def.defaults.maxAttempts,
    timeoutMs: def.defaults.timeoutMs,
    scheduledTaskId: opts.scheduledTaskId ?? null,
  };

  if (opts.idempotencyKey) {
    const idempotencyKey = `${organizationId ?? "system"}:${opts.idempotencyKey}`;
    const existing = await db.job.findUnique({ where: { idempotencyKey } });
    if (existing) return { job: existing, deduplicated: true };
    try {
      return { job: await db.job.create({ data: { ...data, idempotencyKey } }), deduplicated: false };
    } catch (error) {
      // Otra petición la creó a la vez: se devuelve la existente.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return { job: await db.job.findUniqueOrThrow({ where: { idempotencyKey } }), deduplicated: true };
      }
      throw error;
    }
  }

  // Sin clave: no se duplica una tarea igual (mismo tipo y carga) que siga pendiente o en curso.
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`job:${organizationId ?? "system"}:${type}`}))`;
    const existing = await tx.job.findFirst({ where: { organizationId, type, status: { in: ACTIVE }, payload: { equals: data.payload } } });
    if (existing) return { job: existing, deduplicated: true };
    return { job: await tx.job.create({ data }), deduplicated: false };
  });
}

/** Encola una tarea de la organización. La carga se valida con el esquema del tipo. */
export async function enqueueJob(ctx: TenantContext, type: string, raw: unknown, options: EnqueueOptions = {}) {
  const def = requireDefinition(type);
  if (def.scope !== "organization") throw new ForbiddenError("Esta tarea solo la programa el sistema.");
  assertCan(ctx, def.permission);
  const payload = parseInput(def.payload, raw);
  const result = await insertJob(ctx.organizationId, ctx.userId, ctx.correlationId, type, def, payload, options);
  if (!result.deduplicated) {
    await audit(ctx, { action: "job.enqueue", entityType: "Job", entityId: result.job.id, riskLevel: 1, metadata: { type } });
  }
  return result;
}

/** Encola una tarea de sistema (sin organización); solo la usa el proceso de trabajo. */
export async function enqueueSystemJob(type: string, raw: unknown, options: EnqueueOptions = {}) {
  const def = requireDefinition(type);
  if (def.scope !== "system") throw new PolicyError("No es una tarea de sistema.");
  return insertJob(null, null, randomUUID(), type, def, parseInput(def.payload, raw), options);
}

// --- Ejecución ---

/** Reclama la siguiente tarea disponible (mayor prioridad, luego la más antigua). */
export async function claimNextJob(workerId: string, now = new Date()): Promise<Job | null> {
  const nowUtc = now.toISOString();
  const rows = await db.$queryRaw<{ id: string }[]>`
    UPDATE "Job"
    SET status = 'RUNNING', "lockedAt" = ${nowUtc}::timestamptz AT TIME ZONE 'UTC', "lockedBy" = ${workerId},
        attempts = attempts + 1, "updatedAt" = ${nowUtc}::timestamptz AT TIME ZONE 'UTC'
    WHERE id = (
      SELECT id FROM "Job"
      WHERE status = 'PENDING' AND "runAt" <= ${nowUtc}::timestamptz AT TIME ZONE 'UTC'
      ORDER BY priority DESC, "runAt" ASC, "createdAt" ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id`;
  const id = rows[0]?.id;
  return id ? db.job.findUnique({ where: { id } }) : null;
}

class JobTimeoutError extends Error {
  constructor(ms: number) {
    super(`La tarea superó el tiempo máximo (${Math.round(ms / 1000)} s).`);
    this.name = "JobTimeoutError";
  }
}

/** Mensaje seguro para guardar: los errores de negocio ya están redactados para el usuario; del resto solo el tipo. */
function describeError(error: unknown): { message: string; retryable: boolean } {
  if (error instanceof AppError) return { message: error.message.slice(0, MAX_ERROR_LENGTH), retryable: !NON_RETRYABLE.has(error.code) };
  if (error instanceof JobTimeoutError) return { message: error.message, retryable: true };
  const name = error instanceof Error ? error.name : typeof error;
  return { message: `Error interno (${name}). Revisa los registros del proceso de trabajo.`, retryable: true };
}

export function retryDelayMs(attempt: number): number {
  return Math.min(30_000 * 2 ** Math.max(0, attempt - 1), 3_600_000);
}

/** Contexto con el que corre una tarea de organización: el de quien la creó, si sigue siendo miembro. */
async function executionContext(job: Job, def: JobDefinition): Promise<TenantContext> {
  if (!job.organizationId || !job.createdById) throw new PolicyError("La tarea no tiene organización o autor.");
  const membership = await db.membership.findUnique({ where: { organizationId_userId: { organizationId: job.organizationId, userId: job.createdById } } });
  if (!membership) throw new ForbiddenError("Quien creó la tarea ya no pertenece a la organización.");
  const ctx: TenantContext = { organizationId: job.organizationId, userId: job.createdById, role: membership.role, actorType: "SYSTEM", correlationId: job.correlationId };
  if (!can(ctx, def.permission)) throw new ForbiddenError("Quien creó la tarea ya no tiene permiso para ejecutarla.");
  return ctx;
}

async function runHandler(job: Job, def: JobDefinition, now: Date): Promise<unknown> {
  const payload = parseInput(def.payload, job.payload);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new JobTimeoutError(job.timeoutMs));
    }, job.timeoutMs);
  });
  const runCtx = { signal: controller.signal, now };
  try {
    const work = def.scope === "system" ? def.run(payload, runCtx) : executionContext(job, def).then((ctx) => def.run(ctx, payload, runCtx));
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export type JobOutcome = "SUCCEEDED" | "RETRY" | "FAILED" | "DISCARDED";

/**
 * Ejecuta una tarea ya reclamada por `workerId` y guarda el resultado. Si mientras tanto se canceló
 * (o la recuperó otro proceso), el resultado se descarta.
 */
export async function executeJob(job: Job, workerId: string, now = new Date()): Promise<JobOutcome> {
  const started = Date.now();
  const guard = { id: job.id, status: "RUNNING" as const, lockedBy: workerId };
  const def = jobDefinition(job.type);
  try {
    if (!def) throw new PolicyError(`Tipo de tarea no registrado: ${job.type.slice(0, 100)}.`);
    const result = await runHandler(job, def, now);
    const saved = await db.job.updateMany({ where: guard, data: { status: "SUCCEEDED", result: toJson(result), lastError: null, finishedAt: new Date(), durationMs: Date.now() - started, lockedAt: null } });
    return saved.count ? "SUCCEEDED" : "DISCARDED";
  } catch (error) {
    const { message, retryable } = describeError(error);
    if (!(error instanceof AppError)) console.error(`[worker] tarea ${job.id} (${job.type}):`, error instanceof Error ? error.message : error);
    const retry = retryable && job.attempts < job.maxAttempts;
    const saved = await db.job.updateMany({
      where: guard,
      data: retry
        ? { status: "PENDING", lastError: message, runAt: new Date(Date.now() + retryDelayMs(job.attempts)), lockedAt: null, lockedBy: null, durationMs: Date.now() - started }
        : { status: "FAILED", lastError: message, finishedAt: new Date(), lockedAt: null, durationMs: Date.now() - started },
    });
    if (!saved.count) return "DISCARDED";
    return retry ? "RETRY" : "FAILED";
  }
}

export async function runNextJob(workerId: string, now = new Date()): Promise<{ job: Job; outcome: JobOutcome } | null> {
  const job = await claimNextJob(workerId, now);
  if (!job) return null;
  return { job, outcome: await executeJob(job, workerId, now) };
}

/** Devuelve a la cola (o da por fallidas) las tareas cuyo proceso se detuvo sin terminarlas. */
export async function recoverStaleJobs(now = new Date()): Promise<number> {
  const running = await db.job.findMany({ where: { status: "RUNNING" }, select: { id: true, lockedAt: true, timeoutMs: true, attempts: true, maxAttempts: true } });
  let recovered = 0;
  for (const job of running) {
    if (!job.lockedAt || job.lockedAt.getTime() + job.timeoutMs + STALE_GRACE_MS > now.getTime()) continue;
    const exhausted = job.attempts >= job.maxAttempts;
    const updated = await db.job.updateMany({
      where: { id: job.id, status: "RUNNING", lockedAt: job.lockedAt },
      data: {
        status: exhausted ? "FAILED" : "PENDING",
        lastError: "El proceso de trabajo se detuvo durante la ejecución.",
        lockedAt: null,
        lockedBy: null,
        runAt: now,
        finishedAt: exhausted ? now : null,
      },
    });
    recovered += updated.count;
  }
  return recovered;
}

// --- Gestión desde la interfaz ---

async function findJob(ctx: TenantContext, jobId: string) {
  const job = await db.job.findFirst({ where: { id: jobId, organizationId: ctx.organizationId } });
  if (!job) throw new NotFoundError("La tarea");
  return job;
}

function assertManages(ctx: TenantContext, job: Job) {
  if (can(ctx, "jobs:manage")) return;
  if (ctx.actorType === "USER" && job.createdById === ctx.userId && can(ctx, "data:write")) return;
  throw new ForbiddenError();
}

/** Cancela una tarea pendiente o en curso. En curso: el resultado que llegue después se descarta. */
export async function cancelJob(ctx: TenantContext, jobId: string) {
  assertCan(ctx, "data:write");
  const job = await findJob(ctx, jobId);
  assertManages(ctx, job);
  if (!ACTIVE.includes(job.status)) throw new PolicyError("La tarea ya terminó.");
  await db.$transaction(async (tx) => {
    const updated = await tx.job.updateMany({ where: { id: jobId, status: { in: ACTIVE } }, data: { status: "CANCELLED", finishedAt: new Date(), lockedAt: null } });
    if (!updated.count) throw new PolicyError("La tarea terminó mientras tanto.");
    await audit(ctx, { action: "job.cancel", entityType: "Job", entityId: jobId, riskLevel: 1, metadata: { type: job.type, from: job.status } }, tx);
  });
}

/** Vuelve a poner en cola una tarea fallida o cancelada, con los intentos a cero. */
export async function retryJob(ctx: TenantContext, jobId: string) {
  assertCan(ctx, "jobs:manage");
  const job = await findJob(ctx, jobId);
  if (job.status !== "FAILED" && job.status !== "CANCELLED") throw new PolicyError("Solo se reintentan tareas fallidas o canceladas.");
  await db.$transaction(async (tx) => {
    const updated = await tx.job.updateMany({ where: { id: jobId, status: job.status }, data: { status: "PENDING", attempts: 0, runAt: new Date(), finishedAt: null, lockedBy: null, result: Prisma.DbNull } });
    if (!updated.count) throw new PolicyError("La tarea cambió mientras tanto.");
    await audit(ctx, { action: "job.retry", entityType: "Job", entityId: jobId, riskLevel: 1, metadata: { type: job.type } }, tx);
  });
}

export async function listJobs(ctx: TenantContext, filters: { status?: string; type?: string } = {}) {
  assertCan(ctx, "data:read");
  const status = z.enum(JobStatus).safeParse(filters.status);
  const where: Prisma.JobWhereInput = { organizationId: ctx.organizationId };
  if (status.success) where.status = status.data;
  if (filters.type && jobDefinition(filters.type)) where.type = filters.type;
  const checkedAt = new Date();
  const [jobs, counts, overdue] = await Promise.all([
    db.job.findMany({ where, orderBy: { createdAt: "desc" }, take: 100 }),
    db.job.groupBy({ by: ["status"], where: { organizationId: ctx.organizationId }, _count: { _all: true } }),
    db.job.count({ where: { organizationId: ctx.organizationId, status: "PENDING", runAt: { lt: new Date(checkedAt.getTime() - WORKER_IDLE_MS) } } }),
  ]);
  return {
    jobs,
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Partial<Record<JobStatus, number>>,
    /** Hay tareas vencidas sin recoger: probablemente el proceso de trabajo no está en marcha. */
    workerIdle: overdue > 0,
    checkedAt,
  };
}

export async function getJob(ctx: TenantContext, jobId: string) {
  assertCan(ctx, "data:read");
  return findJob(ctx, jobId);
}

/**
 * Última tarea de un tipo para una entidad (por `payload.funnelId` o `payload.flowId`), filtrando
 * siempre por organización y tipo. Sin índice sobre la carga: se ordena por fecha y se toma una.
 */
export async function latestJobFor(ctx: TenantContext, type: string, match: { funnelId: string } | { flowId: string }) {
  assertCan(ctx, "data:read");
  const [key, value] = "funnelId" in match ? ["funnelId", match.funnelId] : ["flowId", match.flowId];
  return db.job.findFirst({
    where: { organizationId: ctx.organizationId, type, payload: { path: [key], equals: value } },
    orderBy: { createdAt: "desc" },
    take: 1,
  });
}

/** Tarea pendiente o en curso de un flujo (para saber si un flujo en cola quedó interrumpido). */
export async function activeJobForFlow(ctx: TenantContext, type: string, flowId: string) {
  return db.job.findFirst({
    where: { organizationId: ctx.organizationId, type, status: { in: ACTIVE }, payload: { path: ["flowId"], equals: flowId } },
    orderBy: { createdAt: "desc" },
  });
}

export function isFinished(status: JobStatus) {
  return FINISHED.includes(status);
}

// --- Programación periódica ---

const MIN_INTERVAL = 60;

export const scheduleInputSchema = z.object({
  name: requiredText(120, "Pon un nombre."),
  jobType: z.string().refine((t) => {
    const def = jobDefinition(t);
    return def?.scope === "organization" && def.schedulable;
  }, "Ese tipo de tarea no se puede programar."),
  intervalMinutes: z.coerce.number({ error: "Indica cada cuántos minutos." }).int().min(MIN_INTERVAL, `El intervalo mínimo es de ${MIN_INTERVAL} minutos.`).max(43_200),
});

export function schedulableJobTypes() {
  return Object.entries(JOB_TYPES).filter(([, d]) => d.scope === "organization" && d.schedulable).map(([type, d]) => ({ type, label: d.label, description: d.description }));
}

/** Programa una tarea periódica. La carga se toma de los demás campos del formulario. */
export async function createScheduledTask(ctx: TenantContext, raw: Record<string, unknown>) {
  assertCan(ctx, "jobs:manage");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede programar tareas.");
  const input = parseInput(scheduleInputSchema, raw);
  const def = requireDefinition(input.jobType);
  assertCan(ctx, def.permission);
  const payload = parseInput(def.payload, raw);
  return db.$transaction(async (tx) => {
    const task = await tx.scheduledTask.create({
      data: { ...input, organizationId: ctx.organizationId, payload: toJson(payload), createdById: ctx.userId, nextRunAt: new Date(Date.now() + input.intervalMinutes * 60_000) },
    });
    await audit(ctx, { action: "schedule.create", entityType: "ScheduledTask", entityId: task.id, riskLevel: 1, metadata: { jobType: input.jobType, intervalMinutes: input.intervalMinutes } }, tx);
    return task;
  });
}

async function findScheduledTask(ctx: TenantContext, taskId: string) {
  const task = await db.scheduledTask.findFirst({ where: { id: taskId, organizationId: ctx.organizationId } });
  if (!task) throw new NotFoundError("La programación");
  return task;
}

export async function setScheduledTaskEnabled(ctx: TenantContext, taskId: string, enabled: boolean) {
  assertCan(ctx, "jobs:manage");
  const task = await findScheduledTask(ctx, taskId);
  await db.$transaction(async (tx) => {
    // Al reactivarla, la siguiente ejecución se cuenta desde ahora (no se recuperan las perdidas).
    await tx.scheduledTask.update({ where: { id: taskId }, data: { enabled, ...(enabled && !task.enabled ? { nextRunAt: new Date(Date.now() + task.intervalMinutes * 60_000) } : {}) } });
    await audit(ctx, { action: enabled ? "schedule.enable" : "schedule.disable", entityType: "ScheduledTask", entityId: taskId, riskLevel: 1 }, tx);
  });
}

export async function deleteScheduledTask(ctx: TenantContext, taskId: string) {
  assertCan(ctx, "jobs:manage");
  await findScheduledTask(ctx, taskId);
  await db.$transaction(async (tx) => {
    await tx.scheduledTask.delete({ where: { id: taskId } });
    await audit(ctx, { action: "schedule.delete", entityType: "ScheduledTask", entityId: taskId, riskLevel: 1 }, tx);
  });
}

/** Ejecuta ya una programación (sin esperar al intervalo). */
export async function runScheduledTaskNow(ctx: TenantContext, taskId: string) {
  const task = await findScheduledTask(ctx, taskId);
  assertCan(ctx, "jobs:manage");
  return enqueueJob(ctx, task.jobType, task.payload, { scheduledTaskId: task.id });
}

export async function listScheduledTasks(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  return db.scheduledTask.findMany({ where: { organizationId: ctx.organizationId }, orderBy: { createdAt: "asc" } });
}

/**
 * Encola las programaciones vencidas. Cada programación avanza su próxima ejecución de forma
 * atómica, así que dos procesos no la encolan dos veces; si la anterior sigue pendiente no se duplica.
 */
export async function enqueueDueScheduledTasks(now = new Date()): Promise<number> {
  const due = await db.scheduledTask.findMany({ where: { enabled: true, nextRunAt: { lte: now } }, orderBy: { nextRunAt: "asc" }, take: 50 });
  let enqueued = 0;
  for (const task of due) {
    const advanced = await db.scheduledTask.updateMany({
      where: { id: task.id, enabled: true, nextRunAt: task.nextRunAt },
      data: { lastRunAt: now, nextRunAt: new Date(now.getTime() + task.intervalMinutes * 60_000) },
    });
    if (!advanced.count) continue;
    const def = jobDefinition(task.jobType);
    const payload = def?.payload.safeParse(task.payload);
    if (!def || def.scope !== "organization" || !payload?.success) {
      await db.scheduledTask.update({ where: { id: task.id }, data: { enabled: false } });
      continue;
    }
    const { deduplicated } = await insertJob(task.organizationId, task.createdById, randomUUID(), task.jobType, def, payload.data, { scheduledTaskId: task.id });
    if (!deduplicated) enqueued += 1;
  }
  return enqueued;
}
