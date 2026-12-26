import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { isFreeProvider, missingConfig } from "@/server/ai/registry";
import { planRoutes, routeLabel, TEXT_TASK_CLASSES, type RouteCandidate, type TextTaskClass } from "@/server/ai/router";
import { PROVIDER_IDS, type ProviderId } from "@/server/ai/types";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, parseInput } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";

// Rutas de modelos por clase de tarea: prioridad 0 = principal, las demás son respaldos en orden.

type Env = Record<string, string | undefined>;

export const MAX_ROUTE_PRIORITY = 2;
export const routeProviders = PROVIDER_IDS.filter((p) => p !== "mock");

export const modelRouteInputSchema = z.object({
  taskClass: z.enum(TEXT_TASK_CLASSES as [TextTaskClass, ...TextTaskClass[]], { error: "Elige un tipo de tarea." }),
  priority: z.coerce.number({ error: "Elige el orden." }).int().min(0).max(MAX_ROUTE_PRIORITY),
  provider: z.enum(routeProviders as [ProviderId, ...ProviderId[]], { error: "Elige un proveedor." }),
  model: z.string().trim().min(1, "Indica el modelo.").max(100).regex(/^[A-Za-z0-9._:/@-]+$/, "Usa el identificador exacto del modelo, sin espacios."),
});

function assertHumanSettings(ctx: TenantContext) {
  assertCan(ctx, "settings:manage");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede cambiar las rutas de modelos.");
}

/** Crea o sustituye la ruta de esa clase y ese orden. */
export async function saveModelRoute(ctx: TenantContext, raw: unknown) {
  assertHumanSettings(ctx);
  const { taskClass, priority, provider, model } = parseInput(modelRouteInputSchema, raw);
  const key = { organizationId: ctx.organizationId, taskClass, priority };
  return db.$transaction(async (tx) => {
    const before = await tx.modelRoute.findUnique({ where: { organizationId_taskClass_priority: key } });
    const route = await tx.modelRoute.upsert({
      where: { organizationId_taskClass_priority: key },
      create: { ...key, provider, model },
      update: { provider, model, enabled: true },
    });
    await audit(ctx, {
      action: before ? "model-route.update" : "model-route.create",
      entityType: "ModelRoute", entityId: route.id, riskLevel: 2,
      metadata: { taskClass, priority, before: before ? routeLabel(before) : null, after: routeLabel(route) },
    }, tx);
    return route;
  });
}

export async function deleteModelRoute(ctx: TenantContext, routeId: string) {
  assertHumanSettings(ctx);
  const route = await db.modelRoute.findFirst({ where: { id: routeId, organizationId: ctx.organizationId } });
  if (!route) throw new NotFoundError("La ruta");
  await db.$transaction(async (tx) => {
    await tx.modelRoute.delete({ where: { id: route.id } });
    await audit(ctx, { action: "model-route.delete", entityType: "ModelRoute", entityId: route.id, riskLevel: 2, metadata: { taskClass: route.taskClass, priority: route.priority, route: routeLabel(route) } }, tx);
  });
}

export interface RouteView {
  id: string;
  priority: number;
  provider: string;
  model: string;
  /** Motivo por el que no se puede usar, o null si está lista. */
  blocked: string | null;
}

export interface TaskClassRouting {
  taskClass: TextTaskClass;
  /** Primer modelo que se usará de verdad, o null si ninguno está listo. */
  active: RouteCandidate | null;
  /** false: sin rutas propias, usa el proveedor global de .env. */
  routed: boolean;
  /** Por qué no hay ninguno listo. */
  problem: string | null;
  routes: RouteView[];
}

/** Rutas de cada clase con su estado real: clave definida (sí o no) y tarifa registrada. */
export async function getModelRouting(ctx: TenantContext, env: Env = process.env): Promise<TaskClassRouting[]> {
  assertCan(ctx, "data:read");
  const [rows, pricing] = await Promise.all([
    db.modelRoute.findMany({ where: { organizationId: ctx.organizationId, enabled: true }, orderBy: { priority: "asc" } }),
    db.modelPricing.findMany({ where: { organizationId: ctx.organizationId }, select: { provider: true, model: true } }),
  ]);
  const priced = new Set(pricing.map(routeLabel));
  const missingPrice = (r: { provider: string; model: string }) =>
    isFreeProvider(r.provider as ProviderId) || priced.has(routeLabel(r)) ? null : `Falta la tarifa de ${routeLabel(r)}.`;

  return TEXT_TASK_CLASSES.map((taskClass) => {
    const own = rows.filter((r) => r.taskClass === taskClass);
    const plan = planRoutes(own, env);
    const active = plan.candidates.find((c) => !missingPrice(c)) ?? null;
    const reasons = [...plan.skipped.map((s) => s.reason), ...plan.candidates.map(missingPrice)].filter((r): r is string => Boolean(r));
    return {
      taskClass,
      active,
      routed: plan.routed,
      problem: active ? null : [...new Set(reasons)].join(" "),
      routes: own.map((r) => ({ id: r.id, priority: r.priority, provider: r.provider, model: r.model, blocked: missingConfig(r.provider as ProviderId, env) ?? missingPrice(r) })),
    };
  });
}
