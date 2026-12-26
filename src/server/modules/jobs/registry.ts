import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { AppError, PolicyError } from "@/server/errors";
import { autoImportWinners, type AutoImportSummary } from "@/server/modules/catalog/auto-import";
import { catalogSyncPayload, scoutPayload } from "@/server/modules/catalog/schemas";
import { candidatesToScout, scoutCandidate } from "@/server/modules/catalog/service";
import { syncCatalog } from "@/server/modules/catalog/sync";
import { suggestFollowup } from "@/server/modules/crm/leads";
import { leadsToQualify, qualifyLead } from "@/server/modules/crm/qualification";
import { getFunnel } from "@/server/modules/funnels/service";
import { analyzeSourcesWithAgent } from "@/server/modules/research/service";
import { SALES_PAGE_FLOW_TIMEOUT_MS } from "@/server/modules/sales-page-flow/budget";
import { runSalesPageFlowStep } from "@/server/modules/sales-page-flow/service";
import { salesPageCopyBlocker } from "@/server/modules/sales-pages/content";
import { generateWithCopywriter } from "@/server/modules/sales-pages/service";
import { generateMediaAsset } from "@/server/modules/media/service";
import { flowSpendContext, runWorkflowStep, wakeWorkflowForFlow } from "@/server/modules/workflows/engine";
import type { Permission, TenantContext } from "@/server/permissions";
import type { CopywriteNote } from "./results";
import { MEDIA_JOB_TIMEOUT_MS, WORKFLOW_STEP_TIMEOUT_MS } from "./timeouts";

const MISSING_OFFER_REASON = "Página de venta sin oferta aprobada: crea la oferta y pide su aprobación, o usa «Crear embudo con IA» en el producto.";

// Catálogo cerrado de tareas en segundo plano. Solo se ejecutan los tipos registrados aquí, con su
// carga validada por Zod: nunca código ni consultas arbitrarias.

export interface JobRunContext {
  signal: AbortSignal;
  now: Date;
}

interface BaseDefinition<S extends z.ZodType> {
  label: string;
  description: string;
  payload: S;
  /** Permiso que necesita quien la encola (y que debe seguir teniendo al ejecutarse). */
  permission: Permission;
  /** Puede programarse de forma periódica desde la administración. */
  schedulable: boolean;
  defaults: { priority: number; maxAttempts: number; timeoutMs: number };
}

export interface OrgJobDefinition<S extends z.ZodType = z.ZodType> extends BaseDefinition<S> {
  scope: "organization";
  run(ctx: TenantContext, payload: z.infer<S>, run: JobRunContext): Promise<unknown>;
}

export interface SystemJobDefinition<S extends z.ZodType = z.ZodType> extends BaseDefinition<S> {
  scope: "system";
  run(payload: z.infer<S>, run: JobRunContext): Promise<unknown>;
}

export type JobDefinition = OrgJobDefinition | SystemJobDefinition;

function defineOrgJob<S extends z.ZodType>(def: Omit<OrgJobDefinition<S>, "scope">): OrgJobDefinition {
  return { ...def, scope: "organization" } as OrgJobDefinition;
}

function defineSystemJob<S extends z.ZodType>(def: Omit<SystemJobDefinition<S>, "scope">): SystemJobDefinition {
  return { ...def, scope: "system" } as SystemJobDefinition;
}

