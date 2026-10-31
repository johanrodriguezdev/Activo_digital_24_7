import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm, Disclosure, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { Badge, Card, DescriptionList, PageHeader, Table, Td, Th } from "@/components/ui";
import { formatDateTime, formatNumber } from "@/lib/format";
import { FLOWS } from "@/server/modules/agents/coordinator";
import { SAFETY_RULES } from "@/server/modules/agents/guards";
import { isModelAgentKey, listAgentSummaries } from "@/server/modules/agents/registry";
import { MAX_AGENT_DEPTH } from "@/server/modules/agents/runner";
import { codePromptVersion, listPromptVersions } from "@/server/modules/agents/service";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { activatePromptVersionAction, createPromptVersionAction, importCodePromptVersionAction } from "../actions";

export const metadata: Metadata = { title: "Agente" };

export default async function AgentPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const agent = listAgentSummaries().find((a) => a.key === key);
  if (!agent) notFound();
  const tenant = await requireTenant();
  const canManage = can(tenant, "settings:manage");
  const versions = isModelAgentKey(key) ? await listPromptVersions(tenant, key) : [];
  const active = versions.find((v) => v.isActive);
  const code = codePromptVersion(key, versions);

  return (
    <>
      <PageHeader back={{ href: "/agentes", label: "Agentes IA" }} title={agent.name} description={agent.purpose} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          {agent.key === "task-coordinator" ? (
            <Card title="Flujos disponibles">
              <p className="mb-3 text-sm text-slate-600">
                El coordinador solo ejecuta estos flujos fijos. Cada paso es un agente de profundidad {MAX_AGENT_DEPTH} que no puede lanzar otros agentes, y el flujo se detiene en el primer paso que falle o supere un límite.
              </p>
              <ul className="flex flex-col gap-3">
                {Object.values(FLOWS).map((flow) => (
                  <li key={flow.key} className="rounded-md border border-slate-200 p-3">
                    <p className="font-medium">{flow.name}</p>
                    <p className="text-sm text-slate-600">{flow.description}</p>
                    <p className="mt-1 text-xs text-slate-500">Pasos: {flow.steps.map((s) => s.agent).join(" → ")}</p>
                  </li>
                ))}
              </ul>
            </Card>
          ) : (
            <>
              <Card title={active ? `Instrucciones activas (versión ${active.version})` : "Instrucciones"}>
                <pre className="whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-sm text-slate-800">{active?.systemPrompt}</pre>
                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer text-slate-600">Reglas de seguridad añadidas siempre (no editables)</summary>
                  <pre className="mt-2 whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-xs text-slate-700">{SAFETY_RULES}</pre>
                </details>
              </Card>
              {code && !code.imported && versions.length > 0 ? (
                <Card title={`Hay instrucciones nuevas (v${code.version} del código)`}>
                  <p className="text-sm text-slate-600">
                    Tu organización usa una versión anterior. La del código incluye mejoras recientes; puedes copiarla como versión nueva, revisarla y activarla. Copiarla no cambia la versión activa.
                  </p>
                  <details className="mt-2 text-sm"><summary className="cursor-pointer text-slate-600">Ver texto</summary><pre className="mt-2 whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-xs">{code.systemPrompt}</pre></details>
                  {canManage ? (
                    <ActionForm action={importCodePromptVersionAction.bind(null, agent.key)} className="mt-3">
                      <SubmitButton variant="secondary" pendingText="Copiando…">Copiar como versión nueva</SubmitButton>
                    </ActionForm>
                  ) : null}
                </Card>
              ) : null}
              <Card title="Versiones">
                <Table>
                  <thead><tr><Th>Versión</Th><Th>Notas</Th><Th>Creada</Th><Th /></tr></thead>
                  <tbody>
                    {versions.map((v) => (
                      <tr key={v.id}>
                        <Td>v{v.version} {v.isActive ? <Badge tone="green">Activa</Badge> : null}</Td>
                        <Td className="max-w-md">
                          <p className="text-sm">{v.notes ?? "—"}</p>
                          <details><summary className="cursor-pointer text-xs text-slate-500">Ver texto</summary><pre className="whitespace-pre-wrap text-xs">{v.systemPrompt}</pre></details>
                        </Td>
                        <Td>{formatDateTime(v.createdAt)}</Td>
                        <Td>
                          {canManage && !v.isActive ? (
                            <ActionForm action={activatePromptVersionAction.bind(null, v.id, agent.key)} confirmMessage={`¿Activar la versión ${v.version}? Las próximas ejecuciones la usarán.`}>
                              <SubmitButton variant="secondary" pendingText="…">Activar</SubmitButton>
                            </ActionForm>
                          ) : null}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </Card>
              {canManage ? (
                <Card title="Nueva versión de instrucciones" description="Parte de las instrucciones activas. La versión nueva no se activa sola.">
                  <Disclosure summary="Editar en una versión nueva">
                    <ActionForm action={createPromptVersionAction.bind(null, agent.key)} className="flex flex-col gap-3">
                      <TextAreaField name="systemPrompt" label="Instrucciones" rows={10} defaultValue={active?.systemPrompt} required hint="Las reglas de seguridad se añaden automáticamente y no pueden eliminarse desde aquí." />
                      <TextField name="notes" label="Motivo del cambio" />
                      <div className="flex justify-end"><SubmitButton>Crear versión</SubmitButton></div>
                    </ActionForm>
                  </Disclosure>
                </Card>
              ) : null}
            </>
          )}
        </div>
        <Card title="Definición">
          <DescriptionList
            items={[
              { term: "Identificador", value: <code>{agent.key}</code> },
              { term: "Acciones que puede alimentar", value: agent.allowedActions.join(", ") },
              { term: "Revisión humana", value: agent.requiresApproval ? "Obligatoria antes de usar la salida" : "No requerida (salida interna)" },
              ...(agent.limits
                ? [
                    { term: "Tokens de salida máx.", value: formatNumber(agent.limits.maxOutputTokens) },
                    { term: "Tiempo máximo", value: `${agent.limits.timeoutMs / 1000} s` },
                    { term: "Intentos máximos", value: String(agent.limits.maxAttempts) },
                  ]
                : []),
              { term: "Presupuesto", value: "Coste máximo por ejecución y mensual de la organización (Administración)." },
            ]}
          />
        </Card>
      </div>
    </>
  );
}
