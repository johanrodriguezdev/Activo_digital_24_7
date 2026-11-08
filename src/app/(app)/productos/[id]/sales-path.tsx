import Link from "next/link";
import { ArrowRight, Check, Clock, ExternalLink } from "lucide-react";
import { cx, ICON_STROKE, LinkButton } from "@/components/ui";
import type { ProductSalesPath } from "@/server/modules/products/sales-path";

/**
 * «Ruta a la venta» del producto: una tira fina de cinco tramos iguales, desde la ficha hasta la
 * primera venta real, con el siguiente paso y su acción. Los tramos hechos van en índigo y el
 * siguiente en rubí, como la ruta del menú.
 */
export function SalesPathPanel({ path, canWrite }: { path: ProductSalesPath; canWrite: boolean }) {
  const { steps, next, done } = path;
  return (
    <section aria-labelledby="ruta-producto" className="surface mb-6 px-5 py-4 sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <h2 id="ruta-producto" className="flex flex-wrap items-baseline gap-x-2 text-[15px]/6 font-medium text-slate-900">
            {next ? "Ruta a la venta" : "Este producto ya vende"}
            <span className="text-xs/5 font-medium text-slate-500 tabular-nums">{done} de {steps.length}</span>
          </h2>
          <p className="mt-0.5 max-w-2xl text-[13px]/5 text-pretty text-slate-600">
            {next ? (
              <>
                <span className="font-medium text-acento-600">Siguiente:</span>{" "}
                <span className="font-medium text-slate-900">{next.label.toLowerCase()}</span>. {next.detail}
              </>
            ) : (
              <>Tiene página publicada y ventas reales. Sigue su margen en la pestaña Precio y costes.</>
            )}
          </p>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:shrink-0 sm:flex-row">
          {path.publishedPath ? (
            <LinkButton href={path.publishedPath} variant="secondary" size="sm" target="_blank">
              <ExternalLink aria-hidden className="h-4 w-4" strokeWidth={ICON_STROKE} />
              Ver página
            </LinkButton>
          ) : null}
          {next && canWrite ? (
            <LinkButton href={next.href} size="sm">
              {next.action}
              <ArrowRight aria-hidden className="h-4 w-4" />
            </LinkButton>
          ) : null}
        </div>
      </div>
      <ol className="mt-4 grid grid-cols-5 gap-1.5">
        {steps.map((step, i) => {
          const current = step.key === next?.key;
          const external = step.key === "publicada" && step.done;
          return (
            <li key={step.key} className="min-w-0">
              <Link
                href={step.href}
                target={external ? "_blank" : undefined}
                title={step.detail}
                aria-current={current ? "step" : undefined}
                className="group flex flex-col gap-2 rounded-md pt-1 pb-0.5 focus-visible:outline-offset-2"
              >
                <span
                  aria-hidden
                  className={cx(
                    "h-1.5 rounded-[3px] transition-opacity group-hover:opacity-80",
                    step.done ? "bg-brand-600" : current ? "bg-acento-500" : step.waiting ? "bg-amber-300" : "bg-slate-200",
                  )}
                />
                <span aria-hidden className="hidden items-center gap-1.5 text-xs/4 font-medium sm:flex">
                  {step.done ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-brand-600" strokeWidth={2.25} aria-hidden />
                  ) : step.waiting ? (
                    <Clock className="h-3.5 w-3.5 shrink-0 text-amber-600" strokeWidth={2.25} aria-hidden />
                  ) : (
                    <span aria-hidden className={cx("w-3.5 shrink-0 text-center tabular-nums", current ? "text-acento-600" : "text-slate-400")}>{i + 1}</span>
                  )}
                  <span className={cx("truncate", step.done ? "text-slate-500" : current ? "text-slate-900" : "text-slate-500 group-hover:text-slate-700")}>{step.label}</span>
                </span>
                <span className="sr-only">
                  {step.label}: {step.detail} {step.done ? "(hecho)" : step.waiting ? "(esperando aprobación)" : current ? "(siguiente)" : "(pendiente)"}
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
