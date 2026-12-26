import Link from "next/link";
import { Cpu } from "lucide-react";
import { Card, Notice, Stat } from "@/components/ui";
import { formatNumber, formatPercent, formatUsd } from "@/lib/format";
import { label } from "@/lib/labels";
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
            {selection.fallbackReason ? ` Motivo: ${selection.fallbackReason}` : <> Asigna un modelo en <Link href="/admin/modelos" className="underline">Administración › Modelos de IA</Link>.</>}
          </Notice>
        </div>
      ) : status.simulatedClasses.length > 0 ? (
        <div className="mb-4">
          <Notice tone="yellow" title="Parte de las tareas son simuladas">
            Sin modelo real: {status.simulatedClasses.map((c) => label("aiTaskClass", c)).join(", ")}. Asígnalo en{" "}
            <Link href="/admin/modelos" className="underline">Administración › Modelos de IA</Link>.
          </Notice>
        </div>
      ) : null}
      {status.blocked.length > 0 ? (
        <div className="mb-4">
          <Notice tone="red" title="Hay tareas sin ningún modelo listo">
            {status.blocked.map((b) => `${label("aiTaskClass", b.taskClass)}: ${b.problem}`).join(" ")} Revísalo en{" "}
            <Link href="/admin/modelos" className="underline">Administración › Modelos de IA</Link>.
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
          <Stat label="Proveedor" value={status.simulated ? "Simulado" : [...new Set(status.models.map((m) => m.provider))].join(", ") || "Sin modelo listo"} hint={status.models.map((m) => m.model).join(", ") || undefined} />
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
