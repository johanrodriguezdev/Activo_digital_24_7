// CONTRATO NO VERIFICADO: confirmar con .local/dropi-sondeo.mts
//
// Cliente de solo lectura del catálogo de Dropi Colombia. Es el ÚNICO archivo que conoce las rutas, las
// cabeceras y los nombres de campo de Dropi: tras ejecutar el sondeo, solo hay que corregir
// `DROPI_CONTRACT` y `dropiItemSchema`. La documentación pública se contradice sobre la cabecera del token
// (`dropi-integration-key` o `Authorization: Bearer`), por eso el modo es configurable por conexión.
// Reglas: solo GET, sin redirecciones (SSRF), timeout por intento, como máximo 2 reintentos (red, 429 o
// 5xx), cuerpo limitado a 5 MB y validación con Zod. Nunca se registra ni se devuelve el token, las
// cabeceras ni la respuesta en bruto en los mensajes de error.

import { z } from "zod";
import type { CatalogAuthHeader } from "@/generated/prisma/enums";
import { PolicyError } from "@/server/errors";
import { httpsImageUrls, moneyOrNull, stockOrNull, textOrNull, type CatalogFilters, type CatalogItem, type CatalogProvider } from "./provider";
import { sanitizeRaw } from "./redact";

type Env = Record<string, string | undefined>;

/** Contrato provisional (NO VERIFICADO). */
export const DROPI_CONTRACT = {
  catalogPath: "/integrations/products",
  method: "GET",
  pageParam: "page",
  sizeParam: "pageSize",
  searchParam: "keywords",
  categoryParam: "category",
  minPriceParam: "price_from",
  maxPriceParam: "price_to",
  pageSize: 50,
  maxPages: 20,
  /** Posibles contenedores de la lista en la respuesta, en orden. */
  listKeys: ["objects", "data", "products", "items"],
  integrationKeyHeader: "dropi-integration-key",
} as const;

export const DROPI_CLIENT_VERSION = "0.1.0";
export const DROPI_USER_AGENT = `AIRevenueOS/${DROPI_CLIENT_VERSION} (+catalog-read)`;
export const DROPI_TIMEOUT_MS = 15_000;
export const DROPI_MAX_RETRIES = 2;
const MAX_BODY_BYTES = 5 * 1024 * 1024;
const MAX_RETRY_AFTER_MS = 10_000;

export type DropiErrorKind = "config" | "auth" | "timeout" | "format" | "service";

/** Mensajes de una lista cerrada: nunca incluyen la respuesta, las cabeceras ni el token. */
export const DROPI_ERROR_MESSAGES: Record<DropiErrorKind, string> = {
  config: "La conexión con Dropi no está configurada en el servidor.",
  auth: "Credencial rechazada (401/403)",
  timeout: "Dropi no respondió a tiempo",
  format: "Respuesta con formato inesperado",
  service: "Error del servicio de Dropi",
};

export class DropiError extends PolicyError {
  constructor(
    readonly kind: DropiErrorKind,
    message: string = DROPI_ERROR_MESSAGES[kind],
  ) {
    super(message);
    this.name = "DropiError";
  }
}

export interface DropiConfig {
  baseUrl: URL;
  token: string;
  authHeader: CatalogAuthHeader;
}

export interface DropiDeps {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
  /** Solo pruebas: timeout por intento más corto. */
  timeoutMs?: number;
}

/** Host permitido: `dropi.co` o un subdominio (`endsWith("dropi.co")` aceptaría `evildropi.co`). */
function isDropiHost(hostname: string) {
  const host = hostname.toLowerCase();
  return host === "dropi.co" || host.endsWith(".dropi.co");
}

/** Modo de cabecera por defecto según `DROPI_AUTH_HEADER` (por defecto, `dropi-integration-key`). */
export function authHeaderFromEnv(env: Env = process.env): CatalogAuthHeader {
  const value = env.DROPI_AUTH_HEADER?.trim().toLowerCase();
  return value === "bearer" || value === "authorization" || value === "authorization: bearer" ? "BEARER" : "INTEGRATION_KEY";
}

/**
 * URL base de la API (`DROPI_API_BASE_URL`): https y host `dropi.co` o `*.dropi.co`. Nunca sale de la
 * interfaz. No hay valor por defecto porque la URL no está verificada.
 */
