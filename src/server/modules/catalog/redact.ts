// Saneado de datos en bruto de catálogos. Función pura, sin `server-only` ni base de datos: la usan el
// cliente de Dropi antes de guardar `raw` y el script de sondeo antes de imprimir ejemplos.

/**
 * Fragmentos que, en cualquier parte del nombre de la clave, sugieren datos personales, de contacto o
 * secretos. Se comparan con la clave normalizada: minúsculas y sin tildes (`Teléfono` → `telefono`).
 */
export const SENSITIVE_KEY =
  /(e-?mail|correo|phone|telefono|celular|movil|whatsapp|address|direccion|domicilio|document|cedula|identificacion|cliente|customer|comprador|buyer|destinatario|contact|user|owner|token|key|password|contrasena|clave|secret)/;

/** Palabras sueltas sensibles que, como fragmento, darían falsos positivos (`nit` en «unit», `tel` en «hotel»). */
const SENSITIVE_WORDS = new Set(["nit", "dni", "rut", "ruc", "cc", "tel", "cel", "apellido", "apellidos"]);

/** Minúsculas y sin tildes ni diéresis (`Teléfono` → `telefono`). */
export function normalizeKey(key: string): string {
  return key.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** ¿El nombre de la clave sugiere datos personales o secretos? No distingue mayúsculas ni tildes. */
export function isSensitiveKey(key: string): boolean {
  if (SENSITIVE_KEY.test(normalizeKey(key))) return true;
  // Palabras sueltas: separa el camelCase (`clienteNIT` → `cliente_nit`) y cualquier signo.
  const words = normalizeKey(key.replace(/(\p{Ll})(\p{Lu})/gu, "$1_$2")).split(/[^a-z0-9]+/);
  return words.some((word) => SENSITIVE_WORDS.has(word));
}

export interface SanitizeOptions {
  maxDepth?: number;
  maxString?: number;
  /** Tamaño máximo del JSON resultante (en caracteres). */
  maxBytes?: number;
}

function clean(value: unknown, depth: number, opts: Required<SanitizeOptions>): unknown {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") return value.length > opts.maxString ? `${value.slice(0, opts.maxString)}…` : value;
  if (depth >= opts.maxDepth) return "[recortado]";
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => clean(v, depth + 1, opts));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(key)) continue;
      out[key] = clean(inner, depth + 1, opts);
    }
    return out;
  }
  return null;
}

/**
 * Elimina las claves con datos personales o secretos, limita la profundidad (6), recorta las cadenas
 * (500) y, si el JSON supera 16 KB, descarta las últimas claves de primer nivel hasta que quepa.
 */
export function sanitizeRaw(value: unknown, options: SanitizeOptions = {}): Record<string, unknown> {
  const opts: Required<SanitizeOptions> = { maxDepth: 6, maxString: 500, maxBytes: 16_384, ...options };
  const cleaned = clean(value, 0, opts);
  const result: Record<string, unknown> = cleaned && typeof cleaned === "object" && !Array.isArray(cleaned) ? (cleaned as Record<string, unknown>) : { value: cleaned };
  const keys = Object.keys(result);
  while (keys.length > 0 && JSON.stringify(result).length > opts.maxBytes) {
    delete result[keys.pop()!];
  }
  return result;
}
