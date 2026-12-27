"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";

const SIZES = { escritorio: { label: "Escritorio", width: 1200 }, movil: { label: "Móvil", width: 390 } } as const;

/** Muestra la página a escala, como se verá publicada. `inert`: aquí se mira, no se compra ni se navega. */
export function PagePreview({ children }: { children: ReactNode }) {
  const [size, setSize] = useState<keyof typeof SIZES>("escritorio");
  const frame = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ available: 0, height: 0 });
  useEffect(() => {
    const measure = () => setBox({ available: frame.current?.clientWidth ?? 0, height: page.current?.offsetHeight ?? 0 });
    const observer = new ResizeObserver(measure);
    if (frame.current) observer.observe(frame.current);
    if (page.current) observer.observe(page.current);
    return () => observer.disconnect();
  }, []);
  const { width } = SIZES[size];
  const scale = box.available ? Math.min(1, box.available / width) : 0;
  return (
    <div>
      <div className="mb-3 flex justify-end">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs" role="group" aria-label="Tamaño de la vista previa">
          {(Object.keys(SIZES) as (keyof typeof SIZES)[]).map((key) => (
            <button key={key} type="button" aria-pressed={size === key} onClick={() => setSize(key)} className={clsx("rounded-md px-3 py-1.5 font-medium", size === key ? "bg-white text-slate-900 shadow-xs ring-1 ring-slate-200" : "text-slate-600 hover:text-slate-900")}>{SIZES[key].label}</button>
          ))}
        </div>
      </div>
      <div ref={frame} tabIndex={0} role="region" aria-label="Vista previa de la página principal" className="theme-light h-[34rem] overflow-x-hidden overflow-y-auto rounded-xl bg-slate-100 ring-1 ring-slate-200">
        <div className="relative mx-auto overflow-hidden" style={{ width: width * scale, height: box.height * scale }}>
          <div ref={page} inert className="absolute top-0 left-0 origin-top-left" style={{ width, transform: `scale(${scale})` }}>{children}</div>
        </div>
      </div>
    </div>
  );
}
