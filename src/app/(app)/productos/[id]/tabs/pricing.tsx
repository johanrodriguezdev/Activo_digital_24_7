import Link from "next/link";
import clsx from "clsx";
import { ArrowRight, Calculator, CircleAlert, FlaskConical, History } from "lucide-react";
import type { ReactNode } from "react";
import { Card, ICON_STROKE } from "@/components/ui";
import { formatDateTime, formatMoney, formatPercent } from "@/lib/format";
import { dec, type Decimal } from "@/lib/money";
import type { PriceHistoryEntry, PriceHistoryField } from "@/server/modules/products/history";
import type { ProductOverview } from "@/server/modules/products/service";
import { PriceSimulator } from "./price-simulator";
import { missingText, PlanningNote, tabHref, Unknown } from "./shared";

const FIELD_LABEL: Record<PriceHistoryField, string> = {
  price: "Precio",
  unitCost: "Coste unitario",
  shippingCost: "Envío",
  otherUnitCosts: "Otros costes",
  paymentFeePct: "Comisión de pasarela",
  adCostPerSale: "Publicidad por venta",
};

export function PricingTab({ overview, history, canWrite }: {
  overview: ProductOverview;
  history: { entries: PriceHistoryEntry[]; limited: boolean };
  canWrite: boolean;
}) {
  const { product, variants } = overview;
  const ownPricing = variants.filter((v) => v.price !== null || v.unitCost !== null).length;
  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-5">
      <Card
        className="xl:col-span-3"
        title="¿A dónde va cada venta?"
        icon={Calculator}
        description={`De cada ${formatMoney(product.price, product.currency)} que paga el cliente, con los costes que has indicado.`}
        actions={canWrite ? <Link href={`/productos/${product.id}/editar#precio`} className="text-[13px] font-medium text-brand-700 hover:underline">Editar costes</Link> : undefined}
      >
        <ProfitBreakdown overview={overview} canWrite={canWrite} />
        {ownPricing > 0 ? (
          <p className="mt-4 text-xs/5 text-slate-500">
            {ownPricing === 1 ? "1 variante tiene precio o coste propio." : `${ownPricing} variantes tienen precio o coste propio.`}{" "}
            <Link href={tabHref(product.id, "variantes")} className="font-medium text-brand-700 hover:underline">Ver su rentabilidad</Link>
          </p>
        ) : null}
      </Card>
      <div className="flex flex-col gap-6 xl:col-span-2">
        <Card title="¿Y si cambio el precio?" icon={FlaskConical} description="Calcula el margen con otro precio antes de decidir.">
          <PriceSimulator
            base={{
              price: product.price.toString(),
              unitCost: product.unitCost.toString(),
              shippingCost: product.shippingCost.toString(),
              otherUnitCosts: product.otherUnitCosts.toString(),
              paymentFeePct: product.paymentFeePct?.toString() ?? null,
              adCostPerSale: product.adCostPerSale?.toString() ?? null,
              currency: product.currency,
            }}
          />
        </Card>
        <Card title="Historial de precio y coste" icon={History}>
          <PriceHistory entries={history.entries} limited={history.limited} currency={product.currency} />
        </Card>
      </div>
    </div>
  );
}

function Row({ term, children, strong, total, negative }: { term: ReactNode; children: ReactNode; strong?: boolean; total?: boolean; negative?: boolean }) {
  return (
    <div className={clsx("flex items-baseline justify-between gap-4 py-2.5", total && "-mx-5 bg-slate-50/80 px-5 font-semibold")}>
      <dt className="text-slate-600">{term}</dt>
      <dd className={clsx("text-right text-slate-900 tabular-nums", strong && "font-semibold", negative && "text-red-700")}>{children}</dd>
    </div>
  );
}

/** «− $ 1.000» con el signo menos tipográfico. */
function Minus({ value, currency }: { value: string; currency: string }) {
  return <span className="text-slate-700">− {formatMoney(value, currency)}</span>;
}

