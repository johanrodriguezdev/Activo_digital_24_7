import { z } from "zod";
import type { ProductType, SalesPageKind, SectionType } from "@/generated/prisma/enums";
import { DEFAULT_SECTIONS, EMPTY_CONTENT, NEXT_STEP_LINK, SOCIAL_PROOF_PLACEHOLDER, URGENCY_NOTE, type SectionContent } from "./content";
import { staticImageBrief } from "./image-prompts";
import { DEFAULT_DECLINE_LABEL } from "@/server/modules/offers/complementary-rules";

/**
 * Plantillas de página y de embudo. El texto entre corchetes es una guía para quien escribe: la página
 * no se puede publicar mientras quede alguno. Las plantillas no traen cifras, testimonios, garantías ni
 * resultados: esos datos salen de la oferta aprobada o los escribe una persona.
 */

export interface TemplateSection {
  type: SectionType;
  enabled: boolean;
  content?: Partial<SectionContent>;
}

export interface PageTemplate {
  key: string;
  name: string;
  description: string;
  kind: SalesPageKind;
  /** Secciones por defecto (variante digital si la plantilla tiene variantes). */
  sections: TemplateSection[];
  /** Textos por tipo de producto. Mismos tipos y orden que `sections` (lo comprueba una prueba). */
  variants?: Partial<Record<ProductType, TemplateSection[]>>;
}

const s = (type: SectionType, content?: Partial<SectionContent>, enabled = true): TemplateSection => ({ type, enabled, content });

/**
 * «Venta PAS» (Problema → Agitación → Solución con mecanismo único), los 12 bloques del método de la skill
 * `embudo-de-ventas`. La oferta son dos filas (PRICING y BONUSES) y hay dos filas opcionales (IMAGE y TERMS):
 * 15 secciones con los mismos tipos y orden en las dos variantes. Prueba social y urgencia nacen
 * desactivadas: solo las completa una persona con datos reales.
 */
function ventaPasSections(variant: "DIGITAL" | "PHYSICAL"): TemplateSection[] {
  const physical = variant === "PHYSICAL";
  const brief = (type: SectionType) => ({ imageBrief: staticImageBrief(type, variant) });
  return [
    s("HERO", {
      title: "[Gran promesa: resultado que consigue tu cliente]",
      body: physical ? "[Para quién es, qué problema resuelve y cómo se paga (contra entrega, si aplica)]" : "[Para quién es y qué problema resuelve]",
      ctaLabel: physical ? "[Verbo + resultado, p. ej. «Quiero el mío»]" : "[Verbo + resultado, p. ej. «Quiero mi guía»]",
      ...brief("HERO"),
    }),
    s("VALUE_PROPOSITION", { title: "[¿Te pasa esto?]", body: "[El problema con las palabras de tu cliente]", items: ["[Situación que vive tu cliente 1]", "[Situación 2]", "[Situación 3]"] }),
    s("AGITATION", {
      title: "[Lo que cuesta seguir así]",
      body: "[Qué pierde tu cliente si no lo resuelve y qué ya probó sin éxito, con empatía]",
      items: ["[Lo que ya probó y no funcionó]", "[Lo que le cuesta seguir igual: tiempo, dinero o tranquilidad]", "[Situación 3]"],
    }),
    s("MECHANISM", { title: "[Nombre memorable de tu método o producto]", body: "[Por qué funciona cuando otras cosas fallan]", items: ["[Pilar 1]", "[Pilar 2]", "[Pilar 3]"] }),
    physical
      ? s("FEATURES", { title: "Características", items: ["[Material, medidas o capacidad]", "[Qué viene en la caja]", "[Cómo se usa]"] })
      : s("FEATURES", { title: "Todo lo que recibes", items: ["[Módulo o elemento incluido 1]", "[Elemento incluido 2]", "[Formato y acceso: dónde y cuándo]"] }),
    s("IMAGE", { title: physical ? "[Descripción de la foto real del producto]" : "[Descripción del mockup del producto]", ...brief("IMAGE") }, false),
    s("BENEFITS", { title: "Lo que vas a conseguir", items: ["[Beneficio 1]", "[Beneficio 2]", "[Beneficio 3]"] }),
    s("SOCIAL_PROOF", { title: SOCIAL_PROOF_PLACEHOLDER.title, body: SOCIAL_PROOF_PLACEHOLDER.body, items: [...SOCIAL_PROOF_PLACEHOLDER.items], imageBrief: SOCIAL_PROOF_PLACEHOLDER.imageBrief }, false),
    s("PRICING", { title: "[Título de la sección de precio]", ctaLabel: physical ? "[Texto del botón, p. ej. «Pedir ahora»]" : "[Texto del botón de compra]" }),
    s("BONUSES", { title: "Además recibes" }, false),
    s("GUARANTEE", { title: "Garantía" }, false),
    s("TERMS", { title: physical ? "Envío y devoluciones" : "Condiciones" }, false),
    s("URGENCY", { title: "[Motivo real para decidir hoy]", body: URGENCY_NOTE, ...brief("URGENCY") }, false),
    s("FAQ", {
      title: "Preguntas frecuentes",
      items: physical
        ? ["[¿Cuánto tarda el envío?] | [Respuesta]", "[¿Hay pago contra entrega? (si aplica)] | [Respuesta]", "[¿Cómo puedo pagar?] | [Respuesta]"]
        : ["[¿Cómo y cuándo accedo?] | [Respuesta]", "[¿Es para mí si…?] | [Respuesta]", "[¿Cómo puedo pagar?] | [Respuesta]"],
      ...brief("FAQ"),
    }),
    s("CTA", { title: "[Invitación final a actuar: qué gana y qué pierde si no actúa]", ctaLabel: "[Verbo + resultado]" }),
  ];
}

