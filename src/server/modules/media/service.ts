import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { MediaAsset } from "@/generated/prisma/client";
import { dec } from "@/lib/money";
import { createPrediction, downloadOutput, getPrediction, ReplicateError, replicateToken, type Prediction, type ReplicateDeps } from "@/server/ai/replicate";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { AppError, ForbiddenError, NotFoundError, parseInput, PolicyError } from "@/server/errors";
import { getFileStorage } from "@/server/integrations/storage";
import type { FileStorage } from "@/server/integrations/types";
import { enqueueJob } from "@/server/modules/jobs/service";
import { detectImageType } from "@/server/modules/products/images";
import { assertCan, type TenantContext } from "@/server/permissions";
import { optionalUrl } from "@/server/validation";

/**
 * Imágenes y videos de pago. Cada archivo lo confirma una persona viendo su precio; el agente solo escribe
 * los prompts. Sin clave de Replicate se crea un archivo simulado, etiquetado y sin coste.
 */
export const MEDIA_JOB = "media.generate";
const POLL_MS = 3_000;
const MAX_BYTES = { IMAGE: 20 * 1_048_576, VIDEO: 100 * 1_048_576 } as const;
const PROVIDER = "replicate";
export type MediaClass = "IMAGE" | "VIDEO";
type Env = Record<string, string | undefined>;

export interface MediaModelView {
  taskClass: MediaClass;
  model: string | null;
  priceUsd: string | null;
  verifiedAt: Date | null;
  /** Sin clave: se generan archivos simulados. */
  simulated: boolean;
  /** Qué falta para poder generar de verdad; null si está listo o es simulado. */
  problem: string | null;
}

const mediaModelSchema = z.object({
  taskClass: z.enum(["IMAGE", "VIDEO"], { error: "Elige imagen o video." }),
  model: z.string().trim().max(120).regex(/^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/i, "Usa el formato autor/modelo, como aparece en Replicate."),
  pricePerUnit: z.string().trim().regex(/^\d{1,4}(\.\d{1,6})?$/, "Precio en USD por archivo (hasta 6 decimales).").refine((v) => Number(v) > 0, "El precio debe ser mayor que 0."),
  verifiedAt: z.coerce.date({ error: "Indica cuándo comprobaste el precio." }).refine((d) => d.getTime() <= Date.now() + 86_400_000, "La fecha no puede ser futura."),
  sourceUrl: optionalUrl,
});

export async function getMediaModels(ctx: TenantContext, env: Env = process.env): Promise<Record<MediaClass, MediaModelView>> {
  assertCan(ctx, "data:read");
  const [routes, pricing] = await Promise.all([
    db.modelRoute.findMany({ where: { organizationId: ctx.organizationId, enabled: true, provider: PROVIDER, taskClass: { in: ["IMAGE", "VIDEO"] } }, orderBy: { priority: "asc" } }),
    db.mediaPricing.findMany({ where: { organizationId: ctx.organizationId, provider: PROVIDER } }),
  ]);
  const simulated = !replicateToken(env);
  const view = (taskClass: MediaClass): MediaModelView => {
    const model = routes.find((r) => r.taskClass === taskClass)?.model ?? null;
    const price = pricing.find((p) => p.model === model) ?? null;
    return {
      taskClass, model, simulated, priceUsd: price?.pricePerUnit.toString() ?? null, verifiedAt: price?.verifiedAt ?? null,
      problem: simulated ? null : !model ? "Falta elegir el modelo en Administración › Modelos de IA." : !price ? "Falta registrar el precio del modelo." : null,
    };
  };
  return { IMAGE: view("IMAGE"), VIDEO: view("VIDEO") };
}

/** Modelo de Replicate y su precio por archivo, copiado por una persona de la página oficial. */
export async function saveMediaModel(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "settings:manage");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede registrar modelos y precios.");
  const { taskClass, model, ...price } = parseInput(mediaModelSchema, raw);
  const organizationId = ctx.organizationId;
  const unit = taskClass === "IMAGE" ? "IMAGE" as const : "RUN" as const;
  await db.$transaction(async (tx) => {
    const route = await tx.modelRoute.upsert({
      where: { organizationId_taskClass_priority: { organizationId, taskClass, priority: 0 } },
      create: { organizationId, taskClass, priority: 0, provider: PROVIDER, model }, update: { provider: PROVIDER, model, enabled: true },
    });
    await tx.mediaPricing.upsert({ where: { organizationId_provider_model: { organizationId, provider: PROVIDER, model } }, create: { organizationId, provider: PROVIDER, model, unit, ...price }, update: { unit, ...price } });
    await audit(ctx, { action: "media-model.save", entityType: "ModelRoute", entityId: route.id, riskLevel: 2, metadata: { taskClass, model, pricePerUnit: price.pricePerUnit } }, tx);
  });
}

