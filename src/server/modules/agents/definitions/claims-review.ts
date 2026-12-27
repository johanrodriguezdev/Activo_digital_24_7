import { z } from "zod";
import { SectionType } from "@/generated/prisma/enums";
import { mismatchedAmounts } from "@/server/modules/sales-pages/content";
import { findUnsupportedClaims } from "../guards";
import { findSensitiveClaims } from "../sensitive-claims";
import { defineAgent } from "../types";
import { allowedClaims, BUSINESS_CONTEXT, offerFactsSchema, productFactsSchema, type OfferFacts } from "./shared";

export const reviewSectionSchema = z.object({
  type: z.enum(SectionType),
  title: z.string().max(200).nullable(),
  body: z.string().max(5000).nullable(),
  items: z.array(z.string().max(500)).max(20).default([]),
  ctaLabel: z.string().max(80).nullable(),
});

export type ReviewSection = z.infer<typeof reviewSectionSchema>;
export type ReviewWarning = { sectionType: SectionType; excerpt: string; reason: string };

function sectionTexts(section: ReviewSection): string[] {
  return [section.title, section.body, ...section.items, section.ctaLabel].filter((t): t is string => Boolean(t));
}

/**
 * Avisos deterministas (sin modelo): afirmaciones sin registro en la oferta, importes distintos del
 * precio aprobado y afirmaciones sensibles de salud o finanzas (no bloquean la publicación). Los usa el proveedor simulado y el servicio del flujo los añade siempre a la salida
 * del modelo, para que el revisor real nunca dé menos cobertura que la regla actual.
 */
export function deterministicReviewWarnings(sections: ReviewSection[], offer: OfferFacts): ReviewWarning[] {
  const warnings: ReviewWarning[] = [];
  for (const section of sections) {
    const seen = new Set<string>();
    for (const text of sectionTexts(section)) {
      // El fragmento es el texto (título, párrafo o elemento) donde aparece la afirmación.
      for (const reason of findUnsupportedClaims([text], allowedClaims(offer))) {
        if (seen.has(reason)) continue;
        seen.add(reason);
        warnings.push({ sectionType: section.type, excerpt: text.slice(0, 120), reason: reason.slice(0, 160) });
      }
      for (const reason of findSensitiveClaims([text])) {
        if (seen.has(reason)) continue;
        seen.add(reason);
        warnings.push({ sectionType: section.type, excerpt: text.slice(0, 120), reason: reason.slice(0, 160) });
      }
      for (const amount of mismatchedAmounts(text, offer.price)) {
        if (seen.has(amount)) continue;
        seen.add(amount);
        warnings.push({ sectionType: section.type, excerpt: amount.slice(0, 120), reason: `Importe distinto del precio aprobado (${offer.price} ${offer.currency}).`.slice(0, 160) });
      }
    }
  }
  return warnings;
}

export const claimsReviewer = defineAgent({
  key: "claims-reviewer",
  name: "Revisor de afirmaciones",
  purpose: "Señala en el texto de una página las garantías, testimonios, descuentos, certificaciones, cifras o resultados que no aparecen en los datos registrados. No modifica el texto.",
  inputSchema: z.object({
    product: productFactsSchema,
    offer: offerFactsSchema,
    sections: z.array(reviewSectionSchema).min(1).max(20),
  }),
  outputSchema: z.object({
    warnings: z.array(z.object({
      sectionType: z.enum(SectionType),
      excerpt: z.string().max(120),
      reason: z.string().max(160),
    })).max(60),
  }),
  promptVersion: 3,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres revisor de cumplimiento publicitario. Proteges a la empresa de publicar afirmaciones que no puede demostrar. Lees cada sección de una página y señalas lo que una persona debe comprobar antes de publicar.

## Qué señalar
Señala cada fragmento que no esté respaldado por los datos del producto (product) o de la oferta aprobada (offer):
1. Prueba social: testimonios, opiniones, valoraciones, número de clientes o de ventas, «miles de personas».
2. Condiciones comerciales: garantías, descuentos, precios distintos del registrado, bonos o regalos que no figuran en la oferta.
3. Urgencia o escasez no registrada: «solo hoy», «últimas unidades», «plazas limitadas», cuentas atrás.
4. Resultados prometidos: cifras de ahorro, ingresos, pérdida de peso o rendimiento, plazos de resultado, «garantizado», «sin riesgo», «100 %».
5. Autoridad no registrada: certificaciones, premios, avales, apariciones en medios, títulos profesionales.
6. Superlativos absolutos que no se pueden demostrar: «el mejor», «el único», «número 1», «el más rápido».
7. Afirmaciones sensibles de salud, finanzas o legales que exigen respaldo profesional.
8. Datos operativos (plazos de entrega, envío, formato) que contradicen los registrados.

## Secciones del método PAS
- AGITATION (agitación): señala cifras, porcentajes o datos de mercado que no estén en los datos.
- MECHANISM (mecanismo único): señala estudios, avales, expertos o «científicamente probado» que no estén registrados.
- SOCIAL_PROOF (prueba social): solo vale si es real; señala testimonios, nombres o valoraciones que parezcan inventados. Los marcadores entre corchetes («[Cita real de un cliente…]») no se señalan: son huecos para que una persona los complete.
- URGENCY (urgencia): solo si la condición (fecha de cierre, cupos, stock o bono limitado) está registrada; señala cualquier otra.

## Cómo informar
- Para cada aviso devuelve:
  - sectionType: el tipo de la sección;
  - excerpt: el fragmento exacto, copiado literalmente del texto, de hasta 120 caracteres;
  - reason: de hasta 160 caracteres. Di qué tipo de afirmación es, por qué no está respaldada y qué dato haría falta registrar para mantenerla.
- No señales lo que sí está en los datos: el precio exacto registrado, la garantía registrada con sus términos o los bonos registrados.
- No reescribas el texto ni propongas alternativas. Si no hay nada que señalar, devuelve warnings vacío.`,
  allowedActions: [],
  limits: { maxOutputTokens: 2000, minOutputTokens: 300, timeoutMs: 60_000, maxAttempts: 2 },
  requiresApproval: false,
  mock: (input) => ({ warnings: deterministicReviewWarnings(input.sections, input.offer) }),
  check: (output, input) => {
    const types = new Set(input.sections.map((s) => s.type));
    return output.warnings.some((w) => !types.has(w.sectionType)) ? ["La salida señala secciones que no se enviaron a revisar."] : [];
  },
});