/** Desglose de solo lectura con los datos guardados (diseño §4.14). */
function ProfitBreakdown({ overview, canWrite }: { overview: ProductOverview; canWrite: boolean }) {
  const { product, economics, profit } = overview;
  const cur = product.currency;
  const indicate = canWrite ? `/productos/${product.id}/editar#precio` : undefined;
  const marginNegative = dec(economics.unitMargin).isNegative();
  const afterNegative = profit.marginAfterAds !== null && dec(profit.marginAfterAds).isNegative();
  const belowBreakEven = profit.breakEvenPrice !== null && dec(product.price).lessThan(dec(profit.breakEvenPrice));
  const cushion = profit.breakEvenPrice !== null && dec(product.price).gt(0) ? dec(product.price).minus(dec(profit.breakEvenPrice)).div(dec(product.price)).toNumber() : null;
  return (
    <>
      <PriceSplit overview={overview} />
      <dl className="mt-6 divide-y divide-slate-200/80 text-sm/5">
        <Row term="Precio de venta" strong>{formatMoney(product.price, cur)}</Row>
        <Row term="Coste unitario"><Minus value={product.unitCost.toString()} currency={cur} /></Row>
        <Row term="Envío"><Minus value={product.shippingCost.toString()} currency={cur} /></Row>
        <Row term="Otros costes"><Minus value={product.otherUnitCosts.toString()} currency={cur} /></Row>
        <Row term="Margen unitario" total negative={marginNegative}>
          {formatMoney(economics.unitMargin, cur)} · {formatPercent(economics.marginRatio)}{marginNegative ? " (pérdida)" : ""}
        </Row>
        <Row term={product.paymentFeePct === null ? "Comisión de pasarela" : `Comisión de pasarela (${formatPercent(dec(product.paymentFeePct).div(100).toNumber(), 2)})`}>
          {profit.paymentFee === null ? <Unknown href={indicate} /> : <Minus value={profit.paymentFee} currency={cur} />}
        </Row>
        <Row term="Publicidad por venta">
          {product.adCostPerSale === null ? <Unknown href={indicate} /> : <Minus value={product.adCostPerSale.toString()} currency={cur} />}
        </Row>
        <Row term="Margen tras anuncios" total negative={afterNegative}>
          {profit.marginAfterAds === null ? (
            <span className="font-normal text-slate-500 italic">desconocido</span>
          ) : (
            <>{formatMoney(profit.marginAfterAds, cur)} · {formatPercent(profit.marginAfterAdsRatio)}{afterNegative ? " (pérdida)" : ""}</>
          )}
        </Row>
      </dl>

      <div className="mt-5 rounded-lg border border-slate-200/80 bg-slate-50/60 p-4">
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-[13px]/5 font-medium text-slate-600">Precio mínimo de equilibrio</dt>
            <dd className={clsx("mt-1 text-2xl/8 font-normal tracking-tight tabular-nums", profit.breakEvenPrice === null ? "text-slate-500 italic" : "text-slate-900")}>
              {profit.breakEvenPrice === null ? "desconocido" : formatMoney(profit.breakEvenPrice, cur)}
            </dd>
          </div>
          <div>
            <dt className="text-[13px]/5 font-medium text-slate-600">Margen de seguridad</dt>
            <dd className={clsx("mt-1 text-2xl/8 font-normal tracking-tight tabular-nums", cushion === null ? "text-slate-500 italic" : cushion < 0 ? "text-red-700" : "text-slate-900")}>
              {cushion === null ? "desconocido" : formatPercent(cushion)}
            </dd>
          </div>
        </dl>
        <p className="mt-2 text-xs/5 text-slate-500">
          {cushion !== null && cushion >= 0
            ? `Puedes bajar el precio hasta un ${formatPercent(cushion)} (por ejemplo, con un descuento) antes de perder dinero en cada venta, contando comisión y publicidad.`
            : "Precio por debajo del cual cada venta pierde dinero, contando comisión y publicidad."}
        </p>
        {profit.missing.length > 0 ? (
          <p className="mt-2 text-xs/5 text-slate-600">
            {missingText(profit.missing)}{" "}
            {indicate ? <Link href={indicate} className="font-medium text-brand-700 hover:underline">Completar</Link> : null}
          </p>
        ) : null}
        {belowBreakEven ? (
          <p className="mt-2 flex gap-1.5 text-xs/5 font-medium text-red-700">
            <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE} aria-hidden />
            El precio actual está por debajo del equilibrio.
          </p>
        ) : null}
      </div>
      <PlanningNote className="mt-4" />
    </>
  );
}

const SPLIT_TONES = {
  unitCost: { label: "Coste unitario", swatch: "bg-slate-500" },
  shipping: { label: "Envío", swatch: "bg-slate-400" },
  other: { label: "Otros costes", swatch: "bg-slate-300" },
  fee: { label: "Comisión", swatch: "bg-amber-400" },
  ads: { label: "Publicidad", swatch: "bg-acento-400" },
  keep: { label: "Te queda", swatch: "bg-brand-600" },
} as const;

/**
 * Reparto del precio en una barra: costes, comisión, publicidad y lo que queda. Las partes
 * desconocidas no se inventan: «Te queda» se calcula solo con lo indicado y lo dice.
 */
