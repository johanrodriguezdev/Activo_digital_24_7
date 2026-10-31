import { Plus, ShoppingBag } from "lucide-react";
import { Card, EmptyState, ICON_STROKE, LinkButton, Notice, OriginBadge, Stat, Table, TableLink, Td, Th } from "@/components/ui";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import type { listProductSales } from "@/server/modules/products/sales";
import { OrderStatusBadge } from "../../../pedidos/components";

type Sales = Awaited<ReturnType<typeof listProductSales>>;

const EMPTY_TEXT = {
  REAL: "Sin ventas reales de este producto.",
  TEST: "Sin pedidos de prueba de este producto.",
  DEMO: "Sin pedidos de demostración de este producto.",
} as const;

export function SalesTab({ sales, productId, canWrite }: { sales: Sales; productId: string; canWrite: boolean }) {
  const { origin } = sales;
  const simulated = origin !== "REAL";
  return (
    <Card title="Ventas de este producto" icon={ShoppingBag} description="Solo pedidos reales: las pruebas no se suman.">
      {simulated ? (
        <div className="mb-5">
          <Notice tone="yellow" title={origin === "TEST" ? "Datos de prueba" : "Datos de demostración"}>
            Estos pedidos no son ventas reales y no se suman a las reales.
          </Notice>
        </div>
      ) : null}
      {sales.lines.length === 0 ? (
        <EmptyState
          bare
          icon={ShoppingBag}
          title={EMPTY_TEXT[origin]}
          description={
            origin === "REAL"
              ? "Cuando alguien te pague, registra el pedido como confirmado: aparecerá aquí y completará el paso «Primera venta» de la ruta."
              : undefined
          }
          action={
            origin === "REAL" && canWrite ? (
              <LinkButton href={`/pedidos/nuevo?producto=${productId}`}>
                <Plus className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
                Registrar una venta
              </LinkButton>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Un par de cifras por moneda: nunca se mezclan monedas ni orígenes. */}
          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {sales.totals.map((t) => (
              <TotalPair key={t.currency} total={t} origin={origin} />
            ))}
          </div>
          <Table>
            <thead>
              <tr>
                <Th>Pedido</Th>
                <Th hideBelow="sm">Fecha</Th>
                <Th hideBelow="sm">Estado</Th>
                <Th className="text-right">Cantidad</Th>
                <Th className="text-right" hideBelow="md">Precio unitario</Th>
                <Th className="text-right">Total</Th>
              </tr>
            </thead>
            <tbody>
              {sales.lines.map((line) => (
                <tr key={line.id}>
                  <Td>
                    <span className="flex flex-wrap items-center gap-2">
                      <TableLink href={`/pedidos/${line.order.id}`}>{line.order.number}</TableLink>
                      {simulated ? <OriginBadge origin={line.order.dataOrigin} /> : null}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-2 text-xs/5 text-slate-500 sm:hidden">
                      {formatDate(line.order.orderedAt)}
                      <OrderStatusBadge status={line.order.status} />
                    </span>
                  </Td>
                  <Td hideBelow="sm">{formatDate(line.order.orderedAt)}</Td>
                  <Td hideBelow="sm"><OrderStatusBadge status={line.order.status} /></Td>
                  <Td className="text-right tabular-nums">{formatNumber(line.quantity)}</Td>
                  <Td className="text-right tabular-nums" hideBelow="md">{formatMoney(line.unitPrice, line.order.currency)}</Td>
                  <Td className="text-right font-medium text-slate-900 tabular-nums">{formatMoney(line.total, line.order.currency)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          {sales.limited ? <p className="mt-3 text-xs/5 text-slate-500">Mostrando las 50 más recientes.</p> : null}
        </>
      )}
    </Card>
  );
}

function TotalPair({ total, origin }: { total: Sales["totals"][number]; origin: Sales["origin"] }) {
  const badge = origin === "REAL" ? "" : ` (${origin === "TEST" ? "prueba" : "demostración"})`;
  return (
    <>
      <Stat label={`Unidades${badge}`} value={formatNumber(total.units)} hint="Sin pedidos cancelados" />
      <Stat label={`Ingresos (${total.currency})${badge}`} value={formatMoney(total.revenue, total.currency)} hint="Sin pedidos cancelados" />
    </>
  );
}