/**
 * Página corta de upsell o downsell (etapa 5 del método): titular, por qué ahora, qué incluye, precio con
 * «Sí, lo quiero» (al enlace de pago de la oferta complementaria) y un rechazo neutro «No, gracias» que lleva
 * al siguiente paso del embudo. El precio no se escribe: sale de la oferta complementaria aprobada.
 */
function complementSections(kind: "UPSELL" | "DOWNSELL"): TemplateSection[] {
  const upsell = kind === "UPSELL";
  return [
    s("HERO", {
      title: upsell ? "[Titular: el siguiente paso lógico tras la compra]" : "[Titular: una opción más sencilla]",
      body: upsell ? "[Qué añade y para quién, en una o dos frases]" : "[En qué se diferencia del upsell: más simple y más barato]",
    }),
    s("VALUE_PROPOSITION", { title: "Por qué ahora", body: "[Por qué tiene sentido añadirlo justo ahora, sin presión ni urgencia inventada]" }),
    s("FEATURES", { title: "Qué incluye", items: ["[Elemento incluido 1]", "[Elemento incluido 2]"] }),
    s("PRICING", { ctaLabel: "Sí, lo quiero" }),
    s("DECLINE", { ctaLabel: DEFAULT_DECLINE_LABEL, ctaUrl: NEXT_STEP_LINK }),
  ];
}

