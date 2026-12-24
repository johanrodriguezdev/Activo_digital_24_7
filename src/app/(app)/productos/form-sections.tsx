"use client";

import clsx from "clsx";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ICON_STROKE } from "@/components/ui";

/** Margen superior al saltar a una sección: deja sitio a la cabecera fija (56 px) y aire. */
const SCROLL_OFFSET = 120;

/**
 * Bloque del formulario de producto en su propia tarjeta: icono, título y explicación arriba y los
 * campos debajo. Si se oculta, sus campos se siguen enviando (igual que `FormSection`).
 */
export function ProductSection({ id, title, description, icon: Icon, hidden, footer, children }: {
  id: string;
  title: string;
  description?: ReactNode;
  icon: LucideIcon;
  hidden?: boolean;
  /** Banda inferior con fondo suave (p. ej. la vista previa del margen). */
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <fieldset id={id} hidden={hidden} className="surface min-w-0 scroll-mt-20 overflow-hidden">
      <legend className="sr-only">{title}</legend>
      <div aria-hidden className="flex items-start gap-3 px-5 pt-5 sm:px-6">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
          <Icon className="h-4 w-4" strokeWidth={ICON_STROKE} />
        </span>
        <div className="min-w-0">
          <p className="text-[15px]/6 font-medium text-slate-900">{title}</p>
          {description ? <p className="text-[13px]/5 text-pretty text-slate-500">{description}</p> : null}
        </div>
      </div>
      <div className="flex flex-col gap-6 px-5 pt-5 pb-6 sm:px-6">{children}</div>
      {footer}
    </fieldset>
  );
}

/** Grupo de campos dentro de una sección, con un rótulo pequeño opcional. */
export function FieldGroup({ label, columns = 2, children }: { label?: string; columns?: 2 | 3; children: ReactNode }) {
  return (
    <div className="min-w-0">
      {label ? <p className="mb-3 text-xs/5 font-medium text-slate-500">{label}</p> : null}
      <div className={clsx("grid grid-cols-1 gap-x-4 gap-y-5", columns === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>{children}</div>
    </div>
  );
}

/** Índice de secciones: marca la que está a la vista mientras se desplaza la página. */
export function SectionIndex({ items }: { items: { id: string; label: string }[] }) {
  const ids = items.map((i) => i.id).join(",");
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const list = ids.split(",");
    const update = () => {
      let current = list[0];
      for (const id of list) {
        const el = document.getElementById(id);
        if (el && !el.hidden && el.getBoundingClientRect().top <= SCROLL_OFFSET + 8) current = id;
      }
      // Al final de la página, la última sección aunque sea corta.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = list[list.length - 1];
      setActive(current);
    };
    const frame = requestAnimationFrame(update);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("hashchange", update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update);
      window.removeEventListener("hashchange", update);
    };
  }, [ids]);

  return (
    <nav aria-label="Secciones del formulario">
      <p className="mb-2 px-3 text-xs/5 font-medium text-slate-500">En este formulario</p>
      <ol className="flex flex-col border-l border-line">
        {items.map((item, i) => {
          const current = item.id === active;
          return (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                aria-current={current ? "location" : undefined}
                className={clsx(
                  "-ml-px flex items-center gap-2.5 border-l-2 py-1.5 pr-2 pl-3 text-[13px]/5 transition-colors",
                  current ? "border-brand-600 font-medium text-slate-900" : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800",
                )}
              >
                <span className={clsx("w-3 text-xs tabular-nums", current ? "text-brand-600" : "text-slate-400")}>{i + 1}</span>
                {item.label}
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
