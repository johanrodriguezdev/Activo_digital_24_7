import "server-only";
import { dec } from "@/lib/money";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { AppError, ForbiddenError, PolicyError } from "@/server/errors";
import { getSoleOwnerStatus, readSoleOwnerSetting, SOLE_OWNER_RULE, soleOwnerDisabledNotice, soleOwnerPausedNotice } from "@/server/modules/organizations/sole-owner";
import { startSalesPageFlow } from "@/server/modules/sales-page-flow/service";
import { assertCan, type TenantContext } from "@/server/permissions";
import { storedBreakdownSchema } from "./schemas";
import { autoImportEligibility, type AutoImportSkip, type ScoutAssumptions } from "./scoring";
import { importCandidateInTx } from "./service";
import { getScoutSettings } from "./settings";

// Importación automática del modo dueño único (§10 de la especificación). Solo la ejecuta la tarea
// `dropi.scout-candidates` (actor SYSTEM) tras puntuar, con los ajustes activados por una persona y
// con una organización de un único miembro y el modo dueño único activo, comprobado al empezar y dentro
// de cada importación. La decisión es del código (reglas deterministas), nunca del agente. Todo queda en borrador.

export type AutoImportSkipKey = AutoImportSkip | "TOPE" | "ERROR";

export interface AutoImportSummary {
  mode: "off" | "paused" | "on";
  memberCount: number;
  imported: { candidateId: string; productId: string }[];
  skipped: Partial<Record<AutoImportSkipKey, number>>;
  flows: { started: number; existing: number; failed: number };
  notice?: string;
}

type BlockReason = "MAS_DE_UN_MIEMBRO" | "MODO_DESACTIVADO";

/** Corte interno: entró un segundo miembro (CA-48) o se apagó el modo dueño único durante la ejecución. */
class SoleOwnerLostError extends PolicyError {
  constructor(readonly reason: BlockReason, readonly memberCount: number) {
    super(reason === "MODO_DESACTIVADO" ? soleOwnerDisabledNotice() : soleOwnerPausedNotice(memberCount));
  }
}

export interface AutoImportOptions {
  signal: AbortSignal;
  jobId?: string;
  deps?: {
    startFlow?: typeof startSalesPageFlow;
    /** Solo pruebas: se ejecuta antes de cada importación (p. ej. para añadir un miembro). */
    beforeImport?: (candidateId: string) => Promise<void>;
  };
}

