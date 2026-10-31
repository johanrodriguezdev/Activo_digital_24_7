import type { Metadata } from "next";
import { ActionForm, FormActions, FormSection, RepeatableRows, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { Card, Notice, PageHeader } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { listCampaignOptions } from "@/server/modules/campaigns/service";
import { contactName, listContactOptions } from "@/server/modules/crm/contacts";
import { listOpenLeadOptions } from "@/server/modules/crm/leads";
import { orderItemOptions } from "@/server/modules/finance/orders";
import { param, periodFromParams } from "@/server/pages";
import { assertCan } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { createOrderAction } from "../actions";

export const metadata: Metadata = { title: "Nuevo pedido" };

const ROWS = 5;

export default async function NewOrderPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  assertCan(tenant, "data:write");
  const params = await searchParams;
  const [{ products, offers }, contacts, leads, campaigns, org] = await Promise.all([
    orderItemOptions(tenant),
    listContactOptions(tenant),
    listOpenLeadOptions(tenant),
    listCampaignOptions(tenant),
    periodFromParams(tenant, {}),
  ]);
  const productOptions = products.map((p) => ({ value: p.id, label: `${p.name} · ${formatMoney(p.price, p.currency)}` }));
  const offerOptions = offers.map((o) => ({ value: o.id, label: `${o.name} (${o.product.name}) · ${o.currentVersion ? formatMoney(o.currentVersion.price, o.currentVersion.currency) : "—"}` }));

  return (
    <>
      <PageHeader back={{ href: "/pedidos", label: "Pedidos" }} title="Nuevo pedido" />
      <div className="mb-4">
        <Notice>
          Registra solo ventas que hayan ocurrido. Si eliges una oferta aprobada o un producto y dejas el precio vacío, se usa su precio;
          el coste unitario se copia del producto (coste + otros costes por unidad). Moneda por defecto: {org.currency}. No se convierten monedas.
        </Notice>
      </div>
      <Card>
        <ActionForm action={createOrderAction} className="flex flex-col gap-6">
          <FormSection title="Cliente" description="A quién se vendió, cuándo y de qué campaña vino.">
            <SelectField name="contactId" label="Contacto" defaultValue={param(params, "contacto") ?? null} placeholder="Sin contacto" options={contacts.map((c) => ({ value: c.id, label: contactName(c) + (c.email ? ` · ${c.email}` : "") }))} />
            <SelectField name="leadId" label="Prospecto" defaultValue={param(params, "prospecto") ?? null} placeholder="Sin prospecto" hint="Si eliges un prospecto se usa su contacto. Marcarlo como ganado se hace en su ficha." options={leads.map((l) => ({ value: l.id, label: `${l.title} · ${contactName(l.contact)}` }))} />
            <SelectField name="campaignId" label="Campaña de origen" defaultValue={param(params, "campana") ?? null} placeholder="Sin campaña" hint="Atribuye la venta a una campaña (para su retorno)." options={campaigns.map((c) => ({ value: c.id, label: c.name }))} />
            <TextField name="orderedAt" label="Fecha del pedido" type="date" hint="Vacío = hoy." />
            <TextField name="currency" label="Moneda" placeholder={org.currency} maxLength={3} />
          </FormSection>

          <FormSection title="Líneas" description="Elige una oferta aprobada o un producto. Las líneas vacías se ignoran." columns={1}>
            <RepeatableRows prefix="items" addLabel="Añadir línea">
              {Array.from({ length: ROWS }, (_, i) => (
                <div key={i} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2 lg:grid-cols-6">
                  <SelectField name={`items.${i}.offerId`} label={`${i + 1}. Oferta aprobada`} placeholder="—" options={offerOptions} className="lg:col-span-2" />
                  <SelectField name={`items.${i}.productId`} label="o producto" placeholder="—" options={productOptions} defaultValue={i === 0 ? (param(params, "producto") ?? null) : null} className="lg:col-span-2" />
                  <TextField name={`items.${i}.quantity`} label="Cantidad" type="number" min={1} defaultValue={1} />
                  <TextField name={`items.${i}.unitPrice`} label="Precio unitario" inputMode="decimal" placeholder="Del catálogo" />
                  <TextField name={`items.${i}.description`} label="Descripción" placeholder="Vacío = nombre del producto" className="lg:col-span-4" />
                  <TextField name={`items.${i}.unitCost`} label="Coste unitario" inputMode="decimal" placeholder="Del producto" className="lg:col-span-2" />
                </div>
              ))}
            </RepeatableRows>
          </FormSection>

          <FormSection title="Descuento y costes" description="Costes reales del pedido para que el margen sea fiable." columns={3}>
            <TextField name="discountTotal" label="Descuento total" inputMode="decimal" placeholder="0" hint="Se resta de lo facturado." />
            <TextField name="shippingCost" label="Envío (coste)" inputMode="decimal" placeholder="0" />
            <TextField name="paymentProcessingFee" label="Comisión de pago" inputMode="decimal" placeholder="0" />
            <TextField name="commission" label="Comisiones de venta" inputMode="decimal" placeholder="0" />
            <TextField name="otherCosts" label="Otros costes" inputMode="decimal" placeholder="0" />
            <TextAreaField name="notes" label="Notas" className="sm:col-span-3" />
          </FormSection>
          <FormActions hint="Registra solo ventas que hayan ocurrido.">
            <SubmitButton>Registrar pedido</SubmitButton>
          </FormActions>
        </ActionForm>
      </Card>
    </>
  );
}
