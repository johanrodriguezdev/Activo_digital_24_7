import clsx from "clsx";
import Link from "next/link";
import { ChevronRight, CircleAlert, FileText } from "lucide-react";
import type { ReactNode } from "react";
import { ActionForm, SelectField, SubmitButton } from "@/components/form";
import { Badge, ICON_STROKE, Notice } from "@/components/ui";
import { formatMoney, formatPercent } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { dec } from "@/lib/money";
import type { ProductOverview } from "@/server/modules/products/service";
import { setProductStatusAction } from "../../actions";
import { missingText, tabHref } from "./shared";

type Funnel = { id: string; name: string; pages: { status: string }[] };

export function SummaryTab({ overview, funnels, canWrite }: { overview: ProductOverview; funnels: Funnel[]; canWrite: boolean }) {
  const { product, economics, profit, variants } = overview;
  // Un lector no puede editar: sus enlaces llevan al desglose de la pestaña Precio.
  const editPrice = canWrite ? `/productos/${product.id}/editar#precio` : tabHref(product.id, "precio");
  const lowVariants = variants.filter((v) => v.stockAlert !== null).length;
  const features = product.features.filter((f) => f.kind === "FEATURE");
  const benefits = product.features.filter((f) => f.kind === "BENEFIT");
  const afterAdsNegative = profit.marginAfterAds !== null && dec(profit.marginAfterAds).isNegative();

  return (
    <>
      {/* Una sola franja de cifras en lugar de cinco tarjetas iguales; el precio manda. */}
      <section aria-label="Cifras del producto" className="surface mb-6">
        <dl className="grid grid-cols-2 lg:grid-cols-[1.25fr_repeat(4,minmax(0,1fr))]">
          <KeyFigure label="Precio" value={formatMoney(product.price, product.currency)} primary className="col-span-2 border-b border-line lg:col-span-1 lg:border-r lg:border-b-0" />
          <KeyFigure label="Coste variable" value={formatMoney(economics.variableCost, product.currency)} note="Coste + envío + otros" className="border-r border-b border-line lg:border-b-0" />
          <KeyFigure
            label="Margen unitario"
            value={formatMoney(economics.unitMargin, product.currency)}
            note={`${formatPercent(economics.marginRatio)} del precio`}
            danger={economics.sellsAtLoss}
            className="border-b border-line lg:border-r lg:border-b-0"
          />
          <KeyFigure
            label="Margen tras anuncios"
            value={profit.marginAfterAds === null ? <span className="font-normal text-slate-500 italic">desconocido</span> : formatMoney(profit.marginAfterAds, product.currency)}
            note={profit.marginAfterAds === null ? missingText(profit.missing) : `${formatPercent(profit.marginAfterAdsRatio)} del precio`}
            danger={afterAdsNegative}
            className="border-r border-line"
          />
          <KeyFigure
            label="Disponibilidad"
            value={label("availability", product.availability)}
            note={product.stockQuantity !== null ? `Stock: ${product.stockQuantity}` : "Stock: —"}
          />
        </dl>
      </section>

      <SummaryNotices overview={overview} lowVariants={lowVariants} editPrice={editPrice} supplierHref={tabHref(product.id, "proveedor")} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section aria-labelledby="ficha-producto" className="surface h-fit xl:col-span-2">
          <header className="flex items-center gap-3 px-5 pt-4.5 sm:px-6">
            <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <FileText className="h-4 w-4" strokeWidth={ICON_STROKE} />
            </span>
            <h2 id="ficha-producto" className="text-[15px]/6 font-medium text-slate-900">Qué vendes</h2>
          </header>
          <div className="flex flex-col gap-5 px-5 pt-4 pb-5 sm:px-6">
            <TextBlock title="Descripción" text={product.description} />
            <TextBlock title="Público objetivo" text={product.targetAudience} />
          </div>
          <div className="border-t border-line px-5 py-5 sm:px-6">
            {features.length === 0 && benefits.length === 0 ? (
              <>
                <h3 className="text-xs/5 font-medium text-slate-500">Características y beneficios</h3>
                <p className="mt-1 text-sm/5 text-slate-500">Sin características registradas.</p>
              </>
            ) : (
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                <FeatureList title="Características" items={features.map((f) => ({ id: f.id, text: f.text }))} />
                <FeatureList title="Beneficios" items={benefits.map((f) => ({ id: f.id, text: f.text }))} />
              </div>
            )}
          </div>
        </section>

        {/* Estado y embudos comparten una tarjeta lateral: son datos secundarios de la ficha. */}
        <section aria-labelledby="estado-producto" className="surface h-fit">
          <div className="px-5 py-4.5">
            <h2 id="estado-producto" className="text-[15px]/6 font-medium text-slate-900">Estado</h2>
            <div className="mt-3">
              {canWrite ? (
                <ActionForm action={setProductStatusAction.bind(null, product.id)} className="flex items-end gap-2">
                  <SelectField name="status" label="Cambiar estado" options={optionsOf("productStatus")} defaultValue={product.status} className="min-w-0 flex-1" />
                  <SubmitButton variant="secondary">Aplicar</SubmitButton>
                </ActionForm>
              ) : (
                <Badge dot tone={product.status === "ACTIVE" ? "green" : "gray"}>{label("productStatus", product.status)}</Badge>
              )}
            </div>
          </div>
          {funnels.length ? (
            <div className="border-t border-line px-5 py-4.5">
              <h2 className="text-[15px]/6 font-medium text-slate-900">Embudos de este producto</h2>
              <ul className="mt-2 -mb-2 divide-y divide-slate-200/80">
                {funnels.map((f) => (
                  <li key={f.id}>
                    <Link href={`/embudos/${f.id}`} className="group -mx-2 flex items-center gap-3 rounded-md px-2 py-2.5 transition-colors hover:bg-slate-50">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px]/5 font-medium text-slate-900 group-hover:text-brand-700">{f.name}</span>
                        <span className="block text-xs/5 text-slate-500 tabular-nums">
                          {f.pages.length} pasos · {f.pages.filter((p) => p.status === "PUBLISHED").length} publicados
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-slate-600" strokeWidth={ICON_STROKE} aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      </div>
    </>
  );
}

/** Cifra de la franja superior: etiqueta pequeña, valor y nota. El precio va algo más grande. */
function KeyFigure({ label: term, value, note, primary = false, danger = false, className }: {
  label: string; value: ReactNode; note?: ReactNode; primary?: boolean; danger?: boolean; className?: string;
}) {
  return (
    <div className={clsx("min-w-0 px-5 py-4", className)}>
      <dt className="flex items-center gap-1.5 text-xs/5 text-slate-500">
        {danger ? <CircleAlert className="h-3.5 w-3.5 text-red-600" strokeWidth={ICON_STROKE} aria-hidden /> : null}
        {term}
      </dt>
      <dd className={clsx("mt-1 font-medium tracking-[-0.01em] tabular-nums", primary ? "text-[28px]/9" : "text-xl/7", danger ? "text-red-700" : "text-slate-900")}>
        {value}
      </dd>
      {note ? <dd className="mt-0.5 text-xs/5 text-pretty text-slate-500">{note}</dd> : null}
    </div>
  );
}

function TextBlock({ title, text }: { title: string; text: string | null }) {
  return (
    <div>
      <h3 className="text-xs/5 font-medium text-slate-500">{title}</h3>
      <p className="mt-1 max-w-prose text-sm/6 text-pretty whitespace-pre-line text-slate-700">{text || "—"}</p>
    </div>
  );
}

function FeatureList({ title, items }: { title: string; items: { id: string; text: string }[] }) {
  return (
    <div>
      <h3 className="text-xs/5 font-medium text-slate-500">{title}</h3>
      {items.length ? (
        <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm/6 text-slate-700 marker:text-brand-300">
          {items.map((item) => <li key={item.id}>{item.text}</li>)}
        </ul>
      ) : (
        <p className="mt-1.5 text-sm/5 text-slate-500">—</p>
      )}
    </div>
  );
}

/** Avisos del más grave al menos grave, cada uno con su acción (diseño §5.3). */
function SummaryNotices({ overview, lowVariants, editPrice, supplierHref }: { overview: ProductOverview; lowVariants: number; editPrice: string; supplierHref: string }) {
  const { product, economics, supplierCost, ownStockAlert } = overview;
  const notices = [];
  if (economics.sellsAtLoss) {
    notices.push(
      <Notice key="loss" tone="red">
        Este producto se vende con pérdida: el margen unitario es negativo. <Link href={editPrice}>Revisar costes</Link>
      </Notice>,
    );
  }
  if (ownStockAlert || lowVariants > 0) {
    const variantsLink = lowVariants > 0 ? (
      <> <Link href={tabHref(product.id, "variantes")}>{lowVariants === 1 ? "1 variante con stock bajo o sin stock." : `${lowVariants} variantes con stock bajo o sin stock.`}</Link></>
    ) : null;
    notices.push(
      <Notice key="stock" tone="yellow">
        {ownStockAlert === "OUT"
          ? "Sin stock."
          : ownStockAlert === "LOW"
            ? `Stock bajo: quedan ${product.stockQuantity} unidades (aviso con ${product.lowStockThreshold} o menos).`
            : null}
        {variantsLink}
      </Notice>,
    );
  }
  if (supplierCost.kind === "STALE" || supplierCost.kind === "UNCHECKED") {
    notices.push(
      <Notice key="supplier" tone="yellow">
        {supplierCost.kind === "STALE" ? `El coste del proveedor no se comprueba desde hace ${supplierCost.days} días.` : "Coste del proveedor sin comprobar."}{" "}
        <Link href={supplierHref}>Revisar proveedor</Link>
      </Notice>,
    );
  }
  if (dec(economics.variableCost).isZero()) {
    notices.push(
      <Notice key="zero" tone="yellow">
        Los costes por unidad suman 0. Si tienes costes de producción, compra o envío, regístralos para que el margen sea real.{" "}
        <Link href={editPrice}>Añadir costes</Link>
      </Notice>,
    );
  }
  if (notices.length === 0) return null;
  return <div className="mb-6 flex flex-col gap-3">{notices}</div>;
}
