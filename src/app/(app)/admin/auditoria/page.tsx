import type { Metadata } from "next";
import { ArrowRight, Settings } from "lucide-react";
import { Badge, EmptyState, ICON_STROKE, LinkButton, Notice, PageHeader, Table, Td, Th } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { auditEntityTypes, listAuditLogs } from "@/server/modules/admin/audit-log";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { AdminTabs } from "../admin-tabs";

export const metadata: Metadata = { title: "Auditoría" };

const RISK_TONE = { 1: "gray", 2: "yellow", 3: "red" } as const;

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  if (!can(tenant, "audit:read")) {
    return (
      <>
        <PageHeader tabs={<AdminTabs />} icon={Settings} title="Auditoría" />
        <Notice>Solo propietarios y administradores pueden consultar el registro de auditoría.</Notice>
      </>
    );
  }
  const query = await searchParams;
  const filters = {
    action: param(query, "accion"),
    entityType: param(query, "entidad"),
    actorType: param(query, "actor"),
    minRisk: param(query, "riesgo"),
    before: param(query, "antes"),
  };
  const [{ entries, users, nextCursor }, entityTypes] = await Promise.all([listAuditLogs(tenant, filters), auditEntityTypes(tenant)]);
  const nextParams = new URLSearchParams();
  for (const [key, value] of [["accion", filters.action], ["entidad", filters.entityType], ["actor", filters.actorType], ["riesgo", filters.minRisk]] as const) {
    if (value) nextParams.set(key, value);
  }
  if (nextCursor) nextParams.set("antes", nextCursor);

  return (
    <>
      <PageHeader tabs={<AdminTabs />} icon={Settings} title="Auditoría" description="Registro inmutable de las acciones de personas, agentes y procesos del sistema en esta organización." />
      <form className="filter-bar">
        <input name="accion" defaultValue={filters.action ?? ""} placeholder="Acción (p. ej. member.)" aria-label="Acción" maxLength={60} className="field-control" />
        <select name="entidad" defaultValue={filters.entityType ?? ""} aria-label="Entidad" className="field-control">
          <option value="">Todas las entidades</option>
          {entityTypes.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select name="actor" defaultValue={filters.actorType ?? ""} aria-label="Actor" className="field-control">
          <option value="">Todos los actores</option>
          {optionsOf("actorType").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select name="riesgo" defaultValue={filters.minRisk ?? ""} aria-label="Riesgo mínimo" className="field-control">
          <option value="">Cualquier riesgo</option>
          <option value="2">Riesgo 2 o más</option>
          <option value="3">Solo riesgo 3</option>
        </select>
        <button className="btn btn-secondary">Filtrar</button>
      </form>
      {entries.length === 0 ? (
        <EmptyState title="Sin registros" description="No hay eventos que coincidan con los filtros." />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Acción</Th>
              <Th hideBelow="md">Actor</Th>
              <Th hideBelow="lg">Entidad</Th>
              <Th hideBelow="sm">Riesgo</Th>
              <Th hideBelow="sm">Detalle</Th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => {
              const actor = [label("actorType", e.actorType), e.actorUserId ? users.get(e.actorUserId) ?? "Usuario eliminado" : null].filter(Boolean).join(" · ");
              const detail = e.metadata ? JSON.stringify(e.metadata, null, 2) : null;
              return (
                <tr key={e.id}>
                  <Td className="min-w-40">
                    <code className="font-mono text-[13px]/5 text-slate-900">{e.action}</code>
                    <span className="mt-0.5 block text-xs/5 whitespace-nowrap text-slate-500 tabular-nums">{formatDateTime(e.createdAt)}</span>
                    <span className="mt-0.5 block text-xs/5 text-slate-500 md:hidden">{actor}</span>
                    {e.riskLevel && e.riskLevel >= 2 ? <span className="mt-1 flex sm:hidden"><Badge tone={RISK_TONE[e.riskLevel as 1 | 2 | 3] ?? "gray"}>Riesgo {e.riskLevel}</Badge></span> : null}
                  </Td>
                  <Td hideBelow="md" className="text-xs/5 whitespace-nowrap text-slate-700">{actor}</Td>
                  <Td hideBelow="lg" className="text-xs/5">
                    <p className="text-slate-700">{e.entityType}</p>
                    {e.entityId ? <p className="max-w-40 truncate font-mono text-[11px] text-slate-400" title={e.entityId}>{e.entityId}</p> : null}
                  </Td>
                  <Td hideBelow="sm">{e.riskLevel ? <Badge tone={RISK_TONE[e.riskLevel as 1 | 2 | 3] ?? "gray"}>Riesgo {e.riskLevel}</Badge> : <span className="text-slate-400">—</span>}</Td>
                  <Td hideBelow="sm" className="w-full max-w-md text-xs/5">
                    {detail ? (
                      <details className="group">
                        <summary className="cursor-pointer list-none text-slate-500 hover:text-brand-700 [&::-webkit-details-marker]:hidden">
                          <span className="font-medium text-brand-700 group-open:hidden">Ver detalle</span>
                          <span className="hidden font-medium text-brand-700 group-open:inline">Ocultar</span>
                          <span className="ml-1.5 text-slate-400">· {Object.keys(e.metadata as object).length} campos</span>
                        </summary>
                        <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-slate-50 p-3 font-mono text-[11px]/4 whitespace-pre-wrap break-all text-slate-700 ring-1 ring-slate-200">{detail.slice(0, 4000)}</pre>
                      </details>
                    ) : <span className="text-slate-400">—</span>}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {filters.before || nextCursor ? (
        <div className="mt-4 flex justify-end gap-2">
          {filters.before ? <LinkButton href="/admin/auditoria" variant="ghost" size="sm">Volver a los más recientes</LinkButton> : null}
          {nextCursor ? <LinkButton href={`/admin/auditoria?${nextParams.toString()}`} variant="secondary" size="sm">Más antiguos<ArrowRight aria-hidden className="size-3.5" strokeWidth={ICON_STROKE} /></LinkButton> : null}
        </div>
      ) : null}
    </>
  );
}
