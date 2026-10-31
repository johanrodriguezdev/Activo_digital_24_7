import "server-only";
import { createHmac } from "node:crypto";
import { db } from "./db";

/**
 * Límite de solicitudes con ventana fija, guardado en PostgreSQL (funciona con varias instancias).
 * Las claves se guardan como HMAC: nunca se almacena la IP ni el email en claro.
 * La limpieza diaria del worker borra los contadores caducados.
 */

function secret() {
  return process.env.BETTER_AUTH_SECRET || "solo-desarrollo";
}

/** Huella no reversible de un dato identificable (IP, email) para usarla como clave de límite. */
export function fingerprint(value: string): string {
  return createHmac("sha256", secret()).update(value).digest("base64url").slice(0, 32);
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
}

/**
 * Cuenta un intento para `scope` + `subject` y dice si sigue dentro del límite. Es atómico: dos
 * solicitudes simultáneas no pueden leer el mismo contador.
 */
export async function hitRateLimit(
  input: { scope: string; subject: string; limit: number; windowSeconds: number; organizationId?: string | null },
  now = new Date(),
): Promise<RateLimitResult> {
  const key = `${input.scope}:${fingerprint(input.subject)}`;
  const expiresAt = new Date(now.getTime() + input.windowSeconds * 1000);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimitBucket" ("key", "organizationId", "count", "windowStart", "expiresAt")
    VALUES (${key}, ${input.organizationId ?? null}, 1, ${now}, ${expiresAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimitBucket"."expiresAt" <= ${now} THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
      "windowStart" = CASE WHEN "RateLimitBucket"."expiresAt" <= ${now} THEN ${now} ELSE "RateLimitBucket"."windowStart" END,
      "expiresAt" = CASE WHEN "RateLimitBucket"."expiresAt" <= ${now} THEN ${expiresAt} ELSE "RateLimitBucket"."expiresAt" END
    RETURNING "count"`;
  const count = Number(rows[0]?.count ?? 0);
  return { allowed: count <= input.limit, count, limit: input.limit };
}

/** IP del cliente según el proxy de confianza (primera de `x-forwarded-for`). Ver docs/SECURITY_MODEL.md. */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "desconocida";
}
