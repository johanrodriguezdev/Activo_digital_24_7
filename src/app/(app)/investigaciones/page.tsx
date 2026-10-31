import type { Metadata } from "next";
import { FlaskConical } from "lucide-react";
import { Badge, EmptyState, LinkButton, PageHeader, ResultCount, Table, TableLink, Td, Th } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { listResearches } from "@/server/modules/research/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";

export const metadata: Metadata = { title: "Investigaciones" };

function ResearchStatus({ status }: { status: string }) {
  return <Badge dot tone={status === "COMPLETED" ? "green" : status === "IN_PROGRESS" ? "blue" : "gray"}>{label("researchStatus", status)}</Badge>;
}

export default async function ResearchesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const filters = { q: param(params, "q"), status: param(params, "status") };
  const filtered = Boolean(filters.q || filters.status);
  const researches = await listResearches(tenant, filters);
  const canWrite = can(tenant, "data:write");

  return (
    <>
      <PageHeader icon={FlaskConical}
        title="Investigaciones de mercado"
        description="Fuentes con fecha, hallazgos clasificados como hecho, inferencia o hipótesis, competidores y experimentos de validación."
        actions={canWrite ? <LinkButton href="/investigaciones/nuevo">Nueva investigación</LinkButton> : null}
      />
      <form className="filter-bar" role="search">
        <input type="search" name="q" defaultValue={filters.q} placeholder="Buscar por título" aria-label="Buscar por título" className="field-control" />
        <select name="status" defaultValue={filters.status ?? ""} aria-label="Estado" className="field-control">
          <option value="">Sin archivar</option>
          {optionsOf("researchStatus").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button className="btn btn-secondary">Filtrar</button>
      </form>

      <ResultCount count={researches.length} noun={["investigación", "investigaciones"]} filtered={filtered} clearHref="/investigaciones" />
      {researches.length === 0 && filtered ? (
        <EmptyState icon={FlaskConical} title="Sin resultados" description="Ninguna investigación coincide con la búsqueda o los filtros." action={<LinkButton href="/investigaciones" variant="secondary">Limpiar filtros</LinkButton>} />
      ) : researches.length === 0 ? (
        <EmptyState icon={FlaskConical}
          title="No hay investigaciones"
          description="Empieza registrando un nicho, el perfil del cliente y las fuentes que hayas consultado."
          action={canWrite ? <LinkButton href="/investigaciones/nuevo">Crear investigación</LinkButton> : null}
        />
      ) : (
        <Table>
          <thead>
            <tr><Th>Investigación</Th><Th hideBelow="sm">Estado</Th><Th hideBelow="md" className="text-right">Fuentes</Th><Th hideBelow="md" className="text-right">Hallazgos</Th><Th hideBelow="lg" className="text-right">Experimentos</Th><Th hideBelow="sm">Actualizada</Th></tr>
          </thead>
          <tbody>
            {researches.map((r) => (
              <tr key={r.id}>
                <Td>
                  <TableLink href={`/investigaciones/${r.id}`}>{r.title}</TableLink>
                  <span className="mt-0.5 block text-xs/5 text-slate-500">{r.niche}{r.product ? ` · ${r.product.name}` : ""}</span>
                  {/* En móvil el estado y el recuento van bajo el título. */}
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-xs/5 text-slate-500 sm:hidden">
                    <ResearchStatus status={r.status} />
                    <span className="tabular-nums">{r._count.sources} fuentes · {r._count.findings} hallazgos</span>
                  </span>
                </Td>
                <Td hideBelow="sm"><ResearchStatus status={r.status} /></Td>
                <Td hideBelow="md" className="text-right tabular-nums">{r._count.sources}</Td>
                <Td hideBelow="md" className="text-right tabular-nums">{r._count.findings}</Td>
                <Td hideBelow="lg" className="text-right tabular-nums">{r._count.experiments}</Td>
                <Td hideBelow="sm" className="whitespace-nowrap tabular-nums">{formatDate(r.updatedAt)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
