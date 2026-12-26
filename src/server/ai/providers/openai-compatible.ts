import "server-only";
import { z } from "zod";
import { AiProviderError, estimateTokens, invalidOutputError, type AiProvider, type GenerateRequest, type GenerateResult, type ProviderId } from "../types";

export interface OpenAiCompatibleConfig {
  id: Extract<ProviderId, "openai" | "deepseek" | "openrouter" | "ollama">;
  baseUrl: string;
  apiKey?: string;
}

const responseSchema = z.object({
  model: z.string().optional(),
  choices: z.array(z.object({
    finish_reason: z.string().nullable().optional(),
    message: z.object({ content: z.string().nullable().optional(), refusal: z.string().nullable().optional() }),
  })).min(1),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).optional(),
});

/**
 * Proveedor para APIs compatibles con /chat/completions (OpenAI, DeepSeek, OpenRouter, Ollama).
 * Pide JSON y valida la respuesta con el esquema Zod del agente; el esquema se incluye en el
 * mensaje de sistema porque no todos estos servicios soportan esquemas estrictos.
 */
export function createOpenAiCompatibleProvider(config: OpenAiCompatibleConfig): AiProvider {
  return {
    id: config.id,
    async generate<T>(request: GenerateRequest<T>): Promise<GenerateResult<T>> {
      const system = `${request.system}\n\nResponde únicamente con un objeto JSON que cumpla este JSON Schema:\n${JSON.stringify(z.toJSONSchema(request.schema))}`;
      const body = {
        model: request.model,
        max_tokens: request.maxOutputTokens,
        response_format: { type: "json_object" },
        // DeepSeek razona por defecto y ese texto gasta max_tokens: se desactiva para no truncar el JSON.
        ...(config.id === "deepseek" ? { thinking: { type: "disabled" } } : {}),
        messages: [{ role: "system", content: system }, ...request.messages],
      };

      let res: Response;
      try {
        res = await fetch(`${config.baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(request.timeoutMs),
        });
      } catch (error) {
        if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")) {
          throw new AiProviderError("TIMEOUT", `Tiempo de espera agotado con ${config.id}.`);
        }
        throw new AiProviderError("UNAVAILABLE", `No se pudo conectar con ${config.id}.`);
      }

      if (!res.ok) throw statusError(config.id, res.status);

      const json = responseSchema.safeParse(await res.json().catch(() => null));
      if (!json.success) throw new AiProviderError("INVALID_OUTPUT", `Respuesta inesperada de ${config.id}.`);
      const choice = json.data.choices[0];
      const content = choice.message.content ?? "";
      const usage = json.data.usage;
      const inputTokens = usage?.prompt_tokens ?? estimateTokens(system + request.messages.map((m) => m.content).join("\n"));
      const outputTokens = usage?.completion_tokens ?? estimateTokens(content);
      const known = { inputTokens, outputTokens };

      if (choice.message.refusal) throw new AiProviderError("REFUSAL", "El modelo declinó la solicitud.", known);
      if (choice.finish_reason === "length") throw new AiProviderError("TRUNCATED", "La respuesta superó el límite de tokens de salida.", known);

      let data: unknown;
      try {
        data = JSON.parse(content);
      } catch {
        throw new AiProviderError("INVALID_OUTPUT", "La respuesta del modelo no es JSON válido.", known, { text: content, problems: ["La respuesta no es un objeto JSON válido."] });
      }
      const parsed = request.schema.safeParse(data);
      if (!parsed.success) throw invalidOutputError(parsed.error, content, known);

      return {
        output: parsed.data,
        provider: config.id,
        model: json.data.model ?? request.model,
        inputTokens,
        outputTokens,
        tokensEstimated: !usage,
        simulated: false,
      };
    },
  };
}

function statusError(provider: string, status: number): AiProviderError {
  if (status === 429) return new AiProviderError("RATE_LIMIT", `Límite de uso de ${provider} alcanzado.`);
  if (status === 401 || status === 403) return new AiProviderError("AUTH", `Credenciales de ${provider} inválidas o sin permiso.`);
  if (status === 408) return new AiProviderError("TIMEOUT", `Tiempo de espera agotado con ${provider}.`);
  if (status >= 500) return new AiProviderError("UNAVAILABLE", `${provider} no está disponible (HTTP ${status}).`);
  return new AiProviderError("BAD_REQUEST", `Solicitud rechazada por ${provider} (HTTP ${status}).`);
}
