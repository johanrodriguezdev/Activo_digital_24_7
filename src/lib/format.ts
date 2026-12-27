// Utilidades de formato compartidas por servidor y cliente (sin acceso a datos).

type DecimalLike = { toString(): string } | number | string | null | undefined;

export function toNumber(value: DecimalLike): number {
  if (value === null || value === undefined || value === "") return 0;
  return typeof value === "number" ? value : Number(value.toString());
}

/** Texto de un dato que falta (regla del proyecto: nunca se pinta como 0). */
export const UNKNOWN_TEXT = "desconocido";

/** Importe con su moneda. Un valor null o ausente es un dato desconocido: devuelve «desconocido», nunca «$ 0». */
export function formatMoney(value: DecimalLike, currency = "COP"): string {
  if (value === null || value === undefined) return UNKNOWN_TEXT;
  const amount = toNumber(value);
  const zeroDecimals = currency === "COP" || currency === "CLP" || currency === "JPY";
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency,
    minimumFractionDigits: zeroDecimals ? 0 : 2,
    maximumFractionDigits: zeroDecimals ? 0 : 2,
  }).format(amount);
}

export function formatUsd(value: DecimalLike, digits = 4): string {
  return `US$ ${toNumber(value).toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: digits })}`;
}

export function formatNumber(value: DecimalLike, digits = 0): string {
  return toNumber(value).toLocaleString("es-CO", { maximumFractionDigits: digits });
}

export function formatPercent(ratio: number | null | undefined, digits = 1): string {
  if (ratio === null || ratio === undefined || Number.isNaN(ratio)) return "—";
  return `${(ratio * 100).toLocaleString("es-CO", { maximumFractionDigits: digits })} %`;
}

export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeZone: "America/Bogota" }).format(new Date(value));
}

/** Fecha numérica «24/10/2026». */
export function formatDateNumeric(value: Date | string | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Bogota" }).format(new Date(value));
}

export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(new Date(value));
}

/** Valor para <input type="date"> (AAAA-MM-DD). */
export function toDateInput(value: Date | string | null | undefined): string {
  if (!value) return "";
  return new Date(value).toISOString().slice(0, 10);
}

/** Tamaño de archivo legible: «850 KB», «1,2 MB» (una cifra decimal en MB). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("es-CO")} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

/** «CN · China» a partir de un código ISO 3166-1 alfa-2; «—» si falta. */
export function formatCountry(code: string | null | undefined): string {
  if (!code) return "—";
  let name: string | undefined;
  try {
    name = new Intl.DisplayNames("es", { type: "region" }).of(code);
  } catch {
    name = undefined;
  }
  return name && name !== code ? `${code} · ${name}` : code;
}

/** Plazo en días: «3–7 días», «desde 3 días», «hasta 7 días» o «—». */
export function formatLeadTime(min: number | null | undefined, max: number | null | undefined): string {
  const hasMin = min !== null && min !== undefined;
  const hasMax = max !== null && max !== undefined;
  if (hasMin && hasMax) return min === max ? `${min} ${min === 1 ? "día" : "días"}` : `${min}–${max} días`;
  if (hasMin) return `desde ${min} ${min === 1 ? "día" : "días"}`;
  if (hasMax) return `hasta ${max} ${max === 1 ? "día" : "días"}`;
  return "—";
}

/**
 * Escribe con formato las menciones del precio registrado («110900 COP», «$110900» → «$ 110.900»). Solo toca
 * ese importe exacto: cualquier otro número queda igual para que lo rechacen las reglas de precio.
 */
export function formatPriceMentions(text: string, price: string, currency: string): string {
  const amount = toNumber(price);
  if (!Number.isInteger(amount) || amount < 1000) return text;
  const digits = String(amount);
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, "[.,]");
  const pattern = new RegExp(`(?:(?:US)?\\$\\s*)?(?<![\\d.,])(?:${digits}|${grouped})(?:[.,]00)?(?![\\d]|[.,]\\d)(?:\\s*${currency}\\b)?`, "g");
  return text.replace(pattern, formatMoney(price, currency));
}
