import type { Metadata } from "next";
import { Truck } from "lucide-react";
import { EmptyState, ExternalLink, LinkButton, PageHeader, ResultCount, Table, TableLink, Td, Th, buttonClass, urlHost } from "@/components/ui";
import { formatCountry, formatLeadTime } from "@/lib/format";
import { listSuppliers } from "@/server/modules/suppliers/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";

export const metadata: Metadata = { title: "Proveedores" };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const q = param(params, "q");
  const suppliers = await listSuppliers(tenant, { q });
  const canWrite = can(tenant, "data:write");
  const filtered = Boolean(q);

  return (
    <>
      <PageHeader
        icon={Truck}
        title="Proveedores"
        description="A quién compras o encargas tus productos."
        actions={canWrite ? <LinkButton href="/proveedores/nuevo">Nuevo proveedor</LinkButton> : null}
      />
      <form className="filter-bar" role="search">
        <input type="search" name="q" defaultValue={q} placeholder="Buscar por nombre" aria-label="Buscar por nombre" className="field-control" />
        <button className="btn btn-secondary">Buscar</button>
      </form>

      <ResultCount count={suppliers.length} noun={["proveedor", "proveedores"]} filtered={filtered} clearHref="/proveedores" />
      {suppliers.length === 0 && filtered ? (
        <EmptyState icon={Truck} title="Sin resultados" description="Ningún proveedor coincide con la búsqueda." action={<LinkButton href="/proveedores" variant="secondary">Limpiar filtros</LinkButton>} />
      ) : suppliers.length === 0 ? (
        <EmptyState
          icon={Truck}
          title="Aún no hay proveedores"
          description="Registra a quién compras para enlazarlo con tus productos y ver plazos y enlaces en un solo sitio."
          action={canWrite ? <LinkButton href="/proveedores/nuevo">Nuevo proveedor</LinkButton> : null}
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Proveedor</Th>
              <Th hideBelow="sm">País</Th>
              <Th hideBelow="md">Plazo habitual</Th>
              <Th className="text-right">Productos</Th>
              <Th hideBelow="md"><span className="sr-only">Web</span></Th>
            </tr>
          </thead>
          <tbody>
            {suppliers.map((supplier) => {
              const host = supplier.website ? urlHost(supplier.website) : null;
              return (
                <tr key={supplier.id}>
                  <Td className="min-w-40">
                    <TableLink href={`/proveedores/${supplier.id}`}>{supplier.name}</TableLink>
                    {host ? <span className="mt-0.5 block text-xs/5 text-slate-500">{host}</span> : null}
                  </Td>
                  <Td hideBelow="sm">{formatCountry(supplier.country)}</Td>
                  <Td hideBelow="md" className="tabular-nums">{formatLeadTime(supplier.defaultLeadTimeMinDays, supplier.defaultLeadTimeMaxDays)}</Td>
                  <Td className="text-right tabular-nums">{supplier.productCount}</Td>
                  <Td hideBelow="md" className="text-right">
                    {supplier.website && host ? (
                      <ExternalLink href={supplier.website} iconOnly label={`Web de ${supplier.name}`} className={buttonClass("ghost", "w-10 px-0 sm:w-8", "sm")} />
                    ) : null}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </>
  );
}
