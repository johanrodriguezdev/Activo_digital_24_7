import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { vslSchema } from "@/server/modules/agents/definitions/vsl-writer";
import { readAdKit, type StoredAdKit } from "@/server/modules/campaigns/ad-kit";
import { defineStepAgent } from "../types";
import { buildOutputSchema, type BuildOutput } from "./build";

const metaAdsSchema = z.object({
  campaign: z.object({ name: z.string(), objective: z.enum(["OUTCOME_SALES", "OUTCOME_LEADS"]), status: z.literal("PAUSED"), special_ad_categories: z.array(z.string()) }),
  ad_set: z.object({ name: z.string(), status: z.literal("PAUSED"), billing_event: z.literal("IMPRESSIONS"), daily_budget: z.null() }),
  ads: z.array(z.object({ name: z.string(), status: z.literal("PAUSED"), creative: z.object({ message: z.string(), headline: z.string(), call_to_action: z.string(), image_prompt: z.string(), aspect_ratio: z.string() }) })),
});

export const mediaOutputSchema = z.object({
  images: z.array(z.object({ hook: z.string(), prompt: z.string(), ratio: z.string() })),
  videoPrompts: z.array(z.object({ label: z.string(), seconds: z.number(), prompt: z.string() })),
  metaAds: metaAdsSchema.nullable(),
});
export type MediaOutput = z.infer<typeof mediaOutputSchema>;

/** JSON de la campaña para Meta Ads: siempre en pausa y sin presupuesto, que lo decide una persona. */
export function buildMetaAds(name: string, kit: StoredAdKit, leads: boolean): NonNullable<MediaOutput["metaAds"]> {
  return {
    campaign: { name, objective: leads ? "OUTCOME_LEADS" : "OUTCOME_SALES", status: "PAUSED", special_ad_categories: [] },
    ad_set: { name: `${name} · público principal`, status: "PAUSED", billing_event: "IMPRESSIONS", daily_budget: null },
    ads: kit.hooks.map((hook, i) => ({
      name: `${name} · anuncio ${i + 1}`, status: "PAUSED",
      creative: { message: `${hook.hook}\n\n${kit.primaryText}`, headline: kit.headline, call_to_action: kit.callToAction, image_prompt: hook.imagePrompt, aspect_ratio: hook.imageRatio },
    })),
  };
}

/** MediaAgent: prompts de imagen y video y el JSON de Meta Ads. No genera nada de pago: eso lo confirma una persona. */
export const mediaAgent = defineStepAgent({
  key: "media",
  name: "Creativo",
  task: "Imágenes, tomas de video y anuncios para Meta",
  inputSchema: z.object({ build: buildOutputSchema, vsl: vslSchema }),
  outputSchema: mediaOutputSchema,
  buildInput: ({ outputs }) => ({ build: outputs.build, vsl: outputs.copy }),
  async run({ ctx, say }, { build, vsl }) {
    await say("Preparando los anuncios y las tomas del video…");
    const campaign = build.campaignId ? await db.campaign.findFirst({ where: { id: build.campaignId, organizationId: ctx.organizationId }, select: { name: true, adKit: true } }) : null;
    const read = readAdKit(campaign?.adKit);
    const kit = read.status === "ok" ? read.kit : null;
    const output: MediaOutput = {
      images: kit?.hooks.map((h) => ({ hook: h.hook, prompt: h.imagePrompt, ratio: h.imageRatio })) ?? [],
      videoPrompts: vsl.scenes.map((s) => ({ label: s.label, seconds: s.seconds, prompt: `${s.visual.replace(/[.\s]+$/, "")}. Toma vertical 9:16, estilo natural grabado con celular, sin texto en pantalla.` })),
      metaAds: campaign && kit ? buildMetaAds(campaign.name, kit, (build as BuildOutput).pages[0]?.kind === "OPTIN") : null,
    };
    return { status: "COMPLETED", output, simulated: kit?.simulated ?? false, summary: `${output.images.length} anuncios y ${output.videoPrompts.length} tomas de video listos para generar.` };
  },
});