const suggestFollowups = defineOrgJob({
  label: "Sugerir seguimientos",
  description: "Pide al asistente de seguimiento un siguiente paso para prospectos reales abiertos, sin tareas pendientes y sin cambios recientes. Crea tareas; no envía mensajes.",
  payload: z.object({ maxLeads: z.coerce.number().int().min(1).max(20).default(5), staleDays: z.coerce.number().int().min(1).max(90).default(7) }),
  permission: "ai:run",
  schedulable: true,
  defaults: { priority: 0, maxAttempts: 2, timeoutMs: 300_000 },
  async run(ctx, payload, { signal, now }) {
    const leads = await db.lead.findMany({
      where: {
        organizationId: ctx.organizationId,
        dataOrigin: "REAL",
        stage: { notIn: ["WON", "LOST"] },
        updatedAt: { lt: new Date(now.getTime() - payload.staleDays * 86_400_000) },
        crmTasks: { none: { status: "OPEN" } },
      },
      select: { id: true },
      orderBy: { updatedAt: "asc" },
      take: payload.maxLeads,
    });
    const outcome = { considered: leads.length, tasks: 0, failed: 0, simulated: 0 };
    for (const lead of leads) {
      if (signal.aborted) break;
      const { result, task } = await suggestFollowup(ctx, lead.id);
      if (task) outcome.tasks += 1;
      else outcome.failed += 1;
      if (result.simulated) outcome.simulated += 1;
    }
    return outcome;
  },
});

const salesAgent = defineOrgJob({
  label: "Agente comercial",
  description: "Clasifica los prospectos reales abiertos que son nuevos o tuvieron actividad (caliente, tibio o frío) y, a los calientes y tibios sin tareas pendientes, les deja un mensaje de seguimiento redactado. No envía mensajes ni cambia etapas: una persona revisa y envía.",
  payload: z.object({ maxLeads: z.coerce.number().int().min(1).max(20).default(10) }),
  permission: "ai:run",
  schedulable: true,
  defaults: { priority: 1, maxAttempts: 2, timeoutMs: 600_000 },
  async run(ctx, payload, { signal, now }) {
    const ids = await leadsToQualify(ctx, payload.maxLeads);
    const outcome = { considered: ids.length, qualified: 0, hot: 0, drafts: 0, failed: 0, simulated: 0 };
    for (const id of ids) {
      if (signal.aborted) break;
      const { result, qualification } = await qualifyLead(ctx, id, { now });
      if (result.simulated) outcome.simulated += 1;
      if (!qualification) {
        outcome.failed += 1;
        continue;
      }
      outcome.qualified += 1;
      if (qualification.temperature === "HOT") outcome.hot += 1;
      if (qualification.temperature === "COLD") continue;
      const pending = await db.crmTask.count({ where: { organizationId: ctx.organizationId, leadId: id, status: "OPEN", createdByType: "AGENT" } });
      if (pending > 0 || signal.aborted) continue;
      const { task } = await suggestFollowup(ctx, id);
      if (task) outcome.drafts += 1;
    }
    return outcome;
  },
});

const analyzeSources = defineOrgJob({
  label: "Analizar fuentes de una investigación",
  description: "Ejecuta el investigador de mercado sobre las fuentes registradas y guarda los hallazgos.",
  payload: z.object({ researchId: z.string().min(1).max(64) }),
  permission: "ai:run",
  schedulable: false,
  defaults: { priority: 5, maxAttempts: 2, timeoutMs: 180_000 },
  async run(ctx, payload) {
    const result = await analyzeSourcesWithAgent(ctx, payload.researchId);
    return { runId: result.runId, status: result.status, simulated: result.simulated, saved: result.saved };
  },
});

const copywriteFunnel = defineOrgJob({
  label: "Redactar un embudo con IA",
  description: "Ejecuta el redactor sobre cada página en borrador del embudo, en orden. No publica ni cambia enlaces; las páginas publicadas se omiten.",
  payload: z.object({ funnelId: z.string().min(1).max(64), tone: z.string().trim().max(200).optional() }),
  permission: "ai:run",
  schedulable: false,
  defaults: { priority: 5, maxAttempts: 1, timeoutMs: 600_000 },
  async run(ctx, payload, { signal }) {
    const funnel = await getFunnel(ctx, payload.funnelId);
    const outcome = { pages: funnel.pages.length, done: 0, skipped: 0, failed: 0, simulated: 0, notes: [] as CopywriteNote[] };
    for (const page of funnel.pages) {
      if (signal.aborted) break;
      if (page.status !== "DRAFT") {
        outcome.skipped += 1;
        continue;
      }
      // Una página de venta sin oferta aprobada se omite sin llamar al agente; la nota dice cómo resolverlo.
      if (salesPageCopyBlocker(page) === "missing_approved_offer") {
        outcome.skipped += 1;
        outcome.notes.push({ pageId: page.id, title: page.title, reason: MISSING_OFFER_REASON, code: "missing_approved_offer" });
        continue;
      }
      try {
        const result = await generateWithCopywriter(ctx, page.id, { tone: payload.tone || null });
        if (result.status === "SUCCEEDED") outcome.done += 1;
        else outcome.failed += 1;
        if (result.simulated) outcome.simulated += 1;
      } catch (error) {
        // Una página que no se puede redactar no detiene el resto.
        if (!(error instanceof PolicyError)) throw error;
        outcome.skipped += 1;
        outcome.notes.push({ pageId: page.id, title: page.title, reason: error.message.slice(0, 300), code: "policy" });
      }
    }
    return outcome;
  },
});

