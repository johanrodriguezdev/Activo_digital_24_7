import type { Metadata } from "next";
import { Truck } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/form";
import { Thumbnail } from "@/components/media";
import { Badge, Card, DescriptionList, ExternalLink, PageHeader, Table, TableLink, Td, Th, buttonClass } from "@/components/ui";
import { formatCountry, formatLeadTime, formatMoney } from "@/lib/format";
import { label } from "@/lib/labels";
import { productImageSrc } from "@/lib/product-images";
import { getSupplier } from "@/server/modules/suppliers/service";
import { orNotFound } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { deleteSupplierAction, updateSupplierAction } from "../actions";
import { SupplierForm } from "../supplier-form";

export const metadata: Metadata = { title: "Proveedor" };

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await requireTenant();
  const supplier = await orNotFound(getSupplier(tenant, id));
  const canWrite = can(tenant, "data:write");
  const count = supplier.products.length;
  const total = supplier.totalProductCount;
  const empty = <span className="text-slate-400">—</span>;

  return (
    <>
      <PageHeader
        back={{ href: "/proveedores", label: "Proveedores" }}
        icon={Truck}
        title={supplier.name}
        meta={
          <>
            <span>{formatCountry(supplier.country)}</span>
            <span aria-hidden>·</span>
            <span className="tabular-nums">{count === 1 ? "1 producto" : `${count} productos`}</span>
          </>
        }
        actions={supplier.website ? <ExternalLink href={supplier.website} className={buttonClass("secondary")}>Web</ExternalLink> : null}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card title="Datos">
            <DescriptionList
              items={[
                { term: "Web", value: supplier.website ? <ExternalLink href={supplier.website} /> : empty },
                { term: "País", value: formatCountry(supplier.country) },
                { term: "Plazo habitual", value: formatLeadTime(supplier.defaultLeadTimeMinDays, supplier.defaultLeadTimeMaxDays) },
                { term: "Contacto", value: supplier.contactInfo ? <span className="whitespace-pre-line">{supplier.contactInfo}</span> : empty, wide: true },
                { term: "Notas", value: supplier.notes ? <span className="whitespace-pre-line">{supplier.notes}</span> : empty, wide: true },
              ]}
            />
          </Card>
          <Card title={`Productos (${count})`}>
            {count === 0 ? (
              <p className="text-sm text-slate-600">Ningún producto usa este proveedor.</p>
            ) : (
              <Table>
                <thead>
                  <tr><Th>Producto</Th><Th hideBelow="sm">Estado</Th><Th className="text-right">Precio</Th></tr>
                </thead>
                <tbody>
                  {supplier.products.map((product) => (
                    <tr key={product.id}>
                      <Td className="min-w-40">
                        <span className="flex items-center gap-3">
                          <Thumbnail src={product.primaryImage ? productImageSrc(product.primaryImage) : null} alt="" size="sm" />
                          <TableLink href={`/productos/${product.id}`}>{product.name}</TableLink>
                        </span>
                      </Td>
                      <Td hideBelow="sm"><Badge dot tone={product.status === "ACTIVE" ? "green" : "gray"}>{label("productStatus", product.status)}</Badge></Td>
                      <Td className="text-right tabular-nums">{formatMoney(product.price, product.currency)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>

        {canWrite ? (
          <div className="flex flex-col gap-6">
            <Card title="Editar proveedor">
              <SupplierForm action={updateSupplierAction.bind(null, supplier.id)} supplier={supplier} submitLabel="Guardar cambios" compact />
            </Card>
            <Card title="Eliminar proveedor" className="border-red-200">
              {total === 0 ? (
                <ActionForm action={deleteSupplierAction.bind(null, supplier.id)} confirmMessage={`¿Eliminar el proveedor «${supplier.name}»?`} className="flex flex-col items-start gap-3">
                  <p className="text-sm text-slate-600">Se eliminará el proveedor. Esta acción no se puede deshacer.</p>
                  <SubmitButton variant="secondary" destructive pendingText="Eliminando…">Eliminar proveedor</SubmitButton>
                </ActionForm>
              ) : (
                <p className="text-sm text-slate-600">
                  Para eliminarlo, reasigna o quita el proveedor de {total === 1 ? "su producto" : `sus ${total} productos`}
                  {total > count ? " (los archivados también cuentan)" : ""}.
                </p>
              )}
            </Card>
          </div>
        ) : null}
      </div>
    </>
  );
}
