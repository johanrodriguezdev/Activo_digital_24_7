import { z } from "zod";
import { findUnsupportedClaims } from "../guards";
import { DISCOUNT_PATTERN, findUrgency, findUrls, offendingExcerpt } from "../honesty";
import { findSensitiveClaims } from "../sensitive-claims";
import { defineAgent } from "../types";
import { BUSINESS_CONTEXT, productFactsSchema } from "./shared";
import { launchResearchSchema } from "./launch-researcher";

/** Guion de video de venta (VSL): escenas con voz e imagen, para grabarlo o generarlo después. */
export const vslSchema = z.object({
  promise: z.string().max(300),
  hook: z.string().max(300),
  scenes: z.array(z.object({ label: z.string().max(60), seconds: z.number().int().min(3).max(60), voiceover: z.string().max(700), visual: z.string().max(400) })).min(5).max(9),
  callToAction: z.string().max(200),
});
export type Vsl = z.infer<typeof vslSchema>;

export const vslWriter = defineAgent({
  key: "vsl-writer",
  name: "Guionista de video de venta",
  purpose: "Escribe la promesa y el guion del video de venta (VSL), escena por escena, con la voz y lo que se ve.",
  inputSchema: z.object({
    product: productFactsSchema,
    research: launchResearchSchema.pick({ audience: true, pains: true, angles: true }),
    /** Ajustes que pidió la persona tras ver la versión anterior. */
    feedback: z.string().max(1000).nullable(),
    previous: vslSchema.nullable(),
  }),
  outputSchema: vslSchema,
  promptVersion: 1,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres guionista de videos de venta cortos (de 60 a 150 segundos en total) con el método Problema → Agitación → Solución con un mecanismo claro.

## Guion
- promise: la promesa principal en una frase, derivada de los beneficios registrados.
- hook: la primera frase del video; nombra un dolor o una curiosidad concreta.
- scenes: de 5 a 9 escenas en orden (gancho, problema, agitación, solución, qué incluye, para quién es, cierre). En cada una: label, seconds, voiceover (español neutro, frases para decir en voz alta, unas 2,5 palabras por segundo) y visual (qué se ve; grabable con un celular).
- callToAction: qué hacer ahora, sin enlaces.
- Si mencionas el precio, usa el registrado exacto.
- Si llega feedback, reescribe previous aplicando lo que pide la persona, salvo lo que contradiga estas reglas.

## Prohibido
Testimonios, opiniones, cifras de resultados, certificaciones, garantías, descuentos, regalos y urgencia («solo hoy», «últimas unidades»). No inventes características. En salud no digas que cura; en finanzas no prometas ingresos.`,
  allowedActions: ["content.draft"],
  limits: { maxOutputTokens: 3000, minOutputTokens: 900, timeoutMs: 90_000, maxAttempts: 2 },
  requiresApproval: true,
  check: (o) => {
    const texts = [o.promise, o.hook, o.callToAction, ...o.scenes.flatMap((s) => [s.label, s.voiceover, s.visual])];
    const problems = [...findUnsupportedClaims(texts), ...findSensitiveClaims(texts), ...findUrgency(texts), ...findUrls(texts)];
    if (texts.some((t) => DISCOUNT_PATTERN.test(t))) problems.push(`No hables de descuentos ni rebajas${offendingExcerpt(texts, DISCOUNT_PATTERN)}.`);
    return [...new Set(problems)];
  },
  mock: (input) => ({
    promise: `Promesa simulada de «${input.product.name}».`,
    hook: "Gancho simulado.",
    scenes: ["Gancho", "Problema", "Agitación", "Solución", "Cierre"].map((label) => ({ label, seconds: 12, voiceover: `${label}: texto simulado${input.feedback ? ` con el ajuste «${input.feedback.slice(0, 80)}»` : ""}.`, visual: "Plano simulado." })),
    callToAction: "Pide el tuyo (simulado).",
  }),
});
