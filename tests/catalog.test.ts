import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError, ValidationError } from "@/server/errors";
import { EncryptionKeyMissingError } from "@/server/crypto/secrets";
import { autoImportWinners } from "@/server/modules/catalog/auto-import";
import { connectDropi, disconnectDropi, getConnectionStatus, testDropiConnection } from "@/server/modules/catalog/connection";
import {
  discardCandidate,
  getCandidate,
  importCandidate,
  listCandidates,
  parseCandidateFilters,
  scoutCandidate,
} from "@/server/modules/catalog/service";
import { getScoutSettings, updateScoutSettings } from "@/server/modules/catalog/settings";
import { syncCatalog } from "@/server/modules/catalog/sync";
import type { TenantContext } from "@/server/permissions";
import { addMember, createTestTenant } from "./helpers";

// Ninguna prueba hace peticiones a Dropi: se usa el catálogo simulado o un `fetch` falso (CA-34).

const TOKEN = "test-token-0000-1111-2222-WXYZ";
const DROPI_ENV = { ...process.env, DROPI_API_BASE_URL: "https://api.dropi.co" };
const run = () => ({ signal: new AbortController().signal, now: new Date() });
const noSleep = async () => undefined;
const sys = (ctx: TenantContext): TenantContext => ({ ...ctx, actorType: "SYSTEM" });
const agent = (ctx: TenantContext): TenantContext => ({ ...ctx, actorType: "AGENT" });