export function dropiConfigFromEnv(env: Env = process.env): { baseUrl: URL; defaultAuthHeader: CatalogAuthHeader } {
  const raw = env.DROPI_API_BASE_URL?.trim();
  if (!raw) throw new DropiError("config", "Falta configurar DROPI_API_BASE_URL en el servidor.");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new DropiError("config", "DROPI_API_BASE_URL no es una URL válida.");
  }
  if (url.protocol !== "https:" || !isDropiHost(url.hostname) || url.username || url.password) {
    throw new DropiError("config", "DROPI_API_BASE_URL debe ser https y pertenecer a dropi.co.");
  }
  return { baseUrl: url, defaultAuthHeader: authHeaderFromEnv(env) };
}

export function dropiAuthHeaders(token: string, mode: CatalogAuthHeader): Record<string, string> {
  return mode === "BEARER" ? { Authorization: `Bearer ${token}` } : { [DROPI_CONTRACT.integrationKeyHeader]: token };
}

/**
 * URL del catálogo conservando la ruta de la base: `https://api.dropi.co/api` →
 * `https://api.dropi.co/api/integrations/products`. `new URL("/ruta", base)` descartaría `/api`.
 */
export function dropiCatalogUrl(baseUrl: URL): URL {
  const url = new URL(baseUrl.href);
  url.pathname = `${url.pathname.replace(/\/+$/, "")}${DROPI_CONTRACT.catalogPath}`;
  url.search = "";
  url.hash = "";
  return url;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Lee el cuerpo como texto con un tope de 5 MB. */
async function readCapped(response: Response): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) throw new DropiError("format");
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new DropiError("format");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function retryAfterMs(response: Response): number | null {
  const header = response.headers.get("retry-after");
  if (!header) return null;
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  const ms = seconds * 1000;
  return ms < MAX_RETRY_AFTER_MS ? ms : null;
}

const isRetryableStatus = (status: number) => status === 429 || status >= 500;

/**
 * Una petición GET al catálogo con reintentos limitados. Devuelve el estado y el cuerpo ya parseado
 * (null si no es JSON). No reintenta ante 400, 401, 403 ni 404, ni si el `signal` externo se abortó.
 * Un timeout del intento no se reintenta (el siguiente probablemente tampoco cabría).
 */
