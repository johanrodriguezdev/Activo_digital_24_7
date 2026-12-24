import { dec, type Decimal, round2 } from "@/lib/money";

// Adaptador de catálogo de proveedores (Descubrir). Interfaz común para el catálogo simulado y para
// Dropi. Solo lectura: ningún proveedor crea pedidos, pagos ni cambios en el origen.

export type CatalogSource = "simulado" | "dropi";

export interface CatalogFilters {
  category?: string;
  q?: string;
  minPrice?: number;
  maxPrice?: number;
  maxItems: number;
}

/** Ítem normalizado. Cualquier campo puede ser null si la fuente no lo trae (nunca se inventa). */
export interface CatalogItem {
  externalId: string;
  name: string;
  description: string | null;
  /** Solo URL https, como máximo `MAX_CANDIDATE_IMAGES`. */
  imageUrls: string[];
  supplierCost: Decimal | null;
  suggestedPrice: Decimal | null;
  stock: number | null;
  category: string | null;
  supplierName: string | null;
  /** Datos en bruto ya saneados (sin datos personales). */
  raw: Record<string, unknown>;
}

export interface CatalogProvider {
  readonly source: CatalogSource;
  listProducts(filters: CatalogFilters, signal: AbortSignal): Promise<{ items: CatalogItem[]; skippedInvalid: number }>;
}

export const MAX_CANDIDATE_IMAGES = 10;

/** Deja solo URL https válidas (sin usuario ni contraseña), sin duplicados y como máximo 10. */
export function httpsImageUrls(values: unknown[]): string[] {
  const out: string[] = [];
  for (const value of values) {
    if (typeof value !== "string" || value.length > 2000) continue;
    let url: URL;
    try {
      url = new URL(value.trim());
    } catch {
      continue;
    }
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) continue;
    const href = url.toString();
    if (!out.includes(href)) out.push(href);
    if (out.length >= MAX_CANDIDATE_IMAGES) break;
  }
  return out;
}

/** Importe ≥ 0 como Decimal de 2 decimales; null si falta, no es numérico o es negativo. */
export function moneyOrNull(value: unknown): Decimal | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  const text = String(value).trim().replace(/\s/g, "");
  if (!/^\d{1,12}(\.\d+)?$/.test(text)) return null;
  return round2(dec(text));
}

/** Entero ≥ 0 o null. */
export function stockOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : Number.NaN;
  return Number.isInteger(n) && n >= 0 && n <= 1_000_000_000 ? n : null;
}

/** Texto recortado o null. */
export function textOrNull(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text ? text.slice(0, max) : null;
}
