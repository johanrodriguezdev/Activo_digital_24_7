import type { Metadata } from "next";
import { Filter } from "lucide-react";
import { ActionForm, RowCheckbox, SelectAllCheckbox, SubmitButton } from "@/components/form";
import { Badge, EmptyState, LinkButton, PageHeader, TabNav, Table, TableLink, Td, Th } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { label } from "@/lib/labels";
import { listFunnels } from "@/server/modules/funnels/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { bulkFunnelsAction } from "./actions";

export const metadata: Metadata = { title: "Embudos" };

export default async function FunnelsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const archived = param(params, "archivados") === "1";
  const funnels = await listFunnels(tenant, { archived });
  const canWrite = can(tenant, "data:write");

  const table = (
    <Table>
      <thead>
        <tr>
          {canWrite ? <Th className="w-10"><SelectAllCheckbox label="Marcar todos los embudos" /></Th> : null}
          <Th>Embudo</Th><Th hideBelow="md">Pasos</Th><Th>Publicadas</Th><Th hideBelow="sm">Actualizado</Th>
          {canWrite ? <Th hideBelow="sm"><span className="sr-only">Acciones</span></Th> : null}
        </tr>
      </thead>
      <tbody>
        {funnels.map((f) => {
          const published = f.pages.filter((p) => p.status === "PUBLISHED").length;
          return (
            <tr key={f.id}>
              {canWrite ? <Td className="w-10"><RowCheckbox value={f.id} label={`Marcar «${f.name}»`} /></Td> : null}
              <Td className="min-w-40">
                <TableLink href={`/embudos/${f.id}`}>{f.name}</TableLink>
                <span className="mt-0.5 block text-xs/5 text-slate-500">{f.product?.name ?? "Sin producto"}</span>
              </Td>
              <Td hideBelow="md">
                <span className="flex flex-wrap items-center gap-1 text-xs text-slate-600">
                  {f.pages.map((p, i) => (
                    <span key={p.id} className="flex items-center gap-1">
                      {i > 0 ? <span aria-hidden>→</span> : null}
                      {label("salesPageKind", p.kind)}
                    </span>
                  ))}
                  {f.pages.length === 0 ? "Sin pasos" : null}
                </span>
              </Td>
              <Td>
                <Badge dot tone={published === f.pages.length && published > 0 ? "green" : published > 0 ? "yellow" : "gray"}>{published} de {f.pages.length}</Badge>
              </Td>
              <Td hideBelow="sm" className="whitespace-nowrap tabular-nums">{formatDate(f.updatedAt)}</Td>
              {canWrite ? (
                <Td hideBelow="sm">
                  <span className="flex justify-end gap-1">
                    {archived ? (
                      <SubmitButton variant="ghost" size="sm" name="intent" value={`restore:${f.id}`} pendingText="Restaurando…">Restaurar</SubmitButton>
                    ) : (
                      <SubmitButton variant="ghost" size="sm" name="intent" value={`archive:${f.id}`} pendingText="Archivando…"
                        confirm={`¿Archivar «${f.name}»? Las páginas siguen publicadas, pero dejarán de enlazar al siguiente paso.`}>Archivar</SubmitButton>
                    )}
                    <SubmitButton variant="ghost" size="sm" destructive name="intent" value={`delete:${f.id}`} pendingText="Eliminando…"
                      confirm={`¿Eliminar «${f.name}» y sus ${f.pages.length} páginas para siempre? No se puede deshacer. Si alguna página está publicada o tiene visitas reales, no se borra nada.`}>Eliminar</SubmitButton>
                  </span>
                </Td>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </Table>
  );

  return (
    <>
      <PageHeader icon={Filter}
        title="Embudos"
        description="Secuencias de páginas: captación, venta y gracias. Cada página se publica con su propia aprobación; los botones «siguiente» y los formularios llevan al siguiente paso publicado."
        actions={canWrite ? <LinkButton href="/embudos/nuevo">Nuevo embudo</LinkButton> : null}
        tabs={
          <TabNav
            label="Vista de embudos"
            items={[
              { href: "/embudos", label: "Activos", current: !archived },
              { href: "/embudos?archivados=1", label: "Archivados", current: archived },
            ]}
          />
        }
      />
      {funnels.length === 0 ? (
        <EmptyState icon={Filter}
          title={archived ? "No hay embudos archivados" : "Aún no hay embudos"}
          description="Crea un embudo desde una plantilla: se generan sus páginas en borrador, listas para escribir y publicar."
          action={canWrite && !archived ? <LinkButton href="/embudos/nuevo">Crear embudo</LinkButton> : null}
        />
      ) : canWrite ? (
        <ActionForm action={bulkFunnelsAction}>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <span>Con los marcados:</span>
            {archived ? (
              <SubmitButton variant="secondary" size="sm" name="intent" value="restore" pendingText="Restaurando…" confirm="¿Restaurar {n} embudos?" confirmOne="¿Restaurar 1 embudo?">Restaurar</SubmitButton>
            ) : (
              <SubmitButton variant="secondary" size="sm" name="intent" value="archive" pendingText="Archivando…" confirm="¿Archivar {n} embudos? Sus páginas siguen publicadas, pero dejarán de enlazar al siguiente paso." confirmOne="¿Archivar 1 embudo? Sus páginas siguen publicadas, pero dejarán de enlazar al siguiente paso.">Archivar</SubmitButton>
            )}
            <SubmitButton variant="secondary" destructive size="sm" name="intent" value="delete" pendingText="Eliminando…"
              confirm="¿Eliminar {n} embudos y todas sus páginas para siempre? No se puede deshacer. Se omiten los que tienen páginas publicadas, pendientes o con visitas reales."
              confirmOne="¿Eliminar 1 embudo y todas sus páginas para siempre? No se puede deshacer. Se omite si tiene páginas publicadas, pendientes o con visitas reales.">Eliminar</SubmitButton>
          </div>
          {table}
        </ActionForm>
      ) : (
        table
      )}
    </>
  );
}
