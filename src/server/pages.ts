import "server-only";
import { notFound } from "next/navigation";
import { currentMonth, dateRange } from "@/lib/dates";
import { db } from "./db";
import { NotFoundError } from "./errors";
import type { TenantContext } from "./permissions";

/** Convierte NotFoundError en la página 404 de Next.js. */
export async function orNotFound<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}

type SearchParams = Record<string, string | string[] | undefined>;

/** Lee un parámetro de búsqueda como string (ignora valores repetidos). */
export function param(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return typeof value === "string" && value !== "" ? value : undefined;
}

/**
 * Rango de fechas de los parámetros `desde`/`hasta` (YYYY-MM-DD) en la zona horaria de la
 * organización. Con `defaultToMonth`, sin parámetros se usa el mes en curso.
 */
export async function periodFromParams(ctx: TenantContext, params: SearchParams, { defaultToMonth = false } = {}) {
  const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { timezone: true, currency: true } });
  let fromYmd = param(params, "desde");
  let toYmd = param(params, "hasta");
  if (defaultToMonth && !fromYmd && !toYmd) ({ fromYmd, toYmd } = currentMonth(new Date(), org.timezone));
  return { ...dateRange(fromYmd, toYmd, org.timezone), timezone: org.timezone, currency: org.currency };
}

/** URL base pública de la aplicación (para enlaces con UTM). Configurable con BETTER_AUTH_URL. */
export function appBaseUrl(): string {
  const url = process.env.BETTER_AUTH_URL;
  return url && /^https?:\/\//.test(url) ? url.replace(/\/+$/, "") : "http://localhost:3000";
}