export const PAGE_TEMPLATES: PageTemplate[] = [
  {
    key: "venta-pas",
    name: "Venta PAS",
    description: "Página larga con el método Problema, Agitación y Solución: mecanismo único, beneficios, oferta y preguntas. El texto guía se adapta a productos digitales o físicos.",
    kind: "SALES",
    sections: ventaPasSections("DIGITAL"),
    variants: { PHYSICAL: ventaPasSections("PHYSICAL") },
  },
  {
    key: "venta-completa",
    name: "Venta completa",
    description: "Página larga para productos que necesitan explicación: problema, beneficios, pasos, precio y preguntas.",
    kind: "SALES",
    sections: [
      s("HERO", { title: "[Resultado principal que consigue tu cliente]", body: "[Para quién es y qué problema resuelve, en una o dos frases]", ctaLabel: "[Texto del botón, p. ej. «Quiero empezar»]" }),
      s("VALUE_PROPOSITION", { title: "[¿Te pasa esto?]", body: "[Presenta tu producto como la salida a ese problema]", items: ["[Situación que vive tu cliente 1]", "[Situación 2]", "[Situación 3]"] }),
      s("BENEFITS", { title: "Lo que vas a conseguir", items: ["[Beneficio 1]", "[Beneficio 2]", "[Beneficio 3]"] }),
      s("STEPS", { title: "Cómo funciona", items: ["[Paso 1]", "[Paso 2]", "[Paso 3]"] }),
      s("VIDEO", { title: "[Título del video]" }, false),
      s("FEATURES", { title: "Todo lo que recibes", items: ["[Elemento incluido 1]", "[Elemento incluido 2]", "[Elemento incluido 3]"] }),
      s("BONUSES", { title: "Además recibes" }, false),
      s("PRICING", { title: "[Título de la sección de precio]", ctaLabel: "[Texto del botón de compra]" }),
      s("GUARANTEE", { title: "Garantía" }, false),
      s("FAQ", { title: "Preguntas frecuentes", items: ["[¿Es para mí si…?] | [Respuesta]", "[¿Cómo y cuándo lo recibo?] | [Respuesta]", "[¿Cómo puedo pagar?] | [Respuesta]"] }),
      s("TERMS", { title: "Condiciones" }, false),
      s("CTA", { title: "[Invitación final a actuar]", ctaLabel: "[Texto del botón]" }),
    ],
  },
  {
    key: "venta-corta",
    name: "Venta corta",
    description: "Página breve para ofertas sencillas o tráfico que ya conoce el producto.",
    kind: "SALES",
    sections: [
      s("HERO", { title: "[Resultado principal que consigue tu cliente]", body: "[Una frase que explique la oferta]", ctaLabel: "[Texto del botón, p. ej. «Lo quiero»]" }),
      s("BENEFITS", { title: "Por qué elegirlo", items: ["[Beneficio 1]", "[Beneficio 2]", "[Beneficio 3]"] }),
      s("FEATURES", { title: "Qué recibes", items: ["[Elemento incluido 1]", "[Elemento incluido 2]"] }),
      s("PRICING", { title: "Precio", ctaLabel: "[Texto del botón de compra]" }),
      s("FAQ", { title: "Preguntas frecuentes", items: ["[¿Cómo lo recibo?] | [Respuesta]", "[¿Cómo puedo pagar?] | [Respuesta]"] }, false),
      s("CTA", { title: "[Invitación a actuar]", ctaLabel: "[Texto del botón]" }),
    ],
  },
  {
    key: "captacion",
    name: "Captación (recurso gratuito)",
    description: "Ofrece un recurso o una llamada a cambio de los datos de contacto, con consentimiento.",
    kind: "OPTIN",
    sections: [
      s("HERO", { title: "[Nombre del recurso o de la llamada gratuita]", body: "[Qué recibe la persona y para qué le sirve]" }),
      s("BENEFITS", { title: "Lo que vas a aprender", items: ["[Punto 1]", "[Punto 2]", "[Punto 3]"] }),
      s("STEPS", { title: "Cómo recibirlo", items: ["[Déjanos tu nombre y email]", "[Recíbelo en tu correo]", "[Empieza a usarlo]"] }, false),
      s("LEAD_FORM", { title: "[Título del formulario, p. ej. «Recíbelo ahora»]", ctaLabel: "[Texto del botón, p. ej. «Quiero recibirlo»]" }),
      s("FAQ", { title: "Preguntas frecuentes", items: ["[Pregunta] | [Respuesta]"] }, false),
    ],
  },
  {
    key: "registro-evento",
    name: "Registro a evento o clase",
    description: "Inscripción a un webinar, clase en vivo o taller.",
    kind: "OPTIN",
    sections: [
      s("HERO", { title: "[Nombre del evento]", body: "[Fecha, hora y zona horaria; formato (en vivo / grabado)]" }),
      s("VALUE_PROPOSITION", { title: "En esta sesión", body: "[Qué se va a tratar y para quién es]" }),
      s("STEPS", { title: "Agenda", items: ["[Bloque 1]", "[Bloque 2]", "[Bloque 3]"] }),
      s("LEAD_FORM", { title: "Reserva tu lugar", ctaLabel: "[Texto del botón, p. ej. «Inscribirme»]" }),
    ],
  },
  {
    key: "producto-fisico",
    name: "Producto físico",
    description: "Venta de un producto que se envía: fotos, características, cómo pedir, envío y preguntas.",
    kind: "SALES",
    sections: [
      s("HERO", { title: "[Nombre del producto y su principal ventaja]", body: "[Para quién es y qué problema resuelve]", ctaLabel: "[Texto del botón, p. ej. «Pedir ahora»]" }),
      s("IMAGE", { title: "[Descripción breve de la foto]" }, false),
      s("VALUE_PROPOSITION", { title: "[¿Te pasa esto?]", body: "[Cómo tu producto lo resuelve]", items: ["[Situación que vive tu cliente 1]", "[Situación 2]", "[Situación 3]"] }),
      s("BENEFITS", { title: "Por qué te va a gustar", items: ["[Beneficio 1]", "[Beneficio 2]", "[Beneficio 3]"] }),
      s("FEATURES", { title: "Características", items: ["[Material, medidas o capacidad]", "[Qué viene en la caja]"] }),
      s("STEPS", { title: "Cómo hacer tu pedido", items: ["[Elige modelo o cantidad]", "[Paga por el medio indicado]", "[Recibe tu pedido: plazos y zonas de envío]"] }),
      s("PRICING", { title: "[Título de la sección de precio]", ctaLabel: "[Texto del botón de compra]" }),
      s("TERMS", { title: "Envío y devoluciones" }, false),
      s("GUARANTEE", { title: "Garantía" }, false),
      s("FAQ", { title: "Preguntas frecuentes", items: ["[¿Cuánto tarda el envío?] | [Respuesta]", "[¿Cómo puedo pagar?] | [Respuesta]"] }),
      s("CTA", { title: "[Invitación final a pedir]", ctaLabel: "[Texto del botón]" }),
    ],
  },
  {
    key: "servicio-solicitud",
    name: "Solicitud de servicio",
    description: "Para servicios: explica cómo trabajas y recoge solicitudes de diagnóstico o presupuesto, con consentimiento.",
    kind: "OPTIN",
    sections: [
      s("HERO", { title: "[Servicio y resultado que consigue tu cliente]", body: "[Para quién es y qué pasa en la primera conversación]" }),
      s("VALUE_PROPOSITION", { title: "[¿Te pasa esto?]", body: "[El problema que resuelves, con las palabras de tu cliente]", items: ["[Situación que vive tu cliente 1]", "[Situación 2]", "[Situación 3]"] }),
      s("BENEFITS", { title: "Qué consigues", items: ["[Beneficio 1]", "[Beneficio 2]", "[Beneficio 3]"] }),
      s("STEPS", { title: "Cómo trabajamos", items: ["[Nos cuentas tu caso]", "[Te proponemos un plan y un presupuesto]", "[Empezamos]"] }),
      s("LEAD_FORM", { title: "[Título del formulario, p. ej. «Solicita tu diagnóstico»]", ctaLabel: "[Texto del botón, p. ej. «Solicitar información»]", askPhone: true }),
      s("FAQ", { title: "Preguntas frecuentes", items: ["[Pregunta] | [Respuesta]"] }, false),
    ],
  },
  {
    key: "gracias",
    name: "Gracias",
    description: "Confirmación tras un registro o una compra, con los próximos pasos.",
    kind: "THANK_YOU",
    sections: [
      s("HERO", { title: "[Confirmación, p. ej. «¡Listo, ya estás dentro!»]", body: "[Explica qué pasa ahora: cuándo y por qué canal te pondrás en contacto]" }),
      s("STEPS", { title: "Próximos pasos", items: ["[Paso 1]", "[Paso 2]"] }),
      s("CTA", { title: "[Siguiente acción opcional]", ctaLabel: "[Texto del botón]" }, false),
    ],
  },
  {
    key: "upsell",
    name: "Upsell",
    description: "Página corta tras la compra con la oferta de mayor valor: «Sí, lo quiero» o «No, gracias». La crea «Crear embudo con IA».",
    kind: "UPSELL",
    sections: complementSections("UPSELL"),
  },
  {
    key: "downsell",
    name: "Downsell",
    description: "Página corta que solo ve quien rechaza el upsell: una opción más simple y más barata. La crea «Crear embudo con IA».",
    kind: "DOWNSELL",
    sections: complementSections("DOWNSELL"),
  },
  {
    key: "en-blanco",
    name: "En blanco",
    description: "Las secciones básicas sin texto.",
    kind: "SALES",
    sections: DEFAULT_SECTIONS.map((d) => s(d.type, {}, d.enabled)),
  },
];