function dropiFetch(body: unknown, status = 200) {
  return (async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as typeof fetch;
}

async function candidateByExternalId(ctx: TenantContext, externalId: string) {
  return db.catalogCandidate.findFirstOrThrow({ where: { organizationId: ctx.organizationId, externalId } });
}

/** Organización con supuestos fijados, catálogo simulado sincronizado y todos los candidatos analizados (IA simulada). */
async function analyzedOrg(settings: Record<string, string> = {}) {
  const owner = await createTestTenant();
  await updateScoutSettings(owner, { shippingCost: "5000", returnRatePct: "10", returnCost: "10000", ...settings });
  await syncCatalog(owner, { source: "simulado" }, run());
  const ids = (await db.catalogCandidate.findMany({ where: { organizationId: owner.organizationId }, select: { id: true } })).map((c) => c.id);
  const analyzed: { id: string; simulated: boolean }[] = [];
  for (const id of ids) {
    const r = await scoutCandidate(owner, id);
    if (r.analyzed) analyzed.push({ id, simulated: r.simulated });
  }
  return { owner, analyzed };
}

describe("conexión con Dropi", () => {
  it("CA-3: cifra el token, solo expone los 4 últimos caracteres y no lo audita", async () => {
    const owner = await createTestTenant();
    expect((await getConnectionStatus(owner)).connected).toBe(false);
    await connectDropi(owner, { token: TOKEN, authHeader: "BEARER" });
    const row = await db.catalogConnection.findFirstOrThrow({ where: { organizationId: owner.organizationId } });
    expect(row.encryptedToken).not.toContain(TOKEN);
    expect(row.encryptedToken.startsWith("v1:")).toBe(true);
    const status = await getConnectionStatus(owner);
    expect(status).toMatchObject({ connected: true, tokenLast4: "WXYZ", authHeader: "BEARER", status: "CONFIGURED", encryptionReady: true });
    expect(JSON.stringify(status)).not.toContain(TOKEN);
    expect(Object.keys(status)).not.toContain("encryptedToken");
    const audits = await db.auditLog.findMany({ where: { organizationId: owner.organizationId } });
    expect(audits.some((a) => a.action === "catalog.connect")).toBe(true);
    expect(JSON.stringify(audits)).not.toContain(TOKEN);
  });

  it("valida el token y exige la clave de cifrado", async () => {
    const owner = await createTestTenant();
    await expect(connectDropi(owner, { token: "corto" })).rejects.toBeInstanceOf(ValidationError);
    await expect(connectDropi(owner, { token: "token con espacios 1234567" })).rejects.toBeInstanceOf(ValidationError);
    await expect(connectDropi(owner, { token: TOKEN }, {})).rejects.toBeInstanceOf(EncryptionKeyMissingError);
    expect(await db.catalogConnection.count({ where: { organizationId: owner.organizationId } })).toBe(0);
  });

  it("CA-4: MEMBER, VIEWER, AGENT y SYSTEM no pueden conectar, probar ni desconectar", async () => {
    const owner = await createTestTenant();
    const member = await addMember(owner, "MEMBER");
    const viewer = await addMember(owner, "VIEWER");
    for (const ctx of [member, viewer, agent(owner), sys(owner)]) {
      await expect(connectDropi(ctx, { token: TOKEN })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(testDropiConnection(ctx)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(disconnectDropi(ctx)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it("prueba la conexión con un fetch falso y guarda un error genérico sin el token", async () => {
    const owner = await createTestTenant();
    await connectDropi(owner, { token: TOKEN });
    expect(await testDropiConnection(owner, { env: DROPI_ENV, fetch: dropiFetch({ objects: [] }), sleep: noSleep })).toEqual({ ok: true, message: "Conexión correcta: Dropi respondió." });
    expect((await getConnectionStatus(owner)).lastCheckedAt).not.toBeNull();
    const failed = await testDropiConnection(owner, { env: DROPI_ENV, fetch: dropiFetch({}, 401), sleep: noSleep });
    expect(failed).toEqual({ ok: false, message: "Credencial rechazada (401/403)" });
    const status = await getConnectionStatus(owner);
    expect(status).toMatchObject({ status: "ERROR", lastError: "Credencial rechazada (401/403)" });
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "catalog.test" } })).toBe(2);
  });

  it("D-5: un fallo de configuración (sin URL base o sin clave de cifrado) deja estado ERROR, lastError y auditoría", async () => {
    const owner = await createTestTenant();
    await connectDropi(owner, { token: TOKEN });
    const neverFetch = (async () => {
      throw new Error("no debe llamarse");
    }) as typeof fetch;

    const noUrl = await testDropiConnection(owner, { env: { ...process.env, DROPI_API_BASE_URL: undefined }, fetch: neverFetch, sleep: noSleep });
    expect(noUrl).toEqual({ ok: false, message: "Falta configurar DROPI_API_BASE_URL en el servidor.", config: true });
    expect(await getConnectionStatus(owner)).toMatchObject({ status: "ERROR", lastError: "Falta configurar DROPI_API_BASE_URL en el servidor." });
    expect((await getConnectionStatus(owner)).lastCheckedAt).not.toBeNull();

    const noKey = await testDropiConnection(owner, { env: { ...DROPI_ENV, APP_ENCRYPTION_KEY: undefined }, fetch: neverFetch, sleep: noSleep });
    expect(noKey).toMatchObject({ ok: false, config: true });
    expect(noKey.message).toContain("APP_ENCRYPTION_KEY");
    expect((await getConnectionStatus(owner)).lastError).toBe(noKey.message);

    const audits = await db.auditLog.findMany({ where: { organizationId: owner.organizationId, action: "catalog.test" } });
    expect(audits).toHaveLength(2);
    for (const a of audits) expect(a.metadata).toMatchObject({ ok: false, httpClass: "config" });
    expect(JSON.stringify(audits)).not.toContain(TOKEN);

    // Sin conexión no hay estado que actualizar: sigue fallando sin auditar.
    const other = await createTestTenant();
    await expect(testDropiConnection(other, { env: DROPI_ENV })).rejects.toThrow("Conecta Dropi");
    expect(await db.auditLog.count({ where: { organizationId: other.organizationId, action: "catalog.test" } })).toBe(0);
  });

  it("CA-5: desconectar borra la fila y audita", async () => {
    const owner = await createTestTenant();
    await connectDropi(owner, { token: TOKEN });
    await disconnectDropi(owner);
    expect(await db.catalogConnection.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "catalog.disconnect" } })).toBe(1);
    await expect(disconnectDropi(owner)).rejects.toBeInstanceOf(PolicyError);
  });
});

