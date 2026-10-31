import type { Metadata } from "next";
import { ActionForm, FormActions, FormSection, SelectField, SubmitButton, TextField } from "@/components/form";
import { Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { listProductOptions } from "@/server/modules/products/service";
import { listResearches } from "@/server/modules/research/service";
import { param } from "@/server/pages";
import { requireTenant } from "@/server/tenancy";
import { createOfferAction } from "../actions";
import { OfferVersionFields } from "../version-fields";

export const metadata: Metadata = { title: "Nueva oferta" };

export default async function NewOfferPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const [products, researches] = await Promise.all([listProductOptions(tenant), listResearches(tenant)]);
  const productId = param(params, "producto");
  const product = products.find((p) => p.id === productId);

  return (
    <>
      <PageHeader back={{ href: "/ofertas", label: "Ofertas" }} title="Nueva oferta" description="La primera versión se crea en borrador. Para usarla en páginas o campañas debe aprobarla un propietario o administrador." />
      {products.length === 0 ? (
        <EmptyState title="Primero registra un producto" description="Una oferta siempre se basa en un producto con precio y costes reales." action={<LinkButton href="/productos/nuevo">Crear producto</LinkButton>} />
      ) : (
        <Card>
          <ActionForm action={createOfferAction} className="flex flex-col gap-6">
            <FormSection title="Oferta" description="El nombre interno no se muestra a los clientes.">
              <TextField name="name" label="Nombre interno" required className="sm:col-span-2" />
              <SelectField name="productId" label="Producto" options={products.map((p) => ({ value: p.id, label: p.name }))} defaultValue={product?.id ?? ""} placeholder="Elige un producto" required />
              <SelectField name="researchId" label="Investigación de origen" options={researches.map((r) => ({ value: r.id, label: r.title }))} placeholder="Ninguna" hint="Sus hallazgos alimentan al estratega IA." />
            </FormSection>
            <OfferVersionFields defaults={product ? { price: product.price, currency: product.currency } : undefined} defaultCurrency={tenant.organization.currency} />
            <FormActions hint="Se crea en borrador; después podrás pedir su aprobación.">
              <SubmitButton>Crear oferta</SubmitButton>
            </FormActions>
          </ActionForm>
        </Card>
      )}
    </>
  );
}
