import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { Confidence, DataOrigin, ExperimentStatus, ExperimentType, FindingCategory, FindingKind, ResearchStatus } from "@/generated/prisma/enums";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { NotFoundError, parseInput, ValidationError } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { runAgent, type RunnerDeps } from "@/server/modules/agents/runner";
import { currency, id, optionalDate, optionalId, optionalInt, optionalMoney, optionalText, optionalUrl, requiredText } from "@/server/validation";

export const researchInputSchema = z.object({
  title: requiredText(200, "Escribe un título."),
  niche: requiredText(300, "Describe el nicho o mercado."),
  customerProfile: requiredText(2000, "Describe el perfil del cliente."),
  problems: optionalText(5000),
  existingSolutions: optionalText(5000),
  risks: optionalText(5000),
  demandHypothesis: optionalText(3000),
  validationRecommendation: optionalText(3000),
  productId: optionalId,
  status: z.enum(ResearchStatus).default("DRAFT"),
});

export const sourceInputSchema = z.object({
  researchId: id,
  title: requiredText(300, "Escribe el título de la fuente."),
  url: optionalUrl,
  publisher: optionalText(200),
  accessedAt: z.coerce.date({ error: "Indica la fecha de consulta." }),
  notes: optionalText(8000),
});

export const findingInputSchema = z.object({
  researchId: id,
  kind: z.enum(FindingKind, { error: "Elige el tipo de hallazgo." }),
  category: z.enum(FindingCategory).default("OTHER"),
  statement: requiredText(2000, "Escribe el hallazgo."),
  confidence: z.enum(Confidence).default("LOW"),
  sourceId: optionalId,
});

export const competitorInputSchema = z.object({
  researchId: id,
  name: requiredText(200, "Escribe el nombre del competidor."),
  url: optionalUrl,
  observedPrice: optionalMoney(),
  currency: z.preprocess((v) => (v === "" ? undefined : v), currency.optional()).transform((v) => v ?? null),
  notes: optionalText(3000),
  sourceId: optionalId,
});

export const experimentInputSchema = z.object({
  researchId: id,
  type: z.enum(ExperimentType),
  title: requiredText(200, "Escribe un título."),
  hypothesis: requiredText(2000, "Escribe la hipótesis."),
  successCriteria: requiredText(1000, "Define el criterio de éxito."),
});

export const experimentResultSchema = z.object({
  status: z.enum(ExperimentStatus),
  participants: optionalInt(0, 1_000_000),
  positiveSignals: optionalInt(0, 1_000_000),
  resultSummary: optionalText(5000),
  conductedAt: optionalDate,
  dataOrigin: z.enum(DataOrigin).default("REAL"),
});

const detailInclude = {
  product: { select: { id: true, name: true } },
  sources: { orderBy: { createdAt: "asc" } },
  findings: { orderBy: { createdAt: "asc" }, include: { source: { select: { id: true, title: true } } } },
  competitors: { orderBy: { createdAt: "asc" }, include: { source: { select: { id: true, title: true } } } },
  experiments: { orderBy: { createdAt: "asc" } },
} satisfies Prisma.ResearchInclude;

export type ResearchDetail = Prisma.ResearchGetPayload<{ include: typeof detailInclude }>;

export async function listResearches(ctx: TenantContext, filters: { q?: string; status?: string } = {}) {
  assertCan(ctx, "data:read");
  const where: Prisma.ResearchWhereInput = { organizationId: ctx.organizationId };
  if (filters.q) where.title = { contains: filters.q.slice(0, 100), mode: "insensitive" };
  const status = z.enum(ResearchStatus).safeParse(filters.status);
  where.status = status.success ? status.data : { not: "ARCHIVED" };
  return db.research.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: 200,
    include: { _count: { select: { sources: true, findings: true, experiments: true } }, product: { select: { name: true } } },
  });
}

