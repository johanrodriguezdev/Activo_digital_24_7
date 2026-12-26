import "server-only";
import { createAnthropicProvider, ANTHROPIC_DEFAULT_MODEL } from "./providers/anthropic";
import { mockProvider } from "./providers/mock";
import { createOpenAiCompatibleProvider } from "./providers/openai-compatible";
import { PROVIDER_IDS, type AiProvider, type ProviderId } from "./types";

export interface ProviderSelection {
  provider: ProviderId;
  model: string;
  /** Proveedor solicitado en la configuración (puede diferir si se degradó a simulado). */
  requested: ProviderId;
  /** Motivo por el que se usa el proveedor simulado, si aplica. */
  fallbackReason?: string;
}

type Env = Record<string, string | undefined>;

const KEY_VARS: Partial<Record<ProviderId, string>> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};

const BASE_URLS: Partial<Record<ProviderId, string>> = {
  openai: "https://api.openai.com/v1",
  deepseek: "https://api.deepseek.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
};

/** Qué falta para poder llamar a un proveedor (nombre de la variable, nunca su valor), o null si está listo. */
export function missingConfig(id: ProviderId, env: Env = process.env): string | null {
  const variable = id === "ollama" ? "OLLAMA_BASE_URL" : KEY_VARS[id];
  return variable && !env[variable]?.trim() ? `Falta ${variable}.` : null;
}

/**
 * Decide el proveedor a partir del entorno. Sin credenciales (o sin modelo configurado
 * para proveedores donde no fijamos uno por defecto) se usa el proveedor simulado.
 * No revela valores de las variables, solo su presencia.
 */
export function selectProvider(env: Env = process.env): ProviderSelection {
  const raw = (env.AI_DEFAULT_PROVIDER ?? "mock").trim().toLowerCase();
  const requested = (PROVIDER_IDS as readonly string[]).includes(raw) ? (raw as ProviderId) : "mock";
  const mock = (fallbackReason?: string): ProviderSelection => ({ provider: "mock", model: "mock", requested, fallbackReason });

  if (raw !== requested) return mock(`Proveedor desconocido en AI_DEFAULT_PROVIDER.`);
  if (requested === "mock") return mock();

  const configuredModel = env.AI_DEFAULT_MODEL?.trim();
  if (requested === "ollama") {
    if (!env.OLLAMA_BASE_URL?.trim()) return mock("Falta OLLAMA_BASE_URL.");
    if (!configuredModel) return mock("Falta AI_DEFAULT_MODEL para Ollama.");
    return { provider: "ollama", model: configuredModel, requested };
  }

  const keyVar = KEY_VARS[requested]!;
  if (!env[keyVar]?.trim()) return mock(`Falta ${keyVar}.`);
  if (requested === "anthropic") return { provider: "anthropic", model: configuredModel || ANTHROPIC_DEFAULT_MODEL, requested };
  // Para el resto no se asume un nombre de modelo: debe configurarse explícitamente.
  if (!configuredModel) return mock(`Falta AI_DEFAULT_MODEL para ${requested}.`);
  return { provider: requested, model: configuredModel, requested };
}

export function getProvider(id: ProviderId, env: Env = process.env): AiProvider {
  switch (id) {
    case "mock":
      return mockProvider;
    case "anthropic":
      return createAnthropicProvider(env.ANTHROPIC_API_KEY!);
    case "ollama":
      return createOpenAiCompatibleProvider({ id, baseUrl: `${env.OLLAMA_BASE_URL!.trim().replace(/\/+$/, "").replace(/\/v1$/, "")}/v1` });
    default:
      return createOpenAiCompatibleProvider({ id, baseUrl: BASE_URLS[id]!, apiKey: env[KEY_VARS[id]!] });
  }
}

/** Los modelos locales (Ollama) no tienen coste por token. */
export function isFreeProvider(id: ProviderId): boolean {
  return id === "mock" || id === "ollama";
}
