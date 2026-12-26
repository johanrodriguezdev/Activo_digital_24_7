import type { z } from "zod";

export type ProviderId = "mock" | "anthropic" | "openai" | "deepseek" | "openrouter" | "ollama";

export const PROVIDER_IDS: readonly ProviderId[] = ["mock", "anthropic", "openai", "deepseek", "openrouter", "ollama"];

export interface AiMessage {
  role: "user" | "assistant";
  content: string;
}

export interface GenerateRequest<T> {
  model: string;
  system: string;
  messages: AiMessage[];
  /** Esquema de salida: toda respuesta se valida con él antes de usarse. */
  schema: z.ZodType<T>;
  maxOutputTokens: number;
  timeoutMs: number;
  /** Salida determinista usada por el proveedor simulado. */
  mock: () => T;
}

export interface GenerateResult<T> {
  output: T;
  provider: ProviderId;
  /** Modelo que produjo la respuesta (puede diferir del solicitado si hubo fallback de servidor). */
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** true si los tokens no los informó el proveedor y se estimaron. */
  tokensEstimated: boolean;
  /** true si la salida la generó el proveedor simulado (no es IA real). */
  simulated: boolean;
}

export type AiErrorCode =
  | "RATE_LIMIT"
  | "TIMEOUT"
  | "AUTH"
  | "BAD_REQUEST"
  | "UNAVAILABLE"
  | "REFUSAL"
  | "TRUNCATED"
  | "INVALID_OUTPUT";

const RETRYABLE: ReadonlySet<AiErrorCode> = new Set<AiErrorCode>(["RATE_LIMIT", "TIMEOUT", "UNAVAILABLE"]);

export class AiProviderError extends Error {
  readonly retryable: boolean;
  constructor(
    readonly code: AiErrorCode,
    message: string,
    /** Tokens consumidos aunque la llamada fallara (p. ej. salida truncada), si se conocen. */
    readonly usage?: { inputTokens: number; outputTokens: number },
    /** Respuesta con formato inválido y sus problemas: permite pedir al modelo que la corrija. */
    readonly invalid?: { text: string; problems: string[] },
  ) {
    super(message);
    this.name = "AiProviderError";
    this.retryable = RETRYABLE.has(code);
  }
}

/** Error de formato con los campos que fallan (ruta y motivo de Zod, sin el contenido de la respuesta). */
export function invalidOutputError(error: z.ZodError, text: string, usage: { inputTokens: number; outputTokens: number }): AiProviderError {
  const problems = error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "respuesta"}: ${i.message}`.slice(0, 300));
  return new AiProviderError("INVALID_OUTPUT", `La respuesta del modelo no cumple el esquema esperado (${problems.slice(0, 3).join("; ")}).`, usage, { text, problems });
}

export interface AiProvider {
  readonly id: ProviderId;
  generate<T>(request: GenerateRequest<T>): Promise<GenerateResult<T>>;
}

/** Estimación aproximada (~4 caracteres por token). Solo se usa cuando el proveedor no informa tokens. */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