export interface FunnelTemplate {
  key: string;
  name: string;
  description: string;
  /** Tipos de producto para los que se recomienda. */
  productTypes: ProductType[];
  steps: { template: string; slugSuffix: string; title: string }[];
}

export const FUNNEL_TEMPLATES: FunnelTemplate[] = [
  {
    key: "captacion-gracias",
    name: "Captación → Gracias",
    description: "Consigue contactos con consentimiento: formulario y página de confirmación.",
    productTypes: ["DIGITAL", "SERVICE"],
    steps: [
      { template: "captacion", slugSuffix: "registro", title: "Captación" },
      { template: "gracias", slugSuffix: "gracias", title: "Gracias" },
    ],
  },
  {
    key: "captacion-venta-gracias",
    name: "Captación → Venta → Gracias",
    description: "Recurso gratuito, después la oferta y una página de confirmación de compra.",
    productTypes: ["DIGITAL"],
    steps: [
      { template: "captacion", slugSuffix: "registro", title: "Captación" },
      { template: "venta-pas", slugSuffix: "oferta", title: "Venta" },
      { template: "gracias", slugSuffix: "gracias", title: "Gracias" },
    ],
  },
  {
    key: "evento-gracias",
    name: "Evento → Gracias",
    description: "Inscripción a una clase o webinar con confirmación.",
    productTypes: ["DIGITAL", "SERVICE"],
    steps: [
      { template: "registro-evento", slugSuffix: "evento", title: "Registro" },
      { template: "gracias", slugSuffix: "confirmado", title: "Confirmación" },
    ],
  },
  {
    key: "venta-gracias",
    name: "Venta → Gracias",
    description: "Venta directa. Configura tu medio de pago para volver a la página de gracias.",
    productTypes: ["DIGITAL"],
    steps: [
      { template: "venta-corta", slugSuffix: "oferta", title: "Venta" },
      { template: "gracias", slugSuffix: "gracias", title: "Gracias" },
    ],
  },
  {
    key: "producto-fisico-gracias",
    name: "Producto físico → Gracias",
    description: "Venta de un producto con envío y confirmación del pedido. El botón lleva a tu enlace de pago o de pedido.",
    productTypes: ["PHYSICAL"],
    steps: [
      { template: "venta-pas", slugSuffix: "comprar", title: "Venta" },
      { template: "gracias", slugSuffix: "pedido-recibido", title: "Gracias" },
    ],
  },
  {
    key: "servicio-solicitud-gracias",
    name: "Solicitud de servicio → Gracias",
    description: "Recoge solicitudes de diagnóstico o presupuesto y confirma cuándo te pondrás en contacto.",
    productTypes: ["SERVICE"],
    steps: [
      { template: "servicio-solicitud", slugSuffix: "solicitud", title: "Solicitud" },
      { template: "gracias", slugSuffix: "gracias", title: "Gracias" },
    ],
  },
];

