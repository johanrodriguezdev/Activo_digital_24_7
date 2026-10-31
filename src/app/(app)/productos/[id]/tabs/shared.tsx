import Link from "next/link";
import { Info } from "lucide-react";
import { ICON_STROKE } from "@/components/ui";
import type { ProfitabilityField } from "@/server/modules/products/calculations";

export type ProductTab = "resumen" | "precio" | "proveedor" | "imagenes" | "variantes" | "ventas";

export const PRODUCT_TABS: { key: ProductTab; label: string }[] = [
  { key: "resumen", label: "Resumen" },
  { key: "precio", label: "Precio y costes" },
  { key: "proveedor", label: "Proveedor y enlaces" },
  { key: "imagenes", label: "Imágenes" },
  { key: "variantes", label: "Variantes" },
  { key: "ventas", label: "Ventas" },
];

/** Pestaña pedida en la URL; cualquier otro valor muestra Resumen (CA-29). */
export function parseProductTab(value: string | undefined): ProductTab {
  return PRODUCT_TABS.some((t) => t.key === value) ? (value as ProductTab) : "resumen";
}

export function tabHref(productId: string, tab: ProductTab, extra?: Record<string, string>) {
  const params = new URLSearchParams(tab === "resumen" ? {} : { pestana: tab });
  for (const [key, value] of Object.entries(extra ?? {})) params.set(key, value);
  const query = params.toString();
  return `/productos/${productId}${query ? `?${query}` : ""}`;
}

const MISSING_LABEL: Record<ProfitabilityField, string> = {
  paymentFeePct: "comisión de pasarela",
  adCostPerSale: "coste de publicidad por venta",
};

/** «Falta: comisión de pasarela y coste de publicidad por venta.» */
export function missingText(missing: ProfitabilityField[]) {
  return `Falta: ${missing.map((m) => MISSING_LABEL[m]).join(" y ")}.`;
}

/** Frase obligatoria: el cálculo es una estimación de planificación, no la rentabilidad real. */
export function PlanningNote({ className }: { className?: string }) {
  return (
    <p className={`flex gap-1.5 text-xs/5 text-slate-500 ${className ?? ""}`}>
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE} aria-hidden />
      <span>
        Estimación de planificación con tus datos; la rentabilidad real está en{" "}
        <Link href="/analitica" className="font-medium text-brand-700 hover:underline">Rentabilidad</Link>.
      </span>
    </p>
  );
}

/** «desconocido» en cursiva, con enlace opcional para completar el dato. */
export function Unknown({ href }: { href?: string }) {
  return (
    <span className="inline-flex flex-wrap items-baseline justify-end gap-x-2">
      <span className="text-slate-500 italic">desconocido</span>
      {href ? <Link href={href} className="text-[13px] font-medium text-brand-700 hover:underline">Indicar</Link> : null}
    </span>
  );
}
