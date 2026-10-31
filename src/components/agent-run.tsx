import type { AgentRunStatus, CostStatus } from "@/generated/prisma/enums";
import { formatUsd } from "@/lib/format";
import { label } from "@/lib/labels";
import { Badge } from "./ui";

const STATUS_TONE: Record<AgentRunStatus, "gray" | "blue" | "green" | "yellow" | "red"> = {
  RUNNING: "blue",
  SUCCEEDED: "green",
  FAILED: "red",
  BUDGET_EXCEEDED: "yellow",
  TIMED_OUT: "red",
  REJECTED_POLICY: "yellow",
};

export function RunStatusBadge({ status }: { status: AgentRunStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{label("agentRunStatus", status)}</Badge>;
}

/** Muestra un coste de IA indicando siempre si es calculado, estimado o desconocido. */
export function CostValue({ costUsd, costStatus }: { costUsd: { toString(): string } | string | null; costStatus: CostStatus }) {
  if (costStatus === "UNKNOWN" || costUsd === null) {
    return <span className="text-slate-500" title="No hay tarifa registrada o el proveedor no informó el consumo">Desconocido</span>;
  }
  if (costStatus === "FREE") return <span className="text-slate-500">Sin coste</span>;
  return (
    <span title={label("costStatus", costStatus)}>
      {costStatus === "ESTIMATED" ? "≈ " : ""}{formatUsd(costUsd, 6)}
    </span>
  );
}