/**
 * Máximo de páginas de una plantilla de embudo. El flujo de IA diseña, redacta y revisa cada página en
 * serie; con este límite cada paso cabe en el tiempo de una tarea (lo comprueba una prueba).
 */
export const MAX_FUNNEL_STEPS = 3;

/** Clave de una plantilla de embudo existente (p. ej. la elegida en «Lanzar embudo»). */
export const funnelTemplateKeySchema = z
  .string({ error: "Elige un tipo de embudo de la lista." })
  .trim()
  .max(40, "Elige un tipo de embudo de la lista.")
  .refine((key) => FUNNEL_TEMPLATES.some((t) => t.key === key), "Elige un tipo de embudo de la lista.");

/** Plantillas de embudo ordenadas: primero las recomendadas para el tipo de producto. */
export function funnelTemplatesFor(productType: ProductType | null | undefined): { template: FunnelTemplate; recommended: boolean }[] {
  const all = FUNNEL_TEMPLATES.map((template) => ({ template, recommended: Boolean(productType && template.productTypes.includes(productType)) }));
  return [...all.filter((t) => t.recommended), ...all.filter((t) => !t.recommended)];
}

export function pageTemplate(key: string | null | undefined): PageTemplate {
  return PAGE_TEMPLATES.find((t) => t.key === key) ?? PAGE_TEMPLATES.find((t) => t.key === "en-blanco")!;
}

