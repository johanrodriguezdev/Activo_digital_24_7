import "server-only";
import { z } from "zod";
import { runAgent, type RunnerDeps } from "@/server/modules/agents/runner";
import { deterministicReviewWarnings } from "@/server/modules/agents/definitions/claims-review";
import { mergeWarnings, productFacts } from "@/server/modules/sales-page-flow/service";
import { applyReviewWarnings, approvedOfferFacts, generateWithCopywriter, readSalesPageForReview } from "@/server/modules/sales-pages/service";
import type { TenantContext } from "@/server/permissions";
import { defineStepAgent } from "../types";
import { buildOutputSchema } from "./build";

/** Rondas de crítica y reescritura por página. El tope evita pulir (y gastar) sin fin. */
const MAX_ROUNDS = 2;
/** Pasado este tiempo no se empieza otra reescritura: el paso debe terminar dentro de su límite. */
const START_LIMIT_MS = 420_000;

export const qualityOutputSchema = z.object({
  pages: z.array(z.object({ id: z.string(), rounds: z.number().int(), approved: z.boolean(), pending: z.array(z.string()) })),
  /** Lo que los compradores preguntarán y la ficha no responde: se le pregunta a la persona. */
  questions: z.array(z.string()).default([]),
});
export type QualityOutput = z.infer<typeof qualityOutputSchema>;

async function readForEditing(ctx: TenantContext, pageId: string) {
  const { page, sections } = await readSalesPageForReview(ctx, pageId);
  const fixed = new Set(page.sections.filter((s) => s.content.orderForm).map((s) => s.id)); // texto fijo de la aplicación
  return { page, sections: sections.filter((s) => !fixed.has(s.id)) };
}

/** El texto nuevo pierde los avisos del anterior: se vuelven a comprobar sus afirmaciones. */
async function reviewClaims(ctx: TenantContext, pageId: string, facts: Awaited<ReturnType<typeof productFacts>>["facts"], deps?: RunnerDeps) {
  const { page, sections } = await readForEditing(ctx, pageId);
  const offer = approvedOfferFacts(page.offer);
  if (!offer || !sections.length) return;
  const plain = sections.map(({ type, title, body, items, ctaLabel }) => ({ type, title, body, items, ctaLabel }));
  const result = await runAgent(ctx, "claims-reviewer", { product: facts, offer, sections: plain }, { deps });
  const deterministic = new Map(sections.map((s) => [s.id, deterministicReviewWarnings([s], offer)]));
  await applyReviewWarnings(ctx, pageId, mergeWarnings(sections, result.output?.warnings ?? [], deterministic));
}

/** QualityAgent: critica cada página y la hace reescribir hasta que esté lista o se agoten las rondas. */
export const qualityAgent = defineStepAgent({
  key: "quality",
  name: "Editor de calidad",
  task: "Lee las páginas como un comprador y las hace corregir",
  inputSchema: z.object({ productId: z.string(), build: buildOutputSchema }),
  outputSchema: qualityOutputSchema,
  buildInput: ({ input, outputs }) => ({ productId: input.productId, build: outputs.build }),
  async run({ ctx, signal, say, deps }, { productId, build }) {
    const startedAt = Date.now();
    const { product, facts, designFacts } = await productFacts(ctx, productId);
    const pages: QualityOutput["pages"] = [];
    let questions: string[] = [];
    let simulated = false;
    let unread = 0;
    for (const { id, title, kind } of build.pages) {
      if (kind === "UPSELL" || kind === "DOWNSELL" || signal.aborted) continue;
      const entry = { id, rounds: 0, approved: false, pending: [] as string[] };
      for (;;) {
        const { page, sections } = await readForEditing(ctx, id);
        if (page.status !== "DRAFT" || !sections.length) break;
        await say(entry.rounds ? `Releyendo «${title}» después de corregirla…` : `Leyendo «${title}» como lo haría un comprador…`);
        const plain = sections.map(({ type, title: heading, body, items, ctaLabel }) => ({ type, title: heading, body, items, ctaLabel }));
        const review = await runAgent(ctx, "page-editor", {
          product: { ...designFacts, targetAudience: product.targetAudience }, offer: approvedOfferFacts(page.offer), pageKind: page.kind, sections: plain,
        }, { deps });
        // La página ya cumple las reglas de publicación: una crítica fallida no bloquea el lanzamiento, pero se dice.
        if (review.status !== "SUCCEEDED" || !review.output) { unread += 1; break; }
        simulated ||= review.simulated;
        if (kind === "SALES") questions = review.output.missingFacts;
        entry.approved = review.output.ready;
        entry.pending = review.output.ready ? [] : review.output.issues.map((i) => i.fix.slice(0, 300));
        if (entry.approved || entry.rounds >= MAX_ROUNDS || signal.aborted || Date.now() - startedAt > START_LIMIT_MS) break;
        await say(`${entry.pending.length} mejoras para «${title}». La reescribo…`);
        const feedback = review.output.issues.map((i) => `- ${i.sectionType}: ${i.problem} → ${i.fix}`).join("\n").slice(0, 4000);
        const rewrite = await generateWithCopywriter(ctx, id, { feedback, previous: plain, deps });
        if (rewrite.status !== "SUCCEEDED") break; // se conserva la versión anterior, ya válida
        entry.rounds += 1;
      }
      if (entry.rounds) await reviewClaims(ctx, id, facts, deps);
      pages.push(entry);
    }
    const rounds = pages.reduce((n, p) => n + p.rounds, 0);
    const open = pages.reduce((n, p) => n + p.pending.length, 0);
    const summary = [
      rounds ? `${pages.length} páginas leídas y ${rounds} reescrituras.` : `${pages.length} páginas leídas.`,
      ...(open ? [`Quedan ${open} sugerencias que puedes pedir como ajuste.`] : []),
      ...(questions.length ? [`${questions.length} preguntas para ti.`] : []),
      ...(unread ? [`No se pudo completar la lectura de ${unread}.`] : []),
    ].join(" ");
    return { status: "COMPLETED", output: { pages, questions }, simulated, summary };
  },
});
