import type { Metadata } from "next";
import { Card, LinkButton, Notice, PageHeader } from "@/components/ui";
import { orNotFound } from "@/server/pages";
import { getProduct } from "@/server/modules/products/service";
import { listSupplierOptions } from "@/server/modules/suppliers/service";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { updateProductAction } from "../../actions";
import { ProductForm } from "../../product-form";

export const metadata: Metadata = { title: "Editar producto" };

/** Recorta el nombre para el enlace «volver» de la cabecera. */
function shortName(name: string) {
  return name.length > 40 ? `${name.slice(0, 39)}…` : name;
}

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await requireTenant();
  const product = await orNotFound(getProduct(tenant, id));
  const back = { href: `/productos/${product.id}`, label: shortName(product.name) };

  if (!can(tenant, "data:write")) {
    return (
      <>
        <PageHeader back={back} title="Editar producto" />
        <div className="flex flex-col items-start gap-4">
          <Notice tone="blue">Tu rol solo permite consultar.</Notice>
          <LinkButton href={back.href} variant="secondary">Volver a la ficha</LinkButton>
        </div>
      </>
    );
  }

  const suppliers = await listSupplierOptions(tenant);
  return (
    <>
      <PageHeader back={back} title="Editar producto" description="Los cambios de precio y costes quedan en el historial." />
      <Card>
        <ProductForm
          action={updateProductAction.bind(null, product.id)}
          product={product}
          suppliers={suppliers}
          defaultCurrency={product.currency}
          submitLabel="Guardar cambios"
          cancelHref={back.href}
        />
      </Card>
    </>
  );
}
