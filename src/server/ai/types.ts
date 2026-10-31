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
  ) {
    super(message);
    this.name = "AiProviderError";
    this.retryable = RETRYABLE.has(code);
  }
}

export interface AiProvider {
  readonly id: ProviderId;
  generate<T>(request: GenerateRequest<T>): Promise<GenerateResult<T>>;
}

/** Estimación aproximada (~4 caracteres por token). Solo se usa cuando el proveedor no informa tokens. */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