describe("sincronización del catálogo", () => {
  it("CA-11 y CA-14: es idempotente, guarda TEST con syncedAt, Decimal y solo imágenes https", async () => {
    const owner = await createTestTenant();
    const first = await syncCatalog(owner, { source: "simulado" }, run());
    expect(first).toMatchObject({ source: "simulado", fetched: 8, created: 8, updated: 0, skippedInvalid: 0 });
    const second = await syncCatalog(owner, { source: "simulado" }, run());
    expect(second).toMatchObject({ created: 0, updated: 8 });
    const rows = await db.catalogCandidate.findMany({ where: { organizationId: owner.organizationId } });
    expect(rows).toHaveLength(8);
    expect(rows.every((r) => r.dataOrigin === "TEST" && r.syncedAt instanceof Date && r.status === "NEW")).toBe(true);
    const organizer = rows.find((r) => r.externalId === "sim-001")!;
    expect(organizer.imageUrls).toEqual(["https://example.com/simulado/organizador-1.jpg"]);
    expect(organizer.suggestedPrice?.toString()).toBe("49900");
    expect(rows.find((r) => r.externalId === "sim-008")!.suggestedPrice).toBeNull();
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "catalog.sync" } })).toBe(2);
    // Filtros del simulado.
    expect((await syncCatalog(owner, { source: "simulado", category: "Ropa" }, run())).fetched).toBe(1);
    expect((await syncCatalog(owner, { source: "simulado", maxItems: 2 }, run())).fetched).toBe(2);
    await expect(syncCatalog(owner, { source: "simulado", minPrice: 5, maxPrice: 1 }, run())).rejects.toBeInstanceOf(ValidationError);
  });

  it("CA-12: una sincronización posterior no cambia descartados ni importados", async () => {
    const owner = await createTestTenant();
    await syncCatalog(owner, { source: "simulado" }, run());
    const toDiscard = await candidateByExternalId(owner, "sim-002");
    const toImport = await candidateByExternalId(owner, "sim-001");
    await scoutCandidate(owner, toImport.id);
    await discardCandidate(owner, toDiscard.id);
    const { productId } = await importCandidate(owner, toImport.id, {});
    const imported = await db.catalogCandidate.findUniqueOrThrow({ where: { id: toImport.id } });
    await syncCatalog(owner, { source: "simulado" }, run());
    expect(await db.catalogCandidate.findUniqueOrThrow({ where: { id: toDiscard.id } })).toMatchObject({ status: "DISCARDED" });
    expect(await db.catalogCandidate.findUniqueOrThrow({ where: { id: toImport.id } })).toMatchObject({
      status: "IMPORTED",
      importedProductId: productId,
      score: imported.score,
      verdict: imported.verdict,
    });
  });

  it("CA-13: con Dropi sin conexión falla con un mensaje claro y no crea candidatos", async () => {
    const owner = await createTestTenant();
    const error = await syncCatalog(owner, { source: "dropi" }, run()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PolicyError);
    expect((error as Error).message).toContain("Conecta Dropi");
    expect(await db.catalogCandidate.count({ where: { organizationId: owner.organizationId } })).toBe(0);
  });

  it("con Dropi conectado (fetch falso) guarda candidatos REAL", async () => {
    const owner = await createTestTenant();
    await connectDropi(owner, { token: TOKEN });
    const page = { objects: [{ id: 7, name: "Producto de Dropi", sale_price: 10000, suggested_price: 30000, stock: 5, gallery: ["https://cdn.dropi.co/x.jpg"] }, { id: 8 }] };
    const result = await syncCatalog(owner, { source: "dropi", maxItems: 5 }, run(), { env: DROPI_ENV, fetch: dropiFetch(page), sleep: noSleep });
    expect(result).toMatchObject({ source: "dropi", fetched: 1, created: 1, skippedInvalid: 1 });
    expect(await candidateByExternalId(owner, "7")).toMatchObject({ dataOrigin: "REAL", source: "dropi", stock: 5 });
  });
});

