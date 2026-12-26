import "server-only";
import { z } from "zod";
import { PolicyError } from "@/server/errors";
import { generateWithCopywriter } from "@/server/modules/sales-pages/service";
import { SALES_PAGE_FLOW_TIMEOUT_MS } from "@/server/modules/sales-page-flow/budget";
import { getSalesPageFlow, resumeSalesPageFlow, runSalesPageFlowStep, startSalesPageFlow, type SalesPageFlowView } from "@/server/modules/sales-page-flow/service";
import { db } from "@/server/db";
import { defineStepAgent, type StepResult } from "../types";

export const buildOutputSchema = z.object({
  flowId: z.string(),
  funnelId: z.string(),
  pages: z.array(z.object({ id: z.string(), title: z.string(), kind: z.string() })),
  campaignId: z.string().nullable(),
  followups: z.number().int(),
  complements: z.number().int(),
});
export type BuildOutput = z.infer<typeof buildOutputSchema>;

function finished(view: SalesPageFlowView): StepResult<BuildOutput> {
  if (!view.funnelId) throw new PolicyError("El constructor terminó sin crear el embudo.");
  return {
    status: "COMPLETED",
    simulated: view.simulated,
    summary: `${view.pages.length} páginas, ${view.campaign ? "campaña con 3 anuncios" : "sin campaña"} y ${view.sequence?.messages ?? 0} mensajes de seguimiento, todo en borrador.`,
    output: {
      flowId: view.id, funnelId: view.funnelId, campaignId: view.campaign?.id ?? null,
      pages: view.pages.map(({ id, title, kind }) => ({ id, title, kind })),
      followups: view.sequence?.messages ?? 0, complements: view.complements?.count ?? 0,
    },
  };
}

const waiting = (view: SalesPageFlowView): StepResult<BuildOutput> => ({
  status: "WAITING",
  summary: view.status === "WAITING_APPROVAL" ? "La oferta espera la aprobación de una persona en Aprobaciones." : "Otro proceso continúa el embudo; seguimos en cuanto termine.",
});

/** BuilderAgent: oferta, embudo, páginas, anuncios, seguimiento y ofertas complementarias, con el flujo que ya existía. */
export const buildAgent = defineStepAgent({
  key: "build",
  name: "Constructor",
  task: "Oferta, páginas de venta, anuncios y mensajes de seguimiento",
  inputSchema: z.object({ productId: z.string(), flowId: z.string(), feedback: z.string().nullable(), previous: buildOutputSchema.nullable() }),
  outputSchema: buildOutputSchema,
  buildInput: ({ input, feedback, previous }) => ({ productId: input.productId, flowId: (previous as BuildOutput | null)?.flowId ?? input.flowId, feedback, previous: previous ?? null }),
  async run({ ctx, stepId, signal, say, deps }, input) {
    if (input.feedback && input.previous) {
      let simulated = false;
      let rewritten = 0;
      for (const { id, title, kind } of input.previous.pages) {
        if (kind === "UPSELL" || kind === "DOWNSELL" || signal.aborted) continue;
        const page = await db.salesPage.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { status: true } });
        if (page?.status !== "DRAFT") continue;
        await say(`Reescribiendo «${title}» con tus ajustes…`);
        const result = await generateWithCopywriter(ctx, id, { feedback: input.feedback, deps });
        if (result.status !== "SUCCEEDED") throw new PolicyError(result.error ?? "El redactor no pudo aplicar los ajustes.");
        simulated ||= result.simulated;
        rewritten += 1;
      }
      if (!rewritten) throw new PolicyError("No queda ninguna página en borrador que ajustar.");
      return { status: "COMPLETED", output: input.previous, simulated, summary: `${rewritten} páginas reescritas con tus ajustes.` };
    }

    let view = await getSalesPageFlow(ctx, input.flowId);
    if (view.status === "CANCELLED") {
      const started = await startSalesPageFlow(ctx, { productId: input.productId }, { enqueue: false });
      await db.workflowStep.update({ where: { id: stepId }, data: { input: { ...input, flowId: started.flowId } } });
      view = await getSalesPageFlow(ctx, started.flowId);
    }
    if (view.status === "SUCCEEDED") return finished(view);
    if (view.status === "FAILED" || (view.status === "WAITING_APPROVAL" && view.offerApproved)) {
      await resumeSalesPageFlow(ctx, view.id);
      return { status: "WAITING", summary: "Reanudando el embudo desde el paso que falló." };
    }
    if (view.status !== "QUEUED") return waiting(view);
    await say("Preparando la oferta, las páginas y los anuncios. Suele tardar alrededor de un minuto…");
    await runSalesPageFlowStep(ctx, view.id, signal, deps, { startedAt: new Date(), timeoutMs: SALES_PAGE_FLOW_TIMEOUT_MS });
    view = await getSalesPageFlow(ctx, view.id);
    if (view.status === "SUCCEEDED") return finished(view);
    if (view.status === "FAILED" && view.canResume && !signal.aborted) {
      // Un paso rechazado suele salir bien a la segunda: se reanuda una vez sin molestar a la persona.
      await say("Un paso no salió bien. Lo repito…");
      await resumeSalesPageFlow(ctx, view.id);
      return { status: "WAITING", summary: "Repitiendo el paso que falló." };
    }
    if (view.status === "FAILED" || view.status === "CANCELLED") throw new PolicyError(view.error ?? "El embudo se canceló.");
    return waiting(view);
  },
});
