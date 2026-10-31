"use client";

import { type ReactNode, useId, useState } from "react";
import clsx from "clsx";
import { formatMoney, formatPercent } from "@/lib/format";
import { dec } from "@/lib/money";
import { profitability, unitEconomics } from "@/server/modules/products/calculations";

export interface SimulatorBase {
  price: string;
  unitCost: string;
  shippingCost: string;
  otherUnitCosts: string;
  paymentFeePct: string | null;
  adCostPerSale: string | null;
  currency: string;
}

const AMOUNT = /^\d{1,12}([.,]\d{1,2})?$/;
const STEPS = [-10, 10, 20] as const;

/**
 * «¿Y si cambio el precio?»: recalcula el margen al momento con las mismas fórmulas que el servidor
 * (Decimal, sin flotantes). No guarda nada: para cambiar el precio hay que editar el producto.
 */
export function PriceSimulator({ base }: { base: SimulatorBase }) {
  const id = useId();
  const [value, setValue] = useState(base.price.replace(/\.00$/, ""));
  const valid = AMOUNT.test(value.trim());
  const price = valid ? value.trim().replace(",", ".") : base.price;
  const current = calc(base, base.price);
  const next = calc(base, price);
  const diff = dec(next.margin).minus(dec(current.margin));
  const changed = valid && !dec(price).equals(dec(base.price));

  return (
    <div>
      <label htmlFor={id} className="text-[13px]/5 font-medium text-slate-700">Precio a probar ({base.currency})</label>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <input
          id={id}
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={!valid || undefined}
          aria-describedby={`${id}-hint`}
          className="field-control block min-w-0 flex-1 tabular-nums"
        />
        <div className="flex gap-1" role="group" aria-label="Ajustes rápidos sobre el precio actual">
          {STEPS.map((pct) => (
            <button
              key={pct}
              type="button"
              onClick={() => setValue(dec(base.price).times(100 + pct).div(100).toDecimalPlaces(0).toString())}
              className="btn btn-sm btn-secondary tabular-nums"
            >
              {pct > 0 ? "+" : "−"}{Math.abs(pct)} %
            </button>
          ))}
        </div>
      </div>
      <p id={`${id}-hint`} className={clsx("mt-1 text-xs/5", valid ? "text-slate-500" : "text-red-700")}>
        {valid ? "No cambia el precio guardado." : "Escribe un importe sin símbolos, por ejemplo 125000."}
      </p>

      <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-line ring-1 ring-line">
        <Cell term="Margen por venta" tone={dec(next.margin).isNegative() ? "red" : "default"}>
          {formatMoney(next.margin, base.currency)}
          <span className="block text-xs/5 font-normal text-slate-500">{formatPercent(next.ratio)} del precio</span>
        </Cell>
        <Cell term="Tras comisión y anuncios" tone={next.afterAds !== null && dec(next.afterAds).isNegative() ? "red" : "default"}>
          {next.afterAds === null ? <span className="font-normal text-slate-500 italic">desconocido</span> : formatMoney(next.afterAds, base.currency)}
          <span className="block text-xs/5 font-normal text-slate-500">
            {next.afterAds === null ? "Faltan comisión o publicidad" : `${formatPercent(next.afterAdsRatio)} del precio`}
          </span>
        </Cell>
      </dl>
      <p className="mt-3 min-h-5 text-[13px]/5 text-slate-600" aria-live="polite">
        {changed ? (
          <>
            Frente al precio actual ganarías{" "}
            <span className={clsx("font-medium tabular-nums", diff.isNegative() ? "text-red-700" : "text-emerald-700")}>
              {diff.isNegative() ? "−" : "+"}{formatMoney(diff.abs().toString(), base.currency)}
            </span>{" "}
            por venta.
            {next.breakEven !== null && dec(price).lessThan(dec(next.breakEven)) ? <span className="font-medium text-red-700"> Por debajo del equilibrio.</span> : null}
          </>
        ) : (
          "Prueba otro precio o usa los ajustes rápidos."
        )}
      </p>
    </div>
  );
}

function calc(base: SimulatorBase, price: string) {
  const input = { ...base, price };
  const economics = unitEconomics(input);
  const profit = profitability(input);
  return {
    margin: economics.unitMargin,
    ratio: economics.marginRatio,
    afterAds: profit.marginAfterAds,
    afterAdsRatio: profit.marginAfterAdsRatio,
    breakEven: profit.breakEvenPrice,
  };
}

function Cell({ term, tone, children }: { term: string; tone: "default" | "red"; children: ReactNode }) {
  return (
    <div className="bg-white px-3.5 py-3">
      <dt className="text-xs/5 text-slate-500">{term}</dt>
      <dd className={clsx("mt-0.5 text-lg/7 font-medium tabular-nums", tone === "red" ? "text-red-700" : "text-slate-900")}>{children}</dd>
    </div>
  );
}
