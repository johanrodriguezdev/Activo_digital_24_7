import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, parseInput, ValidationError } from "@/server/errors";
import { PROVIDER_IDS } from "@/server/ai/types";
import { isFreeProvider } from "@/server/ai/registry";
import { assertCan, type TenantContext } from "@/server/permissions";
import { optionalUrl } from "@/server/validation";

// Tarifas por modelo que registra una persona copiándolas de la página oficial del proveedor.
// La aplicación nunca trae tarifas por defecto: sin tarifa, el coste queda como «desconocido».

/** Pasado este tiempo, la interfaz pide volver a comprobar la tarifa. */
export const PRICING_REVIEW_DAYS = 90;

const PAID_PROVIDERS = PROVIDER_IDS.filter((p) => !isFreeProvider(p));
const RATE = /^\d{1,6}(\.\d{1,6})?$/;

export const pricingInputSchema = z.object({
  provider: z.enum(PAID_PROVIDERS as [string, ...string[]], { error: "Elige un proveedor de pago." }),
  model: z.string().trim().min(1, "Indica el modelo.").max(100).regex(/^[A-Za-z0-9._:/@-]+$/, "Usa el identificador exacto del modelo, sin espacios."),
  inputPerMillionUsd: z.string().trim().regex(RATE, "Importe en USD por millón de tokens (hasta 6 decimales)."),
  outputPerMillionUsd: z.string().trim().regex(RATE, "Importe en USD por millón de tokens (hasta 6 decimales)."),
  verifiedAt: z.coerce.date({ error: "Indica cuándo comprobaste la tarifa." }),
  sourceUrl: optionalUrl,
});

function parsePricing(raw: unknown) {
  const input = parseInput(pricingInputSchema, raw);
  if (Number.isNaN(input.verifiedAt.getTime())) throw new ValidationError("Revisa los campos marcados.", { verifiedAt: ["Fecha no válida."] });
  if (input.verifiedAt.getTime() > Date.now() + 86_400_000) throw new ValidationError("Revisa los campos marcados.", { verifiedAt: ["La fecha de comprobación no puede ser futura."] });
  if (input.sourceUrl && !/^https:\/\//.test(input.sourceUrl)) throw new ValidationError("Revisa los campos marcados.", { sourceUrl: ["Usa la URL https de la página de precios del proveedor."] });
  return input;
}

function assertHumanSettings(ctx: TenantContext) {
  assertCan(ctx, "settings:manage");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede registrar tarifas.");
}

export async function listModelPricing(ctx: TenantContext, now = new Date()) {
  assertCan(ctx, "data:read");
  const rows = await db.modelPricing.findMany({ where: { organizationId: ctx.organizationId }, orderBy: [{ provider: "asc" }, { model: "asc" }] });
  return { rows: rows.map((r) => ({ ...r, needsReview: pricingNeedsReview(r.verifiedAt, now) })), today: now };
}

/** Crea o actualiza la tarifa de un proveedor y modelo. */
export async function saveModelPricing(ctx: TenantContext, raw: unknown) {
  assertHumanSettings(ctx);
  const input = parsePricing(raw);
  const key = { organizationId: ctx.organizationId, provider: input.provider, model: input.model };
  return db.$transaction(async (tx) => {
    const before = await tx.modelPricing.findUnique({ where: { organizationId_provider_model: key } });
    const pricing = await tx.modelPricing.upsert({ where: { organizationId_provider_model: key }, create: { ...input, organizationId: ctx.organizationId }, update: input });
    await audit(ctx, {
      action: before ? "pricing.update" : "pricing.create",
      entityType: "ModelPricing",
      entityId: pricing.id,
      riskLevel: 2,
      metadata: {
        provider: input.provider,
        model: input.model,
        before: before ? { input: before.inputPerMillionUsd.toString(), output: before.outputPerMillionUsd.toString() } : null,
        after: { input: input.inputPerMillionUsd, output: input.outputPerMillionUsd },
        verifiedAt: input.verifiedAt.toISOString().slice(0, 10),
      },
    }, tx);
    return pricing;
  });
}

export async function deleteModelPricing(ctx: TenantContext, pricingId: string) {
  assertHumanSettings(ctx);
  const pricing = await db.modelPricing.findFirst({ where: { id: pricingId, organizationId: ctx.organizationId } });
  if (!pricing) throw new NotFoundError("La tarifa");
  await db.$transaction(async (tx) => {
    await tx.modelPricing.delete({ where: { id: pricingId } });
    await audit(ctx, { action: "pricing.delete", entityType: "ModelPricing", entityId: pricingId, riskLevel: 2, metadata: { provider: pricing.provider, model: pricing.model } }, tx);
  });
}

export function pricingNeedsReview(verifiedAt: Date, now: Date) {
  return now.getTime() - verifiedAt.getTime() > PRICING_REVIEW_DAYS * 86_400_000;
}

export const paidProviders = PAID_PROVIDERS;
