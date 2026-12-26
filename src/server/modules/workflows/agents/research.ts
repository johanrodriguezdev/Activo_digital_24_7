import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { NotFoundError, PolicyError } from "@/server/errors";
import { launchResearchSchema } from "@/server/modules/agents/definitions/launch-researcher";
import { runAgent } from "@/server/modules/agents/runner";
import { createOfferInTx, findFlowOfferState } from "@/server/modules/offers/service";
import type { TenantContext } from "@/server/permissions";
import { defineStepAgent } from "../types";

export const researchOutputSchema = launchResearchSchema.extend({ researchId: z.string() });
export type ResearchOutput = z.infer<typeof researchOutputSchema>;

/** Datos registrados del producto, con la forma que esperan los agentes. */
export async function launchProductFacts(ctx: TenantContext, productId: string) {
  const product = await db.product.findFirst({ where: { id: productId, organizationId: ctx.organizationId }, include: { features: { orderBy: { position: "asc" } } } });
  if (!product) throw new NotFoundError("El producto");
  return {
    product,
    facts: {
      name: product.name, type: product.type, description: product.description?.slice(0, 4000) ?? null, price: product.price.toString(), currency: product.currency,
      features: product.features.filter((f) => f.kind === "FEATURE").map((f) => f.text),
      benefits: product.features.filter((f) => f.kind === "BENEFIT").map((f) => f.text),
    },
  };
}

/** ResearchAgent: dolores, alternativas y ángulos. Deja la investigación guardada y enlazada a la oferta que usará el estratega. */
export const researchAgent = defineStepAgent({
  key: "research",
  name: "Investigador",
  task: "Dolores del cliente, competencia y ángulos de venta",
  inputSchema: z.object({ productId: z.string() }),
  outputSchema: researchOutputSchema,
  buildInput: ({ input }) => ({ productId: input.productId }),
  async run({ ctx, say, deps }, { productId }) {
    const { product, facts } = await launchProductFacts(ctx, productId);
    await say(`Analizando a quién venderle «${product.name}» y contra qué compite…`);
    const result = await runAgent(ctx, "launch-researcher", { product: facts, audience: product.targetAudience }, { deps });
    if (result.status !== "SUCCEEDED" || !result.output) throw new PolicyError(result.error ?? "El investigador no pudo terminar.");
    const out = result.output;
    const existing = await findFlowOfferState(ctx, productId);
    const findings = [
      ...out.pains.map((statement) => ({ category: "PROBLEM" as const, statement })),
      ...out.competitors.map((c) => ({ category: "COMPETITOR" as const, statement: `${c.alternative}: la eligen porque ${c.whyChosen} Deja sin resolver: ${c.weakness}` })),
      ...out.angles.map((a) => ({ category: "CUSTOMER" as const, statement: `Ángulo «${a.name}»: ${a.message}` })),
    ];
    const researchId = await db.$transaction(async (tx) => {
      const research = await tx.research.create({
        data: {
          organizationId: ctx.organizationId, productId, createdById: ctx.userId,
          title: `Lanzamiento de ${product.name}`.slice(0, 200), niche: product.name.slice(0, 300), customerProfile: out.audience,
          problems: out.pains.join("\n"), existingSolutions: out.competitors.map((c) => c.alternative).join("\n"), validationRecommendation: out.summary,
          // Sin fuentes: son hipótesis del modelo, nunca hechos.
          findings: { create: findings.map((f) => ({ ...f, organizationId: ctx.organizationId, kind: "HYPOTHESIS" as const, confidence: "LOW" as const, agentRunId: result.runId })) },
        },
      });
      await audit(ctx, { action: "research.create", entityType: "Research", entityId: research.id, riskLevel: 1, metadata: { agentRunId: result.runId, simulated: result.simulated } }, tx);
      if (!existing) {
        await createOfferInTx(ctx, {
          name: product.name.slice(0, 200), productId, researchId: research.id,
          valueProposition: (product.description?.trim() || out.summary).slice(0, 3000),
          customerSegment: out.audience.slice(0, 1000),
          price: product.price.toString(), currency: product.currency, guarantee: null,
        }, tx);
      }
      return research.id;
    });
    return { status: "COMPLETED", output: { ...out, researchId }, simulated: result.simulated, summary: `${out.pains.length} dolores, ${out.competitors.length} alternativas y ${out.angles.length} ángulos. Son hipótesis para validar.` };
  },
});
