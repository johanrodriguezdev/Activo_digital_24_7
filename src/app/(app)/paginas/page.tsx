import type { Metadata } from "next";
import Link from "next/link";
import { PanelsTopLeft } from "lucide-react";
import { ActionForm, RowCheckbox, SelectAllCheckbox, SubmitButton } from "@/components/form";
import { EmptyState, LinkButton, PageHeader, ResultCount, SimulatedBadge, Table, TableLink, Td, Th } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { listSalesPages } from "@/server/modules/sales-pages/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { bulkSalesPagesAction } from "./actions";
import { SalesPageStatusBadge } from "./status-badge";

export const metadata: Metadata = { title: "Páginas" };

export default async function SalesPagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const filters = { q: param(params, "q"), status: param(params, "status") };
  const filtered = Boolean(filters.q || filters.status);
  const pages = await listSalesPages(tenant, filters);
  const canWrite = can(tenant, "data:write");

  const table = (
    <Table>
      <thead>
        <tr>
          {canWrite ? <Th className="w-10"><SelectAllCheckbox label="Marcar todas las páginas" /></Th> : null}
          <Th>Página</Th><Th>Estado</Th><Th hideBelow="md">Oferta</Th><Th hideBelow="lg">Dirección</Th><Th hideBelow="sm">Actualizada</Th>
          {canWrite ? <Th hideBelow="sm"><span className="sr-only">Acciones</span></Th> : null}
        </tr>
      </thead>
      <tbody>
        {pages.map((p) => (
          <tr key={p.id}>
            {canWrite ? <Td className="w-10"><RowCheckbox value={p.id} label={`Marcar «${p.title}»`} /></Td> : null}
            <Td>
              <TableLink href={`/paginas/${p.id}`}>{p.title}</TableLink>
              <span className="mt-0.5 block text-xs/5 text-slate-500">
                {label("salesPageKind", p.kind)} · {p.product.name}
                {p.funnel ? <> · Embudo: <Link href={`/embudos/${p.funnel.id}`} className="hover:text-brand-700 hover:underline">{p.funnel.name}</Link></> : null}
              </span>
            </Td>
            <Td><span className="flex flex-wrap gap-1"><SalesPageStatusBadge status={p.status} />{p.simulated ? <SimulatedBadge simulated /> : null}</span></Td>
            <Td hideBelow="md">{p.offer?.name ?? <span className="text-slate-500">Sin oferta</span>}</Td>
            <Td hideBelow="lg" className="font-mono text-xs">/{p.slug}</Td>
            <Td hideBelow="sm" className="whitespace-nowrap">{formatDate(p.updatedAt)}</Td>
            {canWrite ? (
              <Td hideBelow="sm">
                <span className="flex justify-end gap-1">
                  {p.status === "ARCHIVED" ? (
                    <SubmitButton variant="ghost" size="sm" name="intent" value={`restore:${p.id}`} pendingText="Restaurando…">Restaurar</SubmitButton>
                  ) : (
                    <SubmitButton variant="ghost" size="sm" name="intent" value={`archive:${p.id}`} pendingText="Archivando…"
                      confirm={`¿Archivar «${p.title}»?${p.status === "PUBLISHED" ? " Su dirección pública dejará de funcionar." : ""}`}>Archivar</SubmitButton>
                  )}
                  {p.status === "DRAFT" || p.status === "ARCHIVED" ? (
                    <SubmitButton variant="ghost" size="sm" destructive name="intent" value={`delete:${p.id}`} pendingText="Eliminando…"
                      confirm={`¿Eliminar «${p.title}» para siempre? Se borran sus secciones y sus datos de prueba. No se puede deshacer.`}>Eliminar</SubmitButton>
                  ) : null}
                </span>
              </Td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </Table>
  );

  return (
    <>
      <PageHeader icon={PanelsTopLeft}
        title="Páginas de venta"
        description="El precio y las condiciones salen de la versión aprobada de la oferta. Publicar requiere aprobación de un propietario o administrador."
        actions={canWrite ? <LinkButton href="/paginas/nueva">Nueva página</LinkButton> : null}
      />
      <form className="filter-bar" role="search">
        <input type="search" name="q" defaultValue={filters.q} placeholder="Buscar por título" aria-label="Buscar por título" className="field-control" />
        <select name="status" defaultValue={filters.status ?? ""} aria-label="Estado" className="field-control">
          <option value="">Sin archivar</option>
          {optionsOf("salesPageStatus").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button className="btn btn-secondary">Filtrar</button>
      </form>

      <ResultCount count={pages.length} noun={["página", "páginas"]} filtered={filtered} clearHref="/paginas" />
      {pages.length === 0 && filtered ? (
        <EmptyState icon={PanelsTopLeft} title="Sin resultados" description="Ninguna página coincide con la búsqueda o los filtros." action={<LinkButton href="/paginas" variant="secondary">Limpiar filtros</LinkButton>} />
      ) : pages.length === 0 ? (
        <EmptyState icon={PanelsTopLeft}
          title="No hay páginas de venta"
          description="Crea una página para un producto y vincúlala a una oferta aprobada."
          action={canWrite ? <LinkButton href="/paginas/nueva">Crear página</LinkButton> : null}
        />
      ) : canWrite ? (
        <ActionForm action={bulkSalesPagesAction}>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <span>Con las marcadas:</span>
            {filters.status === "ARCHIVED" ? (
              <SubmitButton variant="secondary" size="sm" name="intent" value="restore" pendingText="Restaurando…" confirm="¿Restaurar {n} páginas como borrador?" confirmOne="¿Restaurar 1 página como borrador?">Restaurar</SubmitButton>
            ) : (
              <SubmitButton variant="secondary" size="sm" name="intent" value="archive" pendingText="Archivando…" confirm="¿Archivar {n} páginas? Las publicadas dejarán de verse en su dirección pública." confirmOne="¿Archivar 1 página? Si está publicada, dejará de verse en su dirección pública.">Archivar</SubmitButton>
            )}
            <SubmitButton variant="secondary" destructive size="sm" name="intent" value="delete" pendingText="Eliminando…"
              confirm="¿Eliminar {n} páginas para siempre? No se puede deshacer. Se omiten las publicadas, las pendientes de aprobación y las que tienen visitas reales o campañas."
              confirmOne="¿Eliminar 1 página para siempre? No se puede deshacer. Se omite si está publicada, pendiente de aprobación o tiene visitas reales o campañas.">Eliminar</SubmitButton>
          </div>
          {table}
        </ActionForm>
      ) : (
        table
      )}
    </>
  );
}