const salesPageFlow = defineOrgJob({
  label: "Crear embudo con IA",
  description: "Avanza el flujo del embudo de un producto: oferta, aprobación humana, tipo de embudo y diseño, redacción y revisión de cada página. Se detiene en la aprobación y, si el siguiente paso no cabe en el tiempo que queda, continúa en otra tarea. No aprueba, no publica ni envía nada.",
  payload: z.object({ flowId: z.string().trim().min(1).max(64) }),
  permission: "ai:run",
  schedulable: false,
  // Cada paso cabe solo en este tiempo (peor caso calculado en budget.ts); entre pasos, el flujo se
  // releva a otra tarea si el siguiente no cabe en lo que queda.
  defaults: { priority: 5, maxAttempts: 1, timeoutMs: SALES_PAGE_FLOW_TIMEOUT_MS },
  // El tiempo se mide desde que empieza el manejador (donde arranca el límite de la tarea), no desde `now`:
  // en un lote, `now` es la hora del reclamo y puede ser anterior.
  async run(ctx, payload, { signal }) {
    const scoped = await flowSpendContext(ctx, payload.flowId);
    try {
      return await runSalesPageFlowStep(scoped, payload.flowId, signal, undefined, { startedAt: new Date(), timeoutMs: SALES_PAGE_FLOW_TIMEOUT_MS });
    } finally {
      await wakeWorkflowForFlow(ctx, payload.flowId);
    }
  },
});

const workflowStep = defineOrgJob({
  label: "Paso de un lanzamiento",
  description: "Ejecuta un agente del Centro de mando (investigar, guion, construir, creatividades o técnica) y encola los que dependen de él. Se detiene en la aprobación de la persona.",
  payload: z.object({ stepId: z.string().trim().min(1).max(64) }),
  permission: "ai:run",
  schedulable: false,
  defaults: { priority: 8, maxAttempts: 2, timeoutMs: WORKFLOW_STEP_TIMEOUT_MS },
  run: (ctx, payload, { signal }) => runWorkflowStep(ctx, payload.stepId, signal),
});

const mediaGenerate = defineOrgJob({
  label: "Generar imagen o video",
  description: "Genera un archivo que una persona confirmó con su coste a la vista. Si se interrumpe, retoma la espera sin volver a pagar.",
  payload: z.object({ assetId: z.string().trim().min(1).max(64) }),
  permission: "ai:run",
  schedulable: false,
  defaults: { priority: 6, maxAttempts: 3, timeoutMs: MEDIA_JOB_TIMEOUT_MS },
  run: (ctx, payload, { signal }) => generateMediaAsset(ctx, payload.assetId, { signal }),
});

const catalogSync = defineOrgJob({
  label: "Traer candidatos de Dropi",
  description: "Lee el catálogo de Dropi (solo lectura) o el catálogo simulado y guarda los productos como candidatos en Descubrir. No crea productos ni pedidos.",
  payload: catalogSyncPayload,
  permission: "data:write",
  schedulable: true,
  defaults: { priority: 0, maxAttempts: 2, timeoutMs: 300_000 },
  run: (ctx, payload, run) => syncCatalog(ctx, payload, run),
});

