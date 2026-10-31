import { AiProviderError, estimateTokens, type AiProvider, type GenerateRequest, type GenerateResult } from "../types";

/**
 * Proveedor simulado: devuelve la salida determinista de cada agente.
 * No llama a ningún servicio externo y toda su salida se marca como simulada.
 */
export const mockProvider: AiProvider = {
  id: "mock",
  async generate<T>(request: GenerateRequest<T>): Promise<GenerateResult<T>> {
    const parsed = request.schema.safeParse(request.mock());
    if (!parsed.success) {
      throw new AiProviderError("INVALID_OUTPUT", "La salida simulada del agente no cumple su esquema.");
    }
    const prompt = request.system + request.messages.map((m) => m.content).join("\n");
    return {
      output: parsed.data,
      provider: "mock",
      model: "mock",
      inputTokens: estimateTokens(prompt),
      outputTokens: estimateTokens(JSON.stringify(parsed.data)),
      tokensEstimated: true,
      simulated: true,
    };
  },
};
