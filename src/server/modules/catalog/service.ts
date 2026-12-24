import "server-only";
import { z } from "zod";
import type { CatalogCandidate, Prisma } from "@/generated/prisma/client";
import type { CatalogCandidateStatus, DataOrigin } from "@/generated/prisma/enums";
import { dec, type Decimal } from "@/lib/money";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { ForbiddenError, NotFoundError, parseInput, PolicyError, ValidationError } from "@/server/errors";
import { runAgent, type AgentRunResult, type RunnerDeps } from "@/server/modules/agents/runner";
import type { ProductScoutInput, ProductScoutOutput } from "@/server/modules/agents/definitions/product-scout";
import { addExternalImagesInTx } from "@/server/modules/products/images";
import { createProductInTx, productInputSchema } from "@/server/modules/products/service";
import type { SOLE_OWNER_RULE } from "@/server/modules/organizations/sole-owner";
import { assertAgentMayPerform, assertCan, type TenantContext } from "@/server/permissions";
import { optionalMoney } from "@/server/validation";
import { storedBreakdownSchema, assumptionsSnapshotSchema, type AssumptionsSnapshot, type StoredBreakdown } from "./schemas";
import { autoImportEligibility, candidateMargin, composeScore, computeScoutData, type ScoutAssumptions } from "./scoring";
import { getScoutAssumptions, getScoutSettings } from "./settings";

// Candidatos de Descubrir: listar, ver, descartar, importar y analizar con el agente `product-scout`.
// Importar a mano exige una persona (`importCandidate`); la vía automática del modo dueño único está en
// `auto-import.ts` y usa el mismo núcleo (`importCandidateInTx`).

export const CANDIDATE_LIST_LIMIT = 100;
const CANDIDATE_SCAN_LIMIT = 500;
export const SIMULATED_SUFFIX = " (simulado)";
export const DROPI_SUPPLIER_NAME = "Dropi";
export const SIMULATED_SUPPLIER_NAME = "Catálogo simulado";

// ---------------------------------------------------------------------------
// Filtros de la lista (URL)

export const CANDIDATE_TABS = ["revisar", "descartados", "importados"] as const;
export type CandidateTab = (typeof CANDIDATE_TABS)[number];
export const VERDICT_FILTERS = { ganador: "GANADOR", prometedor: "PROMETEDOR", descartar: "DESCARTAR", "sin-analizar": null } as const;
export type VerdictFilter = keyof typeof VERDICT_FILTERS;
export const SCORE_FILTERS = ["45", "70"] as const;
export const ORIGIN_FILTERS = { dropi: "REAL", simulado: "TEST" } as const;

export interface ParsedCandidateFilters {
  tab: CandidateTab;
  verdict?: VerdictFilter;
  minScore?: number;
  minMargin?: number;
  category?: string;
  origin?: keyof typeof ORIGIN_FILTERS;
}

const TAB_STATUSES: Record<CandidateTab, CatalogCandidateStatus[]> = {
  revisar: ["NEW", "ANALYZED"],
  descartados: ["DISCARDED"],
  importados: ["IMPORTED"],
};

/** Lee los filtros de la URL. Los valores no admitidos se ignoran sin error, como en Productos. */
export function parseCandidateFilters(params: Record<string, string | undefined>): ParsedCandidateFilters {
  const pick = (key: string) => {
    const v = params[key]?.trim();
    return v ? v : undefined;
  };
  const estado = pick("estado");
  const clasificacion = pick("clasificacion");
  const puntuacion = pick("puntuacion");
  const margen = pick("margen");
  const origen = pick("origen");
  const categoria = pick("categoria")?.slice(0, 100);
  const minMargin = margen !== undefined && /^\d{1,12}$/.test(margen) ? Number(margen) : undefined;
  return {
    tab: estado && (CANDIDATE_TABS as readonly string[]).includes(estado) ? (estado as CandidateTab) : "revisar",
    verdict: clasificacion && Object.hasOwn(VERDICT_FILTERS, clasificacion) ? (clasificacion as VerdictFilter) : undefined,
    minScore: puntuacion && (SCORE_FILTERS as readonly string[]).includes(puntuacion) ? Number(puntuacion) : undefined,
    minMargin,
    category: categoria,
    origin: origen && Object.hasOwn(ORIGIN_FILTERS, origen) ? (origen as keyof typeof ORIGIN_FILTERS) : undefined,
  };
}