export async function autoImportWinners(ctx: TenantContext, analyzed: { id: string; simulated: boolean }[], opts: AutoImportOptions): Promise<AutoImportSummary> {
  if (ctx.actorType !== "SYSTEM") throw new ForbiddenError("La importación automática solo la ejecuta la tarea de análisis.");
  assertCan(ctx, "data:write");
  const settings = await getScoutSettings(ctx);
  const summary: AutoImportSummary = { mode: "off", memberCount: settings.memberCount, imported: [], skipped: {}, flows: { started: 0, existing: 0, failed: 0 } };
  if (!settings.autoImportWinners || analyzed.length === 0) return summary;

  const blocked = async (reason: BlockReason, memberCount: number, notice: string) => {
    summary.mode = "paused";
    summary.memberCount = memberCount;
    summary.notice = notice;
    await db.$transaction((tx) =>
      audit(ctx, { action: "catalog.auto_import.blocked", entityType: "CatalogCandidate", entityId: null, riskLevel: 1, metadata: { reason, memberCount, rule: SOLE_OWNER_RULE, jobId: opts.jobId ?? null } }, tx),
    );
  };

  const status = await getSoleOwnerStatus(ctx);
  if (!status.soleOwner) {
    await blocked("MAS_DE_UN_MIEMBRO", status.memberCount, soleOwnerPausedNotice(status.memberCount));
    return summary;
  }
  // Con un solo miembro, la importación automática también exige el ajuste del modo dueño único activo:
  // apagado, nada se importa solo (ni se lanzan flujos que fallarían por el mismo motivo).
  if (!(await readSoleOwnerSetting(ctx))) {
    await blocked("MODO_DESACTIVADO", status.memberCount, soleOwnerDisabledNotice());
    return summary;
  }
  summary.mode = "on";

  const simulatedById = new Map(analyzed.map((a) => [a.id, a.simulated]));
  const rows = await db.catalogCandidate.findMany({ where: { organizationId: ctx.organizationId, id: { in: [...simulatedById.keys()] } } });
  const assumptions: ScoutAssumptions = { shippingCost: settings.shippingCost, returnRatePct: settings.returnRatePct, returnCost: settings.returnCost };
  const count = (key: AutoImportSkipKey) => {
    summary.skipped[key] = (summary.skipped[key] ?? 0) + 1;
  };
  const eligible: typeof rows = [];
  for (const row of rows) {
    const breakdown = storedBreakdownSchema.safeParse(row.scoreBreakdown);
    const result = autoImportEligibility(
      {
        status: row.status,
        verdict: row.verdict,
        score: row.score,
        dataOrigin: row.dataOrigin,
        suggestedPrice: row.suggestedPrice === null ? null : dec(row.suggestedPrice.toString()),
        supplierCost: row.supplierCost === null ? null : dec(row.supplierCost.toString()),
        risks: breakdown.success ? breakdown.data.risks : null,
        simulatedAnalysis: simulatedById.get(row.id) ?? false,
      },
      assumptions,
      settings.minScoreForAutoImport,
    );
    if (result.ok) eligible.push(row);
    else count(result.reason);
  }
  // Mayor puntuación primero; empates: sincronización más reciente y después id (RN-13).
  eligible.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.syncedAt.getTime() - a.syncedAt.getTime() || a.id.localeCompare(b.id));
  const selected = eligible.slice(0, settings.maxAutoImportsPerRun);
  for (let i = selected.length; i < eligible.length; i++) count("TOPE");

  let attempted = 0;
  for (const candidate of selected) {
    if (opts.signal.aborted) break;
    attempted += 1;
    try {
      await opts.deps?.beforeImport?.(candidate.id);
      const { productId } = await db.$transaction(async (tx) => {
        // Segunda comprobación, dentro de la transacción de la importación (RN-11).
        const inTx = await getSoleOwnerStatus(ctx, tx);
        if (!inTx.soleOwner) throw new SoleOwnerLostError("MAS_DE_UN_MIEMBRO", inTx.memberCount);
        if (!(await readSoleOwnerSetting(ctx, tx))) throw new SoleOwnerLostError("MODO_DESACTIVADO", inTx.memberCount);
        return importCandidateInTx(ctx, tx, candidate.id, {}, {
          rule: SOLE_OWNER_RULE,
          minScore: settings.minScoreForAutoImport,
          score: candidate.score ?? 0,
          verdict: "GANADOR",
          jobId: opts.jobId,
        });
      });
      summary.imported.push({ candidateId: candidate.id, productId });
    } catch (error) {
      if (error instanceof SoleOwnerLostError) {
        await blocked(error.reason, error.memberCount, error.message);
        break;
      }
      // P. ej. una persona lo importó a mano entre tanto: se cuenta y se sigue.
      if (!(error instanceof AppError)) throw error;
      count("ERROR");
    }
  }

  if (attempted > 0) {
    await db.$transaction((tx) =>
      audit(
        ctx,
        {
          action: "catalog.auto_import.run",
          entityType: "CatalogCandidate",
          entityId: null,
          riskLevel: 2,
          metadata: { rule: SOLE_OWNER_RULE, minScore: settings.minScoreForAutoImport, max: settings.maxAutoImportsPerRun, imported: summary.imported.length, skipped: summary.skipped, jobId: opts.jobId ?? null },
        },
        tx,
      ),
    );
  }

  // Encadenado con «Crear embudo con IA» (RN-15), fuera de las transacciones de importación.
  if (settings.autoLaunchFunnel && summary.mode === "on") {
    const startFlow = opts.deps?.startFlow ?? startSalesPageFlow;
    for (const { candidateId, productId } of summary.imported) {
      if (opts.signal.aborted) break;
      try {
        const { existing } = await startFlow(ctx, { productId }, { autoLaunch: { trigger: "dropi.auto-import", rule: SOLE_OWNER_RULE, candidateId } });
        if (existing) summary.flows.existing += 1;
        else summary.flows.started += 1;
      } catch (error) {
        if (!(error instanceof AppError)) console.error("[auto-import] no se pudo lanzar el flujo:", error instanceof Error ? error.name : typeof error);
        summary.flows.failed += 1;
      }
    }
  }
  return summary;
}
