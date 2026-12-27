import { z } from "zod";

/**
 * Apariencia de una página pública. Solo valores de una lista cerrada y un color hexadecimal validado:
 * nunca CSS, fuentes externas ni HTML libre.
 */

export interface ThemeStyle {
  label: string;
  page: string;
  /** Fondo de las franjas alternas. */
  band: string;
  heading: string;
  muted: string;
  card: string;
  input: string;
  /** Cabecera y barra fija de compra en el móvil. */
  bar: string;
  /** Fondo oscuro: el acento se aclara cuando se usa como texto. */
  dark?: true;
  /** Portada oscura, franjas alternas en paneles claros redondeados y botones píldora. */
  premium?: true;
}

const themes = <K extends string>(value: Record<K, ThemeStyle>) => value;

export const THEMES = themes({
  premium: { label: "Premium (oscuro con paneles claros)", page: "bg-[#0c0c0d] text-zinc-300", band: "", heading: "text-white", muted: "text-zinc-400", card: "rounded-[1.75rem]! border-white/10 bg-[#161617]", input: "border-white/15 bg-white/5 text-white", bar: "border-white/10 bg-[#0c0c0d]/90", dark: true, premium: true },
  claro: { label: "Claro", page: "bg-white text-slate-800", band: "bg-slate-50", heading: "text-slate-900", muted: "text-slate-600", card: "border-slate-200 bg-white", input: "border-slate-300 bg-white text-slate-900", bar: "border-slate-200 bg-white/95" },
  suave: { label: "Suave", page: "bg-slate-50 text-slate-800", band: "bg-white", heading: "text-slate-900", muted: "text-slate-600", card: "border-slate-200 bg-white", input: "border-slate-300 bg-white text-slate-900", bar: "border-slate-200 bg-white/95" },
  tintado: { label: "Tintado (color de acento)", page: "bg-white text-slate-800", band: "bg-[color-mix(in_oklab,var(--accent)_7%,white)]", heading: "text-slate-900", muted: "text-slate-600", card: "border-[color-mix(in_oklab,var(--accent)_20%,white)] bg-white", input: "border-slate-300 bg-white text-slate-900", bar: "border-slate-200 bg-white/95" },
  calido: { label: "Cálido", page: "bg-amber-50 text-stone-800", band: "bg-white", heading: "text-stone-900", muted: "text-stone-600", card: "border-amber-200 bg-white", input: "border-stone-300 bg-white text-stone-900", bar: "border-amber-200 bg-amber-50/95" },
  oscuro: { label: "Oscuro", page: "bg-slate-950 text-slate-200", band: "bg-slate-900/60", heading: "text-white", muted: "text-slate-400", card: "border-slate-800 bg-slate-900", input: "border-slate-700 bg-slate-900 text-white", bar: "border-slate-800 bg-slate-950/95", dark: true },
});

/** Paneles claros del tema premium (también los formularios: los errores y los campos se leen mejor en claro). */
export const PREMIUM_PANEL: ThemeStyle = {
  label: "Panel claro", page: "bg-[#f5f5f3] text-zinc-800", band: "", heading: "text-zinc-950", muted: "text-zinc-600", card: "rounded-[1.75rem]! border-zinc-200 bg-white",
  input: "border-zinc-300 bg-white text-zinc-900", bar: "border-zinc-200 bg-white/95", premium: true,
};

/** Estilo de los campos de un formulario según el tema de la página. */
export function formStyle(theme: ThemeStyle): ThemeStyle {
  return theme.premium ? PREMIUM_PANEL : theme;
}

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

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (channels: number[]) => `#${channels.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;

/** Luminancia relativa (WCAG). */
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Color de texto legible sobre el color de acento (contraste por luminancia relativa, WCAG). */
export function accentForeground(hex: string): "#ffffff" | "#0f172a" {
  return contrast(hex, "#ffffff") >= contrast(hex, "#0f172a") ? "#ffffff" : "#0f172a";
}

/** Aclara u oscurece un color lo justo para alcanzar el contraste pedido sobre un fondo. */
function readableOn(hex: string, background: string, minimum: number): string {
  const target = luminance(background) < 0.2 ? 255 : 0;
  const base = rgb(hex);
  for (let t = 0; t <= 1; t += 0.05) {
    const mixed = toHex(base.map((c) => c + (target - c) * t));
    if (contrast(mixed, background) >= minimum) return mixed;
  }
  return target ? "#ffffff" : "#000000";
}

/** Color vecino en la rueda, para el degradado del titular. */
function shiftHue(hex: string, degrees: number): string {
  const [r, g, b] = rgb(hex).map((c) => c / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return hex;
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const hue = (h * 60 + degrees + 360) % 360;
  const x = d * (1 - Math.abs(((hue / 60) % 2) - 1));
  const [r2, g2, b2] = hue < 60 ? [d, x, 0] : hue < 120 ? [x, d, 0] : hue < 180 ? [0, d, x] : hue < 240 ? [0, x, d] : hue < 300 ? [x, 0, d] : [d, 0, x];
  return toHex([(r2 + min) * 255, (g2 + min) * 255, (b2 + min) * 255]);
}

const PREMIUM_BACKGROUND = "#0c0c0d";
const PANEL_BACKGROUND = "#f5f5f3";

/**
 * Colores derivados del acento, siempre legibles: botón, texto del botón y acento usado como texto (`ink`)
 * con su pareja para degradados. El resto de temas claros conservan el acento tal cual.
 */
export function accentVars(accent: string, theme: ThemeStyle): Record<"--accent" | "--accent-fg" | "--accent-ink" | "--accent-ink-2", string> {
  // En oscuro, el botón también debe distinguirse del fondo (3:1, WCAG 1.4.11).
  const button = theme.premium ? readableOn(accent, PREMIUM_BACKGROUND, 3) : accent;
  const background = theme.dark ? PREMIUM_BACKGROUND : PANEL_BACKGROUND;
  const ink = theme.dark || theme.premium ? readableOn(accent, background, 4.5) : accent;
  const pair = theme.dark || theme.premium ? readableOn(shiftHue(ink, 26), background, 4.5) : accent;
  return { "--accent": button, "--accent-fg": accentForeground(button), "--accent-ink": ink, "--accent-ink-2": pair };
}
