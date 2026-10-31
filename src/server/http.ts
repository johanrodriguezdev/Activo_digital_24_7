import "server-only";
import { randomUUID } from "node:crypto";
import type { ActionState } from "@/lib/action-state";
import { MAX_IMAGE_BYTES } from "@/lib/product-images";
import { AppError } from "./errors";

// Guardas para Route Handlers que reciben escrituras (la protección CSRF de Next solo cubre las
// Server Actions). Ver docs/SECURITY_MODEL.md.

export { MAX_IMAGE_BYTES };
/** Imagen + margen para las cabeceras multipart y los campos de texto del formulario. */
export const MAX_UPLOAD_REQUEST_BYTES = MAX_IMAGE_BYTES + 65_536;
/** Cabecera propia que obliga a un preflight CORS en cualquier petición desde otro origen. */
export const UPLOAD_HEADER = "x-aros-upload";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/**
 * Exige que la petición venga de la propia app: `Origin` obligatorio e igual al host,
 * `Sec-Fetch-Site: same-origin` si el navegador la envía, y la cabecera `X-Aros-Upload: 1`.
 * Más estricto que las Server Actions, que aceptan peticiones sin `Origin`.
 */
export function assertSameOriginMutation(request: Request): void {
  const denied = () => new HttpError(403, "Petición no permitida.");
  const origin = request.headers.get("origin");
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))?.split(",")[0]?.trim().toLowerCase();
  if (!origin || !host) throw denied();
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    throw denied();
  }
  if (originHost !== host) throw denied();
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin") throw denied();
  if (request.headers.get(UPLOAD_HEADER) !== "1") throw denied();
}

/** Comprueba el tamaño declarado antes de leer el cuerpo (Node impone la longitud declarada). */
export function assertBodyLimit(request: Request, maxBytes: number): void {
  const raw = request.headers.get("content-length");
  if (raw === null || !/^\d+$/.test(raw.trim())) throw new HttpError(411, "Falta la longitud de la petición.");
  const length = Number(raw);
  if (length > maxBytes) throw new HttpError(413, `La petición supera el máximo permitido (${Math.floor(maxBytes / 1_048_576)} MB).`);
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) throw new HttpError(415, "Formato de envío no admitido.");
}

/** Respuesta JSON con la forma de `ActionState`, para que el formulario cliente la muestre igual que una acción. */
export function jsonFromState(state: ActionState, status?: number): Response {
  return Response.json(state, { status: status ?? (state?.ok ? 200 : 400), headers: { "Cache-Control": "no-store" } });
}

const STATUS_BY_CODE: Record<string, number> = { NOT_FOUND: 404, FORBIDDEN: 403, VALIDATION: 400, POLICY: 409, LIMIT_EXCEEDED: 429 };

/** Traduce un error de una ruta a respuesta. Los inesperados se registran con un identificador y no se exponen. */
export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) return jsonFromState({ ok: false, message: error.message }, error.status);
  if (error instanceof AppError) return jsonFromState({ ok: false, message: error.message, fieldErrors: error.fieldErrors }, STATUS_BY_CODE[error.code] ?? 400);
  const errorId = randomUUID().slice(0, 8);
  console.error(`[route-error ${errorId}]`, error);
  return jsonFromState({ ok: false, message: `Ocurrió un error inesperado (ref. ${errorId}). Inténtalo de nuevo.` }, 500);
}
