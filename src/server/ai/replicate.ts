import "server-only";

// Adaptador de Replicate (imagen y video). Contrato: https://replicate.com/docs/reference/http
// La clave solo viaja en la cabecera Authorization, nunca en registros ni mensajes.

const API = "https://api.replicate.com/v1";
type Env = Record<string, string | undefined>;

export interface ReplicateDeps { env?: Env; fetch?: typeof fetch }

/** REPLICATE_API_TOKEN es el nombre oficial; se acepta también REPLICATE_API_KEY. */
export function replicateToken(env: Env = process.env): string | null {
  return env.REPLICATE_API_TOKEN?.trim() || env.REPLICATE_API_KEY?.trim() || null;
}

export class ReplicateError extends Error {
  constructor(message: string, readonly kind: "RETRY" | "REJECTED" | "AMBIGUOUS") {
    super(message);
    this.name = "ReplicateError";
  }
}

export interface Prediction { id: string; status: "starting" | "processing" | "succeeded" | "failed" | "canceled" | "aborted"; outputUrl: string | null }

function readPrediction(body: unknown): Prediction {
  const b = (body ?? {}) as { id?: unknown; status?: unknown; output?: unknown };
  if (typeof b.id !== "string" || typeof b.status !== "string") throw new ReplicateError("Replicate devolvió una respuesta que no se entiende.", "AMBIGUOUS");
  const first = Array.isArray(b.output) ? b.output[0] : b.output;
  return { id: b.id, status: b.status as Prediction["status"], outputUrl: typeof first === "string" ? first : null };
}

async function call(path: string, init: RequestInit, deps: ReplicateDeps): Promise<Prediction> {
  const token = replicateToken(deps.env);
  if (!token) throw new ReplicateError("Falta REPLICATE_API_TOKEN en .env.", "REJECTED");
  let response: Response;
  try {
    response = await (deps.fetch ?? fetch)(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(60_000), redirect: "error" });
  } catch {
    throw new ReplicateError("No hubo respuesta de Replicate.", "AMBIGUOUS");
  }
  if (!response.ok) {
    if (response.status === 429) throw new ReplicateError("Replicate está limitando las peticiones.", "RETRY");
    if (response.status >= 500) throw new ReplicateError(`Replicate no está disponible (HTTP ${response.status}).`, "AMBIGUOUS");
    throw new ReplicateError(`Replicate rechazó la petición (HTTP ${response.status}). Revisa la clave, el saldo y el modelo.`, "REJECTED");
  }
  return readPrediction(await response.json().catch(() => null));
}

export function createPrediction(model: string, input: Record<string, unknown>, deps: ReplicateDeps = {}): Promise<Prediction> {
  return call(`/models/${model}/predictions`, { method: "POST", body: JSON.stringify({ input }) }, deps);
}

export function getPrediction(id: string, deps: ReplicateDeps = {}): Promise<Prediction> {
  return call(`/predictions/${encodeURIComponent(id)}`, { method: "GET" }, deps);
}

/** Descarga el resultado: solo https en replicate.delivery, sin redirecciones y con tamaño máximo. */
export async function downloadOutput(url: string, maxBytes: number, deps: ReplicateDeps = {}): Promise<Uint8Array> {
  const target = URL.canParse(url) ? new URL(url) : null;
  if (!target || target.protocol !== "https:" || !(target.hostname === "replicate.delivery" || target.hostname.endsWith(".replicate.delivery"))) {
    throw new ReplicateError("El archivo generado no está en el dominio esperado.", "REJECTED");
  }
  let response: Response;
  try {
    response = await (deps.fetch ?? fetch)(url, { headers: { Authorization: `Bearer ${replicateToken(deps.env) ?? ""}` }, signal: AbortSignal.timeout(120_000), redirect: "error" });
  } catch {
    throw new ReplicateError("No se pudo descargar el archivo generado.", "RETRY");
  }
  if (!response.ok || !response.body) throw new ReplicateError("No se pudo descargar el archivo generado.", "RETRY");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new ReplicateError("El archivo generado es demasiado grande.", "REJECTED");
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}
