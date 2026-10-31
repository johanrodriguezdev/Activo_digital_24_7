import type { Metadata } from "next";
import Link from "next/link";
import { ChartColumn, CreditCard, Flag, Package, Receipt, Undo2, UserRound, Wallet } from "lucide-react";
import { ActionForm, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { Card, DescriptionList, Notice, OriginBadge, PageHeader, RouteSteps, Stat, Table, Td, Th } from "@/components/ui";
import { formatDate, formatDateTime, formatMoney, formatPercent } from "@/lib/format";
import { label } from "@/lib/labels";
import { ratio } from "@/lib/money";
import { contactName } from "@/server/modules/crm/contacts";
import { getOrder } from "@/server/modules/finance/orders";
import { orNotFound } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { LeadStageBadge } from "../../contactos/crm-components";
import { addPaymentAction, addRefundAction, changeOrderStatusAction, setPaymentStatusAction, updateOrderCostsAction } from "../actions";
import { OrderStatusBadge, PaymentStatusBadge } from "../components";

export const metadata: Metadata = { title: "Pedido" };

const NEXT_STATUS: Record<string, { status: string; label: string; confirm?: string }[]> = {
  PENDING: [{ status: "CONFIRMED", label: "Confirmar pedido" }, { status: "FULFILLED", label: "Marcar entregado" }, { status: "CANCELLED", label: "Cancelar pedido", confirm: "¿Cancelar el pedido? No se puede deshacer." }],
  CONFIRMED: [{ status: "FULFILLED", label: "Marcar entregado" }, { status: "CANCELLED", label: "Cancelar pedido", confirm: "¿Cancelar el pedido? No se puede deshacer." }],
  FULFILLED: [{ status: "CANCELLED", label: "Cancelar pedido", confirm: "¿Cancelar el pedido? No se puede deshacer." }],
  CANCELLED: [],
};

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const tenant = await requireTenant();
  const { id } = await params;
  const order = await orNotFound(getOrder(tenant, id));
  const canWrite = can(tenant, "data:write");
  const t = order.totals;
  const money = (v: Parameters<typeof formatMoney>[0]) => formatMoney(v, order.currency);
  const cancelled = order.status === "CANCELLED";
  const paid = t.total.greaterThan(0) && t.balanceDue.lessThanOrEqualTo(0);
  const route = [
    { key: "registrado", title: "Registrado", meta: formatDate(order.orderedAt), done: true },
    { key: "confirmado", title: "Confirmado", meta: "Acordado con el cliente", done: order.status === "CONFIRMED" || order.status === "FULFILLED" },
    { key: "cobrado", title: "Cobrado", meta: paid ? "Pagado por completo" : `Falta ${money(t.balanceDue)}`, done: paid },
    { key: "entregado", title: "Entregado", meta: "Pedido completado", done: order.status === "FULFILLED" },
  ];
  const nextStep = route.findIndex((step) => !step.done);

  return (
    <>
      <PageHeader back={{ href: "/pedidos", label: "Pedidos" }}
        title={`Pedido ${order.number}`}
        description={`Registrado ${formatDate(order.orderedAt)} · ${order.currency}`}
        actions={<span className="flex flex-wrap items-center gap-2">{order.dataOrigin !== "REAL" ? <OriginBadge origin={order.dataOrigin} /> : null}<OrderStatusBadge status={order.status} /></span>}
      />
      {cancelled ? (
        <div className="mb-4"><Notice tone="yellow">Pedido cancelado: no cuenta en ingresos ni costes.</Notice></div>
      ) : (
        <section className="surface mb-6 p-5">
          <h2 className="mb-4 text-[15px]/6 font-medium text-slate-900">Ruta del pedido</h2>
          <RouteSteps label="Pasos del pedido" steps={route.map((step, i) => ({ ...step, current: i === nextStep }))} />
        </section>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total facturado" icon={Receipt} value={money(t.total)} hint={t.discount.isZero() ? undefined : `Descuento de ${money(t.discount)}`} />
        <Stat label="Cobrado" icon={Wallet} value={money(t.netCollected)} hint={t.pendingPayments.isZero() ? undefined : `${money(t.pendingPayments)} pendiente de confirmar`} />
        <Stat label="Pendiente de cobro" value={cancelled ? "—" : money(t.balanceDue)} tone={!cancelled && t.balanceDue.greaterThan(0) ? "warning" : "default"} />
        <Stat
          label="Margen de contribución"
          icon={ChartColumn}
          value={money(t.contribution)}
          hint={formatPercent(ratio(t.contribution, t.netRevenue))}
          tone={t.contribution.isNegative() ? "danger" : "default"}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-4 xl:col-span-2">
          <Card icon={Package} title="Líneas" description={`${order.items.length} ${order.items.length === 1 ? "línea" : "líneas"}. El coste es por unidad.`}>
            <Table>
              <thead><tr><Th>Descripción</Th><Th hideBelow="sm" className="text-right">Cant.</Th><Th hideBelow="sm" className="text-right">Precio</Th><Th hideBelow="md" className="text-right">Coste</Th><Th className="text-right">Importe</Th></tr></thead>
              <tbody>
                {order.items.map((i) => (
                  <tr key={i.id}>
                    <Td className="min-w-40">
                      <span className="font-medium text-slate-900">{i.description}</span>
                      {i.product || i.offer ? (
                        <span className="mt-0.5 block text-xs/5 text-slate-500">
                          {i.product ? <Link href={`/productos/${i.product.id}`} className="hover:text-brand-700 hover:underline">{i.product.name}</Link> : null}
                          {i.offer ? <>{i.product ? " · " : null}<Link href={`/ofertas/${i.offer.id}`} className="hover:text-brand-700 hover:underline">{i.offer.name}</Link></> : null}
                        </span>
                      ) : null}
                      <span className="mt-0.5 block text-xs/5 text-slate-500 tabular-nums sm:hidden">{i.quantity} × {money(i.unitPrice)}</span>
                    </Td>
                    <Td hideBelow="sm" className="text-right tabular-nums">{i.quantity}</Td>
                    <Td hideBelow="sm" className="text-right tabular-nums">{money(i.unitPrice)}</Td>
                    <Td hideBelow="md" className="text-right text-slate-500 tabular-nums">{money(i.unitCost)}</Td>
                    <Td className="text-right font-medium text-slate-900 tabular-nums">{money(i.unitPrice.times(i.quantity))}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>

          <Card icon={CreditCard} title="Pagos" description="Solo los pagos confirmados cuentan como cobrado.">
            {order.payments.length === 0 ? <p className="text-sm text-slate-500">Sin pagos registrados.</p> : (
              <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
                {order.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium text-slate-900 tabular-nums">{money(p.amount)}</span>
                      <PaymentStatusBadge status={p.status} />
                      <span className="text-xs/5 text-slate-500">{[p.method, p.providerRef, p.confirmedAt ? `confirmado ${formatDateTime(p.confirmedAt)}` : `registrado ${formatDateTime(p.createdAt)}`].filter(Boolean).join(" · ")}</span>
                    </span>
                    {canWrite && p.status === "PENDING" ? (
                      <span className="flex gap-2">
                        <ActionForm action={setPaymentStatusAction.bind(null, order.id, p.id, "CONFIRMED")}><SubmitButton variant="secondary" size="sm">Confirmar</SubmitButton></ActionForm>
                        <ActionForm action={setPaymentStatusAction.bind(null, order.id, p.id, "FAILED")}><SubmitButton variant="ghost" size="sm" destructive>Fallido</SubmitButton></ActionForm>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {canWrite && !cancelled && t.balanceDue.greaterThan(t.pendingPayments) ? (
              <div className="mt-4">
                <ActionForm action={addPaymentAction.bind(null, order.id)} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <TextField name="amount" label="Importe" inputMode="decimal" placeholder={t.balanceDue.minus(t.pendingPayments).toFixed(2)} required />
                  <SelectField name="status" label="Estado" defaultValue="CONFIRMED" options={[{ value: "CONFIRMED", label: "Confirmado (recibido)" }, { value: "PENDING", label: "Pendiente" }]} />
                  <TextField name="method" label="Método" placeholder="Transferencia, efectivo…" />
                  <TextField name="providerRef" label="Referencia" />
                  <div className="flex justify-end sm:col-span-2 lg:col-span-4"><SubmitButton variant={order.payments.length === 0 ? "primary" : "secondary"}>Registrar pago</SubmitButton></div>
                </ActionForm>
              </div>
            ) : null}
          </Card>

          <Card icon={Undo2} title="Devoluciones">
            {order.refunds.length === 0 ? <p className="text-sm text-slate-500">Sin devoluciones.</p> : (
              <ul className="divide-y divide-slate-100">
                {order.refunds.map((r) => (
                  <li key={r.id} className="py-2.5 text-sm"><span className="font-medium text-slate-900 tabular-nums">{money(r.amount)}</span> <span className="text-xs/5 text-slate-500">· {formatDate(r.refundedAt)}</span><p className="mt-0.5 text-pretty whitespace-pre-wrap text-slate-700">{r.reason}</p></li>
                ))}
              </ul>
            )}
            {canWrite && t.netCollected.greaterThan(0) ? (
              <details className="disclosure mt-4">
                <summary>Registrar una devolución</summary>
                <ActionForm action={addRefundAction.bind(null, order.id)} className="grid grid-cols-1 gap-3 sm:grid-cols-2" confirmMessage="¿Registrar la devolución? Queda en el registro de auditoría.">
                  <TextField name="amount" label="Importe devuelto" inputMode="decimal" placeholder={t.netCollected.toFixed(2)} required hint={`Máximo ${money(t.netCollected)} (cobrado sin devolver).`} />
                  <TextField name="refundedAt" label="Fecha" type="date" hint="Vacío = hoy." />
                  <TextAreaField name="reason" label="Motivo" required className="sm:col-span-2" />
                  <div className="flex justify-end sm:col-span-2"><SubmitButton variant="secondary">Registrar devolución</SubmitButton></div>
                </ActionForm>
              </details>
            ) : null}
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          <Card icon={Receipt} title="Resumen">
            <DescriptionList
              items={[
                { term: "Subtotal", value: money(t.subtotal) },
                { term: "Descuento", value: t.discount.isZero() ? "—" : `− ${money(t.discount)}` },
                { term: "Total facturado", value: <span className="font-medium text-slate-900">{money(t.total)}</span> },
                { term: "Pagos confirmados", value: money(t.confirmedPayments) },
                { term: "Pagos pendientes", value: t.pendingPayments.isZero() ? "—" : money(t.pendingPayments) },
                { term: "Devoluciones", value: t.refunded.isZero() ? "—" : `− ${money(t.refunded)}` },
                { term: "Pendiente de cobro", value: cancelled ? "—" : money(t.balanceDue) },
              ]}
            />
          </Card>
          <Card icon={ChartColumn} title="Rentabilidad del pedido">
            <DescriptionList
              items={[
                { term: "Ingreso neto", value: money(t.netRevenue) },
                { term: "Coste de producto", value: money(t.productCost) },
                { term: "Costes variables totales", value: money(t.variableCosts) },
                { term: "Margen de contribución", value: <span className={t.contribution.isNegative() ? "text-red-700" : ""}>{money(t.contribution)} ({formatPercent(ratio(t.contribution, t.netRevenue))})</span> },
              ]}
            />
            <p className="mt-3 text-xs/5 text-pretty text-slate-500">Antes de publicidad y gastos fijos. Los costes son los registrados; si faltan, el margen sale sobreestimado.</p>
          </Card>
          <Card icon={UserRound} title="Cliente">
            <DescriptionList
              items={[
                { term: "Contacto", value: order.contact ? <Link href={`/contactos/${order.contact.id}`} className="text-brand-700 hover:underline">{contactName(order.contact)}</Link> : "—" },
                { term: "Prospecto", value: order.lead ? <span className="flex flex-wrap items-center gap-2"><Link href={`/prospectos/${order.lead.id}`} className="text-brand-700 hover:underline">{order.lead.title}</Link><LeadStageBadge stage={order.lead.stage} /></span> : "—" },
                { term: "Campaña", value: order.campaign?.name ?? "—" },
                { term: "Notas", value: order.notes ? <span className="whitespace-pre-wrap">{order.notes}</span> : "—" },
              ]}
            />
          </Card>
          {canWrite && NEXT_STATUS[order.status]!.length ? (
            <Card icon={Flag} title="Estado" description={`Ahora: ${label("orderStatus", order.status)}.`}>
              <div className="flex flex-wrap gap-2">
                {NEXT_STATUS[order.status]!.map((s, i) => (
                  <ActionForm key={s.status} action={changeOrderStatusAction.bind(null, order.id, s.status)} confirmMessage={s.confirm}>
                    <SubmitButton variant={i === 0 && s.status !== "CANCELLED" ? "primary" : "secondary"} destructive={s.status === "CANCELLED"}>{s.label}</SubmitButton>
                  </ActionForm>
                ))}
              </div>
              <p className="mt-3 text-xs/5 text-pretty text-slate-500">Para cancelar un pedido cobrado, registra antes la devolución.</p>
            </Card>
          ) : null}
          {canWrite && !cancelled ? (
            <Card icon={Wallet} title="Costes del pedido" description="Envío, comisiones y otros costes que reducen el margen.">
              <ActionForm action={updateOrderCostsAction.bind(null, order.id)} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <TextField name="shippingCost" label="Envío" inputMode="decimal" defaultValue={order.shippingCost.toFixed(2)} />
                <TextField name="paymentProcessingFee" label="Comisión de pago" inputMode="decimal" defaultValue={order.paymentProcessingFee.toFixed(2)} />
                <TextField name="commission" label="Comisiones de venta" inputMode="decimal" defaultValue={order.commission.toFixed(2)} />
                <TextField name="otherCosts" label="Otros costes" inputMode="decimal" defaultValue={order.otherCosts.toFixed(2)} />
                <TextAreaField name="notes" label="Notas" defaultValue={order.notes} className="sm:col-span-2" />
                <div className="flex justify-end sm:col-span-2"><SubmitButton variant="secondary">Guardar costes</SubmitButton></div>
              </ActionForm>
              <p className="mt-3 text-xs/5 text-pretty text-slate-500">Las líneas y el descuento no se editan: si hay un error, cancela el pedido y regístralo de nuevo.</p>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
