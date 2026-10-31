import type { Metadata } from "next";
import Link from "next/link";
import { CostValue, RunStatusBadge } from "@/components/agent-run";
import { Card, DescriptionList, Notice, PageHeader, SimulatedBadge, Table, Td, Th } from "@/components/ui";
import { formatDateTime, formatNumber } from "@/lib/format";
import { listAgentSummaries } from "@/server/modules/agents/registry";
import { getRun } from "@/server/modules/agents/service";
import { orNotFound } from "@/server/pages";
import { requireTenant } from "@/server/tenancy";

export const metadata: Metadata = { title: "Ejecución de agente" };

export default async function AgentRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await requireTenant();
  const run = await orNotFound(getRun(tenant, id));
  const names = new Map(listAgentSummaries().map((a) => [a.key as string, a.name]));

  return (
    <>
      <PageHeader back={{ href: "/agentes", label: "Agentes IA" }}
        title={`Ejecución: ${names.get(run.agentKey) ?? run.agentKey}`}
        description={<><RunStatusBadge status={run.status} /> <SimulatedBadge simulated={run.simulated} /></>}
      />
      {run.simulated ? (
        <div className="mb-6"><Notice tone="yellow">Salida generada por el proveedor simulado: es contenido de ejemplo, no un análisis real.</Notice></div>
      ) : null}
      {run.error ? <div className="mb-6"><Notice tone={run.status === "REJECTED_POLICY" || run.status === "BUDGET_EXCEEDED" ? "yellow" : "red"}>{run.error}</Notice></div> : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card title="Salida">
            {run.output === null ? <p className="text-sm text-slate-600">Sin salida.</p> : <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-xs">{JSON.stringify(run.output, null, 2)}</pre>}
          </Card>
          <Card title="Entrada">
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-xs">{JSON.stringify(run.input, null, 2)}</pre>
          </Card>
          {run.childRuns.length > 0 ? (
            <Card title="Pasos del flujo">
              <Table>
                <thead><tr><Th>Agente</Th><Th>Estado</Th><Th className="text-right">Coste</Th></tr></thead>
                <tbody>
                  {run.childRuns.map((child) => (
                    <tr key={child.id}>
                      <Td><Link href={`/agentes/ejecuciones/${child.id}`} className="text-brand-700 hover:underline">{names.get(child.agentKey) ?? child.agentKey}</Link></Td>
                      <Td><RunStatusBadge status={child.status} /></Td>
                      <Td className="text-right"><CostValue costUsd={child.costUsd} costStatus={child.costStatus} /></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          ) : null}
          {run.usages.length > 0 ? (
            <Card title="Llamadas al proveedor">
              <Table>
                <thead><tr><Th>Intento</Th><Th>Resultado</Th><Th className="text-right">Tokens (entrada / salida)</Th><Th className="text-right">Latencia</Th><Th className="text-right">Coste</Th></tr></thead>
                <tbody>
                  {run.usages.map((u) => (
                    <tr key={u.id}>
                      <Td>{u.attempt}</Td>
                      <Td>{u.success ? "Correcto" : `Error ${u.errorCode ?? ""}`}</Td>
                      <Td className="text-right">{formatNumber(u.inputTokens)} / {formatNumber(u.outputTokens)}{u.tokensEstimated ? " (estimados)" : ""}</Td>
                      <Td className="text-right">{formatNumber(u.latencyMs)} ms</Td>
                      <Td className="text-right"><CostValue costUsd={u.costUsd} costStatus={u.costStatus} /></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          ) : null}
        </div>
        <Card title="Detalles">
          <DescriptionList
            items={[
              { term: "Inicio", value: formatDateTime(run.startedAt) },
              { term: "Duración", value: run.durationMs !== null ? `${formatNumber(run.durationMs)} ms` : "—" },
              { term: "Proveedor / modelo", value: `${run.provider} / ${run.model}` },
              { term: "Instrucciones", value: run.promptVersion ? `Versión ${run.promptVersion.version}` : "—" },
              { term: "Origen", value: run.triggeredByType === "USER" ? "Usuario" : run.triggeredByType === "AGENT" ? "Agente" : "Sistema" },
              { term: "Profundidad", value: String(run.depth) },
              ...(run.parentRunId ? [{ term: "Flujo", value: <Link href={`/agentes/ejecuciones/${run.parentRunId}`} className="text-brand-700 hover:underline">Ver ejecución padre</Link> }] : []),
              { term: "Tokens", value: `${formatNumber(run.inputTokens)} entrada / ${formatNumber(run.outputTokens)} salida` },
              { term: "Coste", value: <CostValue costUsd={run.costUsd} costStatus={run.costStatus} /> },
              { term: "Correlación", value: <code className="text-xs">{run.correlationId}</code> },
            ]}
          />
        </Card>
      </div>
    </>
  );
}
