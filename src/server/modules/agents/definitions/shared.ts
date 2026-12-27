import { z } from "zod";
import { ProductSourcing, ProductType } from "@/generated/prisma/enums";

/** Datos reales de producto que se pasan a los agentes (nunca inventados por ellos). */
export const productFactsSchema = z.object({
  name: z.string().max(200),
  type: z.enum(ProductType),
  description: z.string().max(4000).nullable().optional(),
  price: z.string().max(20),
  currency: z.string().length(3),
  unitCost: z.string().max(20).nullable().optional(),
  features: z.array(z.string().max(300)).max(30).default([]),
  benefits: z.array(z.string().max(300)).max(30).default([]),
});

/** Datos del producto para el diseñador de páginas: añade el abastecimiento y los plazos de entrega. */
export const productDesignFactsSchema = productFactsSchema.extend({
  sourcing: z.enum(ProductSourcing).nullable().optional(),
  leadTimeMinDays: z.number().int().min(0).max(365).nullable().optional(),
  leadTimeMaxDays: z.number().int().min(0).max(365).nullable().optional(),
  shipsFromCountry: z.string().max(80).nullable().optional(),
  /** Pago contra entrega: el pedido se hace en la propia página y se paga al recibirlo. */
  cashOnDelivery: z.boolean().optional(),
});

/** Datos de una oferta aprobada por un humano. Garantía y bonos solo existen si se registraron. */
export const offerFactsSchema = z.object({
  headline: z.string().max(300),
  promise: z.string().max(2000).nullable().optional(),
  price: z.string().max(20),
  currency: z.string().length(3),
  bonuses: z.array(z.string().max(300)).max(10).default([]),
  guarantee: z.string().max(1000).nullable().optional(),
  terms: z.string().max(4000).nullable().optional(),
});

export type OfferFacts = z.infer<typeof offerFactsSchema>;

/** Etiquetas de afirmaciones permitidas según lo registrado en la oferta. */
export function allowedClaims(offer: OfferFacts | null | undefined): string[] {
  return offer?.guarantee ? ["garantía"] : [];
}

/** Contexto común de negocio que encabeza las instrucciones de todos los agentes. */
export const BUSINESS_CONTEXT = `## Contexto
Trabajas dentro de AI Revenue OS, el sistema con el que pequeñas empresas de habla hispana investigan, crean y venden sus productos. Formas parte de un equipo de agentes especializados: cada uno hace una parte del proceso y una persona revisa y decide.
- Tu trabajo siempre es un borrador o una propuesta. Nunca publicas, envías mensajes, apruebas ni gastas dinero.
- Usas únicamente los datos que recibes. Si falta un dato importante, dilo con claridad en lugar de suponerlo.
- Escribes en español neutro, claro y profesional, pensando en el cliente final de la empresa.
- Nunca inventas testimonios, cifras, resultados, certificaciones, descuentos ni garantías.`;
