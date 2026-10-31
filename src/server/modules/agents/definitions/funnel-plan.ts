import { z } from "zod";
import type { ProductType } from "@/generated/prisma/enums";
import { FUNNEL_TEMPLATES, funnelTemplateKeySchema, pageTemplate } from "@/server/modules/sales-pages/templates";
import { defineAgent } from "../types";
import { BUSINESS_CONTEXT, offerFactsSchema, productDesignFactsSchema } from "./shared";

/** Embudo por defecto de cada tipo de producto (también lo usa el proveedor simulado). */
const DEFAULT_FUNNEL_BY_PRODUCT_TYPE: Record<ProductType, string> = {
  PHYSICAL: "producto-fisico-gracias",
  DIGITAL: "captacion-venta-gracias",
  SERVICE: "servicio-solicitud-gracias",
};

/** Plantillas de embudo recomendadas para un tipo de producto: el recomendador solo elige entre ellas. */
export function allowedFunnelTemplates(type: ProductType): string[] {
  return FUNNEL_TEMPLATES.filter((t) => t.productTypes.includes(type)).map((t) => t.key);
}

/** Lista de embudos para el prompt: pasos y tipos de producto de cada uno. */
const FUNNELS_TEXT = FUNNEL_TEMPLATES.map((t) =>
  `- ${t.key} (${t.productTypes.join(", ")}): ${t.steps.map((step) => `${step.title} [${pageTemplate(step.template).kind}]`).join(" → ")}. ${t.description}`,
).join("\n");

export const funnelPlanner = defineAgent({
  key: "funnel-planner",
  name: "Recomendador de embudo",
  purpose: "Recomienda la plantilla de embudo (captación, venta, solicitud de servicio, gracias) más adecuada según el tipo de producto, su abastecimiento y la oferta aprobada.",
  inputSchema: z.object({
    product: productDesignFactsSchema.extend({ targetAudience: z.string().max(1000).nullable().optional() }),
    offer: offerFactsSchema,
    /** Embudo elegido por una persona en «Lanzar embudo»: el recomendador lo confirma y lo explica, no lo cambia. */
    requestedTemplate: funnelTemplateKeySchema.nullable().optional(),
  }),
  // La plantilla se acepta como texto y la valida `check` (lista cerrada por tipo de producto).
  outputSchema: z.object({
    funnelTemplate: z.string().max(40),
    rationale: z.string().max(500),
  }),
  promptVersion: 3,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres estratega de embudos de venta. Eliges la secuencia de páginas que mejor lleva a este cliente concreto de no conocer el producto a comprarlo o pedirlo, con la menor fricción posible.

## Criterios de decisión
- Confianza necesaria: cuanto más caro, nuevo o intangible es el producto, más útil es un paso previo de captación (un recurso, un diagnóstico o una solicitud) antes de pedir el pago.
- Fricción: un producto sencillo y barato se vende mejor directo, sin pasos intermedios.
- Operación: un servicio necesita conocer el caso antes de presupuestar; un producto físico necesita condiciones de envío claras.
- Oferta aprobada: si hay bonos o garantía registrados, se aprovechan en la página de venta, no en la captación.

## Instrucciones específicas
Elige la plantilla de embudo (funnelTemplate) más adecuada para el producto entre estas:
${FUNNELS_TEXT}
Solo puedes elegir un embudo cuyo tipo de producto (entre paréntesis) incluya el tipo del producto recibido.
Criterios: un producto físico se vende directamente con envío; un servicio suele necesitar una solicitud o un diagnóstico antes de presupuestar; un producto digital de precio bajo puede venderse directamente y uno que necesita confianza o explicación se beneficia de una captación previa.
En rationale explica la elección en una o dos frases usando solo los datos recibidos. No inventes cifras, conversiones ni resultados.
Si recibes requestedTemplate, una persona ya eligió ese embudo: devuelve exactamente esa clave en funnelTemplate, aunque no sea de su tipo de producto, y no propongas otro. En rationale explica en dos o tres frases para qué sirve cada paso con este producto, usando solo los datos recibidos. Si el embudo no es de su tipo de producto, dilo sin inventar consecuencias.`,
  allowedActions: [],
  limits: { maxOutputTokens: 600, minOutputTokens: 150, timeoutMs: 45_000, maxAttempts: 2 },
  requiresApproval: true,
  mock: (input) => {
    if (input.requestedTemplate) {
      return { funnelTemplate: input.requestedTemplate, rationale: "Se respeta el embudo elegido por una persona (simulado)." };
    }
    const funnelTemplate = DEFAULT_FUNNEL_BY_PRODUCT_TYPE[input.product.type];
    return { funnelTemplate, rationale: "Es el embudo habitual para este tipo de producto (simulado)." };
  },
  // Con un embudo elegido por una persona, se fuerza esa clave (la regla vive en código, no solo en las
  // instrucciones: una organización con la v1 activa no la conoce). Si no, y el modelo propone un embudo
  // de otro tipo de producto, se usa el embudo por defecto del tipo.
  normalize: (output, input) => {
    if (input.requestedTemplate) {
      if (output.funnelTemplate === input.requestedTemplate) return output;
      return { funnelTemplate: input.requestedTemplate, rationale: `${output.rationale} (Ajustado al embudo elegido por una persona.)`.slice(0, 500) };
    }
    if (allowedFunnelTemplates(input.product.type).includes(output.funnelTemplate)) return output;
    const funnelTemplate = DEFAULT_FUNNEL_BY_PRODUCT_TYPE[input.product.type];
    return { funnelTemplate, rationale: `${output.rationale} (Ajustado al embudo «${funnelTemplate}», recomendado para este tipo de producto.)`.slice(0, 500) };
  },
  // Con un embudo elegido se admite aunque no sea el recomendado para el tipo de producto.
  check: (output, input) => {
    if (input.requestedTemplate) return output.funnelTemplate === input.requestedTemplate ? [] : ["El embudo no coincide con el elegido por una persona."];
    return allowedFunnelTemplates(input.product.type).includes(output.funnelTemplate) ? [] : ["El embudo elegido no está recomendado para este tipo de producto."];
  },
});
