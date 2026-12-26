import type { Metadata } from "next";
import { Cpu, Settings, ShieldCheck } from "lucide-react";
import { Badge, Card, Notice, PageHeader, Table, Td, Th } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { label } from "@/lib/labels";
import { integrationStatus } from "@/server/integrations/catalog";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { AdminTabs } from "../admin-tabs";

export const metadata: Metadata = { title: "Integraciones" };

export default async function IntegrationsPage() {
  const tenant = await requireTenant();
  if (!can(tenant, "settings:manage")) {
    return (
      <>
        <PageHeader tabs={<AdminTabs />} icon={Settings} title="Integraciones" />
        <Notice>Solo propietarios y administradores pueden ver el estado de las integraciones.</Notice>
      </>
    );
  }
  const { selection, ai, entries } = await integrationStatus(tenant);

  return (
    <>
      <PageHeader tabs={<AdminTabs />} icon={Settings} title="Integraciones" description="Servicios externos y su estado. Las claves se configuran en variables de entorno del servidor; aquí solo se indica si existen, nunca su valor." />
      <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card icon={Cpu} title="Proveedor de IA">
          <p className="mb-4 text-sm text-slate-700">
            Proveedor global: <strong className="font-medium text-slate-900">{selection.provider === "mock" ? "Simulado" : `${selection.provider} / ${selection.model}`}</strong>
            {selection.requested !== selection.provider ? <> (configurado: {selection.requested})</> : null}
          </p>
          {selection.fallbackReason ? <div className="mb-3"><Notice tone="yellow">Se usa el proveedor simulado. Motivo: {selection.fallbackReason}</Notice></div> : null}
          <ul className="divide-y divide-slate-100 rounded-xl text-sm ring-1 ring-slate-200">
            {ai.map((a) => (
              <li key={a.provider} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="min-w-0"><span className="font-medium text-slate-900">{a.provider}</span> <code className="font-mono text-xs break-all text-slate-500">{a.variable}</code></span>
                <Badge dot tone={a.present ? "green" : "gray"}>{a.present ? "Definida" : "No definida"}</Badge>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs/5 text-pretty text-slate-500">Este es el proveedor global de .env. Las rutas de Modelos de IA tienen prioridad sobre él. Ver docs/AI_PROVIDERS.md.</p>
        </Card>
        <Card icon={ShieldCheck} title="Qué hace y qué no hace esta versión">
          <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-pretty text-slate-700 marker:text-brand-300">
            <li>No envía emails ni mensajes de WhatsApp: los seguimientos y respuestas se preparan como borradores.</li>
            <li>No cobra ni crea enlaces de pago: los pedidos se registran a mano.</li>
            <li>No gasta en publicidad: el presupuesto de campaña es solo informativo.</li>
            <li>Los contratos de cada integración están definidos en <code>src/server/integrations/types.ts</code>.</li>
          </ul>
        </Card>
      </div>
      <Table>
        <thead><tr><Th>Integración</Th><Th hideBelow="md">Para qué</Th><Th hideBelow="lg">Contrato</Th><Th>Estado</Th></tr></thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.kind}>
              <Td>
                <p className="font-medium text-slate-900">{label("integrationKind", e.kind)}</p>
                <span className="mt-0.5 block text-xs/5 text-pretty text-slate-500 md:hidden">{e.purpose}</span>
              </Td>
              <Td hideBelow="md" className="text-sm text-pretty text-slate-600">{e.purpose}</Td>
              <Td hideBelow="lg"><code className="font-mono text-xs text-slate-500">{e.contract}</code></Td>
              <Td>
                {e.rows.length ? e.rows.map((r) => (
                  <div key={r.id} className="text-xs">
                    <Badge tone={r.status === "CONFIGURED" ? "green" : r.status === "ERROR" ? "red" : "gray"}>{r.provider}: {label("integrationStatus", r.status)}</Badge>
                    {r.lastCheckedAt ? <p className="text-slate-500">Comprobada {formatDateTime(r.lastCheckedAt)}</p> : null}
                    {r.lastError ? <p className="text-red-700">{r.lastError}</p> : null}
                  </div>
                )) : <Badge tone={e.implemented ? "blue" : "gray"}>{!e.implemented ? "No disponible aún" : e.kind === "AI" ? "Ver arriba" : "Disponible"}</Badge>}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}
