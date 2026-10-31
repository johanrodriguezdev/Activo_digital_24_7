import type { Metadata } from "next";
import { ActionForm, FormActions, SubmitButton } from "@/components/form";
import { Card, Notice, PageHeader } from "@/components/ui";
import { listOfferOptions } from "@/server/modules/offers/service";
import { listProductOptions } from "@/server/modules/products/service";
import { listSalesPages } from "@/server/modules/sales-pages/service";
import { param } from "@/server/pages";
import { assertCan } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { createCampaignAction } from "../actions";
import { CampaignFields } from "../campaign-fields";

export const metadata: Metadata = { title: "Nueva campaña" };

export default async function NewCampaignPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  assertCan(tenant, "data:write");
  const params = await searchParams;
  const [products, offers, pages] = await Promise.all([listProductOptions(tenant), listOfferOptions(tenant), listSalesPages(tenant)]);

  return (
    <>
      <PageHeader back={{ href: "/campanas", label: "Campañas" }} title="Nueva campaña" description="Se crea en borrador. Activarla solo indica que la estás ejecutando tú fuera de la aplicación." />
      <div className="mb-4">
        <Notice>La aplicación no se conecta a plataformas de anuncios ni gasta dinero. Registra lo que gastes en Gastos (categoría Publicidad) asignado a la campaña.</Notice>
      </div>
      <Card>
        <ActionForm action={createCampaignAction} className="flex flex-col gap-6">
          <CampaignFields
            products={products.map((p) => ({ value: p.id, label: p.name }))}
            offers={offers.map((o) => ({ value: o.id, label: `${o.name} · ${o.product.name}${o.currentVersionId ? "" : " (sin aprobar)"}` }))}
            pages={pages.map((p) => ({ value: p.id, label: `${p.title} (/${p.slug})` }))}
            defaults={{ offerId: param(params, "oferta") }}
            orgCurrency={tenant.organization.currency}
          />
          <FormActions hint="Se crea en borrador. No se publica ni se gasta nada."><SubmitButton>Crear campaña</SubmitButton></FormActions>
        </ActionForm>
      </Card>
    </>
  );
}
