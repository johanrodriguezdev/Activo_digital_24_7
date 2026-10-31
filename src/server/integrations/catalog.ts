import "server-only";
import type { IntegrationKind } from "@/generated/prisma/enums";
import { selectProvider } from "@/server/ai/registry";
import { PROVIDER_IDS, type ProviderId } from "@/server/ai/types";
import { db } from "@/server/db";
import { assertCan, type TenantContext } from "@/server/permissions";

interface CatalogEntry {
  kind: IntegrationKind;
  contract: string;
  purpose: string;
  /** Si existe un adaptador real en esta versión. */
  implemented: boolean;
}

export const INTEGRATION_CATALOG: CatalogEntry[] = [
  { kind: "AI", contract: "AiProvider", purpose: "Modelos de lenguaje para los agentes (Anthropic, OpenAI, DeepSeek, OpenRouter, Ollama o simulado).", implemented: true },
  { kind: "EMAIL", contract: "EmailSender", purpose: "Envío de emails transaccionales y de seguimiento con consentimiento.", implemented: false },
  { kind: "WHATSAPP", contract: "MessagingChannel", purpose: "Conversaciones reales por WhatsApp u otros canales.", implemented: false },
  { kind: "PAYMENTS", contract: "PaymentGateway", purpose: "Enlaces de pago y confirmación de pedidos por webhook.", implemented: false },
  { kind: "ECOMMERCE", contract: "EcommerceConnector", purpose: "Importación de catálogo y pedidos de una tienda existente (solo lectura).", implemented: false },
  { kind: "ADS", contract: "—", purpose: "Lectura de resultados de campañas. Nunca se gasta en publicidad automáticamente.", implemented: false },
  { kind: "ANALYTICS", contract: "AnalyticsSink", purpose: "Envío de eventos agregados sin datos personales.", implemented: false },
  { kind: "STORAGE", contract: "FileStorage", purpose: "Imágenes de productos. Implementado: almacenamiento local en disco (FILE_STORAGE_DIR); en la nube, pendiente.", implemented: true },
];

const AI_KEY_VARS: Partial<Record<ProviderId, string>> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  ollama: "OLLAMA_BASE_URL",
};

/**
 * Estado de las integraciones. Para la IA indica solo si cada variable de entorno está definida
 * (verdadero/falso); nunca devuelve su valor.
 */
export async function integrationStatus(ctx: TenantContext, env: Record<string, string | undefined> = process.env) {
  assertCan(ctx, "settings:manage");
  const rows = await db.integration.findMany({ where: { organizationId: ctx.organizationId }, orderBy: [{ kind: "asc" }, { provider: "asc" }] });
  const ai = PROVIDER_IDS.filter((p) => p !== "mock").map((provider) => ({
    provider,
    variable: AI_KEY_VARS[provider]!,
    present: Boolean(env[AI_KEY_VARS[provider]!]?.trim()),
  }));
  return {
    selection: selectProvider(env),
    ai,
    entries: INTEGRATION_CATALOG.map((entry) => ({ ...entry, rows: rows.filter((r) => r.kind === entry.kind) })),
  };
}
