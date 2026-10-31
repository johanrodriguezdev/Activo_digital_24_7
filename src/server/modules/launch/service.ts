import "server-only";
import { z } from "zod";
import { CampaignChannel } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { parseInput, ValidationError } from "@/server/errors";
import { campaignInputSchema, createCampaign } from "@/server/modules/campaigns/service";
import { cloneFunnel, createFunnel, funnelCreateSchema, getFunnel } from "@/server/modules/funnels/service";
import { enqueueJob } from "@/server/modules/jobs/service";
import { assertCan, type TenantContext } from "@/server/permissions";
import { boolFromForm, optionalText } from "@/server/validation";

/**
 * Lanzamiento de un producto en un solo paso: crea el embudo (páginas en borrador ya enlazadas), una
 * campaña en borrador con sus UTM y, si se pide, encola la redacción con IA. No publica nada, no activa
 * la campaña ni gasta presupuesto: cada página sigue necesitando revisión y su solicitud de publicación.
 */

export const launchSchema = funnelCreateSchema.extend({
  copywrite: boolFromForm.default(false),
  tone: optionalText(200),
  campaignChannel: z.preprocess((v) => (v === "" ? undefined : v), z.enum(CampaignChannel, { error: "Elige un canal." }).optional()),
  campaignAudience: optionalText(1000),
});

const FIELD = "Revisa los campos marcados.";

export async function launchFunnel(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(launchSchema, raw);
  if (input.copywrite) assertCan(ctx, "ai:run");

  // La campaña se valida antes de crear nada, para no dejar un embudo a medias.
  let campaignInput: Record<string, unknown> | null = null;
  if (input.campaignChannel) {
    const product = await db.product.findFirst({ where: { id: input.productId, organizationId: ctx.organizationId }, select: { targetAudience: true } });
    const offer = input.offerId
      ? await db.offer.findFirst({ where: { id: input.offerId, organizationId: ctx.organizationId }, select: { currentVersion: { select: { customerSegment: true } } } })
      : null;
    const audience = input.campaignAudience ?? offer?.currentVersion?.customerSegment ?? product?.targetAudience ?? null;
    if (!audience) throw new ValidationError(FIELD, { campaignAudience: ["Describe la audiencia de la campaña (o regístrala en el producto)."] });
    campaignInput = { name: input.name, audience, channel: input.campaignChannel, productId: input.productId, offerId: input.offerId ?? "" };
    parseInput(campaignInputSchema, { ...campaignInput, objective: "x" });
  }

  const funnel = await createFunnel(ctx, input);
  const { pages } = await getFunnel(ctx, funnel.id);
  const first = pages[0]!;

  let campaignId: string | null = null;
  if (campaignInput) {
    const objective = first.kind === "SALES"
      ? `Llevar visitas a la página de venta del embudo «${input.name}».`
      : `Conseguir registros con consentimiento en el embudo «${input.name}».`;
    campaignId = (await createCampaign(ctx, { ...campaignInput, objective, salesPageId: first.id })).id;
  }

  let jobId: string | null = null;
  if (input.copywrite) {
    jobId = (await enqueueJob(ctx, "funnel.copywrite", { funnelId: funnel.id, ...(input.tone ? { tone: input.tone } : {}) })).job.id;
  }
  return { funnelId: funnel.id, campaignId, jobId };
}

/** Duplica un embudo (para el mismo u otro producto) y, si se pide, encola la redacción con IA de las copias. */
export async function cloneAndLaunch(ctx: TenantContext, funnelId: string, raw: unknown) {
  const cloned = await cloneFunnel(ctx, funnelId, raw);
  const jobId = cloned.copywrite
    ? (await enqueueJob(ctx, "funnel.copywrite", { funnelId: cloned.funnelId, ...(cloned.tone ? { tone: cloned.tone } : {}) })).job.id
    : null;
  return { funnelId: cloned.funnelId, otherProduct: cloned.otherProduct, jobId };
}
