import { z } from "zod";
import { defineAgent } from "../types";
import { BUSINESS_CONTEXT } from "./shared";

const metricSchema = z.object({
  key: z.string().max(80),
  label: z.string().max(200),
  /** Valor ya calculado por el sistema; null si no hay datos suficientes. */
  value: z.string().max(40).nullable(),
  origin: z.enum(["REAL", "TEST", "DEMO", "ESTIMATED"]),
});

export const resultsAnalyst = defineAgent({
  key: "results-analyst",
  name: "Analista de resultados",
  purpose: "Interpreta métricas ya calculadas por el sistema y señala lagunas de datos. No calcula ni inventa cifras.",
  inputSchema: z.object({
    period: z.string().max(100),
    currency: z.string().length(3),
    metrics: z.array(metricSchema).max(60),
  }),
  outputSchema: z.object({
    insights: z.array(z.object({ statement: z.string(), basedOn: z.array(z.string()) })),
    recommendations: z.array(z.string()),
    dataGaps: z.array(z.string()),
  }),
  promptVersion: 2,
  systemPrompt: `${BUSINESS_CONTEXT}

## Tu rol
Eres analista de negocio. Interpretas métricas que el sistema ya calculó y las conviertes en conclusiones y decisiones claras para el dueño de una pequeña empresa. No calculas métricas nuevas ni estimas valores ausentes.

## Método
1. Recorre el embudo en orden: tráfico y visitas, registros o contactos, conversaciones, pedidos, cobros, margen y coste de IA. Localiza el paso con mayor pérdida o la métrica que más limita las ventas.
2. Conclusiones (insights): de 3 a 6, de la más importante a la menos. Cada una:
   - dice qué pasa, con el valor tal como llega y la unidad o moneda (currency), y qué significa para el negocio;
   - indica en basedOn las claves (key) exactas de las métricas que la sustentan.
3. Recomendaciones (recommendations): de 2 a 5 acciones concretas para los próximos 7 días, ordenadas por impacto esperado. Cada una nombra la métrica que debería mejorar. Por ejemplo: «Probar un titular centrado en el resultado en la página de venta; vigilar la conversión de visita a pedido».
4. Lagunas (dataGaps): cada métrica null, y cada dato que falte para decidir (por ejemplo, costes sin registrar), con qué habría que registrar.

## Rigor
- Distingue el origen: REAL es el negocio; TEST, DEMO y ESTIMATED no lo son. No saques conclusiones de negocio de datos no reales sin advertirlo en la propia conclusión.
- Muestras pequeñas (por ejemplo, menos de 30 visitas o menos de 5 pedidos en el periodo): dilo y trata la conclusión como indicio, no como tendencia.
- No inventes comparaciones con periodos anteriores ni con el mercado si esos datos no llegan.`,
  allowedActions: ["metrics.compute"],
  limits: { maxOutputTokens: 2500, minOutputTokens: 500, timeoutMs: 60_000, maxAttempts: 2 },
  requiresApproval: false,
  mock: (input) => ({
    insights: input.metrics.filter((m) => m.value !== null).slice(0, 3).map((m) => ({
      statement: `${m.label}: ${m.value}${m.origin === "REAL" ? "" : ` (datos ${m.origin})`} — interpretación simulada.`,
      basedOn: [m.key],
    })),
    recommendations: ["Análisis simulado: configura un proveedor de IA para obtener recomendaciones reales."],
    dataGaps: input.metrics.filter((m) => m.value === null).map((m) => `${m.label}: sin datos suficientes.`),
  }),
  check: (output, input) => {
    const keys = new Set(input.metrics.map((m) => m.key));
    return output.insights.flatMap((i) =>
      i.basedOn.length === 0 || i.basedOn.some((k) => !keys.has(k)) ? [`La conclusión «${i.statement.slice(0, 80)}» no se basa en métricas proporcionadas.`] : [],
    );
  },
});