function PriceSplit({ overview }: { overview: ProductOverview }) {
  const { product, profit } = overview;
  const cur = product.currency;
  const price = dec(product.price);
  const parts: { key: keyof typeof SPLIT_TONES; value: Decimal }[] = [
    { key: "unitCost", value: dec(product.unitCost) },
    { key: "shipping", value: dec(product.shippingCost) },
    { key: "other", value: dec(product.otherUnitCosts) },
    { key: "fee", value: dec(profit.paymentFee) },
    { key: "ads", value: dec(product.adCostPerSale) },
  ];
  const costs = parts.reduce((acc, p) => acc.plus(p.value), dec(0));
  const keep = price.minus(costs);
  const loss = keep.isNegative();
  const scale = loss ? costs : price;
  if (scale.isZero()) return <p className="text-sm/5 text-slate-500">Indica el precio y los costes para ver el reparto.</p>;
  const shown = [...parts, ...(loss ? [] : [{ key: "keep" as const, value: keep }])].filter((p) => p.value.gt(0));
  const pct = (v: Decimal) => v.div(scale).times(100).toNumber();
  return (
    <figure>
      <div className="flex h-9 w-full overflow-hidden rounded-md bg-slate-100" aria-hidden>
        {shown.map((p) => (
          <span key={p.key} className={clsx("h-full border-r-2 border-white last:border-r-0", SPLIT_TONES[p.key].swatch)} style={{ width: `${pct(p.value)}%` }} />
        ))}
      </div>
      <figcaption>
        <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3">
          {shown.map((p) => (
            <li key={p.key} className="flex min-w-0 items-start gap-2 text-[13px]/5">
              <span aria-hidden className={clsx("mt-1 h-3 w-3 shrink-0 rounded-[3px]", SPLIT_TONES[p.key].swatch)} />
              <span className="min-w-0">
                <span className={clsx("block truncate", p.key === "keep" ? "font-medium text-slate-900" : "text-slate-600")}>{SPLIT_TONES[p.key].label}</span>
                <span className="block text-slate-900 tabular-nums">
                  {formatMoney(p.value.toString(), cur)} <span className="text-xs text-slate-500">· {formatPercent(pct(p.value) / 100)}</span>
                </span>
              </span>
            </li>
          ))}
        </ul>
        {loss ? (
          <p className="mt-3 flex gap-1.5 text-xs/5 font-medium text-red-700">
            <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE} aria-hidden />
            Los costes superan el precio en {formatMoney(keep.abs().toString(), cur)}: cada venta pierde dinero.
          </p>
        ) : profit.missing.length > 0 ? (
          <p className="mt-3 text-xs/5 text-slate-500">«Te queda» todavía no descuenta lo que no has indicado. {missingText(profit.missing)}</p>
        ) : null}
      </figcaption>
    </figure>
  );
}

function historyValue(field: PriceHistoryField, value: string | null, currency: string) {
  if (value === null) return "—";
  if (field === "paymentFeePct") return formatPercent(dec(value).div(100).toNumber(), 2);
  return formatMoney(value, currency);
}

/** Cambios de precio y coste (diseño §4.16). Solo campos de la lista blanca; nunca el JSON del registro. */
function PriceHistory({ entries, limited, currency }: { entries: PriceHistoryEntry[]; limited: boolean; currency: string }) {
  if (entries.length === 0) {
    return (
      <div>
        <p className="text-sm/5 text-slate-600">Aún no hay cambios de precio ni de costes registrados.</p>
        <p className="mt-1 text-xs/5 text-slate-500">Los registros anteriores a esta versión solo incluyen precio y coste unitario.</p>
      </div>
    );
  }
  return (
    <>
      <ol className="-my-3 divide-y divide-slate-200/80">
        {entries.map((entry) => (
          <li key={entry.id} className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
            <div className="text-xs/5 text-slate-500">
              <time dateTime={entry.at.toISOString()}>{formatDateTime(entry.at)}</time>
              <p className="font-medium text-slate-700">{entry.actor}</p>
            </div>
            <ul className="space-y-1 text-[13px]/5">
              {entry.changes.map((change) => (
                <li key={change.field} className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-slate-600">{FIELD_LABEL[change.field]}</span>
                  <span className="text-slate-500 tabular-nums line-through decoration-slate-300">{historyValue(change.field, change.before, currency)}</span>
                  <ArrowRight className="h-3.5 w-3.5 self-center text-slate-400" strokeWidth={ICON_STROKE} aria-hidden />
                  <span className="sr-only">pasa a</span>
                  <span className="font-medium text-slate-900 tabular-nums">{historyValue(change.field, change.after, currency)}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      {limited ? <p className="mt-6 text-xs/5 text-slate-500">Mostrando los 50 cambios más recientes.</p> : null}
    </>
  );
}
