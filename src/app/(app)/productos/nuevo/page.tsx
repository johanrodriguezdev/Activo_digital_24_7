import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui";
import { listSupplierOptions } from "@/server/modules/suppliers/service";
import { requireTenant } from "@/server/tenancy";
import { createProductAction } from "../actions";
import { ProductForm } from "../product-form";

export const metadata: Metadata = { title: "Nuevo producto" };

export default async function NewProductPage() {
  const tenant = await requireTenant();
  const suppliers = await listSupplierOptions(tenant);
  return (
    <>
      <PageHeader back={{ href: "/productos", label: "Productos" }} title="Nuevo producto" description="Registra costes reales: el sistema no estima costes que no hayas indicado." />
      <Card>
        <ProductForm action={createProductAction} suppliers={suppliers} defaultCurrency={tenant.organization.currency} submitLabel="Crear producto" cancelHref="/productos" />
      </Card>
    </>
  );
}