/** Parámetros de la URL a partir de los filtros (sin la pestaña). */
export function candidateFilterParams(f: ParsedCandidateFilters): Record<string, string> {
  const out: Record<string, string> = {};
  if (f.verdict) out.clasificacion = f.verdict;
  if (f.minScore !== undefined) out.puntuacion = String(f.minScore);
  if (f.minMargin !== undefined) out.margen = String(f.minMargin);
  if (f.category) out.categoria = f.category;
  if (f.origin) out.origen = f.origin;
  return out;
}

// ---------------------------------------------------------------------------
// Lectura

function readBreakdown(value: unknown): StoredBreakdown | null {
  if (value === null || value === undefined) return null;
  const parsed = storedBreakdownSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const money = (value: Decimal | null) => (value === null ? null : value.toFixed(2));
const toDec = (value: { toString(): string } | null) => (value === null ? null : dec(value.toString()));

function marginView(c: Pick<CatalogCandidate, "suggestedPrice" | "supplierCost">, assumptions: ScoutAssumptions) {
  const m = candidateMargin({ suggestedPrice: toDec(c.suggestedPrice), supplierCost: toDec(c.supplierCost) }, assumptions);
  return {
    unitMargin: money(m.unitMargin),
    /** Proporción (0,25 = 25 %), para `formatPercent`. */
    marginRatio: m.marginRatio === null ? null : m.marginRatio.toNumber(),
    expectedReturnCost: money(m.expectedReturnCost),
    negative: m.unitMargin !== null && m.unitMargin.isNegative() && !m.unitMargin.isZero(),
    missing: m.missing,
    raw: m.unitMargin,
  };
}

export async function listCandidates(ctx: TenantContext, filters: ParsedCandidateFilters) {
  assertCan(ctx, "data:read");
  const where: Prisma.CatalogCandidateWhereInput = { organizationId: ctx.organizationId, status: { in: TAB_STATUSES[filters.tab] } };
  if (filters.verdict) where.verdict = VERDICT_FILTERS[filters.verdict];
  if (filters.minScore !== undefined) where.score = { gte: filters.minScore };
  if (filters.category) where.category = { equals: filters.category, mode: "insensitive" };
  if (filters.origin) where.dataOrigin = ORIGIN_FILTERS[filters.origin];

  const [rows, grouped, categoryRows, assumptions] = await Promise.all([
    db.catalogCandidate.findMany({ where, orderBy: [{ score: { sort: "desc", nulls: "last" } }, { syncedAt: "desc" }, { id: "asc" }], take: CANDIDATE_SCAN_LIMIT }),
    db.catalogCandidate.groupBy({ by: ["status"], where: { organizationId: ctx.organizationId }, _count: { _all: true } }),
    db.catalogCandidate.findMany({ where: { organizationId: ctx.organizationId, category: { not: null } }, distinct: ["category"], select: { category: true }, orderBy: { category: "asc" }, take: 200 }),
    getScoutAssumptions(ctx),
  ]);
  // El margen se calcula en código: el filtro de margen se aplica en memoria y excluye los desconocidos.
  const min = filters.minMargin === undefined ? null : dec(filters.minMargin);
  const items = rows.flatMap((c) => {
    const margin = marginView(c, assumptions);
    if (min !== null && (margin.raw === null || margin.raw.lessThan(min))) return [];
    const breakdown = readBreakdown(c.scoreBreakdown);
    return [{
      id: c.id,
      name: c.name,
      category: c.category,
      supplierName: c.supplierName,
      imageUrl: c.imageUrls[0] ?? null,
      dataOrigin: c.dataOrigin,
      source: c.source,
      supplierCost: money(toDec(c.supplierCost)),
      suggestedPrice: money(toDec(c.suggestedPrice)),
      currency: c.currency,
      margin: { unitMargin: margin.unitMargin, marginRatio: margin.marginRatio, negative: margin.negative, missing: margin.missing },
      stock: c.stock,
      score: c.score,
      verdict: c.verdict,
      status: c.status,
      syncedAt: c.syncedAt,
      importedProductId: c.importedProductId,
      simulatedAnalysis: breakdown?.simulated ?? false,
    }];
  });
  const truncated = items.length > CANDIDATE_LIST_LIMIT;
  const counts = Object.fromEntries(grouped.map((g) => [g.status, g._count._all])) as Partial<Record<CatalogCandidateStatus, number>>;
  return {
    items: items.slice(0, CANDIDATE_LIST_LIMIT),
    truncated,
    counts: {
      revisar: (counts.NEW ?? 0) + (counts.ANALYZED ?? 0),
      descartados: counts.DISCARDED ?? 0,
      importados: counts.IMPORTED ?? 0,
      nuevos: counts.NEW ?? 0,
    },
    categories: categoryRows.map((r) => r.category!).filter(Boolean),
  };
}

export type CandidateListItem = Awaited<ReturnType<typeof listCandidates>>["items"][number];

export interface ImportInfo {
  at: Date;
  auto: boolean;
  rule: string | null;
  minScore: number | null;
  score: number | null;
}

const importMetadataSchema = z.object({
  autoImport: z.boolean().optional(),
  rule: z.string().max(60).optional(),
  minScore: z.number().optional(),
  score: z.number().optional(),
}).loose();

async function findCandidate(ctx: TenantContext, id: string, client: Tx = db) {
  const candidate = await client.catalogCandidate.findFirst({ where: { id, organizationId: ctx.organizationId } });
  if (!candidate) throw new NotFoundError("El candidato");
  return candidate;
}

/**
 * Detalle del candidato: datos, desglose guardado (null si no es legible: «desconocido»), margen con los
 * supuestos vigentes, copia de los supuestos del análisis, producto importado y cómo se importó (D-10).
 */
export async function getCandidate(ctx: TenantContext, id: string) {
  assertCan(ctx, "data:read");
  const candidate = await findCandidate(ctx, id);
  const [settings, importedProduct, importAudit] = await Promise.all([
    getScoutSettings(ctx),
    candidate.importedProductId
      ? db.product.findFirst({ where: { id: candidate.importedProductId, organizationId: ctx.organizationId }, select: { id: true, name: true, status: true } })
      : null,
    candidate.status === "IMPORTED"
      ? db.auditLog.findFirst({
          where: { organizationId: ctx.organizationId, action: "candidate.import", entityType: "CatalogCandidate", entityId: candidate.id },
          orderBy: { createdAt: "desc" },
          select: { createdAt: true, actorType: true, metadata: true },
        })
      : null,
  ]);
  const assumptions: ScoutAssumptions = { shippingCost: settings.shippingCost, returnRatePct: settings.returnRatePct, returnCost: settings.returnCost };
  const breakdown = readBreakdown(candidate.scoreBreakdown);
  const snapshotParsed = assumptionsSnapshotSchema.safeParse(candidate.assumptionsSnapshot);
  const snapshot: AssumptionsSnapshot | null = snapshotParsed.success ? snapshotParsed.data : null;
  const current = { shippingCost: money(assumptions.shippingCost), returnRatePct: money(assumptions.returnRatePct), returnCost: money(assumptions.returnCost) };
  const assumptionsChanged =
    snapshot !== null && (snapshot.shippingCost !== current.shippingCost || snapshot.returnRatePct !== current.returnRatePct || snapshot.returnCost !== current.returnCost);
  let importInfo: ImportInfo | null = null;
  if (importAudit) {
    const meta = importMetadataSchema.safeParse(importAudit.metadata);
    const m = meta.success ? meta.data : {};
    importInfo = { at: importAudit.createdAt, auto: m.autoImport === true, rule: m.rule ?? null, minScore: m.minScore ?? null, score: m.score ?? null };
  }
  const missingData = z.array(z.string().max(200)).max(20).safeParse(candidate.missingData);
  const margin = marginView(candidate, assumptions);
  const eligibility =
    settings.autoImportWinners && candidate.status === "ANALYZED"
      ? autoImportEligibility(
          {
            status: candidate.status,
            verdict: candidate.verdict,
            score: candidate.score,
            dataOrigin: candidate.dataOrigin,
            suggestedPrice: toDec(candidate.suggestedPrice),
            supplierCost: toDec(candidate.supplierCost),
            risks: breakdown?.risks ?? null,
            simulatedAnalysis: breakdown?.simulated ?? false,
          },
          assumptions,
          settings.minScoreForAutoImport,
        )
      : null;
  return {
    candidate: {
      id: candidate.id,
      name: candidate.name,
      description: candidate.description,
      imageUrls: candidate.imageUrls,
      source: candidate.source,
      externalId: candidate.externalId,
      dataOrigin: candidate.dataOrigin,
      category: candidate.category,
      supplierName: candidate.supplierName,
      currency: candidate.currency,
      supplierCost: money(toDec(candidate.supplierCost)),
      suggestedPrice: money(toDec(candidate.suggestedPrice)),
      stock: candidate.stock,
      status: candidate.status,
      score: candidate.score,
      verdict: candidate.verdict,
      syncedAt: candidate.syncedAt,
      analyzedAt: candidate.analyzedAt,
      discardedAt: candidate.discardedAt,
      importedProductId: candidate.importedProductId,
    },
    breakdown,
    /** Hay desglose guardado pero no se pudo leer. */
    breakdownInvalid: candidate.scoreBreakdown !== null && breakdown === null,
    margin: { unitMargin: margin.unitMargin, marginRatio: margin.marginRatio, expectedReturnCost: margin.expectedReturnCost, negative: margin.negative, missing: margin.missing },
    assumptions: current,
    snapshot,
    assumptionsChanged,
    missingData: missingData.success ? missingData.data : null,
    importedProduct,
    importInfo,
    autoImport: { enabled: settings.autoImportWinners, memberCount: settings.memberCount, minScore: settings.minScoreForAutoImport, eligibility },
  };
}

export type CandidateDetail = Awaited<ReturnType<typeof getCandidate>>;

/** Ids NEW más recientes para «Analizar nuevos con IA». */
export async function candidatesToScout(ctx: TenantContext, opts: { max: number }): Promise<string[]> {
  assertCan(ctx, "data:read");
  const rows = await db.catalogCandidate.findMany({
    where: { organizationId: ctx.organizationId, status: "NEW" },
    orderBy: [{ syncedAt: "desc" }, { id: "asc" }],
    take: Math.min(20, Math.max(1, opts.max)),
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

// ---------------------------------------------------------------------------
// Escrituras

export async function discardCandidate(ctx: TenantContext, id: string): Promise<void> {
  assertCan(ctx, "data:write");
  const candidate = await findCandidate(ctx, id);
  await db.$transaction(async (tx) => {
    const { count } = await tx.catalogCandidate.updateMany({
      where: { id: candidate.id, organizationId: ctx.organizationId, status: { in: ["NEW", "ANALYZED"] } },
      data: { status: "DISCARDED", discardedAt: new Date() },
    });
    if (count === 0) throw new PolicyError("Ya está importado o descartado.");
    await audit(ctx, { action: "candidate.discard", entityType: "CatalogCandidate", entityId: candidate.id, riskLevel: 1, metadata: { name: candidate.name, source: candidate.source, dataOrigin: candidate.dataOrigin } }, tx);
  });
}

const importInputSchema = z.object({ price: optionalMoney("Escribe el precio de venta en COP (ej. 49900).") });

/** Datos de la importación automática para la auditoría (RN-14). */
export interface AutoImportAudit {
  rule: typeof SOLE_OWNER_RULE;
  minScore: number;
  score: number;
  verdict: "GANADOR";
  jobId?: string;
}

/** Nombre del producto: con « (simulado)» si el candidato es TEST, sin pasar de 160 caracteres (S-8). */
export function importedProductName(name: string, dataOrigin: DataOrigin): string {
  if (dataOrigin !== "TEST") return Array.from(name).slice(0, 160).join("").trim();
  return `${Array.from(name).slice(0, 160 - SIMULATED_SUFFIX.length).join("").trim()}${SIMULATED_SUFFIX}`;
}

/**
 * Núcleo de la importación (manual y automática), dentro de una transacción. No comprueba el actor: lo
 * hacen sus dos llamadores. Bloquea la doble importación con un `updateMany` condicionado al estado.
 */
export async function importCandidateInTx(
  ctx: TenantContext,
  tx: Tx,
  id: string,
  input: { price?: string | null },
  auto?: AutoImportAudit,
): Promise<{ productId: string; shippingAssumed: boolean }> {
  const candidate = await findCandidate(ctx, id, tx);
  const { count } = await tx.catalogCandidate.updateMany({
    where: { id: candidate.id, organizationId: ctx.organizationId, status: { not: "IMPORTED" }, importedProductId: null },
    data: { status: "IMPORTED" },
  });
  if (count === 0) throw new PolicyError("Este candidato ya se importó.");

  const price = input.price ?? money(toDec(candidate.suggestedPrice));
  if (!price) {
    throw new ValidationError("Revisa los campos marcados.", { price: ["Dropi no trae precio sugerido para este producto: indica el precio de venta."] });
  }
  const assumptions = await getScoutAssumptions(ctx);
  const shippingAssumed = assumptions.shippingCost !== null;
  const data = parseInput(productInputSchema, {
    name: importedProductName(candidate.name, candidate.dataOrigin),
    type: "PHYSICAL",
    status: "DRAFT",
    description: candidate.description ?? undefined,
    categoryName: candidate.category?.slice(0, 80) ?? undefined,
    sourcing: "DROPSHIPPING",
    newSupplierName: candidate.dataOrigin === "TEST" ? SIMULATED_SUPPLIER_NAME : DROPI_SUPPLIER_NAME,
    supplierSku: candidate.externalId.slice(0, 64),
    currency: "COP",
    price,
    unitCost: money(toDec(candidate.supplierCost)) ?? undefined,
    // S-9: el supuesto de envío si existe; si no, 0 (la confirmación avisa).
    shippingCost: assumptions.shippingCost?.toFixed(2) ?? undefined,
    stockQuantity: candidate.stock ?? undefined,
    // Dropi en Colombia cobra al entregar: la secuencia de seguimiento empezará con la confirmación por WhatsApp.
    cashOnDelivery: true,
  });
  const product = await createProductInTx(ctx, tx, data, { country: "CO" }, { supplierCostCheckedAt: candidate.syncedAt });
  const images = await addExternalImagesInTx(ctx, tx, product.id, candidate.imageUrls);
  await tx.catalogCandidate.update({ where: { id: candidate.id }, data: { importedProductId: product.id, status: "IMPORTED" } });
  await audit(
    ctx,
    {
      action: "candidate.import",
      entityType: "CatalogCandidate",
      entityId: candidate.id,
      riskLevel: 2,
      metadata: {
        candidateId: candidate.id,
        productId: product.id,
        dataOrigin: candidate.dataOrigin,
        source: candidate.source,
        images,
        shippingAssumed,
        ...(auto ? { autoImport: true, rule: auto.rule, minScore: auto.minScore, score: auto.score, verdict: auto.verdict, jobId: auto.jobId ?? null } : {}),
      },
    },
    tx,
  );
  return { productId: product.id, shippingAssumed };
}

/** Importación manual: solo una persona (RN-4, CA-24). El agente o una tarea reciben `ForbiddenError`. */
export async function importCandidate(ctx: TenantContext, id: string, raw: unknown): Promise<{ productId: string; shippingAssumed: boolean }> {
  assertCan(ctx, "data:write");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede importar un candidato como producto.");
  assertAgentMayPerform(ctx, "catalog.import");
  const input = parseInput(importInputSchema, raw ?? {});
  return db.$transaction((tx) => importCandidateInTx(ctx, tx, id, input));
}

// ---------------------------------------------------------------------------
// Análisis con IA

function agentInput(c: CatalogCandidate, assumptions: ScoutAssumptions): ProductScoutInput {
  const supplierCost = toDec(c.supplierCost);
  const suggestedPrice = toDec(c.suggestedPrice);
  const label = "supuesto" as const;
  return {
    candidate: {
      name: c.name.slice(0, 200),
      description: c.description?.slice(0, 2000) ?? null,
      category: c.category?.slice(0, 100) ?? null,
      supplierName: c.supplierName?.slice(0, 120) ?? null,
      imageCount: Math.min(10, c.imageUrls.length),
      currency: "COP",
      supplierCost: money(supplierCost),
      suggestedPrice: money(suggestedPrice),
      stock: c.stock,
    },
    computed: computeScoutData({ suggestedPrice, supplierCost, stock: c.stock }, assumptions),
    assumptions: {
      shippingCost: { value: money(assumptions.shippingCost), label },
      returnRatePct: { value: money(assumptions.returnRatePct), label },
      returnCost: { value: money(assumptions.returnCost), label },
    },
  };
}

/** Datos que faltan: los del código primero (sin duplicados), después los que añada la IA. */
function mergeMissing(codeMissing: string[], agentMissing: string[]): string[] {
  return [...new Set([...codeMissing, ...agentMissing.map((m) => m.trim()).filter(Boolean)])].slice(0, 20);
}

export interface ScoutResult {
  result: AgentRunResult<ProductScoutOutput>;
  analyzed: boolean;
  simulated: boolean;
}

/**
 * Ejecuta `product-scout` sobre un candidato y guarda la puntuación. El total y la clasificación se
 * recalculan con `scoring.ts` (fuente única). No toca candidatos descartados ni importados.
 */
export async function scoutCandidate(ctx: TenantContext, id: string, opts: { deps?: RunnerDeps } = {}): Promise<ScoutResult> {
  assertCan(ctx, "ai:run");
  const candidate = await findCandidate(ctx, id);
  if (candidate.status === "DISCARDED" || candidate.status === "IMPORTED") throw new PolicyError("El candidato ya está descartado o importado: no se vuelve a analizar.");
  const assumptions = await getScoutAssumptions(ctx);
  const input = agentInput(candidate, assumptions);
  const result = await runAgent(ctx, "product-scout", input, { deps: opts.deps });
  if (result.status !== "SUCCEEDED" || !result.output) return { result, analyzed: false, simulated: result.simulated };

  const output = result.output;
  const score = composeScore({ ...input.computed, stock: input.candidate.stock }, output);
  const breakdown: StoredBreakdown = {
    version: 1,
    total: score.total,
    verdict: score.verdict,
    rule: score.rule,
    criteria: score.breakdown,
    risks: output.risks.slice(0, 6),
    pasProblem: output.pas.problem.slice(0, 300),
    summary: output.summary.slice(0, 600),
    simulated: result.simulated,
  };
  const analyzedAt = new Date();
  const snapshot: AssumptionsSnapshot = {
    shippingCost: input.assumptions.shippingCost.value,
    returnRatePct: input.assumptions.returnRatePct.value,
    returnCost: input.assumptions.returnCost.value,
    at: analyzedAt.toISOString(),
  };
  const missing = mergeMissing(input.computed.missing, output.missingData);
  const analyzed = await db.$transaction(async (tx) => {
    const { count } = await tx.catalogCandidate.updateMany({
      where: { id: candidate.id, organizationId: ctx.organizationId, status: { in: ["NEW", "ANALYZED"] } },
      data: {
        score: score.total,
        verdict: score.verdict,
        scoreBreakdown: breakdown as unknown as Prisma.InputJsonValue,
        missingData: missing,
        assumptionsSnapshot: snapshot,
        lastAgentRunId: result.runId,
        analyzedAt,
        status: "ANALYZED",
      },
    });
    if (count === 0) return false;
    await audit(
      ctx,
      { action: "candidate.analyze", entityType: "CatalogCandidate", entityId: candidate.id, riskLevel: 1, metadata: { agentRunId: result.runId, score: score.total, verdict: score.verdict, simulated: result.simulated } },
      tx,
    );
    return true;
  });
  return { result, analyzed, simulated: result.simulated };
}

// ---------------------------------------------------------------------------
// Trabajo en curso (franja de la lista, D-8)

const DAY_MS = 86_400_000;

function autoImportOf(result: unknown): { imported: number; flowsStarted: number } | null {
  if (!result || typeof result !== "object") return null;
  const auto = (result as Record<string, unknown>).autoImport;
  if (!auto || typeof auto !== "object") return null;
  const imported = Array.isArray((auto as Record<string, unknown>).imported) ? ((auto as Record<string, unknown>).imported as unknown[]).length : 0;
  const flows = (auto as Record<string, unknown>).flows as Record<string, unknown> | undefined;
  return { imported, flowsStarted: typeof flows?.started === "number" ? flows.started : 0 };
}

/**
 * Estado de las últimas tareas de Descubrir: si hay una sincronización o un análisis en cola o en curso,
 * si la última sincronización falló en las últimas 24 h y cuántos importó el último análisis. La hora se
 * calcula aquí, no en el render.
 */
export async function discoverJobsOverview(ctx: TenantContext, now: Date = new Date()) {
  assertCan(ctx, "data:read");
  const [sync, scout] = await Promise.all(
    ["dropi.catalog-sync", "dropi.scout-candidates"].map((type) =>
      db.job.findFirst({
        where: { organizationId: ctx.organizationId, type },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true, lastError: true, finishedAt: true, result: true, payload: true },
      }),
    ),
  );
  const recent = (date: Date | null | undefined) => Boolean(date && now.getTime() - date.getTime() < DAY_MS);
  const active = (status: string | undefined) => (status === "PENDING" || status === "RUNNING" ? status : null);
  const scoutIds = scout?.payload && typeof scout.payload === "object" && Array.isArray((scout.payload as Record<string, unknown>).candidateIds)
    ? ((scout.payload as Record<string, unknown>).candidateIds as string[])
    : null;
  return {
    sync: {
      active: active(sync?.status),
      failedMessage: sync?.status === "FAILED" && recent(sync.finishedAt) ? (sync.lastError ?? "desconocido").slice(0, 300) : null,
    },
    scout: {
      active: active(scout?.status),
      /** Ids del análisis en curso (null = «los nuevos»). */
      candidateIds: scoutIds,
      autoImport: scout?.status === "SUCCEEDED" && recent(scout.finishedAt) ? autoImportOf(scout.result) : null,
    },
  };
}
