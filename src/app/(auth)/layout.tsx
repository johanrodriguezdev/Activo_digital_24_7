import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { CheckCircle2 } from "lucide-react";
import { cx } from "@/components/ui";
import { BrandMark } from "@/components/shell/brand-mark";
import { parseTheme, THEME_COOKIE } from "@/components/shell/theme";
import { figtree } from "../_fonts/figtree";

// Solo describe lo que hace la aplicación: sin cifras, clientes ni resultados.
const FEATURES = [
  "Productos, ofertas y embudos en un mismo lugar.",
  "Páginas de venta y captación listas para publicar.",
  "Los agentes de IA proponen; tú revisas y apruebas.",
];

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <main data-theme={theme} className={cx(figtree.variable, "app-theme font-ui grid min-h-screen lg:grid-cols-[1fr_minmax(0,34rem)]")}>
      <aside className="relative hidden overflow-hidden bg-ink p-12 text-on-accent lg:flex lg:flex-col lg:justify-between">
        {/* Los peldaños del logotipo, en grande y en sordina: la ruta del producto a la venta. */}
        <div className="pointer-events-none absolute right-12 bottom-0 flex items-end gap-3" aria-hidden>
          {[96, 160, 224, 288, 352].map((h, i) => (
            <span key={h} className={cx("w-12 rounded-t-lg", i === 4 ? "bg-acento-500/70" : "bg-on-accent/[0.06]")} style={{ height: h }} />
          ))}
        </div>
        <p className="relative flex items-center gap-2.5 text-lg font-semibold">
          <BrandMark size={36} className="ring-on-accent/20" />
          AI Revenue OS
        </p>
        <div className="relative max-w-md">
          <h2 className="text-[2.5rem]/[1.1] font-semibold tracking-[-0.03em] text-balance">Lanza y gestiona tu producto digital de principio a fin.</h2>
          <ul className="mt-8 flex flex-col gap-3 text-[15px]/6 text-on-accent/75">
            {FEATURES.map((f) => (
              <li key={f} className="flex items-start gap-2.5"><CheckCircle2 aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-brand-300" />{f}</li>
            ))}
          </ul>
        </div>
        <p className="relative text-[13px] text-on-accent/60">Las acciones de riesgo siempre requieren aprobación humana.</p>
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