const requestSchema = z.object({ workflowId: z.string().min(1).max(64), taskClass: z.enum(["IMAGE", "VIDEO"]), index: z.coerce.number().int().min(0).max(20) });

/** Una persona confirma generar un archivo del lanzamiento. Reserva su precio dentro del tope del lanzamiento y del mes. */
export async function requestMedia(ctx: TenantContext, raw: unknown, env: Env = process.env): Promise<MediaAsset> {
  assertCan(ctx, "data:write");
  assertCan(ctx, "ai:run");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede confirmar una generación de pago.");
  const { workflowId, taskClass, index } = parseInput(requestSchema, raw);
  const step = await db.workflowStep.findFirst({ where: { workflowId, organizationId: ctx.organizationId, key: "media", status: "COMPLETED" }, orderBy: { revision: "desc" } });
  if (!step) throw new NotFoundError("La propuesta creativa");
  const output = step.output as { images?: { prompt: string }[]; videoPrompts?: { prompt: string }[] } | null;
  const prompt = (taskClass === "IMAGE" ? output?.images : output?.videoPrompts)?.[index]?.prompt;
  if (!prompt) throw new NotFoundError("Ese prompt");
  const model = (await getMediaModels(ctx, env))[taskClass];
  if (model.problem) throw new PolicyError(model.problem);

  const asset = await db.$transaction(async (tx) => {
    // El bloqueo de la organización evita que dos confirmaciones simultáneas superen un tope.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`media:${ctx.organizationId}`}))`;
    const busy = await tx.mediaAsset.count({ where: { workflowStepId: step.id, prompt, status: { in: ["PENDING", "RUNNING"] } } });
    if (busy) throw new PolicyError("Este archivo ya se está generando.");
    if (!model.simulated) {
      const now = new Date();
      const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const [org, workflow, usage, monthMedia, runs, media] = await Promise.all([
        tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { aiMonthlyBudgetUsd: true } }),
        tx.workflow.findUniqueOrThrow({ where: { id: workflowId }, select: { budgetUsd: true } }),
        tx.aiUsage.aggregate({ where: { organizationId: ctx.organizationId, createdAt: { gte: month } }, _sum: { costUsd: true } }),
        tx.mediaAsset.aggregate({ where: { organizationId: ctx.organizationId, createdAt: { gte: month } }, _sum: { costUsd: true } }),
        tx.agentRun.aggregate({ where: { workflowStep: { workflowId } }, _sum: { costUsd: true } }),
        tx.mediaAsset.aggregate({ where: { workflowId }, _sum: { costUsd: true } }),
      ]);
      const price = dec(model.priceUsd);
      if (dec(usage._sum.costUsd).plus(dec(monthMedia._sum.costUsd)).plus(price).gt(dec(org.aiMonthlyBudgetUsd))) throw new PolicyError("Superaría el presupuesto mensual de IA de la empresa.");
      if (dec(runs._sum.costUsd).plus(dec(media._sum.costUsd)).plus(price).gt(dec(workflow.budgetUsd))) throw new PolicyError(`Superaría el tope de ${workflow.budgetUsd.toString()} USD de este lanzamiento.`);
    }
    const created = await tx.mediaAsset.create({
      data: {
        organizationId: ctx.organizationId, workflowId, workflowStepId: step.id, taskClass, prompt, units: 1,
        ...(model.simulated
          ? { provider: "mock", model: "simulado", simulated: true, status: "SUCCEEDED" as const, costUsd: 0, costStatus: "FREE" as const, finishedAt: new Date() }
          : { provider: PROVIDER, model: model.model!, costUsd: model.priceUsd, costStatus: "CALCULATED" as const }),
      },
    });
    await audit(ctx, { action: "media.request", entityType: "MediaAsset", entityId: created.id, riskLevel: 2, metadata: { taskClass, model: created.model, priceUsd: model.simulated ? "0" : model.priceUsd, simulated: model.simulated } }, tx);
    return created;
  });
  if (!asset.simulated) await enqueueJob(ctx, MEDIA_JOB, { assetId: asset.id }, { idempotencyKey: `media:${asset.id}` });
  return asset;
}

const isMp4 = (bytes: Uint8Array) => bytes.byteLength > 12 && String.fromCharCode(...bytes.subarray(4, 8)) === "ftyp";

export interface MediaDeps extends ReplicateDeps { signal?: AbortSignal; storage?: FileStorage; sleep?: (ms: number) => Promise<void> }

