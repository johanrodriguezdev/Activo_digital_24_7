import "server-only";
import { db } from "@/server/db";
import { decryptSecret } from "@/server/crypto/secrets";
import { PolicyError } from "@/server/errors";
import type { TenantContext } from "@/server/permissions";
import { dropiConfigFromEnv, type DropiConfig } from "./dropi-client";

export const DROPI_PROVIDER = "dropi";
export const NOT_CONNECTED_MESSAGE = "Conecta Dropi en Productos › Descubrir › Ajustes antes de traer candidatos.";

/**
 * Configuración de Dropi con el token descifrado. Uso interno: solo `connection.ts` y `sync.ts`. El
 * token vive en claro solo en memoria durante la petición; nunca se devuelve a la interfaz ni se audita.
 */
export async function loadDropiCredentials(ctx: TenantContext, env: Record<string, string | undefined> = process.env): Promise<DropiConfig> {
  const connection = await db.catalogConnection.findUnique({
    where: { organizationId_provider: { organizationId: ctx.organizationId, provider: DROPI_PROVIDER } },
    select: { encryptedToken: true, authHeader: true },
  });
  if (!connection) throw new PolicyError(NOT_CONNECTED_MESSAGE);
  const { baseUrl } = dropiConfigFromEnv(env);
  return { baseUrl, token: decryptSecret(connection.encryptedToken, env), authHeader: connection.authHeader };
}
