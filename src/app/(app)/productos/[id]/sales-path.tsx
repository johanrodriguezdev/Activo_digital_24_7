import type { CSSProperties } from "react";
import Link from "next/link";
import { ArrowRight, Check, Clock, ExternalLink } from "lucide-react";
import { cx, ICON_STROKE, LinkButton } from "@/components/ui";
import type { ProductSalesPath } from "@/server/modules/products/sales-path";

/**
 * «Ruta a la venta» del producto: cinco peldaños desde la ficha hasta la primera venta real, con el
 * siguiente paso destacado y su acción. Mismo lenguaje visual que la ruta del panel.
 */
export function SalesPathPanel({ path, canWrite }: { path: ProductSalesPath; canWrite: boolean }) {
  const { steps, next, done } = path;
  return (
    <section aria-labelledby="ruta-producto" className="mb-6 overflow-hidden rounded-xl bg-white shadow-[0_2px_6px_rgb(0_55_112/0.04),0_12px_32px_rgb(0_55_112/0.12)]">
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="min-w-0">
          <h2 id="ruta-producto" className="flex flex-wrap items-baseline gap-x-3 text-xl/7 font-normal tracking-[-0.01em] text-slate-900">
            {next ? "Ruta a la venta" : "Este producto ya vende"}
            <span className="text-sm/5 font-medium text-brand-700 tabular-nums">{done} de {steps.length}</span>
          </h2>
          <p className="mt-1 max-w-2xl text-sm/6 text-slate-600">
            {next ? (
              <>Siguiente: <span className="font-medium text-slate-900">{next.label.toLowerCase()}</span>. {next.detail}</>
            ) : (
              <>Tiene página publicada y ventas reales. Sigue su margen en la pestaña Precio y costes.</>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 sm:shrink-0 max-sm:[&>*]:flex-1">
          {path.publishedPath ? (
            <LinkButton href={path.publishedPath} variant="secondary" target="_blank">
              <ExternalLink aria-hidden className="h-4 w-4" strokeWidth={ICON_STROKE} />
              Ver página
            </LinkButton>
          ) : null}
          {next && canWrite ? (
            <LinkButton href={next.href}>
              {next.action}
              <ArrowRight aria-hidden />
            </LinkButton>
          ) : null}
        </div>
      </div>
      <ol className="grid grid-cols-1 gap-px border-t border-line bg-line md:grid-cols-5">
        {steps.map((step, i) => {
          const current = step.key === next?.key;
          const external = step.key === "publicada" && step.done;
          return (
            <li key={step.key} className="bg-white">
              <Link
                href={step.href}
                target={external ? "_blank" : undefined}
                aria-current={current ? "step" : undefined}
                className={cx(
                  "group flex h-full items-start gap-3 px-5 py-3.5 transition-colors md:flex-col md:items-stretch md:gap-3 md:px-4 md:pt-5 md:pb-4",
                  current ? "bg-acento-100/60 hover:bg-acento-100" : "hover:bg-slate-50",
                )}
              >
                {/* Peldaño: sube con cada paso sobre una línea base común (desde md; en móvil, marcador redondo). */}
                <span aria-hidden className="hidden md:flex md:h-14 md:items-end">
                  <span
                    className={cx(
                      "w-full rounded-md md:h-(--h)",
                      step.done ? "bg-linear-to-t from-brand-600 to-brand-400" : current ? "bg-linear-to-t from-acento-500 to-[#f96bee]" : step.waiting ? "bg-amber-300" : "bg-slate-200",
                    )}
                    style={{ "--h": `${12 + i * 10}px` } as CSSProperties}
                  />
                </span>
                <span
                  aria-hidden
                  className={cx(
                    "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold md:hidden",
                    step.done ? "bg-brand-600 text-white" : current ? "bg-acento-500 text-white" : "bg-slate-200 text-slate-600",
                  )}
                >
                  {step.done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13px]/5 font-medium text-slate-900">
                    {step.done ? (
                      <Check className="hidden h-3.5 w-3.5 shrink-0 text-brand-600 md:block" strokeWidth={2.25} aria-hidden />
                    ) : step.waiting ? (
                      <Clock className="hidden h-3.5 w-3.5 shrink-0 text-amber-600 md:block" strokeWidth={2.25} aria-hidden />
                    ) : (
                      <span className={cx("hidden tabular-nums md:inline", current ? "text-acento-600" : "text-slate-500")}>{i + 1}.</span>
                    )}
                    <span className={step.done ? "text-slate-600" : undefined}>{step.label}</span>
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-xs/5 text-slate-500 group-hover:text-slate-600">{step.detail}</span>
                  <span className="sr-only">{step.done ? "(hecho)" : step.waiting ? "(esperando aprobación)" : current ? "(siguiente)" : "(pendiente)"}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Pasos de la ruta de cada producto del listado, por id. */
export type PathMap = Map<string, { label: string; done: boolean }[]>;

/** Cinco segmentos compactos para el listado y la cuadrícula. */
export function SalesPathMeter({ steps, className }: { steps: { label: string; done: boolean }[]; className?: string }) {
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  return (
    <span className={cx("flex flex-col gap-1", className)}>
      <span aria-hidden className="flex items-end gap-0.5">
        {steps.map((s, i) => (
          <span
            key={s.label}
            className={cx("w-3 rounded-[3px]", s.done ? "bg-brand-500" : s === next ? "bg-acento-400" : "bg-slate-200")}
            style={{ height: `${6 + i * 2}px` }}
          />
        ))}
      </span>
      <span aria-hidden className="text-xs/4 whitespace-nowrap text-slate-500">
        <span className="font-medium text-slate-700 tabular-nums">{done}/{steps.length}</span>
        {next ? <> · {next.label.toLowerCase()}</> : " · vendiendo"}
      </span>
      <span className="sr-only">Ruta a la venta: {done} de {steps.length} pasos{next ? `, siguiente: ${next.label}` : ""}.</span>
    </span>
  );
}
