import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiProviderError, invalidOutputError, type AiProvider, type GenerateRequest, type GenerateResult } from "../types";

export const ANTHROPIC_DEFAULT_MODEL = "claude-opus-5-5";

/**
 * Proveedor Anthropic con el SDK oficial y salida estructurada validada con Zod.
 * Usa el fallback de servidor ("default"): si el modelo declina por política, el
 * servidor reintenta con su modelo sustituto; el modelo efectivo se registra para el coste.
 * Los reintentos los gestiona la pasarela (maxRetries: 0 aquí) para contabilizar cada intento.
 */
export function createAnthropicProvider(apiKey: string): AiProvider {
  const client = new Anthropic({ apiKey, maxRetries: 0 });

  return {
    id: "anthropic",
    async generate<T>(request: GenerateRequest<T>): Promise<GenerateResult<T>> {
      let response;
      try {
        response = await client.beta.messages.parse(
          {
            model: request.model,
            max_tokens: request.maxOutputTokens,
            system: request.system,
            messages: request.messages,
            thinking: { type: "adaptive" },
            output_config: { format: betaZodOutputFormat(request.schema) },
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
          },
          { timeout: request.timeoutMs },
        );
      } catch (error) {
        throw mapAnthropicError(error);
      }

      const usage = { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens };
      if (response.stop_reason === "refusal") {
        throw new AiProviderError("REFUSAL", "El modelo declinó la solicitud.", usage);
      }
      if (response.stop_reason === "max_tokens") {
        throw new AiProviderError("TRUNCATED", "La respuesta superó el límite de tokens de salida.", usage);
      }

      const parsed = request.schema.safeParse(response.parsed_output);
      if (!parsed.success) {
        throw invalidOutputError(parsed.error, JSON.stringify(response.parsed_output ?? null), usage);
      }

      // Si hubo fallback de servidor, el último bloque indica el modelo que generó la salida.
      let model: string = response.model;
      for (const block of response.content) {
        if (block.type === "fallback") model = block.to.model;
      }

      return { output: parsed.data, provider: "anthropic", model, ...usage, tokensEstimated: false, simulated: false };
    },
  };
}

function mapAnthropicError(error: unknown): AiProviderError {
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new AiProviderError("TIMEOUT", "Tiempo de espera agotado con Anthropic.");
  if (error instanceof Anthropic.RateLimitError) return new AiProviderError("RATE_LIMIT", "Límite de uso de Anthropic alcanzado.");
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new AiProviderError("AUTH", "Credenciales de Anthropic inválidas o sin permiso.");
  }
  if (error instanceof Anthropic.BadRequestError) return new AiProviderError("BAD_REQUEST", "Solicitud rechazada por Anthropic.");
  if (error instanceof Anthropic.APIConnectionError) return new AiProviderError("UNAVAILABLE", "No se pudo conectar con Anthropic.");
  if (error instanceof Anthropic.APIError) {
    // 5xx y 529 (sobrecarga) son transitorios.
    const status = error.status ?? 0;
    return new AiProviderError(status >= 500 ? "UNAVAILABLE" : "BAD_REQUEST", `Error de Anthropic (HTTP ${status}).`);
  }
  // Errores no tipados del SDK: no se exponen detalles (podrían contener datos de la solicitud).
  return new AiProviderError("UNAVAILABLE", "Error inesperado al llamar a Anthropic.");
}
