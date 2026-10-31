import type { Metadata } from "next";
import { BadgeDollarSign, ExternalLink, Settings } from "lucide-react";
import { ActionForm, SelectField, SubmitButton, TextField } from "@/components/form";
import { Badge, Card, EmptyState, ICON_STROKE, Notice, PageHeader, Table, Td, Th } from "@/components/ui";
import { formatDate, toDateInput } from "@/lib/format";
import { selectProvider } from "@/server/ai/registry";
import { listModelPricing, paidProviders, PRICING_REVIEW_DAYS } from "@/server/modules/admin/pricing";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { deletePricingAction, savePricingAction } from "../actions";
import { AdminTabs } from "../admin-tabs";

export const metadata: Metadata = { title: "Tarifas de IA" };

export default async function PricingPage() {
  const tenant = await requireTenant();
  const { rows, today } = await listModelPricing(tenant);
  const manage = can(tenant, "settings:manage");
  const selection = selectProvider();

  return (
    <>
      <PageHeader tabs={<AdminTabs />} icon={Settings} title="Tarifas de IA" description="Precio por millón de tokens de cada modelo de pago. Se usan para calcular el coste de cada ejecución y aplicar los límites de presupuesto." />
      <div className="mb-4">
        <Notice tone="yellow" title="Copia las tarifas de la página oficial del proveedor">
          La aplicación no incluye tarifas por defecto ni las inventa. Sin tarifa registrada, los agentes con proveedores de pago no se ejecutan y el coste queda como «desconocido».
          Indica la fecha en que comprobaste el precio y la URL de la fuente.
        </Notice>
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          {rows.length === 0 ? (
            <EmptyState
              icon={BadgeDollarSign}
              title="Sin tarifas"
              description={selection.provider === "mock" || selection.provider === "ollama"
                ? "El proveedor actual no tiene coste por token."
                : `Registra la tarifa de ${selection.provider}/${selection.model} para poder usar los agentes.`}
            />
          ) : (
            <Table>
              <thead><tr><Th>Modelo</Th><Th className="text-right">Entrada (USD/M)</Th><Th className="text-right">Salida (USD/M)</Th><Th hideBelow="md">Comprobada</Th>{manage ? <Th><span className="sr-only">Acciones</span></Th> : null}</tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <Td>
                      <p className="font-medium text-slate-900"><code className="font-mono text-[13px]">{r.model}</code></p>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs/5 text-slate-500">
                        {r.provider}
                        {r.provider === selection.provider && r.model === selection.model ? <Badge tone="green" dot>En uso</Badge> : null}
                        {r.needsReview ? <span className="md:hidden"><Badge tone="yellow">Revisar</Badge></span> : null}
                      </span>
                    </Td>
                    <Td className="text-right tabular-nums">{r.inputPerMillionUsd.toString()}</Td>
                    <Td className="text-right tabular-nums">{r.outputPerMillionUsd.toString()}</Td>
                    <Td hideBelow="md" className="text-xs/5">
                      <p className="text-slate-700 tabular-nums">{formatDate(r.verifiedAt)}</p>
                      {r.needsReview ? <Badge tone="yellow">Revisar (más de {PRICING_REVIEW_DAYS} días)</Badge> : null}
                      {r.sourceUrl ? (
                        <p><a href={r.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">Fuente<ExternalLink aria-hidden className="size-3" strokeWidth={ICON_STROKE} /></a></p>
                      ) : <p className="text-slate-500">Sin fuente</p>}
                    </Td>
                    {manage ? (
                      <Td>
                        <ActionForm action={deletePricingAction.bind(null, r.id)} confirmMessage="¿Eliminar la tarifa? Los agentes con este modelo quedarán bloqueados hasta registrar otra.">
                          <SubmitButton variant="ghost" size="sm" destructive>Eliminar</SubmitButton>
                        </ActionForm>
                      </Td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
        {manage ? (
          <Card icon={BadgeDollarSign} title="Registrar o actualizar tarifa" description="Si el modelo ya tiene tarifa, se actualiza.">
            <ActionForm action={savePricingAction} className="flex flex-col gap-3">
              <SelectField
                name="provider"
                label="Proveedor"
                defaultValue={paidProviders.includes(selection.provider) ? selection.provider : paidProviders[0]}
                options={paidProviders.map((p) => ({ value: p, label: p }))}
              />
              <TextField name="model" label="Modelo" defaultValue={paidProviders.includes(selection.provider) ? selection.model : ""} maxLength={100} hint="Identificador exacto que usa la API." required />
              <div className="grid grid-cols-2 gap-3">
                <TextField name="inputPerMillionUsd" label="Entrada (USD/M)" inputMode="decimal" required />
                <TextField name="outputPerMillionUsd" label="Salida (USD/M)" inputMode="decimal" required />
              </div>
              <TextField name="verifiedAt" label="Fecha de comprobación" type="date" defaultValue={toDateInput(today)} required />
              <TextField name="sourceUrl" label="URL de la fuente" type="url" placeholder="https://…" maxLength={2000} />
              <div className="flex justify-end"><SubmitButton>Guardar tarifa</SubmitButton></div>
            </ActionForm>
          </Card>
        ) : null}
      </div>
    </>
  );
}