export async function dropiRawRequest(cfg: DropiConfig, query: Record<string, string>, deps: DropiDeps = {}): Promise<{ status: number; body: unknown }> {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? defaultSleep;
  const timeoutMs = deps.timeoutMs ?? DROPI_TIMEOUT_MS;
  const url = dropiCatalogUrl(cfg.baseUrl);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const headers = { ...dropiAuthHeaders(cfg.token, cfg.authHeader), "User-Agent": DROPI_USER_AGENT, Accept: "application/json" };

  for (let attempt = 0; ; attempt++) {
    if (deps.signal?.aborted) throw new DropiError("timeout", "Lectura del catálogo cancelada.");
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = deps.signal ? AbortSignal.any([deps.signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await doFetch(url, { method: DROPI_CONTRACT.method, headers, redirect: "error", signal, cache: "no-store" });
    } catch {
      if (deps.signal?.aborted) throw new DropiError("timeout", "Lectura del catálogo cancelada.");
      if (timeout.aborted) throw new DropiError("timeout");
      // Error de red: se reintenta con espera exponencial.
      if (attempt < DROPI_MAX_RETRIES) {
        await sleep(500 * 2 ** attempt);
        continue;
      }
      throw new DropiError("service");
    }
    if (isRetryableStatus(response.status) && attempt < DROPI_MAX_RETRIES && !deps.signal?.aborted) {
      await response.body?.cancel().catch(() => undefined);
      await sleep(retryAfterMs(response) ?? 500 * 2 ** attempt);
      continue;
    }
    let text: string;
    try {
      text = await readCapped(response);
    } catch (error) {
      if (error instanceof DropiError) throw error;
      throw timeout.aborted ? new DropiError("timeout") : new DropiError("service");
    }
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return { status: response.status, body };
  }
}

// --- Mapeo de campos (NO VERIFICADO) ---

const idSchema = z.union([z.string().trim().min(1).max(120), z.number().int().nonnegative()]).transform(String);
const imageEntry = z.union([z.string(), z.object({ url: z.string().optional(), urlS3: z.string().optional(), src: z.string().optional() }).loose()]);

/** Ítem del catálogo según el contrato provisional. `loose`: los campos desconocidos se conservan en `raw`. */
export const dropiItemSchema = z
  .object({
    id: idSchema,
    name: z.string().trim().min(1).max(300),
    description: z.string().nullish(),
    sale_price: z.union([z.string(), z.number()]).nullish(),
    suggested_price: z.union([z.string(), z.number()]).nullish(),
    stock: z.union([z.string(), z.number()]).nullish(),
    categories: z.array(z.object({ name: z.string().nullish() }).loose()).nullish(),
    gallery: z.array(imageEntry).nullish(),
    warehouse: z.object({ name: z.string().nullish() }).loose().nullish(),
  })
  .loose();

function imageUrlOf(entry: z.infer<typeof imageEntry>): string | null {
  if (typeof entry === "string") return entry;
  return entry.url ?? entry.urlS3 ?? entry.src ?? null;
}

/** Proveedor o bodega. Se lee del ítem sin sanear (el objeto `user` se elimina después de `raw`). */
function supplierNameOf(item: Record<string, unknown>, parsed: z.infer<typeof dropiItemSchema>): string | null {
  const user = item.user;
  const storeName = user && typeof user === "object" ? (user as Record<string, unknown>).store_name : null;
  return textOrNull(parsed.warehouse?.name, 120) ?? textOrNull(storeName, 120);
}

export function mapDropiItem(item: unknown): CatalogItem | null {
  const parsed = dropiItemSchema.safeParse(item);
  if (!parsed.success) return null;
  const p = parsed.data;
  return {
    externalId: p.id,
    name: p.name.slice(0, 300),
    description: textOrNull(p.description, 5000),
    imageUrls: httpsImageUrls((p.gallery ?? []).map(imageUrlOf)),
    supplierCost: moneyOrNull(p.sale_price),
    suggestedPrice: moneyOrNull(p.suggested_price),
    stock: stockOrNull(p.stock),
    category: textOrNull(p.categories?.[0]?.name, 100),
    supplierName: supplierNameOf(item as Record<string, unknown>, p),
    raw: sanitizeRaw(item),
  };
}

/** Lista de ítems de la respuesta, o null si el formato no es el esperado. */
export function extractDropiList(body: unknown): unknown[] | null {
  if (Array.isArray(body)) return body;
  if (!body || typeof body !== "object") return null;
  for (const key of DROPI_CONTRACT.listKeys) {
    const value = (body as Record<string, unknown>)[key];
    if (Array.isArray(value)) return value;
  }
  return null;
}

/** Clasifica un estado HTTP en un error de la lista cerrada (o null si es correcto). */
export function dropiErrorForStatus(status: number): DropiError | null {
  if (status >= 200 && status < 300) return null;
  if (status === 401 || status === 403) return new DropiError("auth");
  return new DropiError("service");
}

export function createDropiCatalogProvider(cfg: DropiConfig, deps: Omit<DropiDeps, "signal"> = {}): CatalogProvider {
  return {
    source: "dropi",
    async listProducts(filters: CatalogFilters, signal: AbortSignal) {
      const items: CatalogItem[] = [];
      let skippedInvalid = 0;
      const pageSize = Math.min(DROPI_CONTRACT.pageSize, Math.max(1, filters.maxItems));
      for (let page = 1; page <= DROPI_CONTRACT.maxPages && items.length < filters.maxItems; page++) {
        const query: Record<string, string> = { [DROPI_CONTRACT.pageParam]: String(page), [DROPI_CONTRACT.sizeParam]: String(pageSize) };
        if (filters.q) query[DROPI_CONTRACT.searchParam] = filters.q;
        if (filters.category) query[DROPI_CONTRACT.categoryParam] = filters.category;
        if (filters.minPrice !== undefined) query[DROPI_CONTRACT.minPriceParam] = String(filters.minPrice);
        if (filters.maxPrice !== undefined) query[DROPI_CONTRACT.maxPriceParam] = String(filters.maxPrice);
        const { status, body } = await dropiRawRequest(cfg, query, { ...deps, signal });
        const error = dropiErrorForStatus(status);
        if (error) throw error;
        const list = extractDropiList(body);
        if (!list) throw new DropiError("format");
        for (const raw of list) {
          if (items.length >= filters.maxItems) break;
          const item = mapDropiItem(raw);
          if (item) items.push(item);
          else skippedInvalid += 1;
        }
        if (list.length < pageSize) break;
      }
      return { items, skippedInvalid };
    },
  };
}
