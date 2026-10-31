import Link from "next/link";
import { CalendarCheck, CircleCheck, Link2, Trash2, TriangleAlert, Truck } from "lucide-react";
import { ActionForm, Disclosure, SubmitButton, TextField } from "@/components/form";
import { buttonClass, Card, DescriptionList, ExternalLink, ICON_STROKE, urlHost } from "@/components/ui";
import { formatCountry, formatDateNumeric, formatLeadTime } from "@/lib/format";
import { label } from "@/lib/labels";
import { MAX_SUPPLIER_LINKS, type ProductOverview } from "@/server/modules/products/service";
import { addSupplierLinkAction, deleteSupplierLinkAction, markSupplierCostCheckedAction } from "../../actions";

export function SupplierTab({ overview, canWrite }: { overview: ProductOverview; canWrite: boolean }) {
  const { product, supplierDefaultLeadTime } = overview;
  const supplier = product.supplier;
  const leadTime = formatLeadTime(product.leadTimeMinDays, product.leadTimeMaxDays);
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <Card
        title="Proveedor"
        icon={Truck}
        actions={canWrite ? <Link href={`/productos/${product.id}/editar#proveedor`} className="text-[13px] font-medium text-brand-700 hover:underline">Editar</Link> : undefined}
      >
        <DescriptionList
          items={[
            {
              term: "Proveedor",
              value: supplier ? <Link href={`/proveedores/${supplier.id}`} className="font-medium text-brand-700 hover:underline">{supplier.name}</Link> : "Sin proveedor",
            },
            { term: "Origen", value: product.sourcing ? label("productSourcing", product.sourcing) : "Sin indicar" },
            { term: "SKU del proveedor", value: product.supplierSku ? <span className="font-mono text-[13px]">{product.supplierSku}</span> : "—" },
            {
              term: "Plazo de entrega",
              value:
                leadTime === "—" && supplierDefaultLeadTime ? (
                  <>
                    —
                    <span className="block text-xs/5 text-slate-500">
                      Plazo habitual del proveedor: {formatLeadTime(supplierDefaultLeadTime.min, supplierDefaultLeadTime.max)}
                    </span>
                  </>
                ) : (
                  leadTime
                ),
            },
            { term: "Envía desde", value: formatCountry(product.shipsFromCountry) },
            { term: "Web del proveedor", value: supplier?.website ? <ExternalLink href={supplier.website} /> : "—" },
            {
              term: "Coste del proveedor",
              wide: true,
              value: (
                <div className="flex flex-col gap-3 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <SupplierCostLine overview={overview} />
                  {canWrite ? (
                    <ActionForm action={markSupplierCostCheckedAction.bind(null, product.id)}>
                      <SubmitButton size="sm" variant="secondary" pendingText="Guardando…">
                        <CalendarCheck className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
                        Lo comprobé hoy
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </div>
              ),
            },
          ]}
        />
      </Card>

      <Card
        title="Enlaces del producto en el proveedor"
        icon={Link2}
        actions={<span className="text-xs/5 text-slate-500 tabular-nums">{product.supplierLinks.length} de {MAX_SUPPLIER_LINKS}</span>}
      >
        <LinkList links={product.supplierLinks} canWrite={canWrite} />
        {canWrite ? (
          <div className="mt-4">
            {product.supplierLinks.length >= MAX_SUPPLIER_LINKS ? (
              <p className="border-t border-slate-200/80 pt-4 text-xs/5 text-slate-500">Has llegado al máximo de {MAX_SUPPLIER_LINKS} enlaces. Quita uno para añadir otro.</p>
            ) : (
              <Disclosure summary="Añadir enlace" defaultOpen={product.supplierLinks.length === 0}>
                <ActionForm action={addSupplierLinkAction} className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                  <input type="hidden" name="productId" value={product.id} />
                  <TextField type="url" name="url" label="URL del producto" placeholder="https://…" inputMode="url" required maxLength={2000} className="sm:col-span-2" />
                  <TextField name="label" label="Etiqueta (opcional)" maxLength={80} placeholder="Ej.: tienda principal" />
                  <SubmitButton variant="secondary" pendingText="Añadiendo…">Añadir enlace</SubmitButton>
                </ActionForm>
              </Disclosure>
            )}
          </div>
        ) : null}
        <p className="mt-4 text-xs/5 text-slate-500">La app no visita estos enlaces ni lee precios: compruébalos tú.</p>
      </Card>
    </div>
  );
}

function daysText(days: number) {
  if (days === 0) return "hoy";
  return days === 1 ? "hace 1 día" : `hace ${days} días`;
}

/** Estado del coste del proveedor (diseño §4.15). */
function SupplierCostLine({ overview }: { overview: ProductOverview }) {
  const { supplierCost, product } = overview;
  const checkedAt = product.supplierCostCheckedAt;
  if (supplierCost.kind === "OK" && checkedAt) {
    return (
      <p className="flex items-start gap-1.5 text-slate-700">
        <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={ICON_STROKE} aria-hidden />
        Comprobado el {formatDateNumeric(checkedAt)} ({daysText(supplierCost.days ?? 0)})
      </p>
    );
  }
  if (supplierCost.kind === "STALE" && checkedAt) {
    return (
      <p className="flex items-start gap-1.5 font-medium text-amber-800">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={ICON_STROKE} aria-hidden />
        Comprobado el {formatDateNumeric(checkedAt)}: {daysText(supplierCost.days ?? 0)}
      </p>
    );
  }
  if (supplierCost.kind === "UNCHECKED") {
    return (
      <p className="flex items-start gap-1.5 font-medium text-amber-800">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={ICON_STROKE} aria-hidden />
        Sin comprobar
      </p>
    );
  }
  return <p className="text-slate-500">Sin comprobar</p>;
}

/** Ruta abreviada de un enlace para mostrar bajo la etiqueta. */
function shortPath(url: string) {
  try {
    const { pathname } = new URL(url);
    return pathname.length > 40 ? `${pathname.slice(0, 40)}…` : pathname === "/" ? "" : pathname;
  } catch {
    return "";
  }
}

const VISIBLE_LINKS = 5;

function LinkList({ links, canWrite }: { links: ProductOverview["product"]["supplierLinks"]; canWrite: boolean }) {
  if (links.length === 0) {
    return <p className="text-sm/5 text-slate-500">Sin enlaces. Añade el enlace del producto en la tienda del proveedor para abrirlo desde aquí.</p>;
  }
  const rest = links.slice(VISIBLE_LINKS);
  return (
    <>
      <LinkRows links={links.slice(0, VISIBLE_LINKS)} canWrite={canWrite} />
      {rest.length > 0 ? (
        <details className="group border-t border-slate-200/80">
          <summary className="flex cursor-pointer list-none items-center gap-1 py-2.5 text-[13px]/5 font-medium text-brand-700 hover:underline [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">Ver {rest.length === 1 ? "1 enlace más" : `${rest.length} enlaces más`}</span>
            <span className="hidden group-open:inline">Ocultar</span>
          </summary>
          <LinkRows links={rest} canWrite={canWrite} />
        </details>
      ) : null}
    </>
  );
}

function LinkRows({ links, canWrite }: { links: ProductOverview["product"]["supplierLinks"]; canWrite: boolean }) {
  return (
    <ul className="divide-y divide-slate-200/80">
      {links.map((link) => {
        const host = urlHost(link.url) ?? link.url;
        const name = link.label ?? host;
        return (
          <li key={link.id} className="flex items-center gap-3 py-2.5">
            <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-50 text-slate-500 ring-1 ring-slate-200/80 ring-inset">
              <Link2 className="h-4 w-4" strokeWidth={ICON_STROKE} />
            </span>
            <div className="min-w-0 flex-1">
              <ExternalLink href={link.url}>{name}</ExternalLink>
              <p className="truncate text-xs/5 text-slate-500" title={link.url}>{host}{shortPath(link.url)}</p>
            </div>
            {canWrite ? (
              <ActionForm
                action={deleteSupplierLinkAction.bind(null, link.id)}
                confirmMessage="Se quitará este enlace del producto. No afecta a la página del proveedor."
                confirmLabel="Quitar enlace"
              >
                <button type="submit" className={buttonClass("ghost", "w-10 px-0 sm:w-8", "sm")} aria-label={`Quitar enlace ${name}`}>
                  <Trash2 className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
                </button>
              </ActionForm>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
