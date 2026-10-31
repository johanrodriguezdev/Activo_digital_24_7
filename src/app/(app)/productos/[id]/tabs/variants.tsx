import { Layers, Pencil, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import clsx from "clsx";
import { ActionForm, Disclosure, SubmitButton, TextField } from "@/components/form";
import { buttonClass, EmptyState, ICON_STROKE, LinkButton, StockBadge, Table, Td, Th } from "@/components/ui";
import { formatMoney, formatPercent } from "@/lib/format";
import { dec } from "@/lib/money";
import type { ProductOverview } from "@/server/modules/products/service";
import { addVariantAction, deleteVariantAction, updateVariantAction } from "../../actions";
import { PlanningNote, tabHref } from "./shared";

type Variant = ProductOverview["variants"][number];

export function VariantsTab({ overview, editingId, canWrite }: { overview: ProductOverview; editingId: string | null; canWrite: boolean }) {
  const { product, variants } = overview;
  const cur = product.currency;
  const backHref = tabHref(product.id, "variantes");
  return (
    <section className="flex flex-col gap-4" aria-label="Variantes">
      {variants.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="Este producto se vende en una sola versión"
          description="Añade variantes si lo vendes en tallas, colores o planes con precio, coste o stock distintos. Cada una muestra su propio margen; lo que dejes vacío se toma del producto."
        />
      ) : (
        <>
          <div className="hidden sm:block">
            <Table>
              <thead>
                <tr>
                  <Th>Variante</Th>
                  <Th className="text-right">Precio</Th>
                  <Th className="text-right" hideBelow="md">Coste</Th>
                  <Th className="text-right">Stock</Th>
                  <Th className="text-right">Margen unitario</Th>
                  <Th className="text-right" hideBelow="lg">Margen tras anuncios</Th>
                  <Th className="text-right" hideBelow="lg">Precio de equilibrio</Th>
                  <Th><span className="sr-only">Acciones</span></Th>
                </tr>
              </thead>
              <tbody>
                {variants.map((v) =>
                  canWrite && editingId === v.id ? (
                    <tr key={v.id}>
                      <td colSpan={8} className="bg-slate-50/60 px-3 py-4 sm:px-4">
                        <EditVariantForm variant={v} productId={product.id} cancelHref={backHref} />
                      </td>
                    </tr>
                  ) : (
                    <tr key={v.id}>
                      <Td>
                        <p className="font-medium text-slate-900">{v.name}</p>
                        {v.sku ? <p className="font-mono text-xs/5 text-slate-500">{v.sku}</p> : null}
                      </Td>
                      <Td className="text-right tabular-nums"><Inherited own={v.price} base={product.price} currency={cur} /></Td>
                      <Td className="text-right tabular-nums" hideBelow="md"><Inherited own={v.unitCost} base={product.unitCost} currency={cur} /></Td>
                      <Td className="text-right tabular-nums">
                        <p>{v.stock ?? "—"}</p>
                        <StockBadge alert={v.stockAlert} />
                      </Td>
                      <Td className="text-right tabular-nums"><UnitMargin variant={v} currency={cur} /></Td>
                      <Td className="text-right tabular-nums" hideBelow="lg"><MoneyOrUnknown value={v.profit.marginAfterAds} currency={cur} /></Td>
                      <Td className="text-right tabular-nums" hideBelow="lg"><MoneyOrUnknown value={v.profit.breakEvenPrice} currency={cur} /></Td>
                      <Td className="text-right">
                        {canWrite ? <RowActions variant={v} productId={product.id} /> : null}
                      </Td>
                    </tr>
                  ),
                )}
              </tbody>
            </Table>
          </div>

          {/* Por debajo de 640 px, tarjetas: las columnas nuevas son justo las que se ocultarían. */}
          <ul className="flex flex-col gap-3 sm:hidden">
            {variants.map((v) => (
              <li key={v.id} className="surface p-4">
                {canWrite && editingId === v.id ? (
                  <EditVariantForm variant={v} productId={product.id} cancelHref={backHref} />
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm/5 font-medium text-slate-900">{v.name}</p>
                        {v.sku ? <p className="font-mono text-xs/5 text-slate-500">{v.sku}</p> : null}
                      </div>
                      <StockBadge alert={v.stockAlert} />
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]/5">
                      <CardItem term="Precio"><Inherited own={v.price} base={product.price} currency={cur} /></CardItem>
                      <CardItem term="Coste"><Inherited own={v.unitCost} base={product.unitCost} currency={cur} /></CardItem>
                      <CardItem term="Stock">{v.stock ?? "—"}</CardItem>
                      <CardItem term="Margen unitario"><UnitMargin variant={v} currency={cur} /></CardItem>
                      <CardItem term="Margen tras anuncios"><MoneyOrUnknown value={v.profit.marginAfterAds} currency={cur} /></CardItem>
                      <CardItem term="Equilibrio"><MoneyOrUnknown value={v.profit.breakEvenPrice} currency={cur} /></CardItem>
                    </dl>
                    {canWrite ? (
                      <div className="mt-3 flex gap-2 border-t border-slate-200/80 pt-3">
                        <LinkButton href={tabHref(product.id, "variantes", { editar: v.id })} variant="secondary" size="sm" className="flex-1">
                          <Pencil className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
                          Editar
                        </LinkButton>
                        <DeleteVariant variant={v} productId={product.id} />
                      </div>
                    ) : null}
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {canWrite ? (
        <Disclosure summary="Añadir variante" defaultOpen={variants.length === 0}>
          <ActionForm action={addVariantAction} className="grid grid-cols-2 gap-3 sm:grid-cols-5 sm:items-start">
            <input type="hidden" name="productId" value={product.id} />
            <TextField name="name" label="Nombre" placeholder="Ej. Talla M, Plan anual" required maxLength={120} className="col-span-2 sm:col-span-1" />
            <TextField name="sku" label="SKU" maxLength={64} />
            <TextField name="price" label="Precio" inputMode="decimal" hint="Vacío = precio del producto" />
            <TextField name="unitCost" label="Coste" inputMode="decimal" hint="Vacío = coste del producto" />
            <TextField name="stock" label="Stock" inputMode="numeric" />
            <div className="col-span-2 flex justify-end sm:col-span-5">
              <SubmitButton variant="secondary">Añadir variante</SubmitButton>
            </div>
          </ActionForm>
        </Disclosure>
      ) : null}

      <div className="flex flex-col gap-1">
        <p className="text-xs/5 text-slate-500">Comisión, publicidad, envío y otros costes son los del producto.</p>
        <PlanningNote />
      </div>
    </section>
  );
}

function CardItem({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs/5 text-slate-500">{term}</dt>
      <dd className="text-slate-900 tabular-nums">{children}</dd>
    </div>
  );
}

/** Valor propio de la variante o, en gris y con la palabra «del producto», el heredado. */
function Inherited({ own, base, currency }: { own: { toString(): string } | null; base: { toString(): string }; currency: string }) {
  if (own !== null) return <>{formatMoney(own, currency)}</>;
  return (
    <>
      <span className="text-slate-500">{formatMoney(base, currency)}</span>
      <span className="block text-xs/5 text-slate-500">del producto</span>
    </>
  );
}

function UnitMargin({ variant, currency }: { variant: Variant; currency: string }) {
  const negative = variant.economics.sellsAtLoss;
  return (
    <span className={clsx(negative && "text-red-700")}>
      {formatMoney(variant.economics.unitMargin, currency)}
      <span className={clsx("block text-xs/5", negative ? "text-red-700" : "text-slate-500")}>
        {formatPercent(variant.economics.marginRatio)}{negative ? " (pérdida)" : ""}
      </span>
    </span>
  );
}

function MoneyOrUnknown({ value, currency }: { value: string | null; currency: string }) {
  if (value === null) return <span className="text-slate-500 italic">desconocido</span>;
  return <span className={clsx(dec(value).isNegative() && "text-red-700")}>{formatMoney(value, currency)}</span>;
}

function RowActions({ variant, productId }: { variant: Variant; productId: string }) {
  return (
    <div className="flex items-center justify-end gap-1">
      <LinkButton href={tabHref(productId, "variantes", { editar: variant.id })} variant="ghost" size="sm" aria-label={`Editar ${variant.name}`}>
        Editar
      </LinkButton>
      <DeleteVariant variant={variant} productId={productId} />
    </div>
  );
}

function DeleteVariant({ variant, productId }: { variant: Variant; productId: string }) {
  return (
    <ActionForm
      action={deleteVariantAction.bind(null, variant.id, productId)}
      confirmMessage={`Se eliminará la variante «${variant.name}». Esta acción no se puede deshacer.`}
      confirmLabel="Eliminar variante"
    >
      <button type="submit" className={buttonClass("ghost", "w-10 px-0 text-red-700 hover:bg-red-50 hover:text-red-800 sm:w-8", "sm")} aria-label={`Eliminar ${variant.name}`}>
        <Trash2 className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
      </button>
    </ActionForm>
  );
}

/** Edición en línea sin JavaScript: «Editar» es un enlace con `?editar=<id>`. */
function EditVariantForm({ variant, productId, cancelHref }: { variant: Variant; productId: string; cancelHref: string }) {
  return (
    <ActionForm action={updateVariantAction.bind(null, productId)} className="grid grid-cols-2 gap-3 sm:grid-cols-5 sm:items-start">
      <input type="hidden" name="variantId" value={variant.id} />
      <TextField name="name" label="Nombre" defaultValue={variant.name} required maxLength={120} autoFocus className="col-span-2 sm:col-span-1" />
      <TextField name="sku" label="SKU" defaultValue={variant.sku} maxLength={64} />
      <TextField name="price" label="Precio" inputMode="decimal" defaultValue={variant.price?.toString()} hint="Vacío = precio del producto" />
      <TextField name="unitCost" label="Coste" inputMode="decimal" defaultValue={variant.unitCost?.toString()} hint="Vacío = coste del producto" />
      <TextField name="stock" label="Stock" inputMode="numeric" defaultValue={variant.stock} />
      <div className="col-span-2 flex justify-end gap-2 sm:col-span-5">
        <LinkButton href={cancelHref} variant="ghost" size="sm">Cancelar</LinkButton>
        <SubmitButton size="sm">Guardar</SubmitButton>
      </div>
    </ActionForm>
  );
}
