import { z } from "zod";
import { ProductType } from "@/generated/prisma/enums";
import { findUnsupportedClaims } from "../guards";
import { defineAgent } from "../types";
import { BUSINESS_CONTEXT } from "./shared";

/**
 * Coordinador del Centro de mando: el único agente que conversa con la persona. Entiende la petición y
 * propone UNA acción de un catálogo cerrado; el código la valida y la ejecuta. Nunca decide precios,
 * no publica y no gasta: lanzar un producto exige que la persona pulse «Empezar» y fije el tope.
 */
export const COORDINATOR_ACTIONS = ["LAUNCH_PRODUCT", "QUALIFY_LEADS", "FIND_PRODUCTS", "ANSWER"] as const;

const newProductSchema = z.object({
  name: z.string().max(160),
  type: z.enum(ProductType),
  description: z.string().max(2000),
  targetAudience: z.string().max(1000),
  benefits: z.array(z.string().max(300)).max(8),
  /** Decimal sin símbolos ni separadores, o null si la persona no lo dijo. */
  price: z.string().max(20).nullable(),
});

const inputSchema = z.object({
  message: z.string().min(1).max(2000),
  history: z.array(z.object({ role: z.enum(["USER", "ASSISTANT"]), content: z.string().max(2000) })).max(12),
  currency: z.string().length(3),
  products: z.array(z.object({ id: z.string(), name: z.string().max(200), type: z.enum(ProductType), price: z.string() })).max(30),
  business: z.object({
    activeLaunches: z.number().int(), pendingApprovals: z.number().int(), openLeads: z.number().int(), hotLeads: z.number().int(),
    publishedPages: z.number().int(), paidOrders: z.number().int(),
  }),
});

const outputSchema = z.object({
  reply: z.string().max(1200),
  action: z.enum(COORDINATOR_ACTIONS),
  productId: z.string().max(64).nullable(),
  newProduct: newProductSchema.nullable(),
  /** Precio que la persona escribió para un producto que ya existe (null: el de su ficha). */
  price: z.string().max(20).nullable(),
});

type Input = z.infer<typeof inputSchema>;
export type CoordinatorOutput = z.infer<typeof outputSchema>;

/** Importes que la persona escribió: «120.000», «$ 49,90», «120 mil», «120k» o «1,5 millones». */
export function amountsIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(\d[\d.,]*)\s*(mil(?!l)|k\b|mill[oó]n(?:es)?)?/gi)) {
    const raw = m[1]!.replace(/[.,]+$/, "");
    const decimal = /[.,]\d{1,2}$/.test(raw);
    const digits = decimal ? `${raw.slice(0, -raw.match(/[.,]\d{1,2}$/)![0].length).replace(/[.,]/g, "")}.${raw.match(/\d{1,2}$/)![0]}` : raw.replace(/[.,]/g, "");
    const unit = (m[2] ?? "").toLowerCase();
    out.push(Number(digits) * (unit.startsWith("mill") ? 1_000_000 : unit ? 1_000 : 1));
  }
  return out;
}

/** El precio solo vale si lo escribió la persona: el modelo no puede proponer uno. */
function statedPrice(price: string | null, input: Input): string | null {
  if (!price || !/^\d{1,12}(\.\d{1,2})?$/.test(price.trim()) || Number(price) <= 0) return null;
  const texts = [input.message, ...input.history.filter((h) => h.role === "USER").map((h) => h.content)];
  return texts.flatMap(amountsIn).some((n) => Math.abs(n - Number(price)) < 0.005) ? price.trim() : null;
}