export async function getResearch(ctx: TenantContext, researchId: string): Promise<ResearchDetail> {
  assertCan(ctx, "data:read");
  const research = await db.research.findFirst({ where: { id: researchId, organizationId: ctx.organizationId }, include: detailInclude });
  if (!research) throw new NotFoundError("La investigación");
  return research;
}

async function assertResearch(ctx: TenantContext, researchId: string) {
  const research = await db.research.findFirst({ where: { id: researchId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!research) throw new NotFoundError("La investigación");
}

async function assertProduct(ctx: TenantContext, productId: string | null) {
  if (!productId) return;
  const product = await db.product.findFirst({ where: { id: productId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!product) throw new ValidationError("Revisa los campos marcados.", { productId: ["El producto no existe."] });
}

/** La fuente debe pertenecer a la misma investigación (y por tanto a la organización). */
async function assertSource(ctx: TenantContext, researchId: string, sourceId: string | null) {
  if (!sourceId) return;
  const source = await db.researchSource.findFirst({ where: { id: sourceId, researchId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!source) throw new ValidationError("Revisa los campos marcados.", { sourceId: ["La fuente no pertenece a esta investigación."] });
}

export async function createResearch(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(researchInputSchema, raw);
  await assertProduct(ctx, input.productId);
  return db.$transaction(async (tx) => {
    const research = await tx.research.create({ data: { ...input, organizationId: ctx.organizationId, createdById: ctx.userId } });
    await audit(ctx, { action: "research.create", entityType: "Research", entityId: research.id, riskLevel: 1 }, tx);
    return research;
  });
}

export async function updateResearch(ctx: TenantContext, researchId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  await assertResearch(ctx, researchId);
  const input = parseInput(researchInputSchema, raw);
  await assertProduct(ctx, input.productId);
  await db.$transaction(async (tx) => {
    await tx.research.update({ where: { id: researchId }, data: input });
    await audit(ctx, { action: "research.update", entityType: "Research", entityId: researchId, riskLevel: 1 }, tx);
  });
}

export async function addSource(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(sourceInputSchema, raw);
  await assertResearch(ctx, input.researchId);
  if (input.accessedAt.getTime() > Date.now() + 86_400_000) {
    throw new ValidationError("Revisa los campos marcados.", { accessedAt: ["La fecha de consulta no puede ser futura."] });
  }
  return db.$transaction(async (tx) => {
    const source = await tx.researchSource.create({ data: { ...input, organizationId: ctx.organizationId } });
    await audit(ctx, { action: "research.source.add", entityType: "ResearchSource", entityId: source.id, riskLevel: 1 }, tx);
    return source;
  });
}

/** Al borrar una fuente, los hechos que la citaban dejarían de estar respaldados: se impide. */
export async function deleteSource(ctx: TenantContext, sourceId: string) {
  assertCan(ctx, "data:write");
  const source = await db.researchSource.findFirst({ where: { id: sourceId, organizationId: ctx.organizationId }, select: { id: true, _count: { select: { findings: { where: { kind: "FACT" } } } } } });
  if (!source) throw new NotFoundError("La fuente");
  if (source._count.findings > 0) {
    throw new ValidationError("No se puede eliminar: hay hechos que citan esta fuente. Elimínalos o cámbialos a inferencia/hipótesis primero.");
  }
  await db.$transaction(async (tx) => {
    await tx.researchSource.delete({ where: { id: sourceId } });
    await audit(ctx, { action: "research.source.delete", entityType: "ResearchSource", entityId: sourceId, riskLevel: 1 }, tx);
  });
}

export async function addFinding(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(findingInputSchema, raw);
  await assertResearch(ctx, input.researchId);
  if (input.kind === "FACT" && !input.sourceId) {
    throw new ValidationError("Revisa los campos marcados.", { sourceId: ["Un hecho debe citar una fuente. Si no la tienes, regístralo como inferencia o hipótesis."] });
  }
  await assertSource(ctx, input.researchId, input.sourceId);
  return db.$transaction(async (tx) => {
    const finding = await tx.researchFinding.create({ data: { ...input, organizationId: ctx.organizationId } });
    await audit(ctx, { action: "research.finding.add", entityType: "ResearchFinding", entityId: finding.id, riskLevel: 1 }, tx);
    return finding;
  });
}

export async function deleteFinding(ctx: TenantContext, findingId: string) {
  assertCan(ctx, "data:write");
  const finding = await db.researchFinding.findFirst({ where: { id: findingId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!finding) throw new NotFoundError("El hallazgo");
  await db.$transaction(async (tx) => {
    await tx.researchFinding.delete({ where: { id: findingId } });
    await audit(ctx, { action: "research.finding.delete", entityType: "ResearchFinding", entityId: findingId, riskLevel: 1 }, tx);
  });
}

export async function addCompetitor(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(competitorInputSchema, raw);
  await assertResearch(ctx, input.researchId);
  if (input.observedPrice !== null && (!input.currency || !input.sourceId)) {
    throw new ValidationError("Revisa los campos marcados.", {
      ...(input.currency ? {} : { currency: ["Indica la moneda del precio observado."] }),
      ...(input.sourceId ? {} : { sourceId: ["Un precio observado debe citar la fuente donde se observó."] }),
    });
  }
  await assertSource(ctx, input.researchId, input.sourceId);
  return db.$transaction(async (tx) => {
    const competitor = await tx.competitor.create({ data: { ...input, organizationId: ctx.organizationId } });
    await audit(ctx, { action: "research.competitor.add", entityType: "Competitor", entityId: competitor.id, riskLevel: 1 }, tx);
    return competitor;
  });
}

export async function deleteCompetitor(ctx: TenantContext, competitorId: string) {
  assertCan(ctx, "data:write");
  const competitor = await db.competitor.findFirst({ where: { id: competitorId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!competitor) throw new NotFoundError("El competidor");
  await db.$transaction(async (tx) => {
    await tx.competitor.delete({ where: { id: competitorId } });
    await audit(ctx, { action: "research.competitor.delete", entityType: "Competitor", entityId: competitorId, riskLevel: 1 }, tx);
  });
}

export async function addExperiment(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(experimentInputSchema, raw);
  await assertResearch(ctx, input.researchId);
  return db.$transaction(async (tx) => {
    const experiment = await tx.validationExperiment.create({ data: { ...input, organizationId: ctx.organizationId } });
    await audit(ctx, { action: "research.experiment.add", entityType: "ValidationExperiment", entityId: experiment.id, riskLevel: 1 }, tx);
    return experiment;
  });
}

export async function recordExperimentResult(ctx: TenantContext, experimentId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const experiment = await db.validationExperiment.findFirst({ where: { id: experimentId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!experiment) throw new NotFoundError("El experimento");
  const input = parseInput(experimentResultSchema, raw);
  if (input.positiveSignals !== null && input.participants !== null && input.positiveSignals > input.participants) {
    throw new ValidationError("Revisa los campos marcados.", { positiveSignals: ["No puede haber más señales positivas que participantes."] });
  }
  if (input.status === "DONE" && input.participants === null) {
    throw new ValidationError("Revisa los campos marcados.", { participants: ["Indica cuántos participantes hubo para cerrar el experimento."] });
  }
  await db.$transaction(async (tx) => {
    await tx.validationExperiment.update({ where: { id: experimentId }, data: input });
    await audit(ctx, { action: "research.experiment.result", entityType: "ValidationExperiment", entityId: experimentId, riskLevel: 1, metadata: { status: input.status, dataOrigin: input.dataOrigin } }, tx);
  });
}

/**
 * Ejecuta el investigador sobre las fuentes registradas y guarda sus hallazgos como borradores
 * vinculados a la ejecución. Los hechos solo se guardan si citan una fuente existente.
 */
export async function analyzeSourcesWithAgent(ctx: TenantContext, researchId: string, deps?: RunnerDeps) {
  assertCan(ctx, "data:write");
  const research = await getResearch(ctx, researchId);
  if (research.sources.length === 0) throw new ValidationError("Registra al menos una fuente antes de analizarlas con IA.");
  const sources = research.sources.slice(0, 20);
  const result = await runAgent(ctx, "market-researcher", {
    topic: `${research.title} — ${research.niche}`.slice(0, 300),
    market: research.customerProfile.slice(0, 200),
    notes: research.problems?.slice(0, 4000) ?? null,
    sources: sources.map((s) => ({ title: s.title, url: s.url, publishedAt: s.accessedAt.toISOString().slice(0, 10), excerpt: (s.notes ?? s.title).slice(0, 8000) })),
  }, { deps });

  if (result.status === "SUCCEEDED" && result.output) {
    const findings = result.output.findings.filter((f) => f.kind !== "FACT" || (f.sourceIndex !== null && sources[f.sourceIndex]));
    await db.$transaction(async (tx) => {
      await tx.researchFinding.createMany({
        data: findings.map((f) => ({
          organizationId: ctx.organizationId,
          researchId,
          kind: f.kind,
          category: f.category,
          statement: f.statement.slice(0, 2000),
          confidence: f.confidence,
          sourceId: f.sourceIndex !== null ? (sources[f.sourceIndex]?.id ?? null) : null,
          agentRunId: result.runId,
        })),
      });
      await audit(ctx, { action: "research.agent.findings", entityType: "Research", entityId: researchId, riskLevel: 1, metadata: { agentRunId: result.runId, count: findings.length } }, tx);
    });
    return { ...result, saved: findings.length };
  }
  return { ...result, saved: 0 };
}

/** Propone experimentos de validación a partir de los hallazgos (se guardan como planificados). */
export async function suggestExperimentsWithAgent(ctx: TenantContext, researchId: string, deps?: RunnerDeps) {
  assertCan(ctx, "data:write");
  const research = await getResearch(ctx, researchId);
  if (research.findings.length === 0) throw new ValidationError("Registra hallazgos antes de pedir oportunidades.");
  const result = await runAgent(ctx, "opportunity-analyst", {
    topic: `${research.title} — ${research.niche}`.slice(0, 300),
    findings: research.findings.slice(0, 60).map((f) => ({ kind: f.kind, category: f.category, statement: f.statement, confidence: f.confidence })),
  }, { deps });

  if (result.status === "SUCCEEDED" && result.output) {
    const opportunities = result.output.opportunities.slice(0, 5);
    await db.$transaction(async (tx) => {
      await tx.validationExperiment.createMany({
        data: opportunities.map((o) => ({
          organizationId: ctx.organizationId,
          researchId,
          type: o.experiment.type,
          title: o.title.slice(0, 200),
          hypothesis: `${o.experiment.hypothesis}\n\nProblema: ${o.problem}\nPúblico: ${o.audience}\nRiesgos: ${o.risks.join("; ")}`.slice(0, 2000),
          successCriteria: o.experiment.successCriteria.slice(0, 1000),
        })),
      });
      await audit(ctx, { action: "research.agent.experiments", entityType: "Research", entityId: researchId, riskLevel: 1, metadata: { agentRunId: result.runId, count: opportunities.length } }, tx);
    });
    return { ...result, saved: opportunities.length };
  }
  return { ...result, saved: 0 };
}

/** Ejecuciones de agente asociadas a hallazgos (para marcar los simulados en la interfaz). */
export async function findingRunsInfo(ctx: TenantContext, runIds: string[]) {
  if (runIds.length === 0) return new Map<string, { simulated: boolean }>();
  const runs = await db.agentRun.findMany({ where: { organizationId: ctx.organizationId, id: { in: runIds } }, select: { id: true, simulated: true } });
  return new Map(runs.map((r) => [r.id, { simulated: r.simulated }]));
}
