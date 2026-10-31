import "server-only";
import { z } from "zod";
import { DataOrigin } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { assertCan, type TenantContext } from "@/server/permissions";
import { hitRateLimit } from "@/server/rate-limit";

/**
 * Eventos de las páginas públicas: visitas, clics en botones y registros de formulario.
 * - Sin cookies ni identificadores del visitante: no hay «visitantes únicos», solo eventos.
 * - Se descartan robots conocidos y las visitas de personas con sesión iniciada (el propio equipo),
 *   salvo en modo prueba, que se guarda como TEST y nunca se mezcla con los datos reales.
 * - Cada IP tiene un límite de eventos por página para que nadie pueda inflar las cifras.
 */

export const EVENT = { view: "page_view", click: "cta_click", lead: "lead_submit" } as const;
export type PublicEventType = (typeof EVENT)[keyof typeof EVENT];

const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|monitor|curl|wget|python|headless|lighthouse/i;

export function isBot(userAgent: string | null): boolean {
  return !userAgent || BOT_RE.test(userAgent);
}

export interface Utm {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
}

const utmValue = (v: unknown) => (typeof v === "string" && /^[\w.\-+ ]{1,100}$/.test(v.trim()) ? v.trim().toLowerCase() : null);

/** Lee los parámetros UTM de la URL. Valores raros o largos se ignoran. */
export function readUtm(params: Record<string, string | string[] | undefined>): Utm {
  const first = (key: string) => {
    const value = params[key];
    return utmValue(Array.isArray(value) ? value[0] : value);
  };
  return { utmSource: first("utm_source"), utmMedium: first("utm_medium"), utmCampaign: first("utm_campaign") };
}

/** Parámetros que se conservan al pasar de un paso del embudo al siguiente. */
export function carryParams(utm: Utm, test: boolean): string {
  const query = new URLSearchParams();
  if (utm.utmSource) query.set("utm_source", utm.utmSource);
  if (utm.utmMedium) query.set("utm_medium", utm.utmMedium);
  if (utm.utmCampaign) query.set("utm_campaign", utm.utmCampaign);
  if (test) query.set("prueba", "1");
  const text = query.toString();
  return text ? `?${text}` : "";
}

export function isTestMode(params: Record<string, string | string[] | undefined>): boolean {
  return params.prueba === "1";
}

/** Registra un evento público. Devuelve false si se descartó por el límite. Nunca lanza por el límite. */
export async function recordPublicEvent(input: {
  organizationId: string;
  salesPageId: string;
  funnelId: string | null;
  type: PublicEventType;
  origin: "REAL" | "TEST";
  utm: Utm;
  ip: string;
  contactId?: string | null;
}): Promise<boolean> {
  const limit = await hitRateLimit({ scope: `event:${input.type}:${input.salesPageId}`, subject: input.ip, limit: 30, windowSeconds: 600, organizationId: input.organizationId });
  if (!limit.allowed) return false;
  // Atribución a una campaña de la organización por su utm_campaign (y utm_source si viene).
  const campaign = input.utm.utmCampaign
    ? await db.campaign.findFirst({
      where: { organizationId: input.organizationId, utmCampaign: input.utm.utmCampaign, ...(input.utm.utmSource ? { utmSource: input.utm.utmSource } : {}) },
      select: { id: true },
      orderBy: { createdAt: "desc" },
    })
    : null;
  await db.analyticsEvent.create({
    data: {
      organizationId: input.organizationId,
      type: input.type,
      salesPageId: input.salesPageId,
      funnelId: input.funnelId,
      campaignId: campaign?.id ?? null,
      contactId: input.contactId ?? null,
      ...input.utm,
      dataOrigin: input.origin,
    },
  });
  return true;
}

export interface StepStats {
  views: number;
  clicks: number;
  leads: number;
}

export const statsFilterSchema = z.object({
  origin: z.enum(DataOrigin).catch("REAL").default("REAL"),
});

/** Visitas, clics y registros por página en un periodo (eventos del tipo de dato indicado). */
export async function pageEventStats(
  ctx: TenantContext,
  pageIds: string[],
  filters: { from: Date | null; to: Date | null; origin?: string },
): Promise<Map<string, StepStats>> {
  assertCan(ctx, "data:read");
  const { origin } = statsFilterSchema.parse({ origin: filters.origin });
  const result = new Map<string, StepStats>(pageIds.map((id) => [id, { views: 0, clicks: 0, leads: 0 }]));
  if (pageIds.length === 0) return result;
  const rows = await db.analyticsEvent.groupBy({
    by: ["salesPageId", "type"],
    where: {
      organizationId: ctx.organizationId,
      salesPageId: { in: pageIds },
      type: { in: Object.values(EVENT) },
      dataOrigin: origin,
      occurredAt: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lt: filters.to } : {}) },
    },
    _count: { _all: true },
  });
  for (const row of rows) {
    const stats = row.salesPageId ? result.get(row.salesPageId) : undefined;
    if (!stats) continue;
    if (row.type === EVENT.view) stats.views = row._count._all;
    else if (row.type === EVENT.click) stats.clicks = row._count._all;
    else if (row.type === EVENT.lead) stats.leads = row._count._all;
  }
  return result;
}

/** Porcentaje con un decimal, o null si no hay base (nunca se inventa una tasa). */
export function rate(part: number, total: number): number | null {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : null;
}
