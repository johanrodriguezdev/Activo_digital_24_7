import type { Metadata } from "next";
import { ActionForm, FormActions, FormSection, RadioCardsField, SelectField, SubmitButton, TextField } from "@/components/form";
import { Badge, Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { label } from "@/lib/labels";
import { listOfferOptions } from "@/server/modules/offers/service";
import { listProductOptions } from "@/server/modules/products/service";
import { PAGE_TEMPLATES } from "@/server/modules/sales-pages/templates";
import { param } from "@/server/pages";
import { requireTenant } from "@/server/tenancy";
import { createSalesPageAction } from "../actions";

export const metadata: Metadata = { title: "Nueva página" };

export default async function NewSalesPagePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const [products, offers] = await Promise.all([listProductOptions(tenant), listOfferOptions(tenant)]);
  const offerId = param(params, "oferta");
  const offer = offers.find((o) => o.id === offerId);
  const selected = PAGE_TEMPLATES.some((t) => t.key === param(params, "plantilla")) ? param(params, "plantilla") : "venta-pas";

  return (
    <>
      <PageHeader back={{ href: "/paginas", label: "Páginas de venta" }}
        title="Nueva página"
        description="Se crea en borrador a partir de una plantilla. El texto entre [corchetes] es una guía: la página no se publica mientras quede alguno. Las plantillas no traen cifras, testimonios ni garantías."
      />
      {products.length === 0 ? (
        <EmptyState title="Primero registra un producto" action={<LinkButton href="/productos/nuevo">Crear producto</LinkButton>} />
      ) : (
        <Card>
          <ActionForm action={createSalesPageAction} className="flex flex-col gap-6">
            <FormSection title="Plantilla" description="Las secciones con las que empieza la página. Podrás activarlas, ordenarlas y editarlas después. Las plantillas no traen cifras, testimonios ni garantías. En «Venta PAS», la prueba social y la urgencia empiezan desactivadas: actívalas solo con datos reales." columns={1}>
              <RadioCardsField
                hideLegend
                name="template"
                legend="Plantilla"
                className="sm:col-span-2"
                gridClassName="sm:grid-cols-2 lg:grid-cols-3"
                defaultValue={selected}
                // Upsell y downsell solo los crea «Crear embudo con IA», junto a su oferta complementaria.
                options={PAGE_TEMPLATES.filter((t) => t.kind !== "UPSELL" && t.kind !== "DOWNSELL").map((t) => ({
                  value: t.key,
                  title: <>{t.name} <span className="font-normal text-slate-500">· {label("salesPageKind", t.kind)}</span>{t.key === "venta-pas" ? <> <Badge tone="blue">Recomendada</Badge></> : null}</>,
                  description: t.description,
                  // Activas y, en otra línea, las que empiezan desactivadas (para no esconder prueba social ni urgencia).
                  meta: (
                    <>
                      <span className="block">{t.sections.filter((s) => s.enabled).map((s) => label("sectionType", s.type)).join(" · ")}</span>
                      {t.sections.some((s) => !s.enabled) ? <span className="block">Desactivadas: {t.sections.filter((s) => !s.enabled).map((s) => label("sectionType", s.type)).join(", ")}</span> : null}
                    </>
                  ),
                }))}
              />
            </FormSection>
            <FormSection title="Datos de la página" description="El título es interno; la dirección forma parte de la URL pública.">
              <TextField name="title" label="Título interno" required />
              <TextField name="slug" label="Dirección (slug)" required placeholder="curso-cafe" hint="Minúsculas, números y guiones. Será parte de la URL pública." />
              <SelectField name="productId" label="Producto" options={products.map((p) => ({ value: p.id, label: p.name }))} defaultValue={offer?.productId ?? ""} placeholder="Elige un producto" required />
              <SelectField
                name="offerId"
                label="Oferta"
                options={offers.map((o) => ({ value: o.id, label: `${o.name} · ${o.product.name}${o.currentVersionId ? "" : " (sin aprobar)"}` }))}
                defaultValue={offer?.id ?? ""}
                placeholder="Ninguna por ahora"
                hint="Obligatoria para publicar páginas de venta. Opcional en captación y gracias."
              />
            </FormSection>
            <FormActions hint="Se crea en borrador."><SubmitButton>Crear página</SubmitButton></FormActions>
          </ActionForm>
        </Card>
      )}
    </>
  );
}
