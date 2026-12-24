import "server-only";
import type { DataOrigin } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { AppError, parseInput } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { loadDropiCredentials } from "./credentials";
import { createDropiCatalogProvider, type DropiDeps } from "./dropi-client";
import { createMockCatalogProvider } from "./mock-provider";
import type { CatalogProvider } from "./provider";
import { catalogSyncPayload } from "./schemas";

// Sincronización del catálogo (tarea `dropi.catalog-sync`): lee el catálogo fuera de la transacción y
// guarda los ítems como candidatos con un upsert idempotente por (organización, fuente, id externo).
// Nunca toca el estado, la clasificación, la puntuación ni el producto importado de un candidato.

export interface SyncDeps extends Omit<DropiDeps, "signal"> {
  env?: Record<string, string | undefined>;
  /** Sustituye al proveedor elegido (pruebas). */
  provider?: CatalogProvider;
}

export interface SyncResult {
  source: "simulado" | "dropi";
  fetched: number;
  created: number;
  updated: number;
  skippedInvalid: number;
}

export async function syncCatalog(ctx: TenantContext, raw: unknown, run: { signal: AbortSignal; now: Date }, deps: SyncDeps = {}): Promise<SyncResult> {
  assertCan(ctx, "data:write");
  const payload = parseInput(catalogSyncPayload, raw);
  let provider: CatalogProvider;
  let dataOrigin: DataOrigin;
  if (deps.provider) {
    provider = deps.provider;
    dataOrigin = provider.source === "simulado" ? "TEST" : "REAL";
  } else if (payload.source === "simulado") {
    provider = createMockCatalogProvider();
    dataOrigin = "TEST";
  } else {
    // Sin conexión: PolicyError claro y no reintentable (CA-13).
    provider = createDropiCatalogProvider(await loadDropiCredentials(ctx, deps.env), deps);
    dataOrigin = "REAL";
  }

  const { items, skippedInvalid } = await provider.listProducts(
    { category: payload.category, q: payload.q, minPrice: payload.minPrice, maxPrice: payload.maxPrice, maxItems: payload.maxItems },
    run.signal,
  );
  if (run.signal.aborted) throw new AppError("Sincronización cancelada: no se guardó nada.", "CANCELLED");

  const source = provider.source;
  return db.$transaction(
    async (tx) => {
      const existing = await tx.catalogCandidate.findMany({
        where: { organizationId: ctx.organizationId, source, externalId: { in: items.map((i) => i.externalId) } },
        select: { externalId: true },
      });
      const known = new Set(existing.map((e) => e.externalId));
      let created = 0;
      let updated = 0;
      for (const item of items) {
        const data = {
          name: item.name,
          description: item.description,
          imageUrls: item.imageUrls,
          supplierCost: item.supplierCost,
          suggestedPrice: item.suggestedPrice,
          stock: item.stock,
          category: item.category,
          supplierName: item.supplierName,
          raw: item.raw as Prisma.InputJsonValue,
          syncedAt: run.now,
          dataOrigin,
        };
        await tx.catalogCandidate.upsert({
          where: { organizationId_source_externalId: { organizationId: ctx.organizationId, source, externalId: item.externalId } },
          create: { organizationId: ctx.organizationId, source, externalId: item.externalId, currency: "COP", ...data },
          // Solo datos del catálogo: nunca status, verdict, score ni importedProductId (CA-12).
          update: data,
        });
        if (known.has(item.externalId)) updated += 1;
        else {
          created += 1;
          known.add(item.externalId);
        }
      }
      const result: SyncResult = { source, fetched: items.length, created, updated, skippedInvalid };
      await audit(ctx, { action: "catalog.sync", entityType: "CatalogCandidate", entityId: null, riskLevel: 1, metadata: { ...result } }, tx);
      return result;
    },
    { timeout: 60_000 },
  );
}
