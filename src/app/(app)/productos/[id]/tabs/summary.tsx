import Link from "next/link";
import { ChevronRight, FileText, ListChecks } from "lucide-react";
import { ActionForm, SelectField, SubmitButton } from "@/components/form";
import { Badge, Card, DescriptionList, ICON_STROKE, Notice, Stat } from "@/components/ui";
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
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Precio" value={formatMoney(product.price, product.currency)} />
        <Stat label="Coste variable" value={formatMoney(economics.variableCost, product.currency)} hint="Coste + envío + otros" />
        <Stat
          label="Margen unitario"
          value={formatMoney(economics.unitMargin, product.currency)}
          hint={`${formatPercent(economics.marginRatio)} del precio`}
          tone={economics.sellsAtLoss ? "danger" : "default"}
        />
        <Stat
          label="Margen tras anuncios"
          value={profit.marginAfterAds === null ? <span className="text-xl/8 text-slate-500 italic sm:text-[length:inherit]">desconocido</span> : formatMoney(profit.marginAfterAds, product.currency)}
          hint={profit.marginAfterAds === null ? missingText(profit.missing) : `${formatPercent(profit.marginAfterAdsRatio)} del precio`}
          tone={afterAdsNegative ? "danger" : "default"}
        />
        <div className="col-span-2 lg:col-span-1">
          <Stat
            label="Disponibilidad"
            value={label("availability", product.availability)}
            hint={product.stockQuantity !== null ? `Stock: ${product.stockQuantity}` : "Stock: —"}
          />
        </div>
      </div>

      <SummaryNotices overview={overview} lowVariants={lowVariants} editPrice={editPrice} supplierHref={tabHref(product.id, "proveedor")} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card title="Descripción" icon={FileText}>
            <DescriptionList
              items={[
                { term: "Descripción", value: product.description || "—", wide: true },
                { term: "Público objetivo", value: product.targetAudience || "—", wide: true },
              ]}
            />
          </Card>
          <Card title="Características y beneficios" icon={ListChecks}>
            {features.length === 0 && benefits.length === 0 ? (
              <p className="text-sm/5 text-slate-500">Sin características registradas.</p>
            ) : (
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                <FeatureList title="Características" items={features.map((f) => ({ id: f.id, text: f.text }))} />
                <FeatureList title="Beneficios" items={benefits.map((f) => ({ id: f.id, text: f.text }))} />
              </div>
            )}
          </Card>
        </div>
        <div className="flex flex-col gap-6">
          <Card title="Estado">
            {canWrite ? (
              <ActionForm action={setProductStatusAction.bind(null, product.id)} className="flex items-end gap-2">
                <SelectField name="status" label="Cambiar estado" options={optionsOf("productStatus")} defaultValue={product.status} className="min-w-0 flex-1" />
                <SubmitButton variant="secondary">Aplicar</SubmitButton>
              </ActionForm>
            ) : (
              <Badge dot tone={product.status === "ACTIVE" ? "green" : "gray"}>{label("productStatus", product.status)}</Badge>
            )}
          </Card>
          {funnels.length ? (
            <Card title="Embudos de este producto">
              <ul className="-my-2 divide-y divide-slate-200/80">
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
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}

function FeatureList({ title, items }: { title: string; items: { id: string; text: string }[] }) {
  return (
    <div>
      <h3 className="text-sm/5 font-semibold text-slate-900">{title}</h3>
      {items.length ? (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm/6 text-slate-700">
          {items.map((item) => <li key={item.id}>{item.text}</li>)}
        </ul>
      ) : (
        <p className="mt-2 text-sm/5 text-slate-500">—</p>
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