export function funnelTemplate(key: string | null | undefined): FunnelTemplate | null {
  return FUNNEL_TEMPLATES.find((t) => t.key === key) ?? null;
}

/** Secciones de la plantilla para un tipo de producto: su variante o, si no tiene (SERVICE o sin tipo), la de por defecto. */
export function templateVariant(template: PageTemplate, productType?: ProductType | null): TemplateSection[] {
  return (productType ? template.variants?.[productType] : undefined) ?? template.sections;
}

/**
 * Contenido inicial de las secciones de una plantilla. En un embudo, los botones de captación y de
 * agradecimiento que no llevan a un pago apuntan al paso siguiente. Con `productType`, se usa la variante
 * de la plantilla para ese tipo de producto (mismos tipos y orden, distinto texto guía).
 */
export function templateSections(template: PageTemplate, options: { inFunnel: boolean; isLastStep: boolean; checkoutUrl?: string | null; productType?: ProductType | null; complementCheckoutUrl?: string | null }) {
  return templateVariant(template, options.productType).map((section, position) => {
    const content: SectionContent = { ...EMPTY_CONTENT, ...section.content };
    // Upsell y downsell: «Sí, lo quiero» lleva al enlace de pago de la oferta complementaria (lo pone una persona)
    // y «No, gracias», siempre al siguiente paso del embudo.
    if (template.kind === "UPSELL" || template.kind === "DOWNSELL") {
      if (section.type === "PRICING") content.ctaUrl = options.complementCheckoutUrl ?? null;
      if (section.type === "DECLINE") content.ctaUrl = NEXT_STEP_LINK;
    }
    if (section.type === "CTA" && template.kind === "THANK_YOU" && options.inFunnel && !options.isLastStep) content.ctaUrl = NEXT_STEP_LINK;
    // En venta, los botones de compra (portada, precio y cierre) apuntan al enlace de pago o de pedido que indica una persona.
    if (template.kind === "SALES" && options.checkoutUrl && (section.type === "CTA" || ((section.type === "HERO" || section.type === "PRICING") && content.ctaLabel))) content.ctaUrl = options.checkoutUrl;
    return { type: section.type, enabled: section.enabled, position, content };
  });
}

/** Plantillas de venta que puede elegir el diseñador de páginas (sin «En blanco»). */
export const SALES_TEMPLATE_KEYS = ["venta-pas", "venta-completa", "venta-corta", "producto-fisico"] as const;
export type SalesTemplateKey = (typeof SALES_TEMPLATE_KEYS)[number];

/** Tipos de sección de una plantilla, en su orden original. */
export function templateSectionTypes(key: string): SectionType[] {
  return PAGE_TEMPLATES.find((t) => t.key === key)?.sections.map((s) => s.type) ?? [];
}
