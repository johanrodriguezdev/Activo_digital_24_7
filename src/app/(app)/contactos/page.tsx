import type { Metadata } from "next";
import { Users } from "lucide-react";
import { EmptyState, LinkButton, OriginBadge, PageHeader, ResultCount, Table, TableLink, Td, Th } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { label } from "@/lib/labels";
import { listContacts } from "@/server/modules/crm/contacts";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";

export const metadata: Metadata = { title: "Contactos" };

export default async function ContactsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const filters = { q: param(params, "q"), origin: param(params, "origin") };
  const filtered = Boolean(filters.q || filters.origin);
  const contacts = await listContacts(tenant, filters);
  const canWrite = can(tenant, "data:write");

  return (
    <>
      <PageHeader icon={Users}
        title="Contactos"
        description="Personas con las que hay relación comercial. Los duplicados se detectan por email y teléfono; el contacto comercial requiere consentimiento registrado."
        actions={canWrite ? <LinkButton href="/contactos/nuevo">Nuevo contacto</LinkButton> : null}
      />
      <form className="filter-bar" role="search">
        <input type="search" name="q" defaultValue={filters.q} placeholder="Nombre, email, teléfono o empresa" aria-label="Buscar contactos" className="field-control max-w-full sm:w-72" />
        <button className="btn btn-secondary">Filtrar</button>
      </form>

      <ResultCount count={contacts.length} noun={["contacto", "contactos"]} filtered={filtered} clearHref="/contactos" />
      {contacts.length === 0 && filtered ? (
        <EmptyState icon={Users} title="Sin resultados" description="Ningún contacto coincide con la búsqueda o los filtros." action={<LinkButton href="/contactos" variant="secondary">Limpiar filtros</LinkButton>} />
      ) : contacts.length === 0 ? (
        <EmptyState icon={Users}
          title={filters.q || filters.origin ? "Sin resultados" : "Aún no hay contactos"}
          description="Registra contactos manualmente o desde conversaciones. No se importan datos de terceros sin consentimiento."
          action={canWrite ? <LinkButton href="/contactos/nuevo">Crear contacto</LinkButton> : null}
        />
      ) : (
        <Table>
          <thead>
            <tr><Th>Nombre</Th><Th>Empresa</Th><Th>Email / teléfono</Th><Th>Origen</Th><Th>Prospectos</Th><Th>Alta</Th></tr>
          </thead>
          <tbody>
            {contacts.map((c) => (
              <tr key={c.id}>
                <Td>
                  <TableLink href={`/contactos/${c.id}`}>{[c.firstName, c.lastName].filter(Boolean).join(" ")}</TableLink>
                  {c.dataOrigin !== "REAL" ? <span className="ml-2"><OriginBadge origin={c.dataOrigin} /></span> : null}
                </Td>
                <Td>{c.company?.name ?? <span className="text-slate-400">—</span>}</Td>
                <Td className="text-xs">
                  {c.email ? <p>{c.email}</p> : null}
                  {c.phone ? <p>{c.phone}</p> : null}
                </Td>
                <Td>{label("contactSource", c.source)}</Td>
                <Td>{c._count.leads}</Td>
                <Td>{formatDate(c.createdAt)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
