import type { ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { cx } from "@/components/ui";
import { BrandMark } from "@/components/shell/brand-mark";
import { inter } from "../_fonts/inter";

// Solo describe lo que hace la aplicación: sin cifras, clientes ni resultados.
const FEATURES = [
  "Productos, ofertas y embudos en un mismo lugar.",
  "Páginas de venta y captación listas para publicar.",
  "Los agentes de IA proponen; tú revisas y apruebas.",
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className={cx(inter.variable, "app-theme font-ui grid min-h-screen lg:grid-cols-[1fr_minmax(0,34rem)]")}>
      <aside className="bg-mesh relative hidden overflow-hidden p-12 lg:flex lg:flex-col lg:justify-between">
        <p className="relative flex items-center gap-2.5 text-lg font-semibold text-slate-900">
          <BrandMark size={36} />
          AI Revenue OS
        </p>
        {/* Panel blanco sobre la malla: el texto nunca va directamente sobre el degradado. */}
        <div className="relative max-w-lg rounded-2xl bg-white/85 p-8 shadow-[0_2px_6px_rgb(0_55_112/0.04),0_16px_40px_rgb(0_55_112/0.12)] backdrop-blur-sm">
          <h2 className="text-[40px]/[1.1] font-light tracking-[-0.03em] text-balance text-slate-900">Lanza y gestiona tu producto digital de principio a fin.</h2>
          <ul className="mt-8 flex flex-col gap-3 text-slate-700">
            {FEATURES.map((f) => (
              <li key={f} className="flex items-start gap-2.5"><CheckCircle2 aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />{f}</li>
            ))}
          </ul>
        </div>
        <p className="relative w-fit rounded-full bg-white/80 px-3 py-1 text-xs text-slate-700">Las acciones de riesgo siempre requieren aprobación humana.</p>
      </aside>
      <div className="flex items-center justify-center bg-white px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm">
          <p className="mb-8 flex items-center justify-center gap-2 text-lg font-semibold text-slate-900 lg:hidden">
            <BrandMark size={32} />
            AI Revenue OS
          </p>
          {children}
        </div>
      </div>
    </main>
  );
}
