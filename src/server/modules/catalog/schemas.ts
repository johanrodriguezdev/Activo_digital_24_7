import { z } from "zod";
import { CandidateVerdict, CatalogAuthHeader } from "@/generated/prisma/enums";
import { idList, optionalMoney, optionalPercent } from "@/server/validation";
import { CRITERION_ORDER, RISK_KINDS, RISK_SEVERITIES } from "./scoring";

// Esquemas Zod del módulo de catálogo (Descubrir). Sin acceso a datos.

const optionalFilterText = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(100, "Máximo 100 caracteres.").optional());
const optionalPrice = z.preprocess(
  (v) => (v === "" || v === null ? undefined : v),
  z.coerce.number({ error: "Escribe un número entero." }).int("Escribe un número entero.").min(0, "No puede ser negativo.").max(1_000_000_000).optional(),
);

/** Carga de `dropi.catalog-sync`. */
export const catalogSyncPayload = z
  .object({
    source: z.enum(["simulado", "dropi"], { error: "Elige la fuente del catálogo." }).default("dropi"),
    category: optionalFilterText,
    q: optionalFilterText,
    minPrice: optionalPrice,
    maxPrice: optionalPrice,
    maxItems: z.coerce.number({ error: "Escribe un número entero." }).int("Escribe un número entero.").min(1, "Mínimo 1.").max(200, "Como máximo 200 ítems.").default(50),
  })
  .refine((p) => p.minPrice === undefined || p.maxPrice === undefined || p.minPrice <= p.maxPrice, {
    path: ["maxPrice"],
    message: "El precio máximo no puede ser menor que el mínimo.",
  });
export type CatalogSyncPayload = z.output<typeof catalogSyncPayload>;

/** Carga de `dropi.scout-candidates`: ids concretos (1–20) o los NEW más recientes. */
export const scoutPayload = z.union([
  z.object({ candidateIds: idList("Elige al menos un candidato.", 20) }),
  z.object({
    onlyNew: z.union([z.literal(true), z.literal("true").transform(() => true as const)]),
    max: z.coerce.number().int().min(1).max(20).default(10),
  }),
]);
export type ScoutPayload = z.output<typeof scoutPayload>;

/** Token de integración: de 16 a 512 caracteres imprimibles, sin espacios. */
export const tokenInputSchema = z.object({
  token: z
    .string({ error: "Pega el token de integración." })
    .trim()
    .min(16, "El token debe tener entre 16 y 512 caracteres, sin espacios.")
    .max(512, "El token debe tener entre 16 y 512 caracteres, sin espacios.")
    .regex(/^[\x21-\x7E]+$/, "El token debe tener entre 16 y 512 caracteres, sin espacios."),
  authHeader: z.enum(CatalogAuthHeader, { error: "Elige la cabecera de autenticación." }).default("INTEGRATION_KEY"),
});

const checkbox = z.preprocess((v) => {
  if (Array.isArray(v)) return v.includes("true") || v.includes("on");
  return v === true || v === "true" || v === "on";
}, z.boolean());

const intInRange = (min: number, max: number, message: string) =>
  z.preprocess((v) => (v === "" || v === null || v === undefined ? undefined : Number(v)), z.number({ error: message }).int(message).min(min, message).max(max, message).optional());

/**
 * Ajustes de Descubrir (un solo formulario, D-6). Los supuestos vacíos se guardan como null
 * («desconocido»). Los cuatro campos del modo dueño único son opcionales: si no llegan, no cambian.
 */
export const scoutSettingsSchema = z.object({
  shippingCost: optionalMoney("Escribe un importe válido en COP (ej. 12000)."),
  returnRatePct: optionalPercent("100"),
  returnCost: optionalMoney("Escribe un importe válido en COP (ej. 15000)."),
  autoImportWinners: checkbox.optional(),
  autoLaunchFunnel: checkbox.optional(),
  minScoreForAutoImport: intInRange(0, 100, "La puntuación mínima debe estar entre 0 y 100."),
  maxAutoImportsPerRun: intInRange(1, 20, "El máximo por ejecución debe estar entre 1 y 20."),
});

export const riskSchema = z.object({
  kind: z.enum(RISK_KINDS),
  severity: z.enum(RISK_SEVERITIES),
  evidence: z.string().max(300),
});

const criterionSchema = z.object({
  key: z.enum(CRITERION_ORDER as [string, ...string[]]),
  points: z.number().int().min(0).max(30),
  max: z.number().int().min(1).max(30),
  source: z.enum(["codigo", "modelo", "mixto"]),
  justification: z.string().max(600),
  unknown: z.boolean(),
});

/** Desglose guardado en `CatalogCandidate.scoreBreakdown`. Se lee con `safeParse`: si no es válido, «desconocido». */
export const storedBreakdownSchema = z.object({
  version: z.literal(1),
  total: z.number().int().min(0).max(100),
  verdict: z.enum(CandidateVerdict),
  rule: z.string().max(60),
  criteria: z.array(criterionSchema).length(6),
  risks: z.array(riskSchema).max(6),
  pasProblem: z.string().max(300),
  summary: z.string().max(600),
  simulated: z.boolean(),
});
export type StoredBreakdown = z.infer<typeof storedBreakdownSchema>;

/** Supuestos usados en un análisis (copia en `assumptionsSnapshot`). */
export const assumptionsSnapshotSchema = z.object({
  shippingCost: z.string().nullable(),
  returnRatePct: z.string().nullable(),
  returnCost: z.string().nullable(),
  at: z.string(),
});
export type AssumptionsSnapshot = z.infer<typeof assumptionsSnapshotSchema>;
