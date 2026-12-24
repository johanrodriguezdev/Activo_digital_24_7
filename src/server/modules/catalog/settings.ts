import "server-only";
import type { ProductScoutSettings } from "@/generated/prisma/client";
import { dec, type Decimal } from "@/lib/money";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { ForbiddenError, parseInput } from "@/server/errors";
import { getSoleOwnerStatus } from "@/server/modules/organizations/sole-owner";
import { assertCan, type TenantContext } from "@/server/permissions";
import { scoutSettingsSchema } from "./schemas";
import type { ScoutAssumptions } from "./scoring";

// Ajustes de Descubrir: supuestos de margen (sin valores por defecto, S-3) y modo dueño único (§10).

export const AUTO_IMPORT_DEFAULTS = { autoLaunchFunnel: false, minScoreForAutoImport: 70, maxAutoImportsPerRun: 5 } as const;

export interface ScoutSettingsView extends ScoutAssumptions {
  autoImportWinners: boolean;
  autoLaunchFunnel: boolean;
  minScoreForAutoImport: number;
  maxAutoImportsPerRun: number;
  memberCount: number;
  /** Hay fila guardada; si no, los valores son los efectivos (S-14). */
  persisted: boolean;
}

const toDecimal = (value: { toString(): string } | null): Decimal | null => (value === null ? null : dec(value.toString()));

function view(row: ProductScoutSettings | null, memberCount: number): ScoutSettingsView {
  return {
    shippingCost: toDecimal(row?.shippingCostAssumption ?? null),
    returnRatePct: toDecimal(row?.returnRatePct ?? null),
    returnCost: toDecimal(row?.returnCostAssumption ?? null),
    autoImportWinners: row ? row.autoImportWinners : memberCount === 1,
    autoLaunchFunnel: row?.autoLaunchFunnel ?? AUTO_IMPORT_DEFAULTS.autoLaunchFunnel,
    minScoreForAutoImport: row?.minScoreForAutoImport ?? AUTO_IMPORT_DEFAULTS.minScoreForAutoImport,
    maxAutoImportsPerRun: row?.maxAutoImportsPerRun ?? AUTO_IMPORT_DEFAULTS.maxAutoImportsPerRun,
    memberCount,
    persisted: row !== null,
  };
}

export async function getScoutSettings(ctx: TenantContext): Promise<ScoutSettingsView> {
  assertCan(ctx, "data:read");
  const [row, { memberCount }] = await Promise.all([
    db.productScoutSettings.findUnique({ where: { organizationId: ctx.organizationId } }),
    getSoleOwnerStatus(ctx),
  ]);
  return view(row, memberCount);
}

/** Supuestos vigentes (para calcular márgenes). */
export async function getScoutAssumptions(ctx: TenantContext): Promise<ScoutAssumptions> {
  const { shippingCost, returnRatePct, returnCost } = await getScoutSettings(ctx);
  return { shippingCost, returnRatePct, returnCost };
}

const AUTO_FIELDS = ["autoImportWinners", "autoLaunchFunnel", "minScoreForAutoImport", "maxAutoImportsPerRun"] as const;

function snapshot(v: ScoutSettingsView) {
  return {
    shippingCost: v.shippingCost?.toFixed(2) ?? null,
    returnRatePct: v.returnRatePct?.toFixed(2) ?? null,
    returnCost: v.returnCost?.toFixed(2) ?? null,
    autoImportWinners: v.autoImportWinners,
    autoLaunchFunnel: v.autoLaunchFunnel,
    minScoreForAutoImport: v.minScoreForAutoImport,
    maxAutoImportsPerRun: v.maxAutoImportsPerRun,
  };
}

/**
 * Guarda los ajustes. Un supuesto vacío se guarda como null («desconocido»). Los cuatro campos del modo
 * dueño único solo los cambia una persona (RN-16); si no llegan, no cambian. Al crear la fila,
 * `autoImportWinners` vale true si la organización tiene exactamente 1 miembro (CA-36).
 */
export async function updateScoutSettings(ctx: TenantContext, raw: unknown): Promise<void> {
  assertCan(ctx, "settings:manage");
  const data = parseInput(scoutSettingsSchema, raw);
  const touchesAuto = AUTO_FIELDS.some((field) => data[field] !== undefined);
  if (touchesAuto && ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede cambiar la importación automática.");
  await db.$transaction(async (tx) => {
    const [row, { memberCount }] = await Promise.all([
      tx.productScoutSettings.findUnique({ where: { organizationId: ctx.organizationId } }),
      getSoleOwnerStatus(ctx, tx),
    ]);
    const before = view(row, memberCount);
    const values = {
      shippingCostAssumption: data.shippingCost,
      returnRatePct: data.returnRatePct,
      returnCostAssumption: data.returnCost,
      ...(data.autoLaunchFunnel !== undefined ? { autoLaunchFunnel: data.autoLaunchFunnel } : {}),
      ...(data.minScoreForAutoImport !== undefined ? { minScoreForAutoImport: data.minScoreForAutoImport } : {}),
      ...(data.maxAutoImportsPerRun !== undefined ? { maxAutoImportsPerRun: data.maxAutoImportsPerRun } : {}),
      updatedById: ctx.userId,
    };
    const saved = await tx.productScoutSettings.upsert({
      where: { organizationId: ctx.organizationId },
      create: { organizationId: ctx.organizationId, ...values, autoImportWinners: data.autoImportWinners ?? memberCount === 1 },
      update: { ...values, ...(data.autoImportWinners !== undefined ? { autoImportWinners: data.autoImportWinners } : {}) },
    });
    await audit(
      ctx,
      {
        action: "catalog.settings.update",
        entityType: "ProductScoutSettings",
        entityId: saved.id,
        riskLevel: touchesAuto ? 2 : 1,
        metadata: { before: snapshot(before), after: snapshot(view(saved, memberCount)) },
      },
      tx,
    );
  });
}
