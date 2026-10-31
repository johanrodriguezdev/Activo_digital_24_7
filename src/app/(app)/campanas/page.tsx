import type { Metadata } from "next";
import { Megaphone } from "lucide-react";
import { ActionForm, RowCheckbox, SelectAllCheckbox, SubmitButton } from "@/components/form";
import { EmptyState, LinkButton, PageHeader, ResultCount, Table, TableLink, Td, Th } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { listCampaigns } from "@/server/modules/campaigns/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { bulkCampaignsAction } from "./actions";
import { CampaignStatusBadge } from "./campaign-fields";

export const metadata: Metadata = { title: "Campañas" };

const ARCHIVE_CONFIRM = "Dejará de aparecer en la lista y en los selectores de pedidos y gastos. Podrás restaurarla como borrador.";

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const filters = { q: param(params, "q"), status: param(params, "status") };
  const filtered = Boolean(filters.q || filters.status);
  const campaigns = await listCampaigns(tenant, filters);
  const canWrite = can(tenant, "data:write");

  const table = (
    <Table>
      <thead>
        <tr>
          {canWrite ? <Th className="w-10"><SelectAllCheckbox label="Marcar todas las campañas" /></Th> : null}
          <Th>Campaña</Th>
          <Th hideBelow="sm">Canal</Th>
          <Th>Estado</Th>
          <Th hideBelow="md" className="text-right">Presupuesto previsto</Th>
          <Th hideBelow="lg" className="text-right">Variantes</Th>
          <Th hideBelow="lg" className="text-right">Pedidos</Th>
          <Th hideBelow="md">Fechas</Th>
          {canWrite ? <Th hideBelow="sm"><span className="sr-only">Acciones</span></Th> : null}
        </tr>
      </thead>
      <tbody>
        {campaigns.map((c) => (
          <tr key={c.id}>
            {canWrite ? <Td className="w-10"><RowCheckbox value={c.id} label={`Marcar «${c.name}»`} /></Td> : null}
            <Td>
              <TableLink href={`/campanas/${c.id}`}>{c.name}</TableLink>
              {c.product ? <span className="mt-0.5 block text-xs/5 text-slate-500">{c.product.name}</span> : null}
            </Td>
            <Td hideBelow="sm">{label("campaignChannel", c.channel)}</Td>
            <Td><CampaignStatusBadge status={c.status} /></Td>
            <Td hideBelow="md" className="text-right tabular-nums">{c.budget ? formatMoney(c.budget, c.currency) : "—"}</Td>
            <Td hideBelow="lg" className="text-right tabular-nums">{c._count.variants}</Td>
            <Td hideBelow="lg" className="text-right tabular-nums">{c._count.orders}</Td>
            <Td hideBelow="md" className="whitespace-nowrap">{c.startAt || c.endAt ? `${formatDate(c.startAt)} – ${formatDate(c.endAt)}` : "—"}</Td>
            {canWrite ? (
              <Td hideBelow="sm">
                {/* Activas y pausadas: sin acciones aquí; la ficha explica que antes hay que terminarlas. */}
                <span className="flex justify-end gap-1">
                  {c.status === "ARCHIVED" ? (
                    <SubmitButton variant="ghost" size="sm" name="intent" value={`restore:${c.id}`} pendingText="Restaurando…" title={`Restaurar «${c.name}»`}
                      confirm={`¿Restaurar «${c.name}» como borrador?`}>Restaurar</SubmitButton>
                  ) : c.status === "DRAFT" || c.status === "COMPLETED" ? (
                    <SubmitButton variant="ghost" size="sm" name="intent" value={`archive:${c.id}`} pendingText="Archivando…" title={`Archivar «${c.name}»`}
                      confirm={`¿Archivar «${c.name}»? ${ARCHIVE_CONFIRM}`}>Archivar</SubmitButton>
                  ) : null}
                  {c.status === "DRAFT" || c.status === "ARCHIVED" ? (
                    <SubmitButton variant="ghost" size="sm" destructive name="intent" value={`delete:${c.id}`} pendingText="Eliminando…" title={`Eliminar «${c.name}»`}
                      confirm={`¿Eliminar «${c.name}» para siempre? Se borran sus variantes y sus datos de prueba. No se puede deshacer.`}>Eliminar</SubmitButton>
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
      <PageHeader icon={Megaphone}
        title="Campañas"
        description="Planifica campañas, prepara variantes de contenido y genera enlaces con UTM. La aplicación no publica anuncios ni gasta presupuesto."
        actions={canWrite ? <LinkButton href="/campanas/nueva">Nueva campaña</LinkButton> : null}
      />
      <form className="filter-bar" role="search">
        <input type="search" name="q" defaultValue={filters.q} placeholder="Buscar por nombre" aria-label="Buscar campañas" className="field-control" />
        <select name="status" defaultValue={filters.status ?? ""} aria-label="Estado" className="field-control">
          <option value="">Sin archivar</option>
          {optionsOf("campaignStatus").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button className="btn btn-secondary">Filtrar</button>
      </form>
      <ResultCount count={campaigns.length} noun={["campaña", "campañas"]} filtered={filtered} clearHref="/campanas" />
      {campaigns.length === 0 && filtered ? (
        <EmptyState icon={Megaphone} title="Sin resultados" description="Ninguna campaña coincide con la búsqueda o los filtros." action={<LinkButton href="/campanas" variant="secondary">Limpiar filtros</LinkButton>} />
      ) : campaigns.length === 0 ? (
        <EmptyState icon={Megaphone}
          title="Aún no hay campañas"
          description="Una campaña agrupa variantes de contenido, su enlace con UTM y los pedidos y gastos atribuidos."
          action={canWrite ? <LinkButton href="/campanas/nueva">Crear campaña</LinkButton> : null}
        />
      ) : canWrite ? (
        <ActionForm action={bulkCampaignsAction}>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <span>Con las marcadas:</span>
            {filters.status === "ARCHIVED" ? (
              <SubmitButton variant="secondary" size="sm" name="intent" value="restore" pendingText="Restaurando…"
                confirm="¿Restaurar {n} campañas como borrador?" confirmOne="¿Restaurar 1 campaña como borrador?">Restaurar</SubmitButton>
            ) : (
              <SubmitButton variant="secondary" size="sm" name="intent" value="archive" pendingText="Archivando…"
                confirm="¿Archivar {n} campañas? Se omiten las activas y las pausadas: márcalas como terminadas antes de archivarlas."
                confirmOne="¿Archivar 1 campaña? Si está activa o pausada se omite: márcala como terminada antes de archivarla.">Archivar</SubmitButton>
            )}
            <SubmitButton variant="secondary" destructive size="sm" name="intent" value="delete" pendingText="Eliminando…"
              confirm="¿Eliminar {n} campañas para siempre? No se puede deshacer. Se omiten las activas, pausadas o terminadas y las que tienen pedidos, gastos, visitas reales o resultados registrados."
              confirmOne="¿Eliminar 1 campaña para siempre? No se puede deshacer. Se omite si está activa, pausada o terminada, o si tiene pedidos, gastos, visitas reales o resultados registrados.">Eliminar</SubmitButton>
          </div>
          {table}
        </ActionForm>
      ) : (
        table
      )}
    </>
  );
}
