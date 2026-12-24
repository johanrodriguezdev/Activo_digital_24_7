import "server-only";
import type { CatalogAuthHeader, IntegrationStatus } from "@/generated/prisma/enums";
import { audit } from "@/server/audit";
import { encryptSecret, EncryptionKeyMissingError, isEncryptionConfigured } from "@/server/crypto/secrets";
import { db } from "@/server/db";
import { ForbiddenError, parseInput, PolicyError } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { DROPI_PROVIDER, loadDropiCredentials, NOT_CONNECTED_MESSAGE } from "./credentials";
import { authHeaderFromEnv, createDropiCatalogProvider, DROPI_ERROR_MESSAGES, DropiError, type DropiDeps } from "./dropi-client";
import { tokenInputSchema } from "./schemas";

// Conexión de solo lectura con Dropi por organización. El token se guarda cifrado (AES-256-GCM) y solo
// se muestran sus 4 últimos caracteres. Conectar, probar y desconectar exigen una persona con
// `settings:manage`; ningún agente ni tarea los ejecuta.

type Env = Record<string, string | undefined>;

export interface ConnectionStatus {
  connected: boolean;
  tokenLast4: string | null;
  authHeader: CatalogAuthHeader;
  status: IntegrationStatus | null;
  lastCheckedAt: Date | null;
  lastError: string | null;
  /** ¿Hay APP_ENCRYPTION_KEY válida en el servidor? Solo se comprueba la longitud. */
  encryptionReady: boolean;
}

function assertPersonManages(ctx: TenantContext) {
  assertCan(ctx, "settings:manage");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede gestionar la conexión con Dropi.");
}

/** Estado visible de la conexión. Nunca incluye el token, ni cifrado ni en claro. */
export async function getConnectionStatus(ctx: TenantContext, env: Env = process.env): Promise<ConnectionStatus> {
  assertCan(ctx, "data:read");
  const row = await db.catalogConnection.findUnique({
    where: { organizationId_provider: { organizationId: ctx.organizationId, provider: DROPI_PROVIDER } },
    select: { tokenLast4: true, authHeader: true, status: true, lastCheckedAt: true, lastError: true },
  });
  return {
    connected: row !== null,
    tokenLast4: row?.tokenLast4 ?? null,
    authHeader: row?.authHeader ?? authHeaderFromEnv(env),
    status: row?.status ?? null,
    lastCheckedAt: row?.lastCheckedAt ?? null,
    lastError: row?.lastError ?? null,
    encryptionReady: isEncryptionConfigured(env),
  };
}

export async function connectDropi(ctx: TenantContext, raw: unknown, env: Env = process.env): Promise<{ tokenLast4: string }> {
  assertPersonManages(ctx);
  const { token, authHeader } = parseInput(tokenInputSchema, raw);
  if (!isEncryptionConfigured(env)) throw new EncryptionKeyMissingError();
  const encryptedToken = encryptSecret(token, env);
  const tokenLast4 = token.slice(-4);
  await db.$transaction(async (tx) => {
    const data = { encryptedToken, tokenLast4, authHeader, status: "CONFIGURED" as const, lastError: null, lastCheckedAt: null, createdById: ctx.userId };
    const row = await tx.catalogConnection.upsert({
      where: { organizationId_provider: { organizationId: ctx.organizationId, provider: DROPI_PROVIDER } },
      create: { organizationId: ctx.organizationId, provider: DROPI_PROVIDER, ...data },
      update: data,
      select: { id: true },
    });
    await audit(ctx, { action: "catalog.connect", entityType: "CatalogConnection", entityId: row.id, riskLevel: 2, metadata: { provider: DROPI_PROVIDER, tokenLast4, authHeader } }, tx);
  });
  return { tokenLast4 };
}

/** Clase del resultado para la auditoría (nunca la respuesta en bruto). */
function httpClassOf(error: unknown): string {
  return error instanceof DropiError ? error.kind : "service";
}

/**
 * Lectura mínima del catálogo (1 ítem) fuera de la transacción; después guarda el estado con un mensaje
 * de una lista cerrada. Devuelve `{ok, message}` para la interfaz.
 */
export async function testDropiConnection(
  ctx: TenantContext,
  deps: Omit<DropiDeps, "signal"> & { env?: Env } = {},
): Promise<{ ok: boolean; message: string; config?: true }> {
  assertPersonManages(ctx);
  const env = deps.env ?? process.env;
  let ok = true;
  let message = "Conexión correcta: Dropi respondió.";
  let httpClass = "ok";
  let config: true | undefined;
  let cfg: Awaited<ReturnType<typeof loadDropiCredentials>> | null = null;
  try {
    cfg = await loadDropiCredentials(ctx, env);
  } catch (error) {
    // Sin conexión no hay fila que actualizar: el error sube tal cual.
    if (!(error instanceof PolicyError) || error.message === NOT_CONNECTED_MESSAGE) throw error;
    // Falta la URL base o la clave de cifrado, o el token no se puede descifrar (D-5 de QA): queda
    // rastro en el estado y en la auditoría. Los mensajes salen del propio código (lista cerrada), nunca
    // de una respuesta externa, y no contienen secretos.
    ok = false;
    httpClass = "config";
    config = true;
    message = error.message;
  }
  if (cfg) {
    try {
      await createDropiCatalogProvider(cfg, deps).listProducts({ maxItems: 1 }, AbortSignal.timeout(30_000));
    } catch (error) {
      ok = false;
      httpClass = httpClassOf(error);
      message = error instanceof DropiError && error.kind !== "config" ? DROPI_ERROR_MESSAGES[error.kind] : DROPI_ERROR_MESSAGES.service;
    }
  }
  const now = new Date();
  await db.$transaction(async (tx) => {
    const { count } = await tx.catalogConnection.updateMany({
      where: { organizationId: ctx.organizationId, provider: DROPI_PROVIDER },
      data: { status: ok ? "CONFIGURED" : "ERROR", lastCheckedAt: now, lastError: ok ? null : message },
    });
    if (count === 0) throw new PolicyError("La conexión con Dropi se eliminó mientras se probaba.");
    await audit(ctx, { action: "catalog.test", entityType: "CatalogConnection", entityId: null, riskLevel: 1, metadata: { provider: DROPI_PROVIDER, ok, httpClass } }, tx);
  });
  return config ? { ok, message, config } : { ok, message };
}

/** Borra la fila (un borrado lógico conservaría el secreto). */
export async function disconnectDropi(ctx: TenantContext): Promise<void> {
  assertPersonManages(ctx);
  await db.$transaction(async (tx) => {
    const { count } = await tx.catalogConnection.deleteMany({ where: { organizationId: ctx.organizationId, provider: DROPI_PROVIDER } });
    if (count === 0) throw new PolicyError("Dropi no estaba conectado.");
    await audit(ctx, { action: "catalog.disconnect", entityType: "CatalogConnection", entityId: null, riskLevel: 1, metadata: { provider: DROPI_PROVIDER } }, tx);
  });
}
