import type { Metadata } from "next";
import { Tag } from "lucide-react";
import { Badge, EmptyState, LinkButton, PageHeader, ResultCount, Table, TableLink, Td, Th } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { listOffers } from "@/server/modules/offers/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { OfferStatusBadge } from "./status-badge";

export const metadata: Metadata = { title: "Ofertas" };

export default async function OffersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const filters = { q: param(params, "q"), status: param(params, "status") };
  const filtered = Boolean(filters.q || filters.status);
  const offers = await listOffers(tenant, filters);
  const canWrite = can(tenant, "data:write");

  return (
    <>
      <PageHeader icon={Tag}
        title="Ofertas"
        description="Cada cambio crea una versión. Solo la versión aprobada se usa en páginas de venta y campañas."
        actions={canWrite ? <LinkButton href="/ofertas/nueva">Nueva oferta</LinkButton> : null}
      />
      <form className="filter-bar" role="search">
        <input type="search" name="q" defaultValue={filters.q} placeholder="Buscar por nombre" aria-label="Buscar por nombre" className="field-control" />
        <select name="status" defaultValue={filters.status ?? ""} aria-label="Estado" className="field-control">
          <option value="">Sin archivar</option>
          {optionsOf("offerStatus").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button className="btn btn-secondary">Filtrar</button>
      </form>

      <ResultCount count={offers.length} noun={["oferta", "ofertas"]} filtered={filtered} clearHref="/ofertas" />
      {offers.length === 0 && filtered ? (
        <EmptyState icon={Tag} title="Sin resultados" description="Ninguna oferta coincide con la búsqueda o los filtros." action={<LinkButton href="/ofertas" variant="secondary">Limpiar filtros</LinkButton>} />
      ) : offers.length === 0 ? (
        <EmptyState icon={Tag}
          title="No hay ofertas"
          description="Crea una oferta a partir de un producto: propuesta de valor, segmento, precio y condiciones."
          action={canWrite ? <LinkButton href="/ofertas/nueva">Crear oferta</LinkButton> : null}
        />
      ) : (
        <Table>
          <thead>
            <tr><Th>Oferta</Th><Th>Estado</Th><Th hideBelow="md">Versión vigente</Th><Th hideBelow="sm" className="text-right">Precio vigente</Th><Th hideBelow="lg">Actualizada</Th></tr>
          </thead>
          <tbody>
            {offers.map((o) => {
              const latest = o.versions[0];
              const pending = latest && o.currentVersion && latest.versionNumber !== o.currentVersion.versionNumber;
              return (
                <tr key={o.id}>
                  <Td>
                    <TableLink href={`/ofertas/${o.id}`}>{o.name}</TableLink>
                    <span className="mt-0.5 block text-xs/5 text-slate-500">{o.product.name}</span>
                  </Td>
                  <Td><OfferStatusBadge status={o.status} /></Td>
                  <Td hideBelow="md">
                    {o.currentVersion ? `v${o.currentVersion.versionNumber}` : <span className="text-slate-500">Sin aprobar</span>}
                    {pending ? <> <Badge tone="yellow">Cambios en v{latest.versionNumber}</Badge></> : null}
                  </Td>
                  <Td hideBelow="sm" className="text-right tabular-nums">{o.currentVersion ? formatMoney(o.currentVersion.price, o.currentVersion.currency) : "—"}</Td>
                  <Td hideBelow="lg" className="whitespace-nowrap tabular-nums">{formatDate(o.updatedAt)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      <p className="mt-3 px-1 text-xs/5 text-slate-500">{label("offerStatus", "PENDING_APPROVAL")}: esperando decisión en Aprobaciones.</p>
    </>
  );
}
