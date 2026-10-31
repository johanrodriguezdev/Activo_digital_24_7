import { z } from "zod";

/**
 * Apariencia de una página pública. Solo valores de una lista cerrada y un color hexadecimal validado:
 * nunca CSS, fuentes externas ni HTML libre.
 */

// `band` es el fondo de las franjas alternas y `bar`, el de la barra fija de compra en el móvil.
export const THEMES = {
  claro: { label: "Claro", page: "bg-white text-slate-800", band: "bg-slate-50", heading: "text-slate-900", muted: "text-slate-600", card: "border-slate-200 bg-white", input: "border-slate-300 bg-white text-slate-900", bar: "border-slate-200 bg-white/95" },
  suave: { label: "Suave", page: "bg-slate-50 text-slate-800", band: "bg-white", heading: "text-slate-900", muted: "text-slate-600", card: "border-slate-200 bg-white", input: "border-slate-300 bg-white text-slate-900", bar: "border-slate-200 bg-white/95" },
  tintado: { label: "Tintado (color de acento)", page: "bg-white text-slate-800", band: "bg-[color-mix(in_oklab,var(--accent)_7%,white)]", heading: "text-slate-900", muted: "text-slate-600", card: "border-[color-mix(in_oklab,var(--accent)_20%,white)] bg-white", input: "border-slate-300 bg-white text-slate-900", bar: "border-slate-200 bg-white/95" },
  calido: { label: "Cálido", page: "bg-amber-50 text-stone-800", band: "bg-white", heading: "text-stone-900", muted: "text-stone-600", card: "border-amber-200 bg-white", input: "border-stone-300 bg-white text-stone-900", bar: "border-amber-200 bg-amber-50/95" },
  oscuro: { label: "Oscuro", page: "bg-slate-950 text-slate-200", band: "bg-slate-900/60", heading: "text-white", muted: "text-slate-400", card: "border-slate-800 bg-slate-900", input: "border-slate-700 bg-slate-900 text-white", bar: "border-slate-800 bg-slate-950/95" },
} as const;

export type ThemeKey = keyof typeof THEMES;

export const FONTS = { sans: { label: "Sin serifa", className: "font-sans" }, serif: { label: "Con serifa", className: "font-serif" } } as const;
// Ancho máximo de cada franja. Los textos largos limitan su propio ancho para que se lean bien.
export const WIDTHS = { estrecho: { label: "Estrecho", className: "max-w-3xl" }, normal: { label: "Normal", className: "max-w-5xl" }, ancho: { label: "Ancho", className: "max-w-6xl" } } as const;

const HEX_RE = /^#[0-9a-f]{6}$/i;

export const designSchema = z.object({
  theme: z.enum(Object.keys(THEMES) as [ThemeKey, ...ThemeKey[]]).catch("claro").default("claro"),
  accent: z.string().regex(HEX_RE).catch("#4f46e5").default("#4f46e5"),
  font: z.enum(["sans", "serif"]).catch("sans").default("sans"),
  width: z.enum(["estrecho", "normal", "ancho"]).catch("normal").default("normal"),
});

export type PageDesign = z.infer<typeof designSchema>;

/** Lee el diseño guardado; cualquier valor no válido vuelve a su valor por defecto. */
export function readDesign(value: unknown): PageDesign {
  const parsed = designSchema.safeParse(value && typeof value === "object" ? value : {});
  return parsed.success ? parsed.data : designSchema.parse({});
}

/** Esquema del formulario de diseño (rechaza en lugar de corregir, para avisar a quien edita). */
export const designInputSchema = z.object({
  theme: z.enum(Object.keys(THEMES) as [ThemeKey, ...ThemeKey[]], { error: "Elige un tema." }),
  accent: z.string().trim().regex(HEX_RE, "Usa un color hexadecimal, p. ej. #4f46e5."),
  font: z.enum(["sans", "serif"], { error: "Elige una tipografía." }),
  width: z.enum(["estrecho", "normal", "ancho"], { error: "Elige un ancho." }),
});

/** Color de texto legible sobre el color de acento (contraste por luminancia relativa, WCAG). */
export function accentForeground(hex: string): "#ffffff" | "#0f172a" {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  // Contraste con blanco (1.05 / (L + 0.05)) frente a contraste con casi negro ((L + 0.05) / 0.0638).
  return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.0638 ? "#ffffff" : "#0f172a";
}
