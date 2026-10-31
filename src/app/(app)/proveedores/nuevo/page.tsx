import type { Metadata } from "next";
import { Card, LinkButton, Notice, PageHeader } from "@/components/ui";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { createSupplierAction } from "../actions";
import { SupplierForm } from "../supplier-form";

export const metadata: Metadata = { title: "Nuevo proveedor" };

export default async function NewSupplierPage() {
  const tenant = await requireTenant();
  const back = { href: "/proveedores", label: "Proveedores" };
  if (!can(tenant, "data:write")) {
    return (
      <>
        <PageHeader back={back} title="Nuevo proveedor" />
        <div className="flex flex-col items-start gap-4">
          <Notice tone="blue">Tu rol solo permite consultar.</Notice>
          <LinkButton href={back.href} variant="secondary">Volver a Proveedores</LinkButton>
        </div>
      </>
    );
  }
  return (
    <>
      <PageHeader back={back} title="Nuevo proveedor" description="A quién compras o encargas tus productos." />
      <Card>
        <SupplierForm action={createSupplierAction} submitLabel="Crear proveedor" />
      </Card>
    </>
  );
}
