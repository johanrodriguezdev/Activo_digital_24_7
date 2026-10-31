import type { Metadata } from "next";
import { ActionForm, CheckboxField, SelectField, SubmitButton, TextField } from "@/components/form";
import { Card, Notice, PageHeader } from "@/components/ui";
import { label } from "@/lib/labels";
import { utmSlug } from "@/server/modules/campaigns/service";
import { getFunnel } from "@/server/modules/funnels/service";
import { listOfferOptions } from "@/server/modules/offers/service";
import { listProductOptions } from "@/server/modules/products/service";
import { orNotFound, param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { cloneFunnelAction } from "../../actions";

export const metadata: Metadata = { title: "Duplicar embudo" };

export default async function CloneFunnelPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const funnel = await orNotFound(getFunnel(tenant, id));
  const [products, offers] = await Promise.all([listProductOptions(tenant), listOfferOptions(tenant)]);
  const product = products.find((p) => p.id === param(query, "producto")) ?? products.find((p) => p.id === funnel.product?.id) ?? products[0];
  const canRunAi = can(tenant, "ai:run");

  if (!product) {
    return (
      <>
        <PageHeader back={{ href: `/embudos/${funnel.id}`, label: funnel.name }} title={`Duplicar «${funnel.name}»`} />
        <Notice tone="yellow" title="No hay productos">Registra un producto antes de duplicar el embudo.</Notice>
      </>
    );
  }

  const otherProduct = product.id !== funnel.product?.id;
  const productOffers = offers.filter((o) => o.productId === product.id);
  const approved = productOffers.find((o) => o.currentVersionId);
  const name = otherProduct ? product.name : `${funnel.name} (copia)`;
  const base = (utmSlug(otherProduct ? product.name : `${funnel.name}-copia`).slice(0, 40).replace(/-+$/, "")) || "embudo";

  return (
    <>
      <PageHeader back={{ href: `/embudos/${funnel.id}`, label: funnel.name }}
        title={`Duplicar «${funnel.name}»`}
        description={`Copia sus ${funnel.pages.length} páginas en borrador, con el mismo orden, diseño, secciones y botones. No se publica nada.`}
      />
      <div className="flex flex-col gap-4">
        <Card title="Producto">
          <form method="get" className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-64 flex-col gap-1.5 text-sm font-medium text-slate-700">
              Para qué producto
              <select name="producto" defaultValue={product.id} className="field-control">
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({label("productType", p.type).toLowerCase()}){p.id === funnel.product?.id ? " · el actual" : ""}</option>
                ))}
              </select>
            </label>
            <button type="submit" className="btn btn-secondary">Elegir</button>
          </form>
          {otherProduct ? (
            <p className="mt-3 text-sm text-slate-600">
              Es otro producto: se quitarán los enlaces externos, las imágenes y los videos del original (el enlace de pago que indiques abajo sustituye a los de compra), y cada texto quedará marcado para revisar antes de publicarse.
            </p>
          ) : null}
        </Card>
        <Card key={product.id} title="Copia">
          <ActionForm action={cloneFunnelAction.bind(null, funnel.id)} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <input type="hidden" name="productId" value={product.id} />
            <TextField name="name" label="Nombre del embudo" required defaultValue={name} />
            <TextField name="slugBase" label="Base de las direcciones" required defaultValue={base} hint="Cada página será base-sufijo, con los mismos sufijos que el original." />
            <SelectField
              name="offerId"
              label="Oferta"
              options={productOffers.map((o) => ({ value: o.id, label: `${o.name}${o.currentVersionId ? "" : " (sin aprobar)"}` }))}
              defaultValue={approved?.id ?? ""}
              placeholder="Ninguna por ahora"
              hint="Precio, condiciones, garantía y bonos salen de la oferta aprobada del producto elegido."
            />
            <TextField
              name="checkoutUrl"
              label="Enlace de pago o de pedido (opcional)"
              type="url"
              placeholder="https://…"
              hint="Sustituye los enlaces externos de los botones. Si lo dejas vacío y cambias de producto, esos botones quedan sin enlace."
            />
            {canRunAi ? (
              <fieldset className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3 sm:col-span-2">
                <legend className="px-1 text-sm font-medium text-slate-800">Redacción con IA (opcional)</legend>
                <CheckboxField
                  name="copywrite"
                  label="Redactar las páginas copiadas con IA"
                  hint="En segundo plano y con presupuesto de IA. Las páginas de venta sin oferta aprobada se omiten."
                />
                <TextField name="tone" label="Tono (opcional)" placeholder="cercano, directo…" />
              </fieldset>
            ) : null}
            <div className="flex justify-end sm:col-span-2"><SubmitButton pendingText="Duplicando…">Duplicar embudo</SubmitButton></div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
