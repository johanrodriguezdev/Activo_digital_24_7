import Link from "next/link";
import { Cpu } from "lucide-react";
import { Card, Notice, Stat } from "@/components/ui";
import { formatNumber, formatPercent, formatUsd } from "@/lib/format";
import type { getAiStatus } from "@/server/modules/agents/service";

/** Tarjeta de estado del proveedor de IA y del presupuesto mensual. */
export function AiStatusCard({ status }: { status: Awaited<ReturnType<typeof getAiStatus>> }) {
  const { selection, month, limits } = status;
  return (
    <Card title="Proveedor de IA y consumo del mes" icon={Cpu}>
      {status.simulated ? (
        <div className="mb-4">
          <Notice tone="yellow" title="Modo simulado">
            Las respuestas de los agentes son simuladas y no provienen de un modelo real.
            {selection.fallbackReason ? ` Motivo: ${selection.fallbackReason}` : " Configura AI_DEFAULT_PROVIDER y su clave en .env (ver docs/AI_PROVIDERS.md)."}
          </Notice>
        </div>
      ) : !status.pricing && selection.provider !== "ollama" ? (
        <div className="mb-4">
          <Notice tone="red" title="Falta la tarifa del modelo">
            No hay tarifa registrada para {selection.provider}/{selection.model}; los agentes no se ejecutarán hasta registrarla en{" "}
            <Link href="/admin/precios" className="underline">Administración › Tarifas de IA</Link>.
          </Notice>
        </div>
      ) : null}
      {month.alert ? (
        <div className="mb-4">
          <Notice tone="red">Se ha consumido más del {limits.aiAlertThresholdPct} % del presupuesto mensual de IA.</Notice>
        </div>
      ) : null}
      {/* La rejilla depende del ancho de la tarjeta, no de la ventana: en media columna quedan 2×2. */}
      <div className="@container">
        <div className="grid grid-cols-2 gap-3 @xl:grid-cols-4">
          <Stat label="Proveedor" value={selection.provider === "mock" ? "Simulado" : selection.provider} hint={selection.provider === "mock" ? undefined : selection.model} />
          <Stat
            label="Gasto del mes"
            value={formatUsd(month.spentUsd, 4)}
            hint={`${formatPercent(month.usedPct === null ? null : month.usedPct / 100)} de ${formatUsd(limits.aiMonthlyBudgetUsd, 2)}`}
            tone={month.alert ? "danger" : "default"}
          />
          <Stat label="Llamadas del mes" value={formatNumber(month.calls)} hint={`${formatNumber(month.inputTokens + month.outputTokens)} tokens`} />
          <Stat
            label="Llamadas sin coste conocido"
            value={formatNumber(month.unknownCostCalls)}
            hint="No incluidas en el gasto"
            tone={month.unknownCostCalls > 0 ? "warning" : "default"}
          />
        </div>
      </div>
    </Card>
  );
}
