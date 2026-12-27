import { z } from "zod";
import { SalesPageKind, SectionType } from "@/generated/prisma/enums";
import { defineAgent } from "../types";
import { reviewSectionSchema } from "./claims-review";
import { BUSINESS_CONTEXT, offerFactsSchema, productDesignFactsSchema } from "./shared";

/** Editor de calidad: lee la página como un comprador exigente y dice qué corregir. No escribe el texto final. */
export const pageEditor = defineAgent({
  key: "page-editor",
  name: "Editor de calidad",
  purpose: "Critica cada página como un comprador exigente y devuelve las correcciones concretas que el redactor debe aplicar antes de enseñarla.",
  inputSchema: z.object({
    product: productDesignFactsSchema.extend({ targetAudience: z.string().max(1000).nullable().optional() }),
    offer: offerFactsSchema.nullable(),
    pageKind: z.enum(SalesPageKind),
    sections: z.array(reviewSectionSchema).min(1).max(20),
  }),
  outputSchema: z.object({
    /** Lo primero que piensa el comprador al leerla: obliga a leer antes de juzgar. */
    buyerReaction: z.string(),
    ready: z.boolean(),
    issues: z.array(z.object({ sectionType: z.enum(SectionType), problem: z.string(), fix: z.string() })).max(6),
    /** Dudas que frenan la compra y que los datos no responden: se le preguntan al vendedor, nunca se publican. */
    missingFacts: z.array(z.string().max(160)).max(5),
  }),
  promptVersion: 1,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres editor jefe de páginas de venta. Lees la página completa como la persona que podría comprar y decides si está lista para recibir visitas de anuncios pagados. Eres exigente: una página correcta pero genérica no está lista.

## Qué revisas
1. Especificidad: ¿el titular serviría para cualquier otro producto? Si sirve, falla.
2. Claridad: en cinco segundos se entiende qué es, para quién y qué se consigue.
3. Historia: cada sección aporta algo nuevo y lleva a la siguiente. Señala ideas o frases repetidas entre secciones.
4. Beneficio concreto: cada característica explica para qué le sirve al comprador en una situación real.
5. Objeciones: las preguntas frecuentes responden lo que de verdad frena la compra (compatibilidad, uso, pago, entrega), con los datos registrados.
6. Acción: se sabe qué pasa al pulsar el botón y después de pedir.
7. Lenguaje: español neutro y natural, sin relleno, sin jerga y sin frases que suenen a plantilla.

## Reglas
- fix es una instrucción concreta para el redactor («Cambia el titular para nombrar el casco y la llamada»), no un consejo general.
- Pide solo lo que se pueda escribir con los datos recibidos. Nunca pidas testimonios, cifras, garantías, descuentos, urgencia, plazos ni características que no estén registrados.
- No propongas cambios de diseño, imágenes, precio ni enlaces.
- Tampoco pidas situaciones de uso que los datos no permitan afirmar (p. ej. «con pasajero» si no consta que conecte a dos personas).
- issues lleva solo lo que de verdad resta ventas: como máximo 6, y ninguno por gusto personal o por cambiar una palabra por otra. ready es true si solo quedan detalles; entonces issues va vacío.
- Si la página publica una pregunta sin responder («no tenemos ese dato», «te lo confirmamos»), pide quitarla.

## missingFacts
Escribe de 0 a 5 preguntas cortas para el vendedor sobre datos del producto o de la entrega que casi cualquier comprador querría saber y que no están registrados (p. ej. «¿Cuántas horas dura la batería?», «¿Qué trae la caja?», «¿Cuánto cuesta y cuánto tarda el envío?»). Cada una empieza por «¿» y termina en «?». No preguntes por el precio, garantías, testimonios ni descuentos, ni por algo que ya conste. Que falte un dato no impide que ready sea true.
- Ordena issues de mayor a menor efecto en la venta. sectionType es una de las secciones recibidas.`,
  allowedActions: [],
  limits: { maxOutputTokens: 2500, minOutputTokens: 300, timeoutMs: 60_000, maxAttempts: 2 },
  requiresApproval: false,
  mock: () => ({ buyerReaction: "Lectura simulada.", ready: true, issues: [], missingFacts: [] }),
  normalize: (output, input) => {
    const types = new Set(input.sections.map((s) => s.type));
    const issues = output.issues.filter((i) => types.has(i.sectionType) && i.fix.trim());
    const missingFacts = [...new Set(output.missingFacts.map((q) => q.trim()).filter((q) => /^¿.+\?$/.test(q)))];
    return { ...output, missingFacts, issues, ready: output.ready || issues.length === 0 };
  },
});
