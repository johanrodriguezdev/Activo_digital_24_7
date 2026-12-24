import { z } from "zod";
import { LABELS } from "@/lib/labels";
import { IMAGE_PROMPT_MAX } from "@/server/modules/sales-pages/image-prompts";

/**
 * Anuncio gancho (etapa 1 del método de `.claude/skills/embudo-de-ventas`): 3 hooks con ángulos distintos, un
 * formato común, el texto principal, el titular, el CTA y un prompt de imagen por hook. Lo genera
 * `campaign-assistant` en el paso «Campaña» del flujo y se guarda en `Campaign.adKit`. Puro: no importa `db`.
 * Es un borrador para copiar: la aplicación no publica anuncios.
 */

export const AD_FORMATS = ["IMAGE", "CAROUSEL", "SHORT_VIDEO"] as const;
export const HOOK_ANGLES = ["PAIN", "CURIOSITY_MECHANISM", "RESULT_IDENTITY"] as const;
export type AdFormat = (typeof AD_FORMATS)[number];
export type HookAngle = (typeof HOOK_ANGLES)[number];
export type AdRatio = "4:5" | "9:16";

export const adHookSchema = z.object({
  angle: z.enum(HOOK_ANGLES),
  hook: z.string().max(220),
  /** Guion de los 3 primeros segundos: solo en SHORT_VIDEO; vacío en los demás formatos. */
  videoOpening: z.string().max(400),
  /** Prompt en inglés, sin texto en la imagen, con la proporción del formato. */
  imagePrompt: z.string().max(IMAGE_PROMPT_MAX),
  imageRatio: z.enum(["4:5", "9:16"]),
});

export const adKitOutputSchema = z.object({
  format: z.enum(AD_FORMATS),
  primaryText: z.string().max(1000),
  headline: z.string().max(80),
  callToAction: z.string().max(40),
  hooks: z.array(adHookSchema).length(3, "El anuncio gancho lleva exactamente 3 hooks."),
});

/** Versión guardada en `Campaign.adKit`: la salida más la ejecución que la generó. */
export const storedAdKitSchema = adKitOutputSchema.extend({
  version: z.literal(1),
  agentRunId: z.string().max(64),
  simulated: z.boolean(),
});

export type AdHook = z.infer<typeof adHookSchema>;
export type AdKit = z.infer<typeof adKitOutputSchema>;
export type StoredAdKit = z.infer<typeof storedAdKitSchema>;
export type AdKitRead = { status: "none" } | { status: "invalid" } | { status: "ok"; kit: StoredAdKit };

/** Proporción del anuncio (S-3): el video corto va en historias y Reels (9:16); imagen y carrusel, en el feed (4:5). */
export function adRatioFor(format: AdFormat): AdRatio {
  return format === "SHORT_VIDEO" ? "9:16" : "4:5";
}

/** Lectura tolerante del JSON guardado: la pantalla nunca se rompe por un borrador con otro formato. */
export function readAdKit(value: unknown): AdKitRead {
  if (value === null || value === undefined) return { status: "none" };
  const parsed = storedAdKitSchema.safeParse(value);
  return parsed.success ? { status: "ok", kit: parsed.data } : { status: "invalid" };
}

/** Texto de «Copiar texto»: el hook, el texto principal, el titular y el CTA, separados por líneas en blanco. */
export function adCopyText(kit: Pick<AdKit, "primaryText" | "headline" | "callToAction">, hook: Pick<AdHook, "hook">): string {
  return `${hook.hook}\n\n${kit.primaryText}\n\n${kit.headline}\n\n${kit.callToAction}`;
}

export const HOOK_ANGLE_LABEL: Record<HookAngle, string> = LABELS.adHookAngle;
export const AD_FORMAT_LABEL: Record<AdFormat, string> = LABELS.adFormat;