const scoutCandidates = defineOrgJob({
  label: "Analizar candidatos con IA",
  description: "Puntúa y clasifica candidatos de Descubrir con el buscador de productos. En modo dueño único, y si está activado, importa los ganadores como borrador. No publica, no compra ni gasta.",
  payload: scoutPayload,
  permission: "ai:run",
  schedulable: false,
  defaults: { priority: 5, maxAttempts: 1, timeoutMs: 600_000 },
  async run(ctx, payload, { signal }) {
    const ids = "candidateIds" in payload ? payload.candidateIds : await candidatesToScout(ctx, { max: payload.max });
    const outcome = { considered: ids.length, analyzed: 0, failed: 0, simulated: 0, stoppedByBudget: false };
    const analyzedNow: { id: string; simulated: boolean }[] = [];
    for (const id of ids) {
      if (signal.aborted) break;
      try {
        const { result, analyzed, simulated } = await scoutCandidate(ctx, id);
        if (analyzed) {
          outcome.analyzed += 1;
          analyzedNow.push({ id, simulated });
        } else outcome.failed += 1;
        if (simulated) outcome.simulated += 1;
        // Sin presupuesto no tiene sentido seguir con el resto.
        if (result.status === "BUDGET_EXCEEDED") {
          outcome.stoppedByBudget = true;
          break;
        }
      } catch (error) {
        // Un candidato que no existe o ya está descartado no detiene el resto.
        if (!(error instanceof AppError)) throw error;
        outcome.failed += 1;
      }
    }
    if (signal.aborted) return outcome;
    let autoImport: AutoImportSummary;
    try {
      autoImport = await autoImportWinners(ctx, analyzedNow, { signal });
    } catch (error) {
      // El análisis ya está guardado: un fallo de la importación automática no lo deshace.
      if (!(error instanceof AppError)) console.error("[dropi.scout-candidates] importación automática:", error instanceof Error ? error.name : typeof error);
      autoImport = { mode: "on", memberCount: 0, imported: [], skipped: { ERROR: 1 }, flows: { started: 0, existing: 0, failed: 0 } };
    }
    return { ...outcome, autoImport };
  },
});

const RETENTION_DAYS = 30;

const cleanup = defineSystemJob({
  label: "Limpieza",
  description: `Borra sesiones, verificaciones y contadores de límite caducados, y tareas terminadas hace más de ${RETENTION_DAYS} días.`,
  payload: z.object({}),
  permission: "jobs:manage",
  schedulable: false,
  defaults: { priority: -10, maxAttempts: 3, timeoutMs: 60_000 },
  async run(_payload, { now }) {
    const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000);
    const [sessions, verifications, jobs, rateLimits] = await Promise.all([
      db.session.deleteMany({ where: { expiresAt: { lt: now } } }),
      db.verification.deleteMany({ where: { expiresAt: { lt: now } } }),
      db.job.deleteMany({ where: { status: { in: ["SUCCEEDED", "CANCELLED", "FAILED"] }, finishedAt: { lt: cutoff } } }),
      db.rateLimitBucket.deleteMany({ where: { expiresAt: { lt: now } } }),
    ]);
    return { sessions: sessions.count, verifications: verifications.count, jobs: jobs.count, rateLimits: rateLimits.count };
  },
});

export const JOB_TYPES: Record<string, JobDefinition> = {
  "crm.qualify-leads": salesAgent,
  "crm.suggest-followups": suggestFollowups,
  "dropi.catalog-sync": catalogSync,
  "dropi.scout-candidates": scoutCandidates,
  "funnel.copywrite": copywriteFunnel,
  "research.analyze-sources": analyzeSources,
  "sales-page.flow": salesPageFlow,
  "media.generate": mediaGenerate,
  "system.cleanup": cleanup,
  "workflow.step": workflowStep,
};

export function jobDefinition(type: string): JobDefinition | undefined {
  return Object.hasOwn(JOB_TYPES, type) ? JOB_TYPES[type] : undefined;
}
