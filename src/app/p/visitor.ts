import "server-only";
import { cookies, headers } from "next/headers";
import { carryParams, isBot, isTestMode, readUtm, type Utm } from "@/server/modules/funnels/analytics";
import { clientIp } from "@/server/rate-limit";

type Params = Record<string, string | string[] | undefined>;

export interface Visitor {
  ip: string;
  utm: Utm;
  test: boolean;
  /** Si el evento debe contarse: no es un robot ni una persona del equipo con sesión (salvo modo prueba). */
  track: boolean;
  /** Parámetros que se conservan al pasar al siguiente paso. */
  carry: string;
}

/** Datos de la visita sin identificar a la persona (sin cookies propias; la IP solo se usa como huella). */
export async function readVisitor(params: Params): Promise<Visitor> {
  const [h, c] = await Promise.all([headers(), cookies()]);
  const utm = readUtm(params);
  const test = isTestMode(params);
  const teamMember = c.getAll().some((cookie) => cookie.name.endsWith("session_token"));
  return {
    ip: clientIp(h),
    utm,
    test,
    track: !isBot(h.get("user-agent")) && (test || !teamMember),
    carry: carryParams(utm, test),
  };
}

export function searchParamsOf(url: URL): Params {
  const out: Params = {};
  for (const [key, value] of url.searchParams.entries()) if (!(key in out)) out[key] = value;
  return out;
}
