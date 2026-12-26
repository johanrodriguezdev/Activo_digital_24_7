import "server-only";
import { z } from "zod";
import { PolicyError } from "@/server/errors";
import { launchResearchSchema } from "@/server/modules/agents/definitions/launch-researcher";
import { vslSchema } from "@/server/modules/agents/definitions/vsl-writer";
import { runAgent } from "@/server/modules/agents/runner";
import { defineStepAgent } from "../types";
import { launchProductFacts } from "./research";

/** CopyAgent: promesa y guion del video de venta. Los textos de las páginas y los anuncios los redacta el paso del constructor. */
export const copyAgent = defineStepAgent({
  key: "copy",
  name: "Guionista",
  task: "Promesa y guion del video de venta (VSL)",
  inputSchema: z.object({
    productId: z.string(),
    research: launchResearchSchema.pick({ audience: true, pains: true, angles: true }),
    feedback: z.string().nullable(),
    previous: vslSchema.nullable(),
  }),
  outputSchema: vslSchema,
  buildInput: ({ input, outputs, feedback, previous }) => ({ productId: input.productId, research: outputs.research, feedback, previous: previous ?? null }),
  async run({ ctx, say, deps }, { productId, ...input }) {
    const { facts } = await launchProductFacts(ctx, productId);
    await say(input.feedback ? "Reescribiendo el guion con tus ajustes…" : "Escribiendo el guion del video de venta…");
    const result = await runAgent(ctx, "vsl-writer", { product: facts, ...input }, { deps });
    if (result.status !== "SUCCEEDED" || !result.output) throw new PolicyError(result.error ?? "El guionista no pudo terminar.");
    const seconds = result.output.scenes.reduce((n, s) => n + s.seconds, 0);
    return { status: "COMPLETED", output: result.output, simulated: result.simulated, summary: `Guion de ${result.output.scenes.length} escenas y unos ${seconds} segundos.` };
  },
});