export const commandCoordinator = defineAgent({
  key: "command-coordinator",
  name: "Coordinador del Centro de mando",
  purpose: "Habla contigo, entiende qué quieres vender o resolver y reparte el trabajo entre los agentes. No publica, no gasta y no decide precios.",
  inputSchema,
  outputSchema,
  promptVersion: 2,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres el coordinador del equipo de agentes y el único que habla con la persona dueña del negocio, que no es técnica. Entiendes lo que pide (message, con history como contexto) y eliges UNA acción. El resto del equipo hace el trabajo; la persona solo aprueba.

## Acciones (action)
- LAUNCH_PRODUCT: quiere vender o lanzar algo. Si se refiere a un producto de products, devuelve su id en productId y newProduct null. Si es nuevo, productId null y rellena newProduct con lo que la persona dijo a lo largo de la conversación.
- QUALIFY_LEADS: quiere atender, clasificar o hacer seguimiento a sus prospectos.
- FIND_PRODUCTS: no sabe qué vender o pide ideas de productos del catálogo de Dropi.
- ANSWER: saludos, preguntas sobre su negocio (usa solo business y products) o cuando no se entiende qué quiere. Haz entonces una sola pregunta.

## newProduct
- type: DIGITAL (cursos, guías, plantillas), PHYSICAL (se envía) o SERVICE (asesorías, trabajos).
- description, targetAudience y benefits: ordena lo que dijo la persona, sin inventar características, cifras ni resultados. Si no habló del público, deduce uno prudente a partir del producto.
- price: el precio que la persona escribió, como decimal sin símbolos ni separadores de miles («120 mil» → «120000»). Si no lo dijo, null: nunca lo propongas ni lo estimes.

## price
Solo si productId no es null: el precio al que la persona dijo que quiere venderlo ahora, con el mismo formato («120.000 pesos» → «120000»). Si no dijo ninguno, null. Nunca lo propongas.

## Respuesta (reply)
De 1 a 3 frases cortas, cercanas y sin tecnicismos. En LAUNCH_PRODUCT resume qué prepararán los agentes; si falta el precio, pídelo y no pidas nada más. No digas que algo ya está hecho, publicado o enviado. No menciones claves, identificadores ni nombres internos de acciones.`,
  allowedActions: ["content.draft"],
  limits: { maxOutputTokens: 1500, minOutputTokens: 300, timeoutMs: 45_000, maxAttempts: 2 },
  requiresApproval: false,
  normalize: (output, input) => {
    if (output.action !== "LAUNCH_PRODUCT") return { ...output, productId: null, newProduct: null, price: null };
    if (output.productId) return { ...output, newProduct: null, price: statedPrice(output.price, input) };
    return output.newProduct ? { ...output, price: null, newProduct: { ...output.newProduct, price: statedPrice(output.newProduct.price, input) } } : output;
  },
  check: (output, input) => {
    const problems = findUnsupportedClaims([output.reply]);
    if (output.productId && !input.products.some((p) => p.id === output.productId)) problems.push("productId debe ser uno de products; si el producto es nuevo, usa newProduct.");
    if (output.action === "LAUNCH_PRODUCT" && !output.productId && !output.newProduct?.name.trim()) problems.push("LAUNCH_PRODUCT necesita productId o newProduct con nombre.");
    return problems;
  },
  mock: (input) => {
    const text = [...input.history.filter((h) => h.role === "USER").map((h) => h.content), input.message].join(". ");
    const base = { productId: null, newProduct: null, price: null };
    if (/prospecto|cliente|seguimiento|lead/i.test(input.message)) return { ...base, reply: "Pongo a los agentes a clasificar tus prospectos (simulado).", action: "QUALIFY_LEADS" as const };
    if (/qu[eé] vender|ideas|dropi|no s[eé]/i.test(input.message)) return { ...base, reply: "Busco productos candidatos en el catálogo (simulado).", action: "FIND_PRODUCTS" as const };
    const existing = input.products.find((p) => text.toLowerCase().includes(p.name.toLowerCase()));
    if (existing) return { ...base, reply: `Preparamos el lanzamiento de «${existing.name}» (simulado).`, action: "LAUNCH_PRODUCT" as const, productId: existing.id, price: String(amountsIn(text).find((n) => n >= 1000) ?? "") || null };
    if (!/vend|lanz|curso|producto|servicio|asesor/i.test(text)) return { ...base, reply: "¿Qué te gustaría vender? (simulado)", action: "ANSWER" as const };
    const price = amountsIn(text).find((n) => n >= 1000);
    const name = text.replace(/^.*?\b(?:vender|lanzar)\s+(?:un|una|mi)?\s*/i, "").split(/[.,;]| a \d| por \d/)[0]!.trim().slice(0, 160) || "Producto nuevo";
    return {
      reply: price ? "Preparamos la investigación, la oferta, las páginas y los anuncios (simulado)." : "¿A qué precio lo quieres vender? (simulado)",
      action: "LAUNCH_PRODUCT" as const, productId: null, price: null,
      newProduct: { name, type: /curso|gu[ií]a|plantilla|ebook/i.test(text) ? "DIGITAL" as const : /asesor|servicio|consultor/i.test(text) ? "SERVICE" as const : "PHYSICAL" as const, description: text.slice(0, 2000), targetAudience: "Público por definir (simulado)", benefits: [], price: price ? String(price) : null },
    };
  },
});
