import type { Metadata } from "next";
import { ShoppingBag } from "lucide-react";
import { EmptyState, LinkButton, Notice, PageHeader, ResultCount, Table, TableLink, Td, Th } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { listOrders } from "@/server/modules/finance/orders";
import { param, periodFromParams } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { OrderStatusBadge, PeriodInputs } from "./components";

export const metadata: Metadata = { title: "Pedidos" };

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const period = await periodFromParams(tenant, params);
  const filters = { q: param(params, "q"), status: param(params, "status"), origin: param(params, "origin"), from: period.from, to: period.to };
  const orders = await listOrders(tenant, filters);
  const canWrite = can(tenant, "data:write");
  const showingNonReal = filters.origin && filters.origin !== "REAL";
  const filtered = Boolean(filters.q || filters.status || period.from || period.to);

  return (
    <>
      <PageHeader icon={ShoppingBag}
        title="Pedidos"
        description="Ventas registradas a mano, con sus pagos y devoluciones. Los importes se muestran en la moneda de cada pedido, sin conversión."
        actions={canWrite ? <LinkButton href="/pedidos/nuevo">Nuevo pedido</LinkButton> : null}
      />
      {showingNonReal ? (
        <div className="mb-4"><Notice tone="yellow">Mostrando pedidos de tipo «{label("dataOrigin", filters.origin!)}»: no son ventas reales.</Notice></div>
      ) : null}

      <form className="filter-bar" role="search">
        <input type="search" name="q" defaultValue={filters.q} placeholder="Número o cliente" aria-label="Buscar pedidos" className="field-control" />
        <select name="status" defaultValue={filters.status ?? ""} aria-label="Estado" className="field-control">
          <option value="">Todos los estados</option>
          {optionsOf("orderStatus").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
                <PeriodInputs fromYmd={period.fromYmd} toYmd={period.toYmd} />
        <button className="btn btn-secondary">Filtrar</button>
      </form>

      <ResultCount count={orders.length} noun={["pedido", "pedidos"]} filtered={filtered} clearHref="/pedidos" limit={300} />
      {orders.length === 0 && filtered ? (
        <EmptyState icon={ShoppingBag} title="Sin resultados" description="Ningún pedido coincide con la búsqueda, los filtros o el periodo." action={<LinkButton href="/pedidos" variant="secondary">Limpiar filtros</LinkButton>} />
      ) : orders.length === 0 ? (
        <EmptyState icon={ShoppingBag}
          title="Aún no hay pedidos"
          description="Registra cada venta con sus líneas; los pagos y devoluciones se añaden desde el pedido."
          action={canWrite ? <LinkButton href="/pedidos/nuevo">Registrar pedido</LinkButton> : null}
        />
      ) : (
        <Table>
          <thead>
            <tr><Th>Pedido</Th><Th hideBelow="sm">Estado</Th><Th className="text-right">Total</Th><Th hideBelow="md" className="text-right">Cobrado</Th><Th hideBelow="lg" className="text-right">Margen de contribución</Th><Th hideBelow="sm">Fecha</Th></tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <Td>
                  <TableLink href={`/pedidos/${o.id}`}>{o.number}</TableLink>
                  <span className="mt-0.5 block text-xs/5 text-slate-500">{o.contact ? [o.contact.firstName, o.contact.lastName].filter(Boolean).join(" ") : "Sin contacto"}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-xs/5 text-slate-500 sm:hidden">
                    <OrderStatusBadge status={o.status} />
                    <span className="tabular-nums">{formatDate(o.orderedAt)}</span>
                  </span>
                </Td>
                <Td hideBelow="sm"><OrderStatusBadge status={o.status} /></Td>
                <Td className="text-right tabular-nums">{formatMoney(o.totals.total, o.currency)}</Td>
                <Td hideBelow="md" className="text-right tabular-nums">
                  {formatMoney(o.totals.netCollected, o.currency)}
                  {o.status !== "CANCELLED" && o.totals.balanceDue.greaterThan(0) ? <span className="mt-0.5 block text-xs/5 text-amber-700">Pendiente {formatMoney(o.totals.balanceDue, o.currency)}</span> : null}
                </Td>
                <Td hideBelow="lg" className={`text-right tabular-nums ${o.totals.contribution.isNegative() ? "text-red-700" : ""}`}>{o.status === "CANCELLED" ? <span className="text-slate-400">—</span> : formatMoney(o.totals.contribution, o.currency)}</Td>
                <Td hideBelow="sm" className="whitespace-nowrap tabular-nums">{formatDate(o.orderedAt)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
