import { z } from "zod";

/**
 * Pasos del flujo «Crear embudo con IA». Lista fija validada con Zod al leer y al escribir. Funciones
 * puras: no tocan la base de datos.
 */

export const FLOW_STEP_KEYS = ["offer", "approval", "funnel", "design", "copy", "review", "campaign"] as const;
/** Pasos de los flujos creados antes de que existiera el paso «Embudo» (crean una sola página). */
const LEGACY_STEP_KEYS = ["offer", "approval", "design", "copy", "review"] as const;
/** Pasos de los flujos creados antes de que existiera el paso «Campaña». */
const PRE_CAMPAIGN_STEP_KEYS = ["offer", "approval", "funnel", "design", "copy", "review"] as const;
export const LEGACY_FUNNEL_MESSAGE = "Flujo anterior a los embudos: crea solo la página de venta.";
export const LEGACY_CAMPAIGN_MESSAGE = "Flujo anterior al paso «Campaña»: crea la campaña desde Campañas.";
export type FlowStepKey = (typeof FLOW_STEP_KEYS)[number];
/** `value` del paso «Aprobación» cuando quien lanzó el flujo aprobó la oferta por adelantado. */
export const AUTO_APPROVAL = "auto";

export const STEP_STATES = ["PENDING", "RUNNING", "WAITING", "SUCCEEDED", "FAILED", "SKIPPED"] as const;
export type FlowStepState = (typeof STEP_STATES)[number];

export const flowStepSchema = z.object({
  key: z.enum(FLOW_STEP_KEYS),
  status: z.enum(STEP_STATES),
  simulated: z.boolean().default(false),
  agentRunId: z.string().max(64).optional(),
  message: z.string().max(500).optional(),
  error: z.string().max(500).optional(),
  /** Resultado corto del paso (la plantilla de embudo elegida, el id de la campaña creada o `AUTO_APPROVAL`). */
  value: z.string().max(60).optional(),
  /** Pasos «Embudo» y «Aprobación»: el `value` lo decidió una persona al lanzar el flujo. */
  requestedBy: z.literal("user").optional(),
  startedAt: z.string().max(40).optional(),
  finishedAt: z.string().max(40).optional(),
});

export type FlowStep = z.infer<typeof flowStepSchema>;

export const flowStepsSchema = z
  .array(flowStepSchema)
  .length(FLOW_STEP_KEYS.length)
  .refine((steps) => steps.every((s, i) => s.key === FLOW_STEP_KEYS[i]), "Los pasos del flujo no están en el orden esperado.");

/**
 * Pasos de un flujo nuevo. Si una persona eligió el tipo de embudo, el paso «Embudo» nace con esa
 * plantilla (`value`) y la marca `requestedBy: "user"`: el recomendador la confirma, no la cambia.
 * Con `autoApproveOffer`, el paso «Aprobación» nace con la aprobación por adelantado de quien lo lanza.
 */
export function initialSteps(options?: { funnelTemplate?: string; funnelTemplateName?: string; autoApproveOffer?: boolean }): FlowStep[] {
  return FLOW_STEP_KEYS.map((key): FlowStep => {
    if (key === "approval" && options?.autoApproveOffer) {
      return { key, status: "PENDING", simulated: false, value: AUTO_APPROVAL, requestedBy: "user", message: "Aprobada por adelantado al lanzar el flujo." };
    }
    if (key === "funnel" && options?.funnelTemplate && options.funnelTemplateName) {
      return {
        key,
        status: "PENDING",
        simulated: false,
        value: options.funnelTemplate,
        requestedBy: "user",
        message: `Tipo elegido por una persona: «${options.funnelTemplateName}».`,
      };
    }
    return { key, status: "PENDING", simulated: false };
  });
}

function stepsOfKeys<const K extends readonly [string, ...string[]]>(keys: K) {
  return z
    .array(flowStepSchema.extend({ key: z.enum(keys) }))
    .length(keys.length)
    .refine((steps) => steps.every((s, i) => s.key === keys[i]));
}
const legacyStepsSchema = stepsOfKeys(LEGACY_STEP_KEYS);
const preCampaignStepsSchema = stepsOfKeys(PRE_CAMPAIGN_STEP_KEYS);

/** Paso «Campaña» de un flujo antiguo: si ya terminó la revisión, se omite; si no, queda pendiente. */
function campaignStepFor(review: FlowStep): FlowStep {
  return review.status === "SUCCEEDED" || review.status === "SKIPPED"
    ? { key: "campaign", status: "SKIPPED", simulated: false, message: LEGACY_CAMPAIGN_MESSAGE }
    : { key: "campaign", status: "PENDING", simulated: false };
}

/**
 * Lee los pasos guardados. Los flujos anteriores (sin paso «Embudo») reciben ese paso como omitido y
 * siguen creando una sola página; los anteriores al paso «Campaña» lo reciben omitido si ya terminaron.
 * Si el JSON está dañado, devuelve los pasos iniciales en lugar de romper la pantalla.
 */
export function readSteps(value: unknown): FlowStep[] {
  const parsed = flowStepsSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const preCampaign = preCampaignStepsSchema.safeParse(value);
  if (preCampaign.success) return [...preCampaign.data, campaignStepFor(preCampaign.data.at(-1)!)];
  const legacy = legacyStepsSchema.safeParse(value);
  if (legacy.success) {
    const [offer, approval, ...rest] = legacy.data;
    return [offer!, approval!, { key: "funnel", status: "SKIPPED", simulated: false, message: LEGACY_FUNNEL_MESSAGE }, ...rest, campaignStepFor(rest.at(-1)!)];
  }
  return initialSteps();
}

/**
 * Devuelve una copia con el paso actualizado. Los campos con valor `undefined` en `patch` se borran
 * (p. ej. el error anterior al reintentar).
 */
export function setStep(steps: FlowStep[], key: FlowStepKey, patch: Partial<Omit<FlowStep, "key">>): FlowStep[] {
  return steps.map((step) => {
    if (step.key !== key) return step;
    const next: FlowStep = { ...step, ...patch };
    for (const [field, value] of Object.entries(patch)) {
      if (value === undefined) delete (next as Record<string, unknown>)[field];
    }
    return flowStepSchema.parse(next);
  });
}

/** Primer paso que queda por hacer (pendiente, en ejecución interrumpida, en espera o fallido). */
export function nextPendingStep(steps: FlowStep[]): FlowStep | null {
  return steps.find((s) => s.status !== "SUCCEEDED" && s.status !== "SKIPPED") ?? null;
}

export function getStep(steps: FlowStep[], key: FlowStepKey): FlowStep {
  return steps.find((s) => s.key === key)!;
}
