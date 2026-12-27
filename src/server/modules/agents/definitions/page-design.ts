import { z } from "zod";
import { SalesPageKind, SectionType } from "@/generated/prisma/enums";
import { HUMAN_ONLY_SECTION_TYPES } from "@/server/modules/sales-pages/content";
import { designInputSchema, THEMES } from "@/server/modules/sales-pages/design";
import { pageTemplate, SALES_TEMPLATE_KEYS, templateSectionTypes, type SalesTemplateKey } from "@/server/modules/sales-pages/templates";
import { defineAgent } from "../types";
import { BUSINESS_CONTEXT, offerFactsSchema, productDesignFactsSchema } from "./shared";

/** Secciones que necesitan una URL que pone una persona: el diseñador nunca las activa. */
const MEDIA_SECTIONS: readonly SectionType[] = ["IMAGE", "VIDEO"];
/** Prueba social y urgencia: solo las activa una persona con datos reales. El diseñador nunca las activa. */
const HUMAN_ONLY_SECTIONS = HUMAN_ONLY_SECTION_TYPES;

/** Plantilla por tipo de producto (también la usa el proveedor simulado). */
const TEMPLATE_BY_PRODUCT_TYPE: Record<"PHYSICAL" | "DIGITAL" | "SERVICE", SalesTemplateKey> = {
  PHYSICAL: "venta-pas",
  DIGITAL: "venta-pas",
  SERVICE: "venta-corta",
};

const DEFAULT_DESIGN = { theme: "premium", font: "sans", width: "ancho", accent: "#4f46e5" } as const;

/** Plantillas de captación que el diseñador puede recibir como página principal de un embudo. */
const OPTIN_TEMPLATE_KEYS = ["captacion", "registro-evento", "servicio-solicitud"] as const;

/** Plantillas que el flujo puede pedir al diseñador: venta, captación y la página de agradecimiento. */
const DESIGNABLE_TEMPLATE_KEYS = [...SALES_TEMPLATE_KEYS, ...OPTIN_TEMPLATE_KEYS, "gracias"] as const;

/** Lista de secciones de cada plantilla para el prompt: sin ella el modelo inventa secciones de otras plantillas. */
const TEMPLATE_SECTIONS_TEXT = DESIGNABLE_TEMPLATE_KEYS.map((key) => `- ${key}: ${templateSectionTypes(key).join(", ")}`).join("\n");

type DesignerInput = {
  product: { type: keyof typeof TEMPLATE_BY_PRODUCT_TYPE };
  allowedTemplates?: string[] | null;
  funnelStep?: { nextKind: SalesPageKind | null } | null;
};

/** Plantillas que puede elegir: las indicadas por el flujo (embudo) o, si no hay, las de venta. */
function allowedTemplates(input: DesignerInput): string[] {
  return input.allowedTemplates?.length ? input.allowedTemplates : [...SALES_TEMPLATE_KEYS];
}

function defaultTemplate(input: DesignerInput): string {
  const allowed = allowedTemplates(input);
  const byType: SalesTemplateKey = TEMPLATE_BY_PRODUCT_TYPE[input.product.type];
  return allowed.includes(byType) ? byType : allowed[0]!;
}

/** Las páginas de captación necesitan su formulario para publicarse. */
function requiresLeadForm(template: string): boolean {
  return pageTemplate(template).kind === "OPTIN";
}

function isThankYou(template: string): boolean {
  return pageTemplate(template).kind === "THANK_YOU";
}

/**
 * Reglas fijas de una página de agradecimiento: sin formulario ni precio, el botón final solo si hay un
 * paso siguiente y la portada siempre activa (así el copywriter tiene al menos una sección con texto).
 * Devuelve `null` si la sección no tiene regla fija.
 */
function thankYouEnabled(type: SectionType, input: DesignerInput): boolean | null {
  if (type === "LEAD_FORM" || type === "PRICING") return false;
  if (type === "CTA") return Boolean(input.funnelStep?.nextKind);
  if (type === "HERO") return true;
  return null;
}