/** Tarea de cola: crea la predicción una sola vez, espera el resultado y guarda una copia propia. */
export async function generateMediaAsset(ctx: TenantContext, assetId: string, deps: MediaDeps = {}): Promise<{ assetId: string; status: string }> {
  assertCan(ctx, "ai:run");
  const asset = await db.mediaAsset.findFirst({ where: { id: assetId, organizationId: ctx.organizationId } });
  if (!asset) throw new NotFoundError("El archivo");
  if (asset.status !== "PENDING" && asset.status !== "RUNNING") return { assetId, status: asset.status };
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const fail = async (error: string, cost: "none" | "unknown") => {
    await db.mediaAsset.updateMany({ where: { id: assetId, status: { in: ["PENDING", "RUNNING"] } }, data: { status: "FAILED", error: error.slice(0, 500), finishedAt: new Date(), ...(cost === "none" ? { costUsd: 0, costStatus: "CALCULATED" } : { costStatus: "UNKNOWN" }) } });
    return { assetId, status: "FAILED" };
  };
  /** Los errores transitorios vuelven a la cola con el estado ya guardado. */
  const retry = (message: string) => new AppError(message, "UPSTREAM");

  let prediction: Prediction;
  if (asset.externalId) {
    prediction = { id: asset.externalId, status: "processing", outputUrl: null };
  } else {
    // En curso y sin identificador: el proceso murió justo al pedirlo. No se repite para no pagar dos veces.
    const { count } = await db.mediaAsset.updateMany({ where: { id: assetId, status: "PENDING" }, data: { status: "RUNNING" } });
    if (!count) return fail("Se interrumpió al pedirlo y no se sabe si Replicate lo cobró. Revisa tu cuenta antes de repetir.", "unknown");
    try {
      const input = (asset.workflowStepId ? await ratioFor(asset) : null) ?? "9:16";
      prediction = await createPrediction(asset.model, { prompt: asset.prompt, aspect_ratio: input }, deps);
    } catch (error) {
      if (!(error instanceof ReplicateError)) throw error;
      if (error.kind === "RETRY") {
        await db.mediaAsset.update({ where: { id: assetId }, data: { status: "PENDING" } });
        throw retry(error.message);
      }
      return fail(error.message, error.kind === "REJECTED" ? "none" : "unknown");
    }
    await db.mediaAsset.update({ where: { id: assetId }, data: { externalId: prediction.id } });
  }
  while (prediction.status === "starting" || prediction.status === "processing") {
    if (deps.signal?.aborted) throw retry("La generación sigue en curso.");
    await sleep(POLL_MS);
    try {
      prediction = await getPrediction(prediction.id, deps);
    } catch (error) {
      throw error instanceof ReplicateError ? retry(error.message) : error;
    }
  }
  if (prediction.status !== "succeeded" || !prediction.outputUrl) return fail("Replicate no pudo generar el archivo.", "unknown");

  const kind = asset.taskClass === "VIDEO" ? "VIDEO" : "IMAGE";
  let bytes: Uint8Array;
  try {
    bytes = await downloadOutput(prediction.outputUrl, MAX_BYTES[kind], deps);
  } catch (error) {
    if (!(error instanceof ReplicateError)) throw error;
    if (error.kind === "RETRY") throw retry(error.message);
    return fail(error.message, "unknown");
  }
  const ext = kind === "VIDEO" ? (isMp4(bytes) ? "mp4" : null) : detectImageType(bytes)?.ext ?? null;
  if (!ext) return fail("El archivo generado no tiene un formato admitido.", "unknown");
  const storageKey = `org/${ctx.organizationId}/media/${randomUUID()}.${ext}`;
  await (deps.storage ?? getFileStorage()).put(storageKey, bytes, kind === "VIDEO" ? "video/mp4" : `image/${ext === "jpg" ? "jpeg" : ext}`);
  await db.$transaction(async (tx) => {
    await tx.mediaAsset.update({ where: { id: assetId }, data: { status: "SUCCEEDED", storageKey, finishedAt: new Date(), error: null } });
    await audit(ctx, { action: "media.finish", entityType: "MediaAsset", entityId: assetId, riskLevel: 1, metadata: { model: asset.model } }, tx);
  });
  return { assetId, status: "SUCCEEDED" };
}

async function ratioFor(asset: MediaAsset): Promise<string | null> {
  const step = await db.workflowStep.findUnique({ where: { id: asset.workflowStepId! }, select: { output: true } });
  const images = (step?.output as { images?: { prompt: string; ratio: string }[] } | null)?.images ?? [];
  return images.find((i) => i.prompt === asset.prompt)?.ratio ?? null;
}

/** Archivo generado, solo para miembros de la organización dueña. */
export async function readMediaFile(ctx: TenantContext, assetId: string, deps: { storage?: FileStorage } = {}): Promise<{ body: Uint8Array; mime: string; fileName: string }> {
  assertCan(ctx, "data:read");
  const asset = await db.mediaAsset.findFirst({ where: { id: assetId, organizationId: ctx.organizationId, status: "SUCCEEDED", storageKey: { not: null } } });
  const body = asset ? await (deps.storage ?? getFileStorage()).read(asset.storageKey!) : null;
  const mime = body ? (isMp4(body) ? "video/mp4" : detectImageType(body)?.mime) : null;
  if (!body || !mime) throw new NotFoundError("El archivo");
  return { body, mime, fileName: asset!.storageKey!.split("/").pop()! };
}