describe("candidatos: análisis, descarte e importación", () => {
  it("CA-22: el análisis con IA simulada deja el candidato ANALYZED con el desglose y los supuestos", async () => {
    const owner = await createTestTenant();
    await syncCatalog(owner, { source: "simulado" }, run());
    const c = await candidateByExternalId(owner, "sim-001");
    const { analyzed, simulated, result } = await scoutCandidate(owner, c.id);
    expect(analyzed).toBe(true);
    expect(simulated).toBe(true);
    const saved = await db.catalogCandidate.findUniqueOrThrow({ where: { id: c.id } });
    expect(saved).toMatchObject({ status: "ANALYZED", lastAgentRunId: result.runId });
    expect(saved.score).not.toBeNull();
    // Sin supuestos el margen es desconocido: no puede ser GANADOR.
    expect(saved.verdict).toBe("PROMETEDOR");
    expect(saved.assumptionsSnapshot).toMatchObject({ shippingCost: null, returnRatePct: null, returnCost: null });
    expect(saved.missingData).toEqual(expect.arrayContaining(["envío", "tasa de devolución", "costo por devolución", "demanda"]));
    const detail = await getCandidate(owner, c.id);
    expect(detail.breakdown?.criteria).toHaveLength(6);
    expect(detail.breakdown?.criteria.find((k) => k.key === "demanda")).toMatchObject({ points: 0, unknown: true });
    expect(detail.margin.unitMargin).toBeNull();
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "candidate.analyze" } })).toBe(1);
  });

  it("CA-23, CA-25 y CA-26: importa como borrador físico de dropshipping, con sufijo, sin doble importación y pide el precio si falta", async () => {
    const owner = await createTestTenant();
    await updateScoutSettings(owner, { shippingCost: "5000", returnRatePct: "10", returnCost: "10000" });
    await syncCatalog(owner, { source: "simulado" }, run());
    const c = await candidateByExternalId(owner, "sim-001");
    const { productId, shippingAssumed } = await importCandidate(owner, c.id, {});
    expect(shippingAssumed).toBe(true);
    const product = await db.product.findUniqueOrThrow({ where: { id: productId }, include: { supplier: true, assets: true } });
    expect(product).toMatchObject({ status: "DRAFT", type: "PHYSICAL", sourcing: "DROPSHIPPING", currency: "COP", supplierSku: "sim-001", stockQuantity: 250 });
    expect(product.name).toBe("Organizador de cables magnético (simulado)");
    expect(product.price.toString()).toBe("49900");
    expect(product.unitCost.toString()).toBe("12000");
    expect(product.shippingCost.toString()).toBe("5000");
    expect(product.supplierCostCheckedAt?.getTime()).toBe(c.syncedAt.getTime());
    expect(product.supplier).toMatchObject({ name: "Catálogo simulado", country: "CO" });
    expect(product.assets.map((a) => a.externalUrl)).toEqual(["https://example.com/simulado/organizador-1.jpg"]);
    expect(await db.catalogCandidate.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: "IMPORTED", importedProductId: productId });
    const audit = await db.auditLog.findFirstOrThrow({ where: { organizationId: owner.organizationId, action: "candidate.import" } });
    expect(audit).toMatchObject({ riskLevel: 2, actorType: "USER", correlationId: owner.correlationId, metadata: { candidateId: c.id, productId, dataOrigin: "TEST", source: "simulado" } });
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "product.create", correlationId: owner.correlationId } })).toBe(1);
    const detail = await getCandidate(owner, c.id);
    expect(detail.importInfo).toMatchObject({ auto: false });
    expect(detail.importedProduct?.id).toBe(productId);

    await expect(importCandidate(owner, c.id, {})).rejects.toBeInstanceOf(PolicyError);
    expect(await db.product.count({ where: { organizationId: owner.organizationId } })).toBe(1);

    const noPrice = await candidateByExternalId(owner, "sim-008");
    const error = await importCandidate(owner, noPrice.id, {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).fieldErrors?.price).toBeDefined();
    expect(await db.catalogCandidate.findUniqueOrThrow({ where: { id: noPrice.id } })).toMatchObject({ status: "NEW", importedProductId: null });
    const withPrice = await importCandidate(owner, noPrice.id, { price: "59900" });
    expect((await db.product.findUniqueOrThrow({ where: { id: withPrice.productId } })).price.toString()).toBe("59900");
  });

  it("importa un candidato REAL con el proveedor «Dropi» y sin sufijo", async () => {
    const owner = await createTestTenant();
    await connectDropi(owner, { token: TOKEN });
    await syncCatalog(owner, { source: "dropi" }, run(), { env: DROPI_ENV, fetch: dropiFetch({ objects: [{ id: 70, name: "Producto real", sale_price: 10000, suggested_price: 30000 }] }), sleep: noSleep });
    const c = await candidateByExternalId(owner, "70");
    const { productId, shippingAssumed } = await importCandidate(owner, c.id, {});
    expect(shippingAssumed).toBe(false);
    const product = await db.product.findUniqueOrThrow({ where: { id: productId }, include: { supplier: true } });
    expect(product.name).toBe("Producto real");
    expect(product.shippingCost.toString()).toBe("0");
    expect(product.supplier).toMatchObject({ name: "Dropi", country: "CO" });
  });

  it("CA-24: un agente o una tarea no pueden importar a mano", async () => {
    const owner = await createTestTenant();
    await syncCatalog(owner, { source: "simulado" }, run());
    const c = await candidateByExternalId(owner, "sim-001");
    await expect(importCandidate(agent(owner), c.id, {})).rejects.toBeInstanceOf(ForbiddenError);
    await expect(importCandidate(sys(owner), c.id, {})).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.product.count({ where: { organizationId: owner.organizationId } })).toBe(0);
  });

  it("descartar marca DISCARDED, audita y no se repite", async () => {
    const owner = await createTestTenant();
    await syncCatalog(owner, { source: "simulado" }, run());
    const c = await candidateByExternalId(owner, "sim-002");
    await discardCandidate(owner, c.id);
    expect(await db.catalogCandidate.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: "DISCARDED" });
    await expect(discardCandidate(owner, c.id)).rejects.toBeInstanceOf(PolicyError);
    await expect(scoutCandidate(owner, c.id)).rejects.toBeInstanceOf(PolicyError);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "candidate.discard" } })).toBe(1);
  });

  it("CA-27 y CA-28: otra organización no ve nada y un VIEWER no escribe", async () => {
    const a = await createTestTenant();
    const b = await createTestTenant();
    await connectDropi(a, { token: TOKEN });
    await syncCatalog(a, { source: "simulado" }, run());
    const c = await candidateByExternalId(a, "sim-001");
    expect((await listCandidates(b, parseCandidateFilters({}))).items).toHaveLength(0);
    await expect(getCandidate(b, c.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(scoutCandidate(b, c.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(discardCandidate(b, c.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(importCandidate(b, c.id, {})).rejects.toBeInstanceOf(NotFoundError);
    expect((await getConnectionStatus(b)).connected).toBe(false);

    const viewer = await addMember(a, "VIEWER");
    expect((await listCandidates(viewer, parseCandidateFilters({}))).items).toHaveLength(8);
    await expect(discardCandidate(viewer, c.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(importCandidate(viewer, c.id, {})).rejects.toBeInstanceOf(ForbiddenError);
    await expect(scoutCandidate(viewer, c.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(syncCatalog(viewer, { source: "simulado" }, run())).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("filtra por clasificación, margen mínimo (excluye desconocidos), categoría, origen y pestaña", async () => {
    const { owner } = await analyzedOrg();
    const all = await listCandidates(owner, parseCandidateFilters({}));
    expect(all.items).toHaveLength(8);
    expect(all.counts).toMatchObject({ revisar: 8, descartados: 0, importados: 0, nuevos: 0 });
    const winners = await listCandidates(owner, parseCandidateFilters({ clasificacion: "ganador" }));
    expect(winners.items.map((i) => i.name).sort()).toEqual(["Botella térmica de 1 litro", "Organizador de cables magnético"]);
    const margin = await listCandidates(owner, parseCandidateFilters({ clasificacion: "ganador", margen: "30000" }));
    expect(margin.items.map((i) => i.name)).toEqual(["Organizador de cables magnético"]);
    // sim-008 no tiene precio: margen desconocido, fuera con cualquier margen mínimo.
    const anyMargin = await listCandidates(owner, parseCandidateFilters({ margen: "0" }));
    expect(anyMargin.items.some((i) => i.name.startsWith("Cepillo"))).toBe(false);
    expect((await listCandidates(owner, parseCandidateFilters({ categoria: "ropa" }))).items).toHaveLength(1);
    expect((await listCandidates(owner, parseCandidateFilters({ origen: "dropi" }))).items).toHaveLength(0);
    expect((await listCandidates(owner, parseCandidateFilters({ puntuacion: "70" }))).items.every((i) => (i.score ?? 0) >= 70)).toBe(true);
    // Valores no admitidos: se ignoran.
    expect(parseCandidateFilters({ clasificacion: "x", puntuacion: "33", margen: "-1", estado: "otro" })).toEqual({ tab: "revisar", verdict: undefined, minScore: undefined, minMargin: undefined, category: undefined, origin: undefined });
  });
});

describe("ajustes de Descubrir (CA-36 a CA-38)", () => {
  it("valores efectivos sin fila y autoImportWinners según el número de miembros al crear", async () => {
    const solo = await createTestTenant();
    expect(await getScoutSettings(solo)).toMatchObject({ persisted: false, autoImportWinners: true, autoLaunchFunnel: false, minScoreForAutoImport: 70, maxAutoImportsPerRun: 5, memberCount: 1, shippingCost: null });
    await updateScoutSettings(solo, { shippingCost: "8000" });
    expect(await getScoutSettings(solo)).toMatchObject({ persisted: true, autoImportWinners: true });

    const team = await createTestTenant();
    await addMember(team, "MEMBER");
    expect((await getScoutSettings(team)).autoImportWinners).toBe(false);
    await updateScoutSettings(team, { shippingCost: "8000" });
    expect(await db.productScoutSettings.findUniqueOrThrow({ where: { organizationId: team.organizationId } })).toMatchObject({ autoImportWinners: false });
  });

  it("valida los rangos en su campo y vacío = desconocido", async () => {
    const owner = await createTestTenant();
    const min = await updateScoutSettings(owner, { minScoreForAutoImport: "101" }).catch((e: unknown) => e);
    expect((min as ValidationError).fieldErrors?.minScoreForAutoImport).toBeDefined();
    const max = await updateScoutSettings(owner, { maxAutoImportsPerRun: "0" }).catch((e: unknown) => e);
    expect((max as ValidationError).fieldErrors?.maxAutoImportsPerRun).toBeDefined();
    const pct = await updateScoutSettings(owner, { returnRatePct: "120" }).catch((e: unknown) => e);
    expect((pct as ValidationError).fieldErrors?.returnRatePct).toBeDefined();
    await updateScoutSettings(owner, { shippingCost: "8000", returnRatePct: "12,5" });
    await updateScoutSettings(owner, { shippingCost: "", returnRatePct: "12,5" });
    expect(await getScoutSettings(owner)).toMatchObject({ shippingCost: null });
    expect((await getScoutSettings(owner)).returnRatePct?.toFixed(2)).toBe("12.50");
  });

  it("solo una persona con settings:manage cambia la importación automática, y se audita antes y después", async () => {
    const owner = await createTestTenant();
    const member = await addMember(owner, "MEMBER");
    const viewer = await addMember(owner, "VIEWER");
    const change = { autoImportWinners: ["false", "true"], autoLaunchFunnel: "false", minScoreForAutoImport: "80", maxAutoImportsPerRun: "3" };
    for (const ctx of [member, viewer, sys(owner), agent(owner)]) {
      await expect(updateScoutSettings(ctx, change)).rejects.toBeInstanceOf(ForbiddenError);
    }
    await updateScoutSettings(owner, change);
    expect(await getScoutSettings(owner)).toMatchObject({ autoImportWinners: true, minScoreForAutoImport: 80, maxAutoImportsPerRun: 3 });
    const audit = await db.auditLog.findFirstOrThrow({ where: { organizationId: owner.organizationId, action: "catalog.settings.update" } });
    expect(audit.metadata).toMatchObject({ before: { autoImportWinners: false, minScoreForAutoImport: 70 }, after: { autoImportWinners: true, minScoreForAutoImport: 80, maxAutoImportsPerRun: 3 } });
  });
});

describe("importación automática en modo dueño único (CA-39 a CA-48)", () => {
  it("solo la ejecuta la tarea: USER o AGENT reciben ForbiddenError y no se crea nada", async () => {
    const { owner, analyzed } = await analyzedOrg();
    const signal = new AbortController().signal;
    await expect(autoImportWinners(owner, analyzed, { signal })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(autoImportWinners(agent(owner), analyzed, { signal })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.product.count({ where: { organizationId: owner.organizationId } })).toBe(0);
  });

  it("CA-39 y CA-46: con 1 miembro importa los ganadores como borrador y audita como SYSTEM con la regla", async () => {
    const { owner, analyzed } = await analyzedOrg();
    const summary = await autoImportWinners(sys(owner), analyzed, { signal: new AbortController().signal });
    expect(summary.mode).toBe("on");
    expect(summary.imported).toHaveLength(2);
    expect(summary.flows).toEqual({ started: 0, existing: 0, failed: 0 });
    const products = await db.product.findMany({ where: { organizationId: owner.organizationId } });
    expect(products.map((p) => p.name).sort()).toEqual(["Botella térmica de 1 litro (simulado)", "Organizador de cables magnético (simulado)"]);
    expect(products.every((p) => p.status === "DRAFT")).toBe(true);
    for (const { candidateId, productId } of summary.imported) {
      expect(await db.catalogCandidate.findUniqueOrThrow({ where: { id: candidateId } })).toMatchObject({ status: "IMPORTED", importedProductId: productId });
    }
    const audit = await db.auditLog.findFirstOrThrow({ where: { organizationId: owner.organizationId, action: "candidate.import" } });
    expect(audit).toMatchObject({ actorType: "SYSTEM", actorUserId: owner.userId, riskLevel: 2, metadata: { autoImport: true, rule: "sole-owner:v1", minScore: 70, verdict: "GANADOR" } });
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "catalog.auto_import.run" } })).toBe(1);
    const detail = await getCandidate(owner, summary.imported[0]!.candidateId);
    expect(detail.importInfo).toMatchObject({ auto: true, rule: "sole-owner:v1", minScore: 70 });
    // La vía manual sigue rechazando SYSTEM (CA-24).
    const other = analyzed.find((a) => !summary.imported.some((i) => i.candidateId === a.id))!;
    await expect(importCandidate(sys(owner), other.id, {})).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("CA-40: con 2 miembros no importa, avisa y audita el bloqueo", async () => {
    const { owner, analyzed } = await analyzedOrg();
    await addMember(owner, "MEMBER");
    await updateScoutSettings(owner, { shippingCost: "5000", returnRatePct: "10", returnCost: "10000", autoImportWinners: ["false", "true"] });
    const summary = await autoImportWinners(sys(owner), analyzed, { signal: new AbortController().signal });
    expect(summary).toMatchObject({ mode: "paused", memberCount: 2, imported: [] });
    expect(summary.notice).toContain("2 miembros");
    expect(await db.product.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    expect(await db.auditLog.findFirst({ where: { organizationId: owner.organizationId, action: "catalog.auto_import.blocked" } })).toMatchObject({ riskLevel: 1, metadata: { memberCount: 2, rule: "sole-owner:v1" } });
  });

  it("CA-41 y CA-42: respeta el umbral y el tope (los de mayor puntuación)", async () => {
    const strict = await analyzedOrg({ minScoreForAutoImport: "75" });
    const s1 = await autoImportWinners(sys(strict.owner), strict.analyzed, { signal: new AbortController().signal });
    expect(s1.imported).toHaveLength(1);
    expect(s1.skipped.BAJO_UMBRAL).toBe(1);

    const capped = await analyzedOrg({ maxAutoImportsPerRun: "1" });
    const s2 = await autoImportWinners(sys(capped.owner), capped.analyzed, { signal: new AbortController().signal });
    expect(s2.imported).toHaveLength(1);
    expect(s2.skipped.TOPE).toBe(1);
    const top = await db.catalogCandidate.findUniqueOrThrow({ where: { id: s2.imported[0]!.candidateId } });
    expect(top.externalId).toBe("sim-001");
  });

  it("CA-43, CA-44 y CA-45: excluye margen desconocido, riesgos altos o ilegibles y análisis simulados de candidatos reales", async () => {
    const unknown = await analyzedOrg();
    await updateScoutSettings(unknown.owner, { shippingCost: "", returnRatePct: "10", returnCost: "10000" });
    const s1 = await autoImportWinners(sys(unknown.owner), unknown.analyzed, { signal: new AbortController().signal });
    expect(s1.imported).toHaveLength(0);
    expect(s1.skipped.MARGEN_DESCONOCIDO).toBe(2);

    const risky = await analyzedOrg();
    const organizer = await candidateByExternalId(risky.owner, "sim-001");
    const bottle = await candidateByExternalId(risky.owner, "sim-004");
    const breakdown = organizer.scoreBreakdown as { risks: unknown[] };
    await db.catalogCandidate.update({ where: { id: organizer.id }, data: { scoreBreakdown: { ...breakdown, risks: [{ kind: "SALUD_INVIMA", severity: "BAJA", evidence: "x" }] } } });
    await db.catalogCandidate.update({ where: { id: bottle.id }, data: { scoreBreakdown: { roto: true } } });
    const s2 = await autoImportWinners(sys(risky.owner), risky.analyzed, { signal: new AbortController().signal });
    expect(s2.imported).toHaveLength(0);
    expect(s2.skipped).toMatchObject({ RIESGO_ALTO: 1, RIESGOS_ILEGIBLES: 1 });

    const real = await analyzedOrg();
    await db.catalogCandidate.updateMany({ where: { organizationId: real.owner.organizationId }, data: { dataOrigin: "REAL" } });
    const s3 = await autoImportWinners(sys(real.owner), real.analyzed, { signal: new AbortController().signal });
    expect(s3.imported).toHaveLength(0);
    expect(s3.skipped.ANALISIS_SIMULADO).toBe(2);
  });

  it("CA-47: desactivada, no hace nada", async () => {
    const { owner, analyzed } = await analyzedOrg({ autoImportWinners: "false" });
    const summary = await autoImportWinners(sys(owner), analyzed, { signal: new AbortController().signal });
    expect(summary).toMatchObject({ mode: "off", imported: [] });
    expect(await db.product.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: { startsWith: "catalog.auto_import" } } })).toBe(0);
  });

  it("CA-48: si entra un segundo miembro durante la ejecución, se detiene sin importar", async () => {
    const { owner, analyzed } = await analyzedOrg();
    const summary = await autoImportWinners(sys(owner), analyzed, {
      signal: new AbortController().signal,
      deps: { beforeImport: async () => void (await addMember(owner, "MEMBER")) },
    });
    expect(summary).toMatchObject({ mode: "paused", imported: [] });
    expect(summary.notice).toContain("2 miembros");
    expect(await db.product.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "catalog.auto_import.blocked" } })).toBe(1);
  });
});