export const pageDesigner = defineAgent({
  key: "page-designer",
  name: "Diseñador de página",
  purpose: "Elige la plantilla de venta, el orden y la activación de sus secciones y la apariencia de la página a partir de los datos del producto y de la oferta aprobada.",
  inputSchema: z.object({
    product: productDesignFactsSchema,
    offer: offerFactsSchema,
    /** Plantillas permitidas (p. ej. la página principal de un embudo ya elegido). Si falta, las de venta. */
    allowedTemplates: z.array(z.enum(DESIGNABLE_TEMPLATE_KEYS)).min(1).max(6).nullable().optional(),
    /** Posición de la página dentro del embudo (el flujo diseña cada paso por separado). */
    funnelStep: z.object({
      kind: z.enum(SalesPageKind),
      step: z.number().int().min(1).max(10),
      totalSteps: z.number().int().min(1).max(10),
      nextKind: z.enum(SalesPageKind).nullable(),
    }).nullable().optional(),
  }),
  // Los valores se aceptan como texto y los valida `check` (listas cerradas): así una salida fuera de
  // las listas se rechaza con un motivo legible en lugar de un error de formato.
  outputSchema: z.object({
    template: z.string().max(40),
    sections: z.array(z.object({ type: z.enum(SectionType), enabled: z.boolean() })).max(20),
    design: z.object({
      theme: z.string().max(20),
      font: z.string().max(20),
      width: z.string().max(20),
      accent: z.string().max(20),
    }),
    rationale: z.string().max(500),
  }),
  promptVersion: 8,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres diseñador de conversión de páginas de venta. Eliges la estructura (plantilla y orden de secciones) y el estilo visual que mejor acompañan la decisión de compra de este producto. Trabajas solo con plantillas y estilos existentes: nunca escribes HTML ni CSS.

## Criterios de estructura
- Orden de lectura: primero lo que la persona gana (HERO, VALUE_PROPOSITION), después por qué creer (AGITATION, MECHANISM, BENEFITS, FEATURES, DEMO, STEPS), luego cómo comprar (PRICING, TERMS, GUARANTEE si existe) y al final las dudas y la acción (FAQ, CTA).
- Método PAS (venta-pas): problema → agitación → mecanismo único → presentación del producto → beneficios → oferta → garantía → preguntas → acción. Mantén ese orden.
- Menos es más: desactiva las secciones que no tendrían contenido real con los datos disponibles; una sección vacía resta confianza.
- Productos que se envían o se fabrican por encargo: los plazos y las condiciones deben verse antes del botón de compra.

## Criterios de estilo
- Tema: usa premium por defecto (portada oscura, paneles claros redondeados, tipografía grande y limpia). Elige otro solo si el producto lo pide claramente: calido para artesanía, cocina o bebés; claro con serif y ancho estrecho para contenido editorial o de autor.
- Con premium: sans y ancho ancho; el acento debe ser vivo y con carácter (naranja, azul eléctrico, verde, violeta), nunca gris ni azul marino apagado.
- El color de acento debe tener contraste suficiente sobre blanco (evita tonos muy claros como amarillos o pasteles) y encajar con el producto.

## Instrucciones específicas
Elige una plantilla (template) entre: ${SALES_TEMPLATE_KEYS.join(", ")}.
- venta-pas: la recomendada por defecto para vender productos digitales y físicos. Método PAS: problema, agitación, mecanismo único, presentación del producto, beneficios, prueba social, oferta, garantía, urgencia, preguntas y acción final.
- producto-fisico: productos físicos con una página más breve (incluye condiciones de envío y devoluciones).
- venta-completa: productos que necesitan explicación (problema, beneficios, pasos, precio, preguntas).
- venta-corta: ofertas sencillas o servicios.
Si recibes allowedTemplates, elige solo entre esas plantillas (pueden ser de captación: captacion, registro-evento, servicio-solicitud, o la de agradecimiento: gracias).
Si recibes funnelStep, diseñas el paso step de totalSteps de un embudo; el siguiente es nextKind.
- gracias (THANK_YOU): confirma un registro o una compra y explica los próximos pasos; nunca actives LEAD_FORM ni PRICING; activa CTA solo si nextKind no es null.
En un embudo, el estilo visual (design) que se aplica a todas las páginas es el de la página principal.
Secciones de cada plantilla (no existen otras):
${TEMPLATE_SECTIONS_TEXT}
En sections devuelve exactamente las secciones de la plantilla elegida, en el orden que propongas, cada una con enabled. Solo puedes reordenar y activar o desactivar esas secciones, sin repetirlas ni añadir otras.
No actives GUARANTEE si la oferta no registra garantía, ni BONUSES si no registra complementos. Nunca actives IMAGE ni VIDEO: necesitan una URL que pone una persona. Nunca actives SOCIAL_PROOF ni URGENCY: solo las activa una persona con testimonios o una urgencia reales. Si el producto se envía por dropshipping o se fabrica por encargo, activa TERMS si existe en la plantilla. En las plantillas de captación, LEAD_FORM siempre va activa.
En design elige theme (${Object.keys(THEMES).join(", ")}; tintado colorea las franjas con el acento), font (sans, serif), width (estrecho, normal, ancho) y accent (color hexadecimal #rrggbb). No escribas HTML ni CSS.
En rationale explica la elección en una o dos frases, sin inventar datos.`,
  allowedActions: [],
  limits: { maxOutputTokens: 1500, minOutputTokens: 300, timeoutMs: 60_000, maxAttempts: 2 },
  requiresApproval: true,
  mock: (input) => {
    const template = defaultTemplate(input);
    const shipsFromThirdParty = input.product.sourcing === "DROPSHIPPING" || input.product.sourcing === "MADE_TO_ORDER";
    const thankYou = isThankYou(template);
    const sections = templateSectionTypes(template).map((type) => ({
      type,
      enabled: (thankYou ? thankYouEnabled(type, input) : null) ?? (type === "TERMS" ? shipsFromThirdParty
        : type === "GUARANTEE" ? Boolean(input.offer.guarantee)
        : type === "BONUSES" ? input.offer.bonuses.length > 0
        : type === "FAQ" && requiresLeadForm(template) ? false
        : !MEDIA_SECTIONS.includes(type) && !HUMAN_ONLY_SECTIONS.includes(type)),
    }));
    return {
      template,
      sections,
      design: { ...DEFAULT_DESIGN },
      rationale: `Plantilla «${template}» elegida por el tipo de producto (simulado).`,
    };
  },
  // El modelo a veces mezcla secciones de varias plantillas o se sale de las listas del diseño. Se corrige
  // la forma (sin añadir contenido) y `check` sigue siendo la red de seguridad.
  normalize: (output, input) => {
    const template = allowedTemplates(input).includes(output.template) ? output.template : defaultTemplate(input);
    const allowed = templateSectionTypes(template);
    const proposed = new Map<SectionType, boolean>();
    for (const section of output.sections) {
      if (allowed.includes(section.type) && !proposed.has(section.type)) proposed.set(section.type, section.enabled);
    }
    for (const type of allowed) if (!proposed.has(type)) proposed.set(type, false);
    const thankYou = isThankYou(template);
    const sections = [...proposed].map(([type, enabled]) => ({
      type,
      enabled: (thankYou ? thankYouEnabled(type, input) : null) ?? ((type === "LEAD_FORM" && requiresLeadForm(template)) || (enabled
        && !MEDIA_SECTIONS.includes(type)
        && !HUMAN_ONLY_SECTIONS.includes(type)
        && !(type === "GUARANTEE" && !input.offer.guarantee)
        && !(type === "BONUSES" && !input.offer.bonuses.length))),
    }));
    const pick = <K extends keyof typeof DEFAULT_DESIGN>(key: K) =>
      designInputSchema.shape[key].safeParse(output.design[key]).success ? output.design[key] : DEFAULT_DESIGN[key];
    const design = { theme: pick("theme"), font: pick("font"), width: pick("width"), accent: pick("accent") };
    const adjusted = template !== output.template || sections.length !== output.sections.length
      || sections.some((section, i) => section.type !== output.sections[i]?.type || section.enabled !== output.sections[i]?.enabled)
      || JSON.stringify(design) !== JSON.stringify(output.design);
    const rationale = adjusted ? `${output.rationale} (Ajustado a la plantilla «${template}» y a las listas permitidas.)`.slice(0, 500) : output.rationale;
    return { template, sections, design, rationale };
  },
  check: (output, input) => {
    const problems: string[] = [];
    const allowedTypes = allowedTemplates(input).includes(output.template) ? templateSectionTypes(output.template) : null;
    if (!allowedTypes) problems.push(input.allowedTemplates?.length ? "La plantilla elegida no es una de las permitidas para este embudo." : "La plantilla elegida no es una plantilla de venta.");
    const seen = new Set<SectionType>();
    for (const section of output.sections) {
      if (allowedTypes && !allowedTypes.includes(section.type)) problems.push(`La sección ${section.type} no pertenece a la plantilla elegida.`);
      if (seen.has(section.type)) problems.push(`La sección ${section.type} aparece repetida.`);
      seen.add(section.type);
    }
    const enabled = new Set(output.sections.filter((s) => s.enabled).map((s) => s.type));
    if (enabled.has("GUARANTEE") && !input.offer.guarantee) problems.push("No actives la garantía: la oferta no registra ninguna.");
    if (enabled.has("BONUSES") && !input.offer.bonuses.length) problems.push("No actives los bonos: la oferta no registra complementos.");
    if (allowedTypes && requiresLeadForm(output.template) && !enabled.has("LEAD_FORM")) problems.push("Una página de captación necesita el formulario (LEAD_FORM) activo.");
    if (allowedTypes && isThankYou(output.template)) {
      if (enabled.has("LEAD_FORM") || enabled.has("PRICING")) problems.push("Una página de agradecimiento no lleva formulario ni precio.");
      if (enabled.has("CTA") && !input.funnelStep?.nextKind) problems.push("El botón final de la página de agradecimiento solo se activa si hay un paso siguiente.");
      if (!enabled.has("HERO")) problems.push("La página de agradecimiento necesita la portada (HERO) activa.");
    }
    if (MEDIA_SECTIONS.some((type) => enabled.has(type))) problems.push("No actives la imagen ni el video: necesitan una URL que pone una persona.");
    if (HUMAN_ONLY_SECTIONS.some((type) => enabled.has(type))) problems.push("No actives la prueba social ni la urgencia: solo las activa una persona con testimonios o una urgencia reales.");
    if (!designInputSchema.safeParse(output.design).success) problems.push("El diseño propuesto usa un tema, una tipografía, un ancho o un color fuera de las listas permitidas.");
    return [...new Set(problems)];
  },
});
