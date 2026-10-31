import { z } from "zod";

// Esquemas reutilizables. Los formularios envían texto: aquí se normaliza y se valida.

/** Texto obligatorio recortado. */
export const requiredText = (max = 200, message = "Este campo es obligatorio.") =>
  z.string({ error: message }).trim().min(1, message).max(max, `Máximo ${max} caracteres.`);

/** Texto opcional: vacío → null. */
export const optionalText = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

/** Importe ≥ 0 con hasta 2 decimales, devuelto como string decimal (sin pérdida de precisión). */
export const money = (message = "Escribe un importe válido (ej. 49900 o 19.99).") =>
  z
    .union([z.string(), z.number()], { error: message })
    .transform((v) => String(v).trim().replace(/\s/g, "").replace(",", "."))
    .refine((v) => /^\d{1,12}(\.\d{1,2})?$/.test(v), message);

export const optionalMoney = (message?: string) =>
  z.preprocess((v) => (v === "" || v === null ? undefined : v), money(message).optional()).transform((v) => v ?? null);

/** Importe con valor por defecto 0 cuando el campo se deja vacío. */
export const moneyOrZero = (message?: string) =>
  z.preprocess((v) => (v === "" || v === null || v === undefined ? "0" : v), money(message));

export const currency = z
  .string({ error: "Indica la moneda (código ISO, ej. COP)." })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Usa un código ISO de 3 letras (ej. COP, USD, EUR).");

export const optionalInt = (min = 0, max = 1_000_000_000) =>
  z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? undefined : Number(v)),
    z.number({ error: "Escribe un número entero." }).int("Escribe un número entero.").min(min).max(max).optional(),
  ).transform((v) => v ?? null);

export const boolFromForm = z.preprocess((v) => {
  if (Array.isArray(v)) return v.includes("true");
  return v === true || v === "true" || v === "on";
}, z.boolean());

export const id = z.string({ error: "Identificador requerido." }).trim().min(1).max(64);
/** Lista de ids de un formulario (casillas `ids`): un valor suelto cuenta como lista de uno. */
export function idList(empty: string, max = 100) {
  return z.preprocess(
    (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v.filter((x) => x !== undefined) : [v]),
    z.array(id).min(1, empty).max(max, `Como máximo ${max} a la vez.`),
  );
}

/** Resultado de una acción en bloque: cuántos se cambiaron y por qué se omitieron los demás. */
export interface BulkResult {
  done: number;
  skipped: string[];
}

export const optionalId = z
  .string()
  .trim()
  .max(64)
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

export const optionalDate = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : v),
  z.coerce.date({ error: "Fecha no válida." }).optional(),
).transform((v) => v ?? null);

export const optionalUrl = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^https?:\/\//i.test(v), "La URL debe empezar por http:// o https://");

/** Lista a partir de un textarea (una entrada por línea). */
export const lines = (maxItems = 30, maxLen = 300) =>
  z
    .string()
    .optional()
    .nullable()
    .transform((v) =>
      (v ?? "")
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    )
    .refine((arr) => arr.length <= maxItems, `Máximo ${maxItems} elementos.`)
    .refine((arr) => arr.every((s) => s.length <= maxLen), `Cada línea admite como máximo ${maxLen} caracteres.`);

export interface SafeUrlOptions {
  /** Solo https (imágenes externas). */
  httpsOnly?: boolean;
  max?: number;
}

/**
 * URL validada con `new URL` (no solo con una expresión regular): solo http/https (o solo https),
 * sin usuario ni contraseña y con longitud máxima. Se guarda tal como la escribe el usuario.
 */
export const safeUrl = ({ httpsOnly = false, max = 2000 }: SafeUrlOptions = {}) =>
  z
    .string({ error: "Indica una URL." })
    .trim()
    .min(1, "Indica una URL.")
    .superRefine((value, ctx) => {
      if (value.length > max) {
        ctx.addIssue({ code: "custom", message: `La URL es demasiado larga (máximo ${max} caracteres).` });
        return;
      }
      const protocolMessage = httpsOnly ? "La URL de una imagen debe empezar por https://" : "Introduce una URL que empiece por http:// o https://";
      let url: URL;
      try {
        url = new URL(value);
      } catch {
        ctx.addIssue({ code: "custom", message: protocolMessage });
        return;
      }
      const allowed = httpsOnly ? ["https:"] : ["http:", "https:"];
      if (!allowed.includes(url.protocol) || !url.hostname) {
        ctx.addIssue({ code: "custom", message: protocolMessage });
        return;
      }
      if (url.username || url.password) ctx.addIssue({ code: "custom", message: "La URL no puede incluir usuario ni contraseña." });
    });

/** Igual que `safeUrl`, pero vacío → null. */
export const optionalSafeUrl = (options?: SafeUrlOptions) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), safeUrl(options).nullable().optional()).transform((v) => v ?? null);

/** País ISO 3166-1 alfa-2 en mayúsculas; vacío → null. */
export const optionalCountry = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().toUpperCase() : v),
  z
    .string()
    .regex(/^[A-Z]{2}$/, "Usa un código de 2 letras (ISO 3166), por ejemplo CN o CO.")
    .or(z.literal(""))
    .nullable()
    .optional(),
).transform((v) => (v ? v : null));

/** Porcentaje de 0 a `max` con hasta 2 decimales (admite coma); vacío → null. Devuelve texto decimal. */
export const optionalPercent = (max = "99.99") => {
  const message = `Escribe un porcentaje entre 0 y ${max.replace(".", ",")} (ej. 3,5).`;
  return z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? null : String(v).trim().replace(/\s/g, "").replace(",", ".")),
    z
      .string()
      .regex(/^\d{1,3}(\.\d{1,2})?$/, message)
      .refine((v) => Number(v) <= Number(max), message)
      .nullable()
      .optional(),
  ).transform((v) => v ?? null);
};

/** Número de días entero de 0 a 365; vacío → null. */
export const optionalDays = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : Number(v)),
  z
    .number({ error: "Escribe un número entero de días." })
    .int("Escribe un número entero de días.")
    .min(0, "El plazo no puede ser negativo.")
    .max(365, "El plazo máximo admitido es 365 días.")
    .optional(),
).transform((v) => v ?? null);
