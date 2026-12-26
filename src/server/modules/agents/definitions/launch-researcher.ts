import { z } from "zod";
import { findUnsupportedClaims } from "../guards";
import { findSensitiveClaims } from "../sensitive-claims";
import { defineAgent } from "../types";
import { BUSINESS_CONTEXT, productFactsSchema } from "./shared";

/** Contrato de salida de ResearchAgent: dolores, competencia y ángulos. Son hipótesis: el modelo no navega. */
export const launchResearchSchema = z.object({
  summary: z.string().max(900),
  audience: z.string().max(800),
  pains: z.array(z.string().max(300)).min(3).max(6),
  competitors: z.array(z.object({ alternative: z.string().max(160), whyChosen: z.string().max(300), weakness: z.string().max(300) })).min(2).max(5),
  angles: z.array(z.object({ name: z.string().max(100), message: z.string().max(300) })).min(3).max(5),
});
export type LaunchResearch = z.infer<typeof launchResearchSchema>;

export const launchResearcher = defineAgent({
  key: "launch-researcher",
  name: "Investigador de lanzamientos",
  purpose: "Antes de crear la oferta, propone los dolores del cliente, las alternativas con las que compite y los ángulos de venta. Son hipótesis para validar, no datos de mercado.",
  inputSchema: z.object({ product: productFactsSchema, audience: z.string().max(1000).nullable() }),
  outputSchema: launchResearchSchema,
  promptVersion: 1,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres investigador de mercado y preparas el terreno para el estratega y el redactor. No navegas por internet: razonas a partir del producto. Todo lo que propones es una HIPÓTESIS que la empresa debe validar.

## Entregables
- audience: el comprador más probable (situación, momento y qué intenta conseguir). Si llega audience, afínala sin contradecirla.
- pains: de 3 a 6 dolores concretos y cotidianos, con palabras del cliente. Sin cifras.
- competitors: de 2 a 5 alternativas que esa persona usa hoy, por tipo («videos gratis en YouTube», «un técnico del barrio», «no hacer nada»). No nombres empresas ni precios. En whyChosen, por qué la eligen; en weakness, qué deja sin resolver.
- angles: de 3 a 5 ángulos de venta distintos entre sí (dolor, resultado, mecanismo, identidad…), con el mensaje en una frase que se apoye en los datos del producto.
- summary: de 2 a 4 frases: a quién venderle primero, con qué ángulo y qué conviene validar.

No uses las palabras «garantía», «descuento», «testimonio» ni «certificado». En salud no digas que cura; en finanzas no prometas ingresos.`,
  allowedActions: ["content.draft"],
  limits: { maxOutputTokens: 2500, minOutputTokens: 700, timeoutMs: 90_000, maxAttempts: 2 },
  requiresApproval: false,
  check: (o) => {
    const texts = [o.audience, ...o.pains, ...o.angles.flatMap((a) => [a.name, a.message])];
    return [...findUnsupportedClaims(texts), ...findSensitiveClaims(texts)];
  },
  mock: (input) => ({
    summary: `Investigación simulada sobre «${input.product.name}».`,
    audience: input.audience ?? "Público por definir (simulado)",
    pains: ["Dolor 1 (simulado)", "Dolor 2 (simulado)", "Dolor 3 (simulado)"],
    competitors: [{ alternative: "Alternativa gratuita (simulada)", whyChosen: "No cuesta (simulado)", weakness: "Sin orden (simulado)" }, { alternative: "No hacer nada (simulado)", whyChosen: "Es fácil (simulado)", weakness: "Sigue igual (simulado)" }],
    angles: ["Dolor", "Resultado", "Mecanismo"].map((name) => ({ name, message: `Ángulo de ${name.toLowerCase()} (simulado)` })),
  }),
});
