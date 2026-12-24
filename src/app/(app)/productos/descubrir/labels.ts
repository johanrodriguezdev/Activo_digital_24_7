import type { Tone } from "@/components/ui";
import type { CriterionKey, RiskKind, RiskSeverity, VerdictRule } from "@/server/modules/catalog/scoring";

// Textos en español de Descubrir. Los valores de los enums no cambian; solo su presentación (D-11: sin
// mayúsculas sostenidas).

export type VerdictKey = "GANADOR" | "PROMETEDOR" | "DESCARTAR" | "NONE";

export const VERDICT_LABEL: Record<VerdictKey, string> = {
  GANADOR: "Ganador",
  PROMETEDOR: "Prometedor",
  DESCARTAR: "Descartar",
  NONE: "Sin analizar",
};

export const VERDICT_TONE: Record<VerdictKey, Tone> = { GANADOR: "green", PROMETEDOR: "blue", DESCARTAR: "red", NONE: "gray" };

export const VERDICT_TITLE: Record<VerdictKey, string> = {
  GANADOR: "70 puntos o más y margen positivo conocido.",
  PROMETEDOR: "Entre 45 y 69 puntos, o 70 o más con margen desconocido.",
  DESCARTAR: "Menos de 45 puntos, margen negativo, sin stock o un riesgo alto de anuncios o de marca.",
  NONE: "Pulsa «Analizar con IA» para puntuarlo.",
};

export const RULE_TEXT: Record<VerdictRule, string> = {
  GANADOR: "Ganador: suma 70 o más y el margen es positivo y conocido.",
  PROMETEDOR_MARGEN_DESCONOCIDO: "Prometedor: suma 70 o más, pero el margen es desconocido.",
  PROMETEDOR: "Prometedor: suma entre 45 y 69.",
  DESCARTAR_MARGEN: "Descartar: el margen estimado es negativo.",
  DESCARTAR_STOCK: "Descartar: no hay stock.",
  DESCARTAR_RIESGO: "Descartar: tiene un riesgo alto de prohibido en anuncios o de marca o réplica.",
  DESCARTAR_TOTAL: "Descartar: suma menos de 45.",
};

export const CRITERION_LABEL: Record<CriterionKey, string> = {
  margen: "Margen unitario",
  stock: "Stock",
  demanda: "Demanda",
  pas: "Encaje PAS",
  demo: "Demostración",
  riesgos: "Riesgos",
};

export const RISK_LABEL: Record<RiskKind, string> = {
  SALUD_INVIMA: "Salud o INVIMA",
  FRAGIL: "Frágil",
  TALLAS: "Tallas",
  MARCA_REPLICA: "Marca o réplica",
  PROHIBIDO_ANUNCIOS: "Prohibido en anuncios",
  OTRO: "Otro",
};

export const SEVERITY_LABEL: Record<RiskSeverity, string> = { ALTA: "Severidad alta", MEDIA: "Severidad media", BAJA: "Severidad baja" };
export const SEVERITY_TONE: Record<RiskSeverity, Tone> = { ALTA: "red", MEDIA: "yellow", BAJA: "gray" };

/** Texto de cada dato que falta según el código (la clave es la de `MISSING_KEYS`). */
export const MISSING_TEXT: Record<string, { text: string; settings?: boolean; importar?: boolean }> = {
  "precio sugerido": { text: "Precio sugerido: el catálogo no lo trae.", importar: true },
  "costo del proveedor": { text: "Costo del proveedor: el catálogo no lo trae." },
  stock: { text: "Stock: el catálogo no lo trae." },
  "envío": { text: "Supuesto de envío: sin indicar.", settings: true },
  "tasa de devolución": { text: "Supuesto de tasa de devolución: sin indicar.", settings: true },
  "costo por devolución": { text: "Supuesto de costo por devolución: sin indicar.", settings: true },
  demanda: { text: "Señales de demanda: sin fuente en esta fase." },
};

export const UNKNOWN_REASON = {
  catalog: "El catálogo no trae este dato",
  assumptions: "Faltan supuestos de envío o devolución",
  demand: "Sin fuente de demanda",
  notAnalyzed: "Sin analizar",
} as const;

export const STATUS_LABEL: Record<string, string> = { NEW: "Nuevo", ANALYZED: "Analizado", DISCARDED: "Descartado", IMPORTED: "Importado" };

export const AUTH_HEADER_LABEL: Record<"INTEGRATION_KEY" | "BEARER", string> = {
  INTEGRATION_KEY: "dropi-integration-key",
  BEARER: "Authorization: Bearer",
};

export function sourceLabel(source: string): string {
  return source === "simulado" ? "Catálogo simulado" : "Dropi";
}

/** Descripción de la tarjeta «Importar como producto» según el origen del candidato (D-3 de QA). */
export function importCardDescription(source: string): string {
  return source === "simulado"
    ? "Crea un producto de prueba en borrador con «Catálogo simulado» como proveedor. Podrás editarlo antes de usarlo."
    : "Crea un producto en borrador con Dropi como proveedor. Podrás editarlo antes de usarlo.";
}

const CATALOG_MISSING = ["precio sugerido", "costo del proveedor"] as const;
const ASSUMPTION_MISSING = ["envío", "tasa de devolución", "costo por devolución"] as const;

/** Une una lista en español: «a», «a y b», «a, b y c». */
function joinEs(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

/**
 * Motivo de un margen desconocido según los datos que faltan (`margin.missing`), para el `title` y el
 * texto `sr-only` de `UnknownValue` (D-2 de QA). Nunca culpa a los supuestos si lo que falta es el
 * precio o el costo, ni al revés.
 */
export function marginUnknownReason(missing: readonly string[]): string {
  const parts: string[] = CATALOG_MISSING.filter((key) => missing.includes(key)).map((key) => `el ${key}`);
  const assumptions = ASSUMPTION_MISSING.filter((key) => missing.includes(key));
  if (assumptions.length === 1) parts.push(`el supuesto de ${assumptions[0]}`);
  else if (assumptions.length > 1) parts.push(`los supuestos de ${joinEs([...assumptions])}`);
  if (parts.length === 0) return "No se pudo calcular el margen";
  const plural = parts.length > 1 || parts[0].startsWith("los ");
  return `${plural ? "Faltan" : "Falta"} ${joinEs(parts)}`;
}
